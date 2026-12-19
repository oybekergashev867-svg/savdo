"""Admin API: KPI, analitika, buyurtmalar boshqaruvi, ombor (kirdi-chiqdi), mijozlar, CSV eksport."""
import csv
import io

from flask import Blueprint, Response, g, jsonify, request

from ..constants import MOVEMENT_KINDS
from ..database import get_db
from ..security import login_required
from ..services import analytics, inventory, orders
from ..utils import ApiError, get_json, req_int, req_str, utcnow

bp = Blueprint("admin", __name__)


_admin_only = login_required("admin")(lambda: None)


@bp.before_request
def _guard():
    """Bu blueprintdagi barcha yo'llar faqat administrator uchun (CORS preflight bundan mustasno)."""
    if request.method == "OPTIONS":
        return None
    return _admin_only()


def _limit(default: int, maximum: int = 1000) -> int:
    raw = request.args.get("limit")
    return req_int(raw, "Limit", minimum=1, maximum=maximum) if raw else default


@bp.get("/kpis")
def kpis():
    return jsonify(analytics.kpis(get_db()))


@bp.get("/analytics")
def analytics_overview():
    year = request.args.get("year")
    year = req_int(year, "Yil", minimum=2000, maximum=2100) if year else utcnow().year
    return jsonify(analytics.overview(get_db(), year))


# --------------------------------------------------------------- buyurtmalar
@bp.get("/orders")
def list_orders():
    items = orders.list_orders(
        get_db(),
        status=request.args.get("status"),
        search=request.args.get("q"),
        limit=_limit(300),
    )
    return jsonify({"items": items, "count": len(items)})


@bp.get("/orders/<int:order_id>")
def order_detail(order_id: int):
    order = orders.get_order(get_db(), order_id, with_cost=True)
    if order is None:
        raise ApiError("Buyurtma topilmadi", 404)
    return jsonify({"order": order})


@bp.patch("/orders/<int:order_id>/status")
def update_status(order_id: int):
    data = get_json()
    status = req_str(data, "status", "Status", max_len=20)
    note = req_str(data, "note", "Izoh", max_len=300, required=False)
    location = req_str(data, "location", "Joylashuv", max_len=120, required=False)
    db = get_db()
    if status == "cancelled":
        orders.cancel_order(db, order_id, actor=g.user["email"], by_admin=True)
    else:
        orders.change_status(db, order_id, status, note=note, location=location, actor=g.user["email"])
    return jsonify({"order": orders.get_order(db, order_id, with_cost=True)})


@bp.patch("/orders/<int:order_id>/payment")
def update_payment(order_id: int):
    data = get_json()
    orders.set_payment_status(get_db(), order_id, req_str(data, "payment_status", "To'lov holati", max_len=20))
    return jsonify({"order": orders.get_order(get_db(), order_id, with_cost=True)})


# ---------------------------------------------------------------------- ombor
@bp.get("/varieties")
def list_varieties():
    rows = get_db().execute("SELECT * FROM varieties ORDER BY is_active DESC, name COLLATE NOCASE").fetchall()
    return jsonify({"items": [inventory.variety_admin(r) for r in rows]})


@bp.post("/varieties")
def create_variety():
    db = get_db()
    variety_id = inventory.create_variety(db, get_json(), g.user["email"])
    row = db.execute("SELECT * FROM varieties WHERE id = ?", (variety_id,)).fetchone()
    return jsonify({"item": inventory.variety_admin(row)}), 201


@bp.patch("/varieties/<int:variety_id>")
def update_variety(variety_id: int):
    db = get_db()
    inventory.update_variety(db, variety_id, get_json())
    row = db.execute("SELECT * FROM varieties WHERE id = ?", (variety_id,)).fetchone()
    return jsonify({"item": inventory.variety_admin(row)})


@bp.post("/inventory")
def add_inventory():
    return jsonify(inventory.add_movement(get_db(), get_json(), g.user["email"])), 201


@bp.get("/inventory/movements")
def movements():
    variety_id = request.args.get("variety_id")
    items = inventory.list_movements(
        get_db(),
        limit=_limit(60, 500),
        variety_id=int(variety_id) if variety_id and variety_id.isdigit() else None,
    )
    return jsonify({"items": items, "kinds": MOVEMENT_KINDS})


# -------------------------------------------------------------------- mijozlar
@bp.get("/customers")
def customers():
    rows = get_db().execute(
        """SELECT u.id, u.name, u.company, u.email, u.phone, u.country, u.created_at,
                  COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS spent, COALESCE(SUM(o.total_kg), 0) AS kg,
                  MAX(o.created_at) AS last_order
           FROM users u LEFT JOIN orders o ON o.user_id = u.id AND o.status != 'cancelled'
           WHERE u.role = 'customer' GROUP BY u.id ORDER BY spent DESC"""
    ).fetchall()
    return jsonify({"items": [dict(r) for r in rows]})


# ------------------------------------------------------------------------ CSV
@bp.get("/export/orders.csv")
def export_orders():
    rows = orders.list_orders(get_db(), limit=1000)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Kod", "Sana", "Mijoz", "Kompaniya", "Mamlakat", "Shahar", "Transport", "Status", "To'lov",
                     "Qutilar", "Sof kg", "Tovar $", "Yuk haqi $", "Jami $", "Foyda (tovar) $"])
    for o in rows:
        writer.writerow([o["code"], o["created_at"][:10], o["customer_name"], o["company"], o["country_name"], o["city"],
                         o["mode"], o["status_label"], o["payment_status_label"], o["total_boxes"], o["total_kg"],
                         o["goods_total"], o["freight_cost"], o["total"], o.get("margin", "")])
    return Response(
        "﻿" + buffer.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=orders.csv"},
    )
