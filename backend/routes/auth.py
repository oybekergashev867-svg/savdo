"""Kirish va ro'yxatdan o'tish. Admin va mijoz kirishi ALOHIDA endpointlarda."""
import re

from flask import Blueprint, g, jsonify

from ..database import get_db
from ..security import (
    check_rate_limit,
    clear_failures,
    client_key,
    hash_password,
    login_required,
    make_token,
    public_user,
    register_failure,
    verify_password,
)
from ..utils import EMAIL_RE, ApiError, get_json, now_str, req_str

bp = Blueprint("auth", __name__)

GENERIC_FAIL = "Email yoki parol noto'g'ri"


def _login(role: str, scope: str):
    data = get_json()
    email = req_str(data, "email", "Email", max_len=120).lower()
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise ApiError("Parolni kiriting", 422)

    key = client_key(email, scope)
    check_rate_limit(key)
    row = get_db().execute("SELECT * FROM users WHERE email = ? AND role = ?", (email, role)).fetchone()
    if row is None or not row["is_active"] or not verify_password(row["password_hash"], password):
        register_failure(key)
        raise ApiError(GENERIC_FAIL, 401)
    clear_failures(key)
    user = dict(row)
    return jsonify({"token": make_token(user["id"], user["role"]), "user": public_user(user)})


@bp.post("/login")
def customer_login():
    return _login("customer", "customer")


@bp.post("/admin/login")
def admin_login():
    return _login("admin", "admin")


@bp.post("/register")
def register():
    data = get_json()
    name = req_str(data, "name", "Ism-familiya", max_len=100, min_len=2)
    company = req_str(data, "company", "Kompaniya", max_len=120, required=False)
    email = req_str(data, "email", "Email", max_len=120).lower()
    phone = req_str(data, "phone", "Telefon", max_len=40, min_len=5)
    country = req_str(data, "country", "Mamlakat", max_len=60)
    password = data.get("password")

    if not EMAIL_RE.match(email):
        raise ApiError("Email manzili noto'g'ri", 422)
    if not isinstance(password, str) or len(password) < 8 or not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        raise ApiError("Parol kamida 8 belgi bo'lib, harf va raqamni o'z ichiga olishi kerak", 422)

    db = get_db()
    if db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        raise ApiError("Bu email bilan hisob allaqachon mavjud. Kirish sahifasidan foydalaning.", 409)
    cur = db.execute(
        """INSERT INTO users (role, name, company, email, phone, country, password_hash, created_at)
           VALUES ('customer', ?, ?, ?, ?, ?, ?, ?)""",
        (name, company, email, phone, country, hash_password(password), now_str()),
    )
    row = db.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    user = dict(row)
    return jsonify({"token": make_token(user["id"], "customer"), "user": public_user(user)}), 201


@bp.get("/me")
@login_required()
def me():
    return jsonify({"user": public_user(g.user)})
