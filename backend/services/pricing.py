"""Narx va yetkazish muddati hisob-kitobi (kalkulyator va buyurtma uchun yagona manba)."""
from __future__ import annotations

import json
import math
from datetime import datetime, timedelta

from ..constants import (
    DISCOUNT_TIERS,
    DOCS_FEE_USD,
    INSURANCE_RATE,
    MAX_BOXES_PER_LINE,
    MAX_LINES,
    MODES,
    PACKS,
    TRUCK_KM_PER_DAY,
    TRUCK_PAYLOAD_KG,
)
from ..utils import ApiError, money, req_int, utcnow


def discount_percent(net_kg: float) -> float:
    for min_kg, percent in DISCOUNT_TIERS:
        if net_kg >= min_kg:
            return percent
    return 0.0


def freight_cost(country, mode: str, gross_kg: float) -> tuple[float, float, float]:
    """(jami yuk haqi, 1 kg uchun tarif, minimal tarif)"""
    if mode == "truck":
        per_kg = 0.03 + 0.00007 * country["road_km"]
        minimum = 180.0
    else:
        per_kg = 0.55 + 0.00028 * country["air_km"]
        minimum = 120.0
    return money(max(per_kg * gross_kg, minimum)), round(per_kg, 3), minimum


def estimate_eta(country, mode: str, boxes: int, start: datetime | None = None) -> dict:
    start = start or utcnow()
    prep = 1 if boxes <= 200 else (2 if boxes <= 1500 else 3)
    export_customs = 1
    if mode == "truck":
        transit = math.ceil(country["road_km"] / TRUCK_KM_PER_DAY) + int(country["border_days"])
    else:
        transit = 1
    clearance = 1
    base = prep + export_customs + transit + clearance
    buffer_days = max(1, math.ceil(base * 0.2))
    return {
        "prep_days": prep,
        "export_customs_days": export_customs,
        "transit_days": transit,
        "clearance_days": clearance,
        "days_min": base,
        "days_max": base + buffer_days,
        "date_from": (start + timedelta(days=base)).date().isoformat(),
        "date_to": (start + timedelta(days=base + buffer_days)).date().isoformat(),
    }


def _normalize_items(raw_items) -> list[dict]:
    if not isinstance(raw_items, list) or not raw_items:
        raise ApiError("Kamida bitta uzum navini tanlang", 422)
    merged: dict[tuple[int, str], int] = {}
    for item in raw_items:
        if not isinstance(item, dict):
            raise ApiError("Buyurtma qatori noto'g'ri formatda", 422)
        variety_id = req_int(item.get("variety_id"), "Uzum navi", minimum=1)
        pack = item.get("pack_type")
        if pack not in PACKS:
            raise ApiError("Qadoq turi noto'g'ri (box5 yoki box10)", 422)
        boxes = req_int(item.get("boxes"), "Qutilar soni", minimum=1, maximum=MAX_BOXES_PER_LINE)
        key = (variety_id, pack)
        merged[key] = merged.get(key, 0) + boxes
    if len(merged) > MAX_LINES:
        raise ApiError(f"Bitta buyurtmada ko'pi bilan {MAX_LINES} ta qator bo'lishi mumkin", 422)
    return [{"variety_id": k[0], "pack_type": k[1], "boxes": v} for k, v in merged.items()]


