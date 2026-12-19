"""Ombor: kirdi-chiqdi harakatlari va uzum navlarini boshqarish."""
from __future__ import annotations

from ..constants import MOVEMENT_KINDS, SHAPES
from ..database import transaction
from ..utils import (
    HEX_RE,
    ApiError,
    iso,
    now_str,
    req_float,
    req_str,
)

# Admin qo'lda kirita oladigan harakat turlari
MANUAL_KINDS = ("harvest", "import", "adjust", "waste")


def variety_public(row) -> dict:
    stock = float(row["stock_kg"])
    min_stock = float(row["min_stock_kg"])
    status = "out" if stock <= 0 else ("low" if stock <= min_stock else "ok")
    return {
        "id": row["id"],
        "name": row["name"],
        "name_en": row["name_en"],
        "region": row["region"],
        "description": row["description"],
        "taste": row["taste"],
        "color_hex": row["color_hex"],
        "shape": row["shape"],
        "season": row["season"],
        "brix": row["brix"],
        "seedless": bool(row["seedless"]),
        "price_usd": row["price_usd"],
        "stock_kg": round(stock, 1),
        "stock_status": status,
    }


def variety_admin(row) -> dict:
    data = variety_public(row)
    data.update(
        {
            "cost_usd": row["cost_usd"],
            "min_stock_kg": row["min_stock_kg"],
            "is_active": bool(row["is_active"]),
            "stock_value_usd": round(row["stock_kg"] * row["cost_usd"], 2),
            "margin_pct": round((row["price_usd"] - row["cost_usd"]) / row["price_usd"] * 100, 1) if row["price_usd"] else 0,
        }
    )
    return data


def _clean_variety(data: dict, *, partial: bool = False) -> dict:
    out: dict = {}

    def has(key):
        return key in data if partial else True

    if has("name"):
        out["name"] = req_str(data, "name", "Nav nomi", max_len=60)
    if has("name_en"):
        out["name_en"] = req_str(data, "name_en", "Inglizcha nomi", max_len=60, required=False)
    if has("region"):
        out["region"] = req_str(data, "region", "Hudud", max_len=60)
    if has("description"):
        out["description"] = req_str(data, "description", "Tavsif", max_len=400, required=False)
    if has("taste"):
        out["taste"] = req_str(data, "taste", "Ta'mi", max_len=100, required=False)
    if has("season"):
        out["season"] = req_str(data, "season", "Mavsum", max_len=40, required=False)
    if has("color_hex"):
        color = data.get("color_hex") or "#7b4a8a"
        if not isinstance(color, str) or not HEX_RE.match(color):
            raise ApiError("Rang #RRGGBB ko'rinishida bo'lishi kerak", 422)
        out["color_hex"] = color
    if has("shape"):
        shape = data.get("shape") or "oval"
        if shape not in SHAPES:
            raise ApiError("Shakl: round, oval yoki long", 422)
        out["shape"] = shape
    if has("brix"):
        out["brix"] = req_float(data.get("brix", 18), "Shakar (Brix)", minimum=5, maximum=35)
    if has("seedless"):
        out["seedless"] = 1 if data.get("seedless") else 0
    if has("price_usd"):
        out["price_usd"] = req_float(data.get("price_usd"), "Sotuv narxi", minimum=0.05, maximum=100)
    if has("cost_usd"):
        out["cost_usd"] = req_float(data.get("cost_usd", 0), "Xarid narxi", minimum=0, maximum=100)
    if has("min_stock_kg"):
        out["min_stock_kg"] = req_float(data.get("min_stock_kg", 1000), "Minimal qoldiq", minimum=0, maximum=10_000_000)
    if "is_active" in data:
        out["is_active"] = 1 if data.get("is_active") else 0
    return out


def create_variety(db, data: dict, actor: str) -> int:
    clean = _clean_variety(data)
    initial = req_float(data.get("stock_kg", 0), "Boshlang'ich qoldiq", minimum=0, maximum=10_000_000)
    if db.execute("SELECT 1 FROM varieties WHERE lower(name) = lower(?)", (clean["name"],)).fetchone():
        raise ApiError("Bunday nomli nav allaqachon mavjud", 409)
    with transaction(db):
        clean.setdefault("cost_usd", 0)
        columns = ", ".join(clean) + ", stock_kg, created_at"
        marks = ", ".join("?" for _ in clean) + ", ?, ?"
        cur = db.execute(f"INSERT INTO varieties ({columns}) VALUES ({marks})", (*clean.values(), initial, now_str()))
        variety_id = cur.lastrowid
        if initial > 0:
            db.execute(
                """INSERT INTO inventory_movements (variety_id, kind, kg, unit_cost, note, created_by, created_at)
                   VALUES (?,?,?,?,?,?,?)""",
                (variety_id, "harvest", initial, clean["cost_usd"], "Boshlang'ich qoldiq", actor, now_str()),
            )
    return variety_id


