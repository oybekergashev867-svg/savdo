"""Boshlang'ich ma'lumotlar: yo'nalishlar, uzum navlari (namuna), admin va demo buyurtmalar.

Diqqat: uzum navlari narxlari, hududlari va yuk tariflari NAMUNA sifatida kiritilgan.
Ishga tushirgach admin panel orqali haqiqiy ma'lumotlarga almashtiring.
"""
from __future__ import annotations

import json
import random
from datetime import timedelta

from .constants import PAYMENT_METHODS
from .database import transaction
from .security import hash_password
from .services import orders as order_service
from .services import pricing
from .utils import dt_to_str, now_str, utcnow

COUNTRIES = [
    # code, nomi, markaz shahar, avto km, avia km, chegara kunlari, avto, avia, marshrut
    ("RU", "Rossiya", "Moskva", 3300, 3300, 2, 1, 1,
     ["Toshkent", "Chimkent", "Qizilorda", "Aqto'ba", "Orenburg", "Samara", "Moskva"]),
    ("KZ", "Qozog'iston", "Almati", 950, 800, 1, 1, 1, ["Toshkent", "Chimkent", "Taraz", "Almati"]),
    ("KG", "Qirg'iziston", "Bishkek", 850, 700, 1, 1, 1, ["Toshkent", "Chimkent", "Taraz", "Bishkek"]),
    ("BY", "Belarus", "Minsk", 4200, 3900, 3, 1, 1,
     ["Toshkent", "Chimkent", "Aqto'ba", "Orenburg", "Samara", "Moskva", "Smolensk", "Minsk"]),
    ("TR", "Turkiya", "Istanbul", 5300, 3400, 3, 1, 1,
     ["Toshkent", "Buxoro", "Turkmanobod", "Mashhad", "Tehron", "Tabriz", "Istanbul"]),
    ("CN", "Xitoy", "Urumchi", 2300, 1500, 2, 1, 1, ["Toshkent", "Chimkent", "Almati", "Xorgos", "Urumchi"]),
    ("DE", "Germaniya", "Gamburg", 7800, 4700, 5, 1, 1,
     ["Toshkent", "Buxoro", "Tehron", "Istanbul", "Sofiya", "Budapesht", "Vena", "Gamburg"]),
    ("AE", "BAA", "Dubay", 0, 2200, 0, 0, 1, []),
    ("IN", "Hindiston", "Dehli", 0, 1700, 0, 0, 1, []),
]

# nom, inglizcha, hudud, tavsif, ta'm, rang, shakl, mavsum, brix, urug'siz, sotuv$, xarid$, boshlang'ich zaxira kg, minimal zaxira
VARIETIES = [
    ("Husayni", "Husaini", "Samarqand",
     "Uzun, zich, qirsillama yetuk shingil. Uzoq saqlanadi va yo'lga chidamli — eksportning klassik navi.",
     "Yengil nordon-shirin, qirsildoq", "#c9d86b", "long", "Avg – Okt", 19.5, 0, 1.85, 1.05, 14000, 2000),
    ("Oq kishmish", "White Sultana", "Samarqand",
     "Urug'siz, mayda va juda shirin. Quritish va yangi iste'mol uchun bir xil darajada yaxshi.",
     "Asaldek shirin", "#e6dc7a", "round", "Avg – Sen", 22.0, 1, 2.10, 1.25, 9000, 1500),
    ("Qora kishmish", "Black Sultana", "Buxoro",
     "Qop-qora, urug'siz, yupqa po'stli. Premium savdo tarmoqlari uchun mashhur.",
     "Boy, mevali ta'm", "#2b1a3f", "round", "Avg – Sen", 21.0, 1, 2.30, 1.35, 6500, 1200),
    ("Toyfi", "Taifi (Pink)", "Toshkent viloyati",
     "Pushti, yirik uzunchoq mevali. Ko'rinishi chiroyli, sovg'a qadoqlari uchun ko'p buyurtma qilinadi.",
     "Mayin, gulli xushbo'y", "#d98aa6", "oval", "Sen – Okt", 18.5, 0, 2.00, 1.15, 8000, 1500),
    ("Nimrang", "Nimrang", "Qashqadaryo",
     "Qizg'ish-binafsha, yirik va suvli. Qashqadaryo quyoshida eng shirin pishadi.",
     "Shirin, yumshoq nordon", "#a44a7a", "oval", "Avg – Sen", 20.0, 0, 1.95, 1.10, 5200, 1200),
    ("Soyaki", "Soyaki", "Jizzax",
     "Och sariq, uzun mevali, yupqa po'stli. Erta pishadi, mahalliy bozorda va eksportda talabgir.",
     "Yengil, serbo'y", "#e8d27a", "long", "Iyul – Avg", 18.0, 0, 1.70, 0.95, 4800, 1200),
    ("Rizamat", "Rizamat", "Farg'ona",
     "Juda yirik, uzun va qizg'ish mevalari bilan tanilgan, bayram dasturxonlarining bezagi.",
     "Shirin, qirsildoq", "#b5506d", "long", "Avg – Okt", 19.0, 0, 2.20, 1.30, 3600, 1200),
    ("Bedana", "Bedana", "Surxondaryo",
     "Oq-yashil, mayda mevali va mazali. Issiq iqlimda erta yetiladi.",
     "Ravshan shirin", "#c3d27a", "round", "Iyul – Avg", 20.5, 0, 1.60, 0.90, 2400, 1500),
    ("Parkent", "Parkent", "Toshkent viloyati",
     "To'q binafsha, o'rtacha yirik, yupqa po'stli. Toshkent tog'oldi hududlarida o'stiriladi.",
     "To'yingan, shirin", "#6a3b7a", "oval", "Sen – Okt", 19.0, 0, 2.05, 1.20, 7000, 1500),
]

