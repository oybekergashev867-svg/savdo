"""Eksport hujjatlari: Commercial Invoice va Packing List ma'lumotlari."""
from __future__ import annotations

from flask import current_app

from ..constants import PACKS
from . import orders as order_service

HS_CODE = "0806.10"
MODE_EN = {"truck": "Refrigerated truck (road)", "air": "Air freight"}
MODE_SHORT_EN = {"truck": "road", "air": "air"}
PAYMENT_EN = {"bank_transfer": "Bank transfer (SWIFT)", "letter_of_credit": "Letter of credit (L/C)", "prepayment": "100% prepayment"}
COUNTRY_EN = {"RU": "Russia", "KZ": "Kazakhstan", "KG": "Kyrgyzstan", "BY": "Belarus", "TR": "Türkiye", "CN": "China",
              "DE": "Germany", "AE": "United Arab Emirates", "IN": "India"}
GOODS_EN = "Fresh table grapes"
PACK_EN = {
    "box5": {"label": "Euro crate 5 kg", "short": "5 kg euro crates", "material": "Plastic euro crate"},
    "box10": {"label": "Carton 10 kg", "short": "10 kg cartons", "material": "Corrugated cardboard carton"},
}

_ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
         "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
_SCALES = [(10**9, "billion"), (10**6, "million"), (10**3, "thousand")]


def _below_thousand(n: int) -> str:
    parts = []
    if n >= 100:
        parts.append(f"{_ONES[n // 100]} hundred")
        n %= 100
    if n >= 20:
        word = _TENS[n // 10]
        if n % 10:
            word += f"-{_ONES[n % 10]}"
        parts.append(word)
    elif n > 0:
        parts.append(_ONES[n])
    return " ".join(parts)


def number_to_words(n: int) -> str:
    if n == 0:
        return "zero"
    parts = []
    for scale, name in _SCALES:
        if n >= scale:
            parts.append(f"{_below_thousand(n // scale)} {name}")
            n %= scale
    if n:
        parts.append(_below_thousand(n))
    return " ".join(parts)


def usd_in_words(amount: float) -> str:
    cents_total = int(round(amount * 100))
    dollars, cents = divmod(cents_total, 100)
    text = f"{number_to_words(dollars)} US dollars"
    if cents:
        text += f" and {cents:02d}/100"
    return (text[0].upper() + text[1:] + " only").strip()


def _base(db, order_id: int) -> dict:
    order = order_service.get_order(db, order_id)
    customer = db.execute("SELECT name, company, email, phone, country FROM users WHERE id = (SELECT user_id FROM orders WHERE id = ?)", (order_id,)).fetchone()
    year = order["created_at"][:4]
    country_en = COUNTRY_EN.get(order["country_code"], order["country_name"])
    route = f"Tashkent, Uzbekistan → {order['city']}, {country_en}"
    return {
        "order": order,
        "company": current_app.config["COMPANY"],
        "consignee": {
            "company": order["company"] or customer["company"] or customer["name"],
            "contact": order["contact_name"],
            "phone": order["contact_phone"],
            "email": customer["email"],
            "address": order["address"],
            "city": order["city"],
            "country": country_en,
        },
        "year": year,
        "date": order["created_at"][:10],
        "route": route,
        "transport": MODE_EN[order["mode"]],
        "payment_terms": PAYMENT_EN.get(order["payment_method"], ""),
    }


def commercial_invoice(db, order_id: int) -> dict | None:
    if order_service.get_order(db, order_id, detail=False) is None:
        return None
    base = _base(db, order_id)
    order = base["order"]
    items = []
    for index, item in enumerate(order["items"], start=1):
        pack = {**PACKS.get(item["pack_type"], {}), **PACK_EN.get(item["pack_type"], {})}
        items.append(
            {
                "no": index,
                "description": f"{GOODS_EN}, variety «{item['variety_name_en'] or item['variety_name']}»",
                "hs_code": HS_CODE,
                "origin": "Uzbekistan",
                "packing": f"{item['boxes']} × {pack.get('short', item['pack_type'])}",
                "net_kg": item["kg"],
                "unit_price": item["unit_price"],
                "amount": item["line_total"],
            }
        )
    charges = [
        {"label": "Goods subtotal", "amount": order["subtotal"]},
    ]
    if order["discount"]:
        charges.append({"label": f"Volume discount ({order['discount_pct']:g}%)", "amount": -order["discount"]})
    charges += [
        {"label": "Packaging", "amount": order["packaging_cost"]},
        {"label": f"Freight ({MODE_SHORT_EN[order['mode']]})", "amount": order["freight_cost"]},
        {"label": "Cargo insurance", "amount": order["insurance_cost"]},
        {"label": "Export documentation", "amount": order["docs_fee"]},
    ]
    return {
        "type": "invoice",
        "title": "COMMERCIAL INVOICE",
        "number": f"INV-{base['year']}-{order['id']:05d}",
        "reference": order["code"],
        **{k: base[k] for k in ("date", "company", "consignee", "route", "transport", "payment_terms")},
        "incoterm": f"{order['incoterm']} {order['city']}",
        "currency": "USD",
        "items": items,
        "charges": charges,
        "total": order["total"],
        "total_words": usd_in_words(order["total"]),
        "totals": {"boxes": order["total_boxes"], "net_kg": order["total_kg"], "gross_kg": order["gross_kg"]},
        "payment_status": order["payment_status"],
        "declaration": "We certify that this invoice shows the actual price of the goods described and that all particulars are true and correct.",
    }


def packing_list(db, order_id: int) -> dict | None:
    if order_service.get_order(db, order_id, detail=False) is None:
        return None
    base = _base(db, order_id)
    order = base["order"]
    lines = []
    for index, item in enumerate(order["items"], start=1):
        pack = {**PACKS.get(item["pack_type"], {}), **PACK_EN.get(item["pack_type"], {})}
        tare = round(item["boxes"] * item["tare_kg"], 2)
        lines.append(
            {
                "no": index,
                "description": f"{GOODS_EN}, variety «{item['variety_name_en'] or item['variety_name']}»",
                "packing": pack.get("label", item["pack_type"]),
                "material": pack.get("material", ""),
                "boxes": item["boxes"],
                "net_kg": item["kg"],
                "tare_kg": tare,
                "gross_kg": round(item["kg"] + tare, 2),
                "volume_m3": round(item["boxes"] * pack.get("volume_m3", 0), 3),
            }
        )
    return {
        "type": "packing-list",
        "title": "PACKING LIST",
        "number": f"PL-{base['year']}-{order['id']:05d}",
        "reference": order["code"],
        "invoice_number": f"INV-{base['year']}-{order['id']:05d}",
        **{k: base[k] for k in ("date", "company", "consignee", "route", "transport")},
        "items": lines,
        "totals": {
            "boxes": order["total_boxes"],
            "net_kg": order["total_kg"],
            "gross_kg": order["gross_kg"],
            "volume_m3": order["volume_m3"],
            "pallets": order["pallets"],
        },
        "shipping_marks": f"UZGRAPE / {order['code']} / {base['consignee']['country'].upper()}",
        "temperature": "0 … +2 °C (cold chain)",
        "origin": "Uzbekistan",
        "hs_code": HS_CODE,
        "notes": [
            "Phytosanitary certificate and certificate of origin accompany the shipment.",
            "Keep refrigerated at 0 … +2 °C. Do not stack above marked limit.",
        ],
    }