def quote(db, raw_items, country_code: str, mode: str, *, check_stock: bool = True, start: datetime | None = None) -> dict:
    """To'liq narx taklifi: qatorlar, chegirma, yuk haqi, sug'urta, hujjat to'lovi va yetkazish muddati."""
    items = _normalize_items(raw_items)

    country = db.execute("SELECT * FROM countries WHERE code = ?", (str(country_code or "").upper(),)).fetchone()
    if country is None:
        raise ApiError("Yetkazib berish yo'nalishi topilmadi", 422)
    if mode not in MODES:
        raise ApiError("Tashish turi noto'g'ri (truck yoki air)", 422)
    if mode == "truck" and not country["truck_ok"]:
        raise ApiError(f"{country['name']}ga avtomobil orqali yetkazish mavjud emas — aviayukni tanlang", 422)
    if mode == "air" and not country["air_ok"]:
        raise ApiError(f"{country['name']}ga aviayuk mavjud emas", 422)

    lines, shortages = [], []
    stock_used: dict[int, float] = {}
    net_kg = gross_kg = subtotal = packaging = cogs = volume = pallets_f = 0.0
    boxes_total = 0

    for it in items:
        variety = db.execute("SELECT * FROM varieties WHERE id = ? AND is_active = 1", (it["variety_id"],)).fetchone()
        if variety is None:
            raise ApiError("Tanlangan uzum navi topilmadi yoki sotuvda emas", 422)
        pack = PACKS[it["pack_type"]]
        kg = it["boxes"] * pack["kg"]
        line_total = money(kg * variety["price_usd"])
        stock_used[variety["id"]] = stock_used.get(variety["id"], 0.0) + kg
        lines.append(
            {
                "variety_id": variety["id"],
                "variety_name": variety["name"],
                "variety_name_en": variety["name_en"] or variety["name"],
                "color_hex": variety["color_hex"],
                "shape": variety["shape"],
                "pack_type": pack["id"],
                "pack_label": pack["label"],
                "box_kg": pack["kg"],
                "tare_kg": pack["tare_kg"],
                "boxes": it["boxes"],
                "kg": kg,
                "unit_price": variety["price_usd"],
                "unit_cost": variety["cost_usd"],
                "line_total": line_total,
            }
        )
        net_kg += kg
        gross_kg += kg + it["boxes"] * pack["tare_kg"]
        subtotal += line_total
        packaging += it["boxes"] * pack["cost_usd"]
        cogs += kg * variety["cost_usd"]
        volume += it["boxes"] * pack["volume_m3"]
        pallets_f += it["boxes"] / pack["per_pallet"]
        boxes_total += it["boxes"]

    if check_stock:
        for variety_id, needed in stock_used.items():
            row = db.execute("SELECT name, stock_kg FROM varieties WHERE id = ?", (variety_id,)).fetchone()
            if row["stock_kg"] + 1e-9 < needed:
                shortages.append(
                    {"variety_id": variety_id, "name": row["name"], "available_kg": round(row["stock_kg"], 1), "needed_kg": needed}
                )

    subtotal = money(subtotal)
    pct = discount_percent(net_kg)
    discount = money(subtotal * pct / 100)
    goods_total = money(subtotal - discount)
    packaging = money(packaging)
    freight, per_kg, minimum = freight_cost(country, mode, gross_kg)
    insurance = money((goods_total + packaging) * INSURANCE_RATE)
    docs_fee = DOCS_FEE_USD
    total = money(goods_total + packaging + freight + insurance + docs_fee)

    eta = estimate_eta(country, mode, boxes_total, start)
    next_tier = next(((m, p) for m, p in sorted(DISCOUNT_TIERS) if net_kg < m), None)

    warnings = []
    if mode == "truck" and eta["transit_days"] > 10:
        warnings.append(
            f"Yo'l uzoq (taxminan {eta['transit_days']} kun). Nozik navlar uchun aviayuk tavsiya etiladi."
        )
    if mode == "truck" and gross_kg < TRUCK_PAYLOAD_KG * 0.5:
        warnings.append("Hajm fura sig'imining yarmidan kam — yig'ma yuk (LTL) sifatida jo'natiladi.")
    for s in shortages:
        warnings.append(f"«{s['name']}» omborda yetarli emas: mavjud {s['available_kg']:g} kg, kerak {s['needed_kg']:g} kg.")

    route = json.loads(country["route_json"] or "[]")
    return {
        "lines": lines,
        "country": {"code": country["code"], "name": country["name"], "hub": country["hub"]},
        "mode": mode,
        "mode_label": MODES[mode]["label"],
        "totals": {
            "boxes": boxes_total,
            "net_kg": net_kg,
            "gross_kg": round(gross_kg, 2),
            "pallets": max(1, math.ceil(pallets_f - 1e-9)),
            "volume_m3": round(volume, 3),
            "trucks": max(1, math.ceil(gross_kg / TRUCK_PAYLOAD_KG)) if mode == "truck" else 0,
        },
        "price": {
            "subtotal": subtotal,
            "discount_pct": pct,
            "discount": discount,
            "goods_total": goods_total,
            "packaging": packaging,
            "freight": freight,
            "freight_per_kg": per_kg,
            "insurance": insurance,
            "docs_fee": docs_fee,
            "total": total,
            "cogs": money(cogs),
            "per_kg_delivered": money(total / net_kg) if net_kg else 0,
        },
        "next_discount": {"min_kg": next_tier[0], "percent": next_tier[1], "missing_kg": next_tier[0] - net_kg} if next_tier else None,
        "eta": eta,
        "distance_km": country["road_km"] if mode == "truck" else country["air_km"],
        "route": route,
        "shortages": shortages,
        "stock_ok": not shortages,
        "warnings": warnings,
    }
