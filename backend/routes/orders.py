"""Mijoz buyurtmalari, hujjatlar va mijoz statistikasi."""
from flask import Blueprint, g, jsonify, request

from ..database import get_db
from ..security import login_required
from ..services import analytics, documents, orders
from ..utils import ApiError, get_json

bp = Blueprint("orders", __name__)

DOC_BUILDERS = {
    "invoice": documents.commercial_invoice,
    "packing-list": documents.packing_list,
}


def _owned_order(order_id: int) -> dict:
    """Buyurtma mijozga yoki administratorga tegishli ekanini tekshiradi."""
    db = get_db()
    row = db.execute("SELECT user_id FROM orders WHERE id = ?", (order_id,)).fetchone()
    if row is None or (g.user["role"] != "admin" and row["user_id"] != g.user["id"]):
        raise ApiError("Buyurtma topilmadi", 404)
    return orders.get_order(db, order_id)


@bp.get("/orders")
@login_required("customer")
def my_orders():
    status = request.args.get("status")
    return jsonify({"items": orders.list_orders(get_db(), user_id=g.user["id"], status=status)})


@bp.post("/orders")
@login_required("customer")
def create_order():
    db = get_db()
    order_id = orders.create_order(db, g.user, get_json())
    return jsonify({"order": orders.get_order(db, order_id)}), 201


@bp.get("/orders/<int:order_id>")
@login_required()
def order_detail(order_id: int):
    return jsonify({"order": _owned_order(order_id)})


@bp.post("/orders/<int:order_id>/cancel")
@login_required("customer")
def cancel(order_id: int):
    _owned_order(order_id)
    orders.cancel_order(get_db(), order_id, actor=g.user["email"], by_admin=False)
    return jsonify({"order": orders.get_order(get_db(), order_id)})


@bp.get("/orders/<int:order_id>/documents/<doc_type>")
@login_required()
def order_document(order_id: int, doc_type: str):
    builder = DOC_BUILDERS.get(doc_type)
    if builder is None:
        raise ApiError("Hujjat turi: invoice yoki packing-list", 404)
    order = _owned_order(order_id)
    if order["status"] == "cancelled":
        raise ApiError("Bekor qilingan buyurtma uchun hujjat shakllantirilmaydi", 409)
    return jsonify(builder(get_db(), order_id))


@bp.get("/me/summary")
@login_required("customer")
def my_summary():
    return jsonify(analytics.customer_summary(get_db(), g.user["id"]))
