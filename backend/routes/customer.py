"""Mijoz paneli: buyurtma berish, o'z buyurtmalarini ko'rish va kuzatish, hujjatlar."""
from __future__ import annotations

from flask import Blueprint, g, jsonify

from ..database import get_db
from ..security import auth_required
from ..services import analytics, documents, orders
from ..utils import ApiError, get_json

bp = Blueprint("customer", __name__, url_prefix="/api")


def _owned_order_id(order_id: int) -> int:
    """Mijoz faqat o'z buyurtmasiga, admin esa hammasiga kira oladi."""
    row = get_db().execute("SELECT user_id FROM orders WHERE id = ?", (order_id,)).fetchone()
    if row is None or (g.user["role"] != "admin" and row["user_id"] != g.user["id"]):
        raise ApiError("Buyurtma topilmadi.", 404)  # boshqaning buyurtmasi borligini ham bildirmaymiz
    return order_id


@bp.get("/orders")
@auth_required("customer")
def my_orders():
    return jsonify({"items": orders.list_orders(get_db(), user_id=g.user["id"])})


@bp.post("/orders")
@auth_required("customer")
def create_order():
    db = get_db()
    order_id = orders.create_order(db, g.user, get_json())
    return jsonify(orders.get_order_detail(db, order_id)), 201


@bp.get("/orders/<int:order_id>")
@auth_required("customer", "admin")
def order_detail(order_id: int):
    _owned_order_id(order_id)
    return jsonify(orders.get_order_detail(get_db(), order_id))


@bp.post("/orders/<int:order_id>/cancel")
@auth_required("customer")
def cancel(order_id: int):
    db = get_db()
    _owned_order_id(order_id)
    orders.cancel_order(db, order_id, actor=g.user["name"], is_admin=False)
    return jsonify(orders.get_order_detail(db, order_id))


@bp.get("/orders/<int:order_id>/documents/<doc_type>")
@auth_required("customer", "admin")
def order_document(order_id: int, doc_type: str):
    _owned_order_id(order_id)
    return jsonify(documents.build_document(get_db(), order_id, doc_type))


@bp.get("/me/summary")
@auth_required("customer")
def my_summary():
    return jsonify(analytics.customer_summary(get_db(), g.user["id"]))
