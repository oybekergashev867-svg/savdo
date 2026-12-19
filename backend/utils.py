"""Umumiy yordamchilar: vaqt, validatsiya va xatolar."""
from __future__ import annotations

import re
from datetime import datetime, timezone

from flask import request

DT_FMT = "%Y-%m-%d %H:%M:%S"
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


class ApiError(Exception):
    """API xatosi — JSON ko'rinishida qaytariladi."""

    def __init__(self, message: str, status: int = 400, details=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.details = details


# ---------------------------------------------------------------- vaqt
def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


def dt_to_str(dt: datetime) -> str:
    return dt.strftime(DT_FMT)


def now_str() -> str:
    return dt_to_str(utcnow())


def parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.strptime(value[:19], DT_FMT)


def iso(value: str | None) -> str | None:
    """'2026-11-24 10:00:00' -> '2026-11-24T10:00:00Z'"""
    if not value:
        return None
    return value[:19].replace(" ", "T") + "Z"


# ---------------------------------------------------------- validatsiya
def get_json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("So'rov tanasi JSON obyekt bo'lishi kerak", 400)
    return data


def req_str(data: dict, key: str, label: str, *, max_len: int = 200, required: bool = True, min_len: int = 1) -> str:
    value = data.get(key)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ApiError(f"«{label}» maydoni to'ldirilishi shart", 422)
        return ""
    if not isinstance(value, str):
        raise ApiError(f"«{label}» matn bo'lishi kerak", 422)
    value = value.strip()
    if len(value) < min_len:
        raise ApiError(f"«{label}» juda qisqa (kamida {min_len} belgi)", 422)
    if len(value) > max_len:
        raise ApiError(f"«{label}» juda uzun (ko'pi bilan {max_len} belgi)", 422)
    return value


def req_int(value, label: str, *, minimum: int | None = None, maximum: int | None = None) -> int:
    if isinstance(value, bool) or value is None or value == "":
        raise ApiError(f"«{label}» butun son bo'lishi kerak", 422)
    try:
        number = int(value)
        if isinstance(value, float) and value != number:
            raise ValueError
    except (TypeError, ValueError):
        raise ApiError(f"«{label}» butun son bo'lishi kerak", 422)
    if minimum is not None and number < minimum:
        raise ApiError(f"«{label}» kamida {minimum} bo'lishi kerak", 422)
    if maximum is not None and number > maximum:
        raise ApiError(f"«{label}» ko'pi bilan {maximum} bo'lishi kerak", 422)
    return number


def req_float(value, label: str, *, minimum: float | None = None, maximum: float | None = None) -> float:
    if isinstance(value, bool) or value is None or value == "":
        raise ApiError(f"«{label}» son bo'lishi kerak", 422)
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ApiError(f"«{label}» son bo'lishi kerak", 422)
    if number != number or number in (float("inf"), float("-inf")):
        raise ApiError(f"«{label}» noto'g'ri son", 422)
    if minimum is not None and number < minimum:
        raise ApiError(f"«{label}» kamida {minimum} bo'lishi kerak", 422)
    if maximum is not None and number > maximum:
        raise ApiError(f"«{label}» ko'pi bilan {maximum} bo'lishi kerak", 422)
    return number


def money(value: float) -> float:
    return round(float(value) + 1e-9, 2)


def row_to_dict(row) -> dict | None:
    return dict(row) if row is not None else None
