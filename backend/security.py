"""Parol, token va kirish nazorati (admin / mijoz rollari ajratilgan)."""
from __future__ import annotations

import time
from functools import wraps

from flask import current_app, g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from .database import get_db
from .utils import ApiError

_ATTEMPTS: dict[str, list[float]] = {}
MAX_ATTEMPTS = 8
WINDOW_SECONDS = 300


def hash_password(password: str) -> str:
    return generate_password_hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    return check_password_hash(password_hash, password)


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="uzgrape-auth")


def make_token(user_id: int, role: str) -> str:
    return _serializer().dumps({"uid": user_id, "role": role})


def check_rate_limit(key: str) -> None:
    now = time.time()
    attempts = [t for t in _ATTEMPTS.get(key, []) if now - t < WINDOW_SECONDS]
    _ATTEMPTS[key] = attempts
    if len(attempts) >= MAX_ATTEMPTS:
        raise ApiError("Urinishlar soni oshib ketdi. 5 daqiqadan so'ng qayta urinib ko'ring.", 429)


def register_failure(key: str) -> None:
    _ATTEMPTS.setdefault(key, []).append(time.time())


def clear_failures(key: str) -> None:
    _ATTEMPTS.pop(key, None)


def client_key(email: str, scope: str) -> str:
    return f"{scope}:{request.remote_addr}:{email.lower()}"


def _load_user_from_request():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise ApiError("Tizimga kirish talab qilinadi", 401)
    token = header[7:].strip()
    try:
        payload = _serializer().loads(token, max_age=current_app.config["TOKEN_TTL_SECONDS"])
    except SignatureExpired:
        raise ApiError("Sessiya muddati tugadi. Qayta kiring.", 401)
    except BadSignature:
        raise ApiError("Yaroqsiz token. Qayta kiring.", 401)
    row = get_db().execute(
        "SELECT id, role, name, company, email, phone, country, is_active, created_at FROM users WHERE id = ?",
        (payload.get("uid"),),
    ).fetchone()
    if row is None or not row["is_active"] or row["role"] != payload.get("role"):
        raise ApiError("Foydalanuvchi topilmadi yoki bloklangan", 401)
    return dict(row)


def login_required(role: str | None = None):
    """Dekorator: tizimga kirgan foydalanuvchi (ixtiyoriy ravishda aniq rol) talab qilinadi."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _load_user_from_request()
            if role and user["role"] != role:
                raise ApiError("Bu bo'limga kirish huquqingiz yo'q", 403)
            g.user = user
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "role": user["role"],
        "name": user["name"],
        "company": user["company"],
        "email": user["email"],
        "phone": user["phone"],
        "country": user["country"],
        "created_at": user["created_at"],
    }
