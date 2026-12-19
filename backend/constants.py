"""Biznes konstantalari: statuslar, qadoqlar, tashish turlari, chegirmalar."""

STATUS_FLOW = ["new", "packing", "customs", "in_transit", "delivered"]
ACTIVE_STATUSES = ("new", "packing", "customs", "in_transit")

STATUS_LABELS = {
    "new": "Qabul qilindi",
    "packing": "Qadoqlanmoqda",
    "customs": "Bojxona rasmiylashtiruvi",
    "in_transit": "Yo'lda",
    "delivered": "Yetkazildi",
    "cancelled": "Bekor qilindi",
}

STATUS_HINTS = {
    "new": "Buyurtma tasdiqlandi, hujjatlar tayyorlanmoqda",
    "packing": "Uzum terilib, sovutilib, qutilarga joylanmoqda",
    "customs": "Eksport bojxonasi va fitosanitar sertifikat rasmiylashtirilmoqda",
    "in_transit": "Yuk sovutgichli transportda yo'lga chiqdi",
    "delivered": "Yuk manzilga yetkazib topshirildi",
    "cancelled": "Buyurtma bekor qilindi",
}

PAYMENT_METHODS = {
    "bank_transfer": "Bank o'tkazmasi (SWIFT)",
    "letter_of_credit": "Akkreditiv (L/C)",
    "prepayment": "100% oldindan to'lov",
}

PAYMENT_STATUSES = {
    "pending": "Kutilmoqda",
    "partial": "Qisman to'langan",
    "paid": "To'langan",
}

MODES = {
    "truck": {"id": "truck", "label": "Sovutgichli fura (avto)", "short": "Avto"},
    "air": {"id": "air", "label": "Aviayuk (tezkor)", "short": "Avia"},
}

PACKS = {
    "box5": {
        "id": "box5",
        "label": "Yevro-yashik 5 kg",
        "short": "5 kg yevro-yashik",
        "kg": 5,
        "tare_kg": 0.45,
        "cost_usd": 0.55,
        "volume_m3": 0.014,
        "per_pallet": 120,
        "material": "Plastik yevro-yashik",
    },
    "box10": {
        "id": "box10",
        "label": "Karton quti 10 kg",
        "short": "10 kg karton quti",
        "kg": 10,
        "tare_kg": 0.60,
        "cost_usd": 0.48,
        "volume_m3": 0.026,
        "per_pallet": 72,
        "material": "Gofrokarton quti",
    },
}

# (minimal sof og'irlik kg, chegirma foizi) — kattasidan kichigiga
DISCOUNT_TIERS = [(10000, 8.0), (5000, 5.0), (1000, 3.0)]

MAX_BOXES_PER_LINE = 5000
MAX_LINES = 12

TRUCK_KM_PER_DAY = 720
TRUCK_PAYLOAD_KG = 20000
DOCS_FEE_USD = 85.0
INSURANCE_RATE = 0.005

MOVEMENT_KINDS = {
    "harvest": "Fermerlardan xarid (kirdi)",
    "import": "Import (kirdi)",
    "export": "Eksport buyurtma (chiqdi)",
    "return": "Bekor qilingan buyurtma (kirdi)",
    "adjust": "Tuzatish",
    "waste": "Brak / yo'qotish (chiqdi)",
}

SHAPES = ("round", "oval", "long")
