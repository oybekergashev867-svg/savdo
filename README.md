# UzGrape — O'zbek uzumlari eksport platformasi

Xorijiy xaridorlar O'zbekistonning istalgan uzum navini buyurtma qiladi (refrijerator-fura yoki avia),
yetkazib berish muddatini **buyurtma berishdan oldin** ko'radi va yukni bosqichma-bosqich kuzatadi.
Admin esa kirdi–chiqdi, oylik/yillik hisobot va talab darajasini bir joyda boshqaradi.

## Tarkib

```
main.py              ← ishga tushirish nuqtasi (Flask ilovasi + frontend)
requirements.txt
backend/             ← barcha .py fayllar
  __init__.py        create_app(): sozlash, baza, marshrutlarni ulash
  config.py          muhit o'zgaruvchilari
  constants.py       qadoq turlari, transport, holatlar
  database.py        SQLite sxemasi va tranzaksiyalar
  security.py        token, parol, login cheklovi
  seed.py            nav/davlat ma'lumotlari va demo ma'lumot
  services/          narx, yetkazish muddati, buyurtma, ombor, tahlil, hujjat, kuzatuv
  routes/            public, auth, orders (mijoz), admin
frontend/            ← HTML + CSS + JS
  index.html         bosh sahifa: katalog, kalkulyator, kuzatuv
  login.html         mijoz kirishi
  admin-login.html   admin kirishi (alohida)
  account.html       mijoz paneli
  admin.html         admin paneli
  document.html      Commercial Invoice / Packing List (chop etish, PDF)
  css/  js/
tests/               ← 20 ta avtomatik test
```

## Mahalliy ishga tushirish

```bash
pip install -r requirements.txt
python main.py            # http://localhost:5000
python -m pytest -q tests # (ixtiyoriy) testlar
```

| Sahifa | Manzil |
|---|---|
| Bosh sahifa | `/` |
| Mijoz kirishi | `/login.html` |
| Admin kirishi | `/admin-login.html` |

**Demo hisoblar** (faqat `ADMIN_PASSWORD` berilmagan demo rejimda):

- Admin: `admin@uzgrape.example` / `Admin12345`
- Mijoz: `mijoz@demo.example` / `Demo12345`

## Imkoniyatlar

- **Katalog** — 9 ta nav, qidiruv va filtr; kalkulyator: 5 kg yevro-yashik / 10 kg karton, jami og'irlik va narx, hajm chegirmasi (≥1000 kg 3%, ≥5000 kg 5%, ≥10000 kg 8%).
- **Yetkazish muddati** — avto va avia uchun oldindan hisoblanadi (tayyorlash + bojxona + yo'l + rasmiylashtirish).
- **Buyurtma** — omborda qolgan miqdor avtomatik kamayadi; bekor qilinsa qaytadi.
- **Kuzatuv** — Qadoqlanmoqda → Bojxona → Yo'lda → Yetkazildi; kod bo'yicha ochiq kuzatuv ham bor.
- **Mijoz paneli** — buyurtmalar soni, nav bo'yicha xaridlar, oylik hajm, yangi buyurtma, hujjatlar.
- **Admin paneli** — daromad, eksport hajmi, faol shartnomalar; oylik va yillik hisobot; kirdi–chiqdi (ombor harakati); nav bo'yicha talab darajasi va zaxira yetishi; yangi nav qo'shish; holat/to'lovni o'zgartirish; CSV eksport.
- **Hujjatlar** — buyurtmadan bir bosishda Commercial Invoice va Packing List, «Chop etish / PDF».

## Muhit o'zgaruvchilari

| O'zgaruvchi | Ma'nosi | Standart |
|---|---|---|
| `SECRET_KEY` | token imzosi — **productionda albatta o'zgartiring** | dev kalit |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | admin hisobi (birinchi ishga tushishda yaratiladi) | demo |
| `SEED_DEMO_DATA` | `0` — demo mijoz/buyurtmalarsiz toza baza | `1` |
| `DATABASE_PATH` | SQLite fayl yo'li | `backend/data/uzgrape.db` |
| `CORS_ORIGINS` | frontend alohida joyda bo'lsa, uning manzili | `*` |
| `COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_TIN`, `COMPANY_PHONE`, `COMPANY_EMAIL`, `COMPANY_BANK`, `COMPANY_SWIFT`, `COMPANY_ACCOUNT` | hujjatlardagi kompaniya rekvizitlari | namuna |
| `PORT` | port | `5000` |

## Render'ga joylash (bepul)

1. Loyihani GitHub'ga yuklang.
2. Render → **New → Web Service** (yoki **Blueprint** — `render.yaml` tayyor).
3. Build: `pip install -r requirements.txt` · Start: `gunicorn main:app`
4. Environment: `SECRET_KEY` (uzun tasodifiy qator), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SEED_DEMO_DATA=0`, `COMPANY_*`.
5. Deploy tugagach `https://<nom>.onrender.com/admin-login.html` ga kiring.

> ⚠️ **Muhim:** Render bepul tarifida disk vaqtinchalik — qayta ishga tushganda SQLite bazasi o'chadi.
> Haqiqiy ishlatish uchun pullik **Persistent Disk** ulang (`DATABASE_PATH=/var/data/uzgrape.db`) yoki Postgres'ga o'ting.
> Bepul tarif 15 daqiqa harakatsizlikdan so'ng "uxlaydi" — birinchi so'rov sekin bo'ladi.

## Frontendni alohida (Vercel) joylash

1. `frontend/` papkasini Vercel'ga static sayt sifatida joylang.
2. `frontend/js/config.js` ichida yozing: `window.UZGRAPE_API_BASE = "https://<nom>.onrender.com";`
3. Backendda `CORS_ORIGINS=https://<sizning-sayt>.vercel.app` qiling.

## Eslatmalar

- Nav nomlari, narxlar, yuk tashish tariflari va davlatlar **namunaviy** — haqiqiy narx va tariflaringiz bilan `backend/seed.py` / `backend/constants.py` da almashtiring.
- Kompaniya rekvizitlari (INN, bank, SWIFT) bo'sh/namuna: Invoice rasmiy hujjat sifatida ishlatilishidan oldin to'ldiring.
- Kuzatuvdagi joylashuv — chiqish vaqti va marshrut bo'yicha **taxminiy**, GPS emas; admin qo'lda joylashuv izohi qo'shishi mumkin.
- «Import» — qo'shni davlatlardan omborga kirgan tovar (ombor kirimi), «eksport» — mijozga yuborilgan buyurtmalar.
- Grafiklar — Chart.js emas, o'z SVG kutubxonamiz (tashqi kutubxonasiz ishlaydi).