def update_variety(db, variety_id: int, data: dict) -> None:
    clean = _clean_variety(data, partial=True)
    if not clean:
        raise ApiError("O'zgartirish uchun maydon berilmadi", 422)
    if "name" in clean and db.execute(
        "SELECT 1 FROM varieties WHERE lower(name) = lower(?) AND id != ?", (clean["name"], variety_id)
    ).fetchone():
        raise ApiError("Bunday nomli nav allaqachon mavjud", 409)
    sets = ", ".join(f"{k} = ?" for k in clean)
    with transaction(db):
        updated = db.execute(f"UPDATE varieties SET {sets} WHERE id = ?", (*clean.values(), variety_id)).rowcount
        if updated != 1:
            raise ApiError("Uzum navi topilmadi", 404)


def add_movement(db, data: dict, actor: str) -> dict:
    """Kirdi / chiqdi: xarid, import, tuzatish yoki brak."""
    variety_id = int(req_float(data.get("variety_id"), "Uzum navi", minimum=1))
    kind = data.get("kind")
    if kind not in MANUAL_KINDS:
        raise ApiError("Harakat turi: harvest, import, adjust yoki waste", 422)
    if kind == "adjust":
        kg = req_float(data.get("kg"), "Miqdor (kg)", minimum=-1_000_000, maximum=1_000_000)
        if kg == 0:
            raise ApiError("Tuzatish miqdori 0 bo'lishi mumkin emas", 422)
    else:
        kg = req_float(data.get("kg"), "Miqdor (kg)", minimum=0.1, maximum=1_000_000)
        if kind == "waste":
            kg = -kg
    unit_cost = req_float(data.get("unit_cost", 0), "Birlik narxi", minimum=0, maximum=100)
    note = req_str(data, "note", "Izoh", max_len=200, required=False)

    with transaction(db):
        variety = db.execute("SELECT * FROM varieties WHERE id = ?", (variety_id,)).fetchone()
        if variety is None:
            raise ApiError("Uzum navi topilmadi", 404)
        if variety["stock_kg"] + kg < -1e-9:
            raise ApiError(f"Omborda yetarli mahsulot yo'q (mavjud {variety['stock_kg']:g} kg)", 409)
        if unit_cost == 0 and kind in ("harvest", "import"):
            unit_cost = variety["cost_usd"]
        db.execute("UPDATE varieties SET stock_kg = stock_kg + ? WHERE id = ?", (kg, variety_id))
        db.execute(
            """INSERT INTO inventory_movements (variety_id, kind, kg, unit_cost, note, created_by, created_at)
               VALUES (?,?,?,?,?,?,?)""",
            (variety_id, kind, kg, unit_cost, note, actor, now_str()),
        )
        new_stock = db.execute("SELECT stock_kg FROM varieties WHERE id = ?", (variety_id,)).fetchone()["stock_kg"]
    return {"variety_id": variety_id, "kg": kg, "new_stock_kg": round(new_stock, 1)}


def list_movements(db, *, limit: int = 60, variety_id: int | None = None) -> list[dict]:
    sql = """SELECT m.*, v.name AS variety_name, o.code AS order_code
             FROM inventory_movements m JOIN varieties v ON v.id = m.variety_id
             LEFT JOIN orders o ON o.id = m.ref_order_id"""
    params: list = []
    if variety_id:
        sql += " WHERE m.variety_id = ?"
        params.append(variety_id)
    sql += " ORDER BY m.created_at DESC, m.id DESC LIMIT ?"
    params.append(max(1, min(limit, 500)))
    return [
        {
            "id": r["id"],
            "variety_id": r["variety_id"],
            "variety_name": r["variety_name"],
            "kind": r["kind"],
            "kind_label": MOVEMENT_KINDS.get(r["kind"], r["kind"]),
            "direction": "in" if r["kg"] > 0 else "out",
            "kg": r["kg"],
            "unit_cost": r["unit_cost"],
            "note": r["note"],
            "order_code": r["order_code"],
            "created_by": r["created_by"],
            "at": iso(r["created_at"]),
        }
        for r in db.execute(sql, params)
    ]
