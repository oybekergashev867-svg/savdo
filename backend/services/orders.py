"""Buyurtmalar: yaratish, holatni o'zgartirish, bekor qilish, ombor bilan bog'lash."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta

from ..constants import PAYMENT_METHODS, PAYMENT_STATUSES, STATUS_FLOW, STATUS_LABELS
from ..database import transaction
from ..utils import (
    ApiError,
    dt_to_str,
    iso,
    now_str,
    parse_dt,
    req_str,
    utcnow,
)
from . import pricing, tracking

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_code(db) -> str:
    for _ in range(30):
        code = "UZG-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if db.execute("SELECT 1 FROM orders WHERE code = ?", (code,)).fetchone() is None:
            return code
    raise ApiError("Buyurtma kodini yaratib bo'lmadi, qayta urinib ko'ring", 500)


def build_timeline(q: dict, created: datetime) -> dict[str, datetime]:
    eta = q["eta"]
    timeline = {"new": created, "packing": created + timedelta(hours=4)}
    timeline["customs"] = created + timedelta(days=eta["prep_days"])
    timeline["in_transit"] = timeline["customs"] + timedelta(days=eta["export_customs_days"])
    timeline["delivered"] = timeline["in_transit"] + timedelta(days=eta["transit_days"] + eta["clearance_days"])
    return timeline


def status_at(timeline: dict[str, datetime], moment: datetime) -> str:
    current = "new"
    for key in STATUS_FLOW:
        if timeline[key] <= moment:
            current = key
    return current


EVENT_NOTES = {
    "new": "Buyurtma qabul qilindi. Hujjatlar tayyorlanmoqda.",
    "packing": "Uzum terildi va qadoqlash boshlandi.",
    "customs": "Eksport hujjatlari bojxonaga topshirildi.",
    "in_transit": "Yuk sovutgichli transportga ortildi va yo'lga chiqdi.",
    "delivered": "Yuk qabul qiluvchiga topshirildi.",
}


def persist_order(
    db,
    *,
    user: dict,
    q: dict,
    meta: dict,
    created: datetime,
    final_status: str = "new",
    timeline: dict | None = None,
    payment_status: str = "pending",
) -> int:
    """Buyurtma, qatorlar, tarix va ombor harakatini yozadi (tranzaksiya ichida chaqiriladi)."""
    timeline = timeline or build_timeline(q, created)
    price, totals, eta = q["price"], q["totals"], q["eta"]
    created_s = dt_to_str(created)
    departed = timeline["in_transit"] if final_status in ("in_transit", "delivered") else None
    delivered = timeline["delivered"] if final_status == "delivered" else None
    eta_from, eta_to = eta["date_from"], eta["date_to"]
    if departed:
        shifted = departed + timedelta(days=eta["transit_days"] + eta["clearance_days"])
        span = (parse_dt(eta_to + " 00:00:00") - parse_dt(eta_from + " 00:00:00")).days
        eta_from = shifted.date().isoformat()
        eta_to = (shifted + timedelta(days=span)).date().isoformat()

    code = new_code(db)
    cur = db.execute(
        """INSERT INTO orders (code, user_id, status, country_code, mode, city, address, contact_name, contact_phone,
            company, incoterm, payment_method, payment_status, notes, subtotal, discount, discount_pct, goods_total, cogs,
            packaging_cost, freight_cost, insurance_cost, docs_fee, total, total_kg, gross_kg, total_boxes, pallets,
            volume_m3, transit_hours, clearance_days, eta_from, eta_to, departed_at, delivered_at, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            code, user["id"], final_status, q["country"]["code"], q["mode"], meta["city"], meta["address"],
            meta["contact_name"], meta["contact_phone"], meta.get("company", ""), meta.get("incoterm", "DAP"),
            meta["payment_method"], payment_status, meta.get("notes", ""), price["subtotal"], price["discount"],
            price["discount_pct"], price["goods_total"], price["cogs"], price["packaging"], price["freight"],
            price["insurance"], price["docs_fee"], price["total"], totals["net_kg"], totals["gross_kg"],
            totals["boxes"], totals["pallets"], totals["volume_m3"], eta["transit_days"] * 24, eta["clearance_days"],
            eta_from, eta_to, dt_to_str(departed) if departed else None, dt_to_str(delivered) if delivered else None,
            created_s, dt_to_str(timeline[final_status]) if final_status in timeline else created_s,
        ),
    )
    order_id = cur.lastrowid

    for line in q["lines"]:
        db.execute(
            """INSERT INTO order_items (order_id, variety_id, variety_name, variety_name_en, pack_type, box_kg, tare_kg,
                boxes, kg, unit_price, unit_cost, line_total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                order_id, line["variety_id"], line["variety_name"], line["variety_name_en"], line["pack_type"],
                line["box_kg"], line["tare_kg"], line["boxes"], line["kg"], line["unit_price"], line["unit_cost"],
                line["line_total"],
            ),
        )
        db.execute(
            """INSERT INTO inventory_movements (variety_id, kind, kg, unit_cost, note, ref_order_id, created_by, created_at)
               VALUES (?,?,?,?,?,?,?,?)""",
            (line["variety_id"], "export", -line["kg"], line["unit_cost"], f"Buyurtma {code}", order_id, "system", created_s),
        )

    for key in STATUS_FLOW[: STATUS_FLOW.index(final_status) + 1]:
        db.execute(
            "INSERT INTO order_events (order_id, status, note, location, actor, created_at) VALUES (?,?,?,?,?,?)",
            (order_id, key, EVENT_NOTES[key], "", "system", dt_to_str(timeline[key])),
        )
    return order_id


def clean_meta(data: dict, user: dict) -> dict:
    payment_method = data.get("payment_method", "bank_transfer")
    if payment_method not in PAYMENT_METHODS:
        raise ApiError("To'lov usuli noto'g'ri", 422)
    return {
        "city": req_str(data, "city", "Shahar", max_len=80),
        "address": req_str(data, "address", "Yetkazish manzili", max_len=240, min_len=5),
        "contact_name": req_str(data, "contact_name", "Aloqa shaxsi", max_len=100),
        "contact_phone": req_str(data, "contact_phone", "Telefon", max_len=40, min_len=5),
        "company": req_str(data, "company", "Kompaniya", max_len=120, required=False) or user.get("company", ""),
        "notes": req_str(data, "notes", "Izoh", max_len=500, required=False),
        "payment_method": payment_method,
        "incoterm": "DAP",
    }


def create_order(db, user: dict, data: dict) -> int:
    meta = clean_meta(data, user)
    with transaction(db):
        # Narx va qoldiq tekshiruvi tranzaksiya ichida — ikki mijoz bir vaqtda buyurtma bersa ham ombor minusga ketmaydi
        q = pricing.quote(db, data.get("items"), data.get("country_code"), data.get("mode"), check_stock=True)
        if not q["stock_ok"]:
            raise ApiError("Omborda yetarli mahsulot yo'q", 409, details=q["shortages"])
        for line in q["lines"]:
            updated = db.execute(
                "UPDATE varieties SET stock_kg = stock_kg - ? WHERE id = ? AND stock_kg >= ?",
                (line["kg"], line["variety_id"], line["kg"]),
            ).rowcount
            if updated != 1:
                raise ApiError(f"«{line['variety_name']}» qoldig'i yetarli emas", 409)
        return persist_order(db, user=user, q=q, meta=meta, created=utcnow())


# ----------------------------------------------------------------- o'qish
def _items(db, order_id):
    return [dict(r) for r in db.execute("SELECT * FROM order_items WHERE order_id = ? ORDER BY id", (order_id,))]


def _events(db, order_id):
    return [dict(r) for r in db.execute("SELECT * FROM order_events WHERE order_id = ? ORDER BY id", (order_id,))]


def _country(db, code):
    return dict(db.execute("SELECT * FROM countries WHERE code = ?", (code,)).fetchone())


def _decorate(order: dict, country: dict) -> dict:
    order["status_label"] = STATUS_LABELS.get(order["status"], order["status"])
    order["country_name"] = country["name"]
    order["hub"] = country["hub"]
    order["progress"] = tracking.progress_percent(order)
    order["payment_status_label"] = PAYMENT_STATUSES.get(order["payment_status"], order["payment_status"])
    order["payment_method_label"] = PAYMENT_METHODS.get(order["payment_method"], order["payment_method"])
    order["can_cancel"] = order["status"] == "new"
    order["created_at"] = iso(order["created_at"])
    order["updated_at"] = iso(order["updated_at"])
    order["departed_at"] = iso(order["departed_at"])
    order["delivered_at"] = iso(order["delivered_at"])
    order.pop("cogs", None)
    return order


def get_order(db, order_id: int, *, detail: bool = True, with_cost: bool = False) -> dict | None:
    row = db.execute(
        """SELECT o.*, u.name AS customer_name, u.email AS customer_email, u.company AS customer_company
           FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?""",
        (order_id,),
    ).fetchone()
    if row is None:
        return None
    order = dict(row)
    country = _country(db, order["country_code"])
    cogs = order["cogs"]
    events = _events(db, order_id) if detail else []
    order = _decorate(order, country)
    if with_cost:
        order["cogs"] = cogs
        order["margin"] = round(order["goods_total"] - cogs, 2)
    if detail:
        order["items"] = _items(db, order_id)
        order["tracking"] = tracking.build_tracking({**order, "departed_at": row["departed_at"], "delivered_at": row["delivered_at"], "created_at": row["created_at"]}, events, country)
        order["events"] = [
            {"status": e["status"], "label": STATUS_LABELS.get(e["status"], e["status"]), "note": e["note"],
             "location": e["location"], "actor": e["actor"], "at": iso(e["created_at"])}
            for e in reversed(events)
        ]
    return order


def list_orders(db, *, user_id: int | None = None, status: str | None = None, search: str | None = None, limit: int = 300) -> list[dict]:
    sql = """SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id JOIN countries c ON c.code = o.country_code WHERE 1=1"""
    params: list = []
    if user_id is not None:
        sql += " AND o.user_id = ?"
        params.append(user_id)
    if status and status != "all":
        if status == "active":
            sql += " AND o.status IN ('new','packing','customs','in_transit')"
        else:
            sql += " AND o.status = ?"
            params.append(status)
    if search:
        like = f"%{search.strip()}%"
        sql += " AND (o.code LIKE ? OR u.company LIKE ? OR u.name LIKE ? OR c.name LIKE ? OR o.city LIKE ?)"
        params += [like] * 5
    sql += " ORDER BY o.created_at DESC, o.id DESC LIMIT ?"
    params.append(max(1, min(limit, 1000)))
    ids = [r["id"] for r in db.execute(sql, params)]
    result = []
    for order_id in ids:
        order = get_order(db, order_id, detail=False, with_cost=user_id is None)
        order["items_summary"] = [
            {"name": i["variety_name"], "kg": i["kg"], "boxes": i["boxes"], "pack_type": i["pack_type"]} for i in _items(db, order_id)
        ]
        result.append(order)
    return result


# ------------------------------------------------------------- o'zgartirish
def change_status(db, order_id: int, new_status: str, *, note: str = "", location: str = "", actor: str = "admin") -> None:
    if new_status not in STATUS_FLOW:
        raise ApiError("Noto'g'ri status. Bekor qilish uchun alohida amal ishlatiladi.", 422)
    with transaction(db):
        order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise ApiError("Buyurtma topilmadi", 404)
        if order["status"] in ("cancelled", "delivered"):
            raise ApiError("Yakunlangan yoki bekor qilingan buyurtma holatini o'zgartirib bo'lmaydi", 409)
        old_index, new_index = STATUS_FLOW.index(order["status"]), STATUS_FLOW.index(new_status)
        if new_index < old_index:
            raise ApiError("Buyurtma holatini orqaga qaytarib bo'lmaydi", 409)
        if new_index == old_index:
            if not (note or location):
                raise ApiError("Joriy bosqich uchun izoh yoki joylashuv kiriting", 422)
            db.execute(
                "INSERT INTO order_events (order_id, status, note, location, actor, created_at) VALUES (?,?,?,?,?,?)",
                (order_id, new_status, note, location, actor, now_str()),
            )
            db.execute("UPDATE orders SET updated_at = ? WHERE id = ?", (now_str(), order_id))
            return

        now = utcnow()
        for key in STATUS_FLOW[old_index + 1 : new_index + 1]:
            is_target = key == new_status
            db.execute(
                "INSERT INTO order_events (order_id, status, note, location, actor, created_at) VALUES (?,?,?,?,?,?)",
                (
                    order_id, key,
                    (note or EVENT_NOTES[key]) if is_target else "Bosqich avtomatik yakunlandi",
                    location if is_target else "", actor, dt_to_str(now),
                ),
            )
        updates = {"status": new_status, "updated_at": dt_to_str(now)}
        if new_status == "in_transit" or (new_index > STATUS_FLOW.index("in_transit") and not order["departed_at"]):
            updates["departed_at"] = dt_to_str(now)
            span = (parse_dt(order["eta_to"] + " 00:00:00") - parse_dt(order["eta_from"] + " 00:00:00")).days
            arrival = now + timedelta(hours=order["transit_hours"]) + timedelta(days=order["clearance_days"])
            updates["eta_from"] = arrival.date().isoformat()
            updates["eta_to"] = (arrival + timedelta(days=span)).date().isoformat()
        if new_status == "delivered":
            updates["delivered_at"] = dt_to_str(now)
        sets = ", ".join(f"{k} = ?" for k in updates)
        db.execute(f"UPDATE orders SET {sets} WHERE id = ?", (*updates.values(), order_id))


def cancel_order(db, order_id: int, *, actor: str, by_admin: bool) -> None:
    with transaction(db):
        order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise ApiError("Buyurtma topilmadi", 404)
        if order["status"] == "cancelled":
            raise ApiError("Buyurtma allaqachon bekor qilingan", 409)
        if order["status"] == "delivered":
            raise ApiError("Yetkazilgan buyurtmani bekor qilib bo'lmaydi", 409)
        if not by_admin and order["status"] != "new":
            raise ApiError("Qadoqlash boshlangan buyurtmani faqat administrator bekor qila oladi", 409)
        now = now_str()
        for item in db.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,)).fetchall():
            db.execute("UPDATE varieties SET stock_kg = stock_kg + ? WHERE id = ?", (item["kg"], item["variety_id"]))
            db.execute(
                """INSERT INTO inventory_movements (variety_id, kind, kg, unit_cost, note, ref_order_id, created_by, created_at)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (item["variety_id"], "return", item["kg"], item["unit_cost"], f"Bekor qilindi: {order['code']}", order_id, actor, now),
            )
        db.execute("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?", (now, order_id))
        db.execute(
            "INSERT INTO order_events (order_id, status, note, location, actor, created_at) VALUES (?,?,?,?,?,?)",
            (order_id, "cancelled", "Buyurtma bekor qilindi, mahsulot omborga qaytarildi.", "", actor, now),
        )


def set_payment_status(db, order_id: int, payment_status: str) -> None:
    if payment_status not in PAYMENT_STATUSES:
        raise ApiError("To'lov holati noto'g'ri", 422)
    with transaction(db):
        updated = db.execute(
            "UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?", (payment_status, now_str(), order_id)
        ).rowcount
        if updated != 1:
            raise ApiError("Buyurtma topilmadi", 404)


def public_tracking(db, code: str) -> dict | None:
    """Kod bo'yicha ochiq kuzatuv: narx va shaxsiy ma'lumotlarsiz."""
    row = db.execute("SELECT id FROM orders WHERE code = ?", (code.strip().upper(),)).fetchone()
    if row is None:
        return None
    order = get_order(db, row["id"])
    return {
        "code": order["code"],
        "country_name": order["country_name"],
        "city": order["city"],
        "mode": order["mode"],
        "total_kg": order["total_kg"],
        "total_boxes": order["total_boxes"],
        "created_at": order["created_at"],
        "status": order["status"],
        "status_label": order["status_label"],
        "tracking": order["tracking"],
    }

