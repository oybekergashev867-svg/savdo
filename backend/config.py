"""Sozlamalar. Hamma narsa muhit o'zgaruvchilari (environment variables) orqali o'zgartiriladi."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent
FRONTEND_DIR = ROOT_DIR / "frontend"


def _flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


class Config:
    APP_NAME = os.environ.get("APP_NAME", "UzGrape")
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-secret-change-me-in-production")
    DATABASE_PATH = os.environ.get("DATABASE_PATH", str(BASE_DIR / "data" / "uzgrape.db"))
    FRONTEND_DIR = str(FRONTEND_DIR)

    # Admin hisobi (birinchi ishga tushishda yaratiladi)
    ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "admin@uzgrape.example").strip().lower()
    ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "Admin12345")
    ADMIN_NAME = os.environ.get("ADMIN_NAME", "Bosh administrator")

    # ADMIN_PASSWORD berilmagan bo'lsa — bu demo rejim: kirish sahifalarida namuna login ko'rsatiladi
    DEMO_MODE = "ADMIN_PASSWORD" not in os.environ

    # Namuna mijozlar va buyurtmalar (grafiklar to'liq ko'rinishi uchun). Ishlab chiqarishda 0 qiling.
    SEED_DEMO_DATA = _flag("SEED_DEMO_DATA", True)

    TOKEN_TTL_SECONDS = int(os.environ.get("TOKEN_TTL_SECONDS", str(7 * 24 * 3600)))
    CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*")
    MAX_CONTENT_LENGTH = 256 * 1024

    # Eksport hujjatlaridagi kompaniya rekvizitlari — o'zingiznikiga almashtiring
    COMPANY = {
        "name": os.environ.get("COMPANY_NAME", "UzGrape Export LLC"),
        "address": os.environ.get("COMPANY_ADDRESS", "Tashkent, Republic of Uzbekistan"),
        "tin": os.environ.get("COMPANY_TIN", ""),
        "phone": os.environ.get("COMPANY_PHONE", "+998 00 000 00 00"),
        "email": os.environ.get("COMPANY_EMAIL", "export@uzgrape.example"),
        "bank": os.environ.get("COMPANY_BANK", ""),
        "swift": os.environ.get("COMPANY_SWIFT", ""),
        "account": os.environ.get("COMPANY_ACCOUNT", ""),
    }
