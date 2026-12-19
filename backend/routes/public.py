"""Ochiq API: katalog, kalkulyator (quote), umumiy ma'lumotlar, kuzatuv."""
from flask import Blueprint, current_app, jsonify, request

from ..constants import DISCOUNT_TIERS, MODES, PACKS, PAYMENT_METHODS, STATUS_FLOW, STATUS_LABELS
from ..database import get_db
from ..services import inventory, orders, pricing
from ..utils import ApiError, get_json

bp = Blueprint("public", __name__)


@bp.get("/health")
def health():
    get_db().execute("SELECT 1").fetchone()
    return jsonify({"status": "ok"})


@bp.get("/meta")
def meta():
    db = get_db()
    countries = [
        {
            "code": c["code"], "name": c["name"], "hub": c["hub"], "road_km": c["road_km"], "air_km": c["air_km"],
            "truck_ok": bool(c["truck_ok"]), "air_ok": bool(c["air_ok"]),
            # tipik buyurtma (100 quti) uchun taxminiy muddat, kun
            "truck_days": pricing.estimate_eta(c, "truck", 100)["days_min"] if c["truck_ok"] else None,
            "air_days": pricing.estimate_eta(c, "air", 100)["days_min"] if c["air_ok"] else None,
        }
        for c in db.execute("SELECT * FROM countries ORDER BY name")
    ]
    config = current_app.config
    demo_track = db.execute("SELECT code FROM orders WHERE status = 'in_transit' ORDER BY id DESC LIMIT 1").fetchone()
    return jsonify(
        {
            "app_name": config["APP_NAME"],
            "demo": bool(config["DEMO_MODE"]),
            "demo_admin": {"email": config["ADMIN_EMAIL"], "password": config["ADMIN_PASSWORD"]} if config["DEMO_MODE"] else None,
            "demo_customer": {"email": "mijoz@demo.example", "password": "Demo12345"}
            if config["DEMO_MODE"] and config["SEED_DEMO_DATA"] else None,
            "demo_track_code": demo_track["code"] if (config["DEMO_MODE"] and demo_track) else None,
            "packs": list(PACKS.values()),
            "modes": list(MODES.values()),
            "countries": countries,
            "statuses": [{"key": k, "label": STATUS_LABELS[k]} for k in STATUS_FLOW],
            "payment_methods": [{"key": k, "label": v} for k, v in PAYMENT_METHODS.items()],
            "discount_tiers": [{"min_kg": m, "percent": p} for m, p in sorted(DISCOUNT_TIERS)],
            "company": {"name": config["COMPANY"]["name"], "email": config["COMPANY"]["email"], "phone": config["COMPANY"]["phone"]},
        }
    )


@bp.get("/stats")
def stats():
    """Bosh sahifa uchun ochiq statistika (bazadan hisoblanadi)."""
    db = get_db()
    varieties = db.execute("SELECT COUNT(*) AS c, COALESCE(SUM(stock_kg),0) AS kg FROM varieties WHERE is_active = 1").fetchone()
    delivered = db.execute("SELECT COUNT(*) AS c, COALESCE(SUM(total_kg),0) AS kg FROM orders WHERE status = 'delivered'").fetchone()
    countries = db.execute("SELECT COUNT(DISTINCT country_code) AS c FROM orders WHERE status != 'cancelled'").fetchone()["c"]
    return jsonify(
        {
            "varieties": varieties["c"],
            "stock_kg": round(varieties["kg"]),
            "delivered_orders": delivered["c"],
            "delivered_kg": round(delivered["kg"]),
            "countries_served": countries,
            "destinations": db.execute("SELECT COUNT(*) AS c FROM countries").fetchone()["c"],
        }
    )


@bp.get("/varieties")
def varieties():
    db = get_db()
    q = (request.args.get("q") or "").strip()
    region = (request.args.get("region") or "").strip()
    sort = request.args.get("sort", "name")
    in_stock = request.args.get("in_stock") == "1"

    sql = "SELECT * FROM varieties WHERE is_active = 1"
    params: list = []
    if q:
        sql += " AND (name LIKE ? OR name_en LIKE ? OR region LIKE ?)"
        params += [f"%{q}%"] * 3
    if region and region != "all":
        sql += " AND region = ?"
        params.append(region)
    if in_stock:
        sql += " AND stock_kg > 0"
    order_by = {
        "name": "name COLLATE NOCASE ASC",
        "price_asc": "price_usd ASC",
        "price_desc": "price_usd DESC",
        "stock": "stock_kg DESC",
        "sweet": "brix DESC",
    }.get(sort, "name COLLATE NOCASE ASC")
    sql += f" ORDER BY {order_by}"

    items = [inventory.variety_public(r) for r in db.execute(sql, params)]
    regions = [r["region"] for r in db.execute("SELECT DISTINCT region FROM varieties WHERE is_active = 1 ORDER BY region")]
    return jsonify({"items": items, "regions": regions, "count": len(items)})


@bp.get("/varieties/<int:variety_id>")
def variety_detail(variety_id: int):
    row = get_db().execute("SELECT * FROM varieties WHERE id = ? AND is_active = 1", (variety_id,)).fetchone()
    if row is None:
        raise ApiError("Uzum navi topilmadi", 404)
    return jsonify(inventory.variety_public(row))


@bp.post("/quote")
def quote():
    data = get_json()
    result = pricing.quote(get_db(), data.get("items"), data.get("country_code"), data.get("mode"), check_stock=True)
    return jsonify(result)


@bp.get("/track/<code>")
def track(code: str):
    result = orders.public_tracking(get_db(), code)
    if result is None:
        raise ApiError("Bunday kodli buyurtma topilmadi. Kodni tekshirib qayta urinib ko'ring (masalan UZG-7K3M9Q).", 404)
    return jsonify(result)