# oylik mavsumiylik (1..12): buyurtmalar zichligi
MONTH_WEIGHT = {1: 0.35, 2: 0.25, 3: 0.15, 4: 0.15, 5: 0.25, 6: 0.45, 7: 0.9, 8: 1.7, 9: 2.2, 10: 1.9, 11: 1.3, 12: 0.6}
# qaysi navlar qaysi oylarda ko'proq so'raladi
EARLY = {"Soyaki", "Bedana"}
LATE = {"Husayni", "Parkent", "Toyfi"}

CUSTOMERS = [
    ("Elena Petrova", "Nordfrukt Trading", "RU", "Moskva", "mijoz@demo.example"),
    ("Dmitry Sokolov", "Volga Fresh Opt", "RU", "Sankt-Peterburg", "volga@demo.example"),
    ("Aigerim Saparova", "Alem Fresh Distribution", "KZ", "Almati", "alem@demo.example"),
    ("Bakyt Toktomamatov", "Ala-Too Agro Market", "KG", "Bishkek", "alatoo@demo.example"),
    ("Aliaksei Kuzmin", "Minsk Frukt Opt", "BY", "Minsk", "minsk@demo.example"),
    ("Mehmet Aydin", "Bosphorus Fruit Import", "TR", "Istanbul", "bosphorus@demo.example"),
    ("Li Wei", "Silk Road Fresh Co.", "CN", "Urumchi", "silkroad@demo.example"),
    ("Jonas Weber", "Nordhafen Obst Handel", "DE", "Gamburg", "nordhafen@demo.example"),
    ("Omar Haddad", "Gulf Gourmet Imports", "AE", "Dubay", "gulf@demo.example"),
    ("Priya Nair", "Delhi Fresh Hub", "IN", "Dehli", "delhi@demo.example"),
]

DEMO_CUSTOMER_PASSWORD = "Demo12345"


def seed_reference(db) -> None:
    for code, name, hub, road, air, border, truck, airok, route in COUNTRIES:
        db.execute(
            """INSERT OR IGNORE INTO countries (code, name, hub, road_km, air_km, border_days, truck_ok, air_ok, route_json)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (code, name, hub, road, air, border, truck, airok, json.dumps(route, ensure_ascii=False)),
        )
    if db.execute("SELECT COUNT(*) AS c FROM varieties").fetchone()["c"] == 0:
        for v in VARIETIES:
            db.execute(
                """INSERT INTO varieties (name, name_en, region, description, taste, color_hex, shape, season, brix, seedless,
                    price_usd, cost_usd, stock_kg, min_stock_kg, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (*v[:12], v[12], v[13], now_str()),
            )


def ensure_admin(db, config) -> None:
    if db.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").fetchone():
        return
    db.execute(
        """INSERT INTO users (role, name, company, email, phone, country, password_hash, created_at)
           VALUES ('admin', ?, 'UzGrape', ?, '', 'Uzbekistan', ?, ?)""",
        (config["ADMIN_NAME"], config["ADMIN_EMAIL"], hash_password(config["ADMIN_PASSWORD"]), now_str()),
    )


def seed_demo(db) -> None:
    """Oxirgi ~13 oy uchun mavsumiy namuna buyurtmalar va ombor harakatlari (faqat bo'sh bazada)."""
    if db.execute("SELECT 1 FROM orders LIMIT 1").fetchone():
        return

    rng = random.Random(20261124)
    now = utcnow()
    password_hash = hash_password(DEMO_CUSTOMER_PASSWORD)

    users = {}
    for name, company, country, city, email in CUSTOMERS:
        cur = db.execute(
            """INSERT INTO users (role, name, company, email, phone, country, password_hash, created_at)
               VALUES ('customer', ?, ?, ?, ?, ?, ?, ?)""",
            (name, company, email, f"+{rng.randint(100, 999)} {rng.randint(10, 99)} {rng.randint(100, 999)} {rng.randint(10, 99)} {rng.randint(10, 99)}",
             country, password_hash, dt_to_str(now - timedelta(days=rng.randint(60, 380)))),
        )
        users[country] = users.get(country, []) + [
            {"id": cur.lastrowid, "name": name, "company": company, "country": country, "city": city}
        ]

    varieties = [dict(r) for r in db.execute("SELECT * FROM varieties").fetchall()]
    country_rows = {r["code"]: dict(r) for r in db.execute("SELECT * FROM countries").fetchall()}
    country_weights = {"RU": 30, "KZ": 16, "KG": 8, "BY": 8, "TR": 10, "AE": 8, "CN": 8, "DE": 6, "IN": 6}
    codes = list(country_weights)
    weights = [country_weights[c] for c in codes]
    methods = list(PAYMENT_METHODS)

    def variety_weight(v, month):
        base = 1.0
        if v["name"] in EARLY:
            base = 1.6 if month in (7, 8) else 0.25
        elif v["name"] in LATE:
            base = 1.5 if month in (10, 11, 12, 1, 2) else (0.9 if month in (9,) else 0.25)
        else:
            base = 1.3 if month in (8, 9, 10) else 0.3
        # Husayni eng mashhur
        return base * (1.6 if v["name"] == "Husayni" else 1.0)

    def make_order(created, force_user=None):
        month = created.month
        code = rng.choices(codes, weights)[0]
        country = country_rows[code]
        customer = force_user if (force_user and force_user["country"] == code) else rng.choice(users[code])
        mode = "air" if not country["truck_ok"] else ("air" if rng.random() < 0.12 else "truck")
        lines = rng.randint(1, 3)
        picked = rng.choices(varieties, [variety_weight(v, month) for v in varieties], k=lines)
        items, seen = [], set()
        for v in picked:
            pack = "box10" if rng.random() < 0.6 else "box5"
            if (v["id"], pack) in seen:
                continue
            seen.add((v["id"], pack))
            if mode == "truck":
                boxes = int(rng.triangular(120, 1400, 500) * (1.0 if pack == "box10" else 1.7) / lines)
            else:
                boxes = int(rng.triangular(10, 160, 40))
            items.append({"variety_id": v["id"], "pack_type": pack, "boxes": max(5, boxes)})
        q = pricing.quote(db, items, code, mode, check_stock=False, start=created)
        timeline = order_service.build_timeline(q, created)
        status = order_service.status_at(timeline, now)
        if status == "delivered":
            payment = "paid" if rng.random() < 0.92 else "partial"
        elif status == "in_transit":
            payment = rng.choice(["paid", "partial", "partial"])
        else:
            payment = rng.choice(["pending", "partial", "paid"])
        meta = {
            "city": customer["city"],
            "address": f"{rng.randint(1, 120)} {rng.choice(['Central Market St.', 'Fruit Terminal', 'Logistics Park', 'Wholesale Hub'])}",
            "contact_name": customer["name"],
            "contact_phone": "+000 00 000 00 00",
            "company": customer["company"],
            "notes": "",
            "payment_method": rng.choice(methods),
            "incoterm": "DAP",
        }
        order_service.persist_order(db, user=customer, q=q, meta=meta, created=created, final_status=status,
                                    timeline=timeline, payment_status=payment)

    with transaction(db):
        # Oddiy mavsumiy oqim
        day = now - timedelta(days=395)
        while day < now - timedelta(days=12):
            expected = 0.55 * MONTH_WEIGHT[day.month]
            count = 0
            while expected > 0:
                if rng.random() < min(expected, 1.0):
                    count += 1
                expected -= 1.0
            for _ in range(count):
                make_order(day.replace(hour=rng.randint(6, 18), minute=rng.randint(0, 59), second=0))
            day += timedelta(days=1)

        # So'nggi kunlarda — tracking demosi uchun hamma bosqichdagi buyurtmalar
        demo_customer = users["RU"][0]
        recent_days = [0.08, 0.15, 0.6, 1.2, 1.7, 2.1, 2.6, 3.2, 4.5, 6.0, 7.5, 9.0, 11.0]
        for index, age in enumerate(recent_days):
            created = now - timedelta(days=age)
            make_order(created, force_user=demo_customer if index % 3 == 0 else None)

        # Demo mijoz uchun kamida bir nechta buyurtma bo'lsin
        for age in (30, 55):
            make_order(now - timedelta(days=age), force_user=demo_customer)

        _rebuild_stock(db, rng, varieties, now)


def _rebuild_stock(db, rng, varieties, now) -> None:
    """Ombor jurnalini haqiqiy chiqimga moslab to'ldiradi.

    Har bir nav uchun: jami kirim = jami chiqim + brak + hozirgi qoldiq. Kirim oylar bo'yicha chiqimga
    mutanosib taqsimlanadi (fermerlardan xarid va import), shuning uchun jurnal doim qoldiqqa teng chiqadi.
    """
    low_names = {"Rizamat", "Bedana"}  # ogohlantirish ko'rinishi uchun ataylab kam qoldiq
    for v in varieties:
        outflow = {
            r["ym"]: -r["kg"]
            for r in db.execute(
                """SELECT strftime('%Y-%m', created_at) AS ym, SUM(kg) AS kg FROM inventory_movements
                   WHERE variety_id = ? AND kind = 'export' GROUP BY ym""",
                (v["id"],),
            )
        }
        total_out = sum(outflow.values())
        target = v["min_stock_kg"] * rng.uniform(0.3, 0.8) if v["name"] in low_names else v["stock_kg"] * rng.uniform(0.7, 1.1)
        waste_total = total_out * rng.uniform(0.004, 0.012)
        total_in = total_out + waste_total + target

        def put(kind, kg, unit_cost, note, stamp):
            db.execute(
                """INSERT INTO inventory_movements (variety_id, kind, kg, unit_cost, note, created_by, created_at)
                   VALUES (?,?,?,?,?,?,?)""",
                (v["id"], kind, round(kg, 1), round(unit_cost, 3), note, "seed", dt_to_str(stamp)),
            )

        months = sorted(outflow)
        for ym in months:
            year, month = int(ym[:4]), int(ym[5:7])
            stamp = now.replace(year=year, month=month, day=1, hour=9, minute=0, second=0)
            inbound = total_in * outflow[ym] / total_out
            imported = inbound * rng.uniform(0.06, 0.14) if rng.random() < 0.6 else 0.0
            put("harvest", inbound - imported, v["cost_usd"] * rng.uniform(0.95, 1.05), "Fermerlardan xarid", stamp)
            if imported >= 1:
                put("import", imported, v["cost_usd"] * rng.uniform(1.05, 1.18), "Qo'shni davlatlardan import", stamp)
        if not months:
            put("harvest", target, v["cost_usd"], "Boshlang'ich qoldiq", now - timedelta(days=30))

        # Brak / yo'qotish: o'tgan oylarda 1–2 ta kichik yozuv
        past = [ym for ym in months if ym < now.strftime("%Y-%m")]
        for ym in rng.sample(past, k=min(2, len(past))) if past else []:
            year, month = int(ym[:4]), int(ym[5:7])
            put("waste", -waste_total / 2, v["cost_usd"], "Saqlashda yo'qotish (brak)",
                now.replace(year=year, month=month, day=15, hour=15, minute=0, second=0))

        net = db.execute("SELECT COALESCE(SUM(kg), 0) AS s FROM inventory_movements WHERE variety_id = ?", (v["id"],)).fetchone()["s"]
        db.execute("UPDATE varieties SET stock_kg = ? WHERE id = ?", (round(max(net, 0), 1), v["id"]))
