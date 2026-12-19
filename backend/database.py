"""SQLite ulanishi va jadvallar sxemasi."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path

from flask import current_app, g

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL CHECK (role IN ('admin', 'customer')),
    name TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS varieties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    name_en TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    taste TEXT NOT NULL DEFAULT '',
    color_hex TEXT NOT NULL DEFAULT '#7b4a8a',
    shape TEXT NOT NULL DEFAULT 'oval',
    season TEXT NOT NULL DEFAULT '',
    brix REAL NOT NULL DEFAULT 18,
    seedless INTEGER NOT NULL DEFAULT 0,
    price_usd REAL NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0,
    stock_kg REAL NOT NULL DEFAULT 0,
    min_stock_kg REAL NOT NULL DEFAULT 1000,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS countries (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    hub TEXT NOT NULL,
    road_km INTEGER NOT NULL,
    air_km INTEGER NOT NULL,
    border_days INTEGER NOT NULL DEFAULT 1,
    truck_ok INTEGER NOT NULL DEFAULT 1,
    air_ok INTEGER NOT NULL DEFAULT 1,
    route_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'new',
    country_code TEXT NOT NULL REFERENCES countries(code),
    mode TEXT NOT NULL,
    city TEXT NOT NULL,
    address TEXT NOT NULL,
    contact_name TEXT NOT NULL,
    contact_phone TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    incoterm TEXT NOT NULL DEFAULT 'DAP',
    payment_method TEXT NOT NULL DEFAULT 'bank_transfer',
    payment_status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    subtotal REAL NOT NULL,
    discount REAL NOT NULL DEFAULT 0,
    discount_pct REAL NOT NULL DEFAULT 0,
    goods_total REAL NOT NULL,
    cogs REAL NOT NULL DEFAULT 0,
    packaging_cost REAL NOT NULL DEFAULT 0,
    freight_cost REAL NOT NULL DEFAULT 0,
    insurance_cost REAL NOT NULL DEFAULT 0,
    docs_fee REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL,
    total_kg REAL NOT NULL,
    gross_kg REAL NOT NULL DEFAULT 0,
    total_boxes INTEGER NOT NULL,
    pallets INTEGER NOT NULL DEFAULT 1,
    volume_m3 REAL NOT NULL DEFAULT 0,
    transit_hours INTEGER NOT NULL DEFAULT 24,
    clearance_days INTEGER NOT NULL DEFAULT 1,
    eta_from TEXT,
    eta_to TEXT,
    departed_at TEXT,
    delivered_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variety_id INTEGER NOT NULL REFERENCES varieties(id),
    variety_name TEXT NOT NULL,
    variety_name_en TEXT NOT NULL DEFAULT '',
    pack_type TEXT NOT NULL,
    box_kg REAL NOT NULL,
    tare_kg REAL NOT NULL DEFAULT 0,
    boxes INTEGER NOT NULL,
    kg REAL NOT NULL,
    unit_price REAL NOT NULL,
    unit_cost REAL NOT NULL DEFAULT 0,
    line_total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS order_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    variety_id INTEGER NOT NULL REFERENCES varieties(id),
    kind TEXT NOT NULL,
    kg REAL NOT NULL,
    unit_cost REAL NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    ref_order_id INTEGER,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id);
CREATE INDEX IF NOT EXISTS idx_moves_variety ON inventory_movements(variety_id);
CREATE INDEX IF NOT EXISTS idx_moves_created ON inventory_movements(created_at);
"""


def connect(path: str) -> sqlite3.Connection:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=15, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        conn.execute("PRAGMA journal_mode = WAL")
    except sqlite3.DatabaseError:
        pass
    return conn


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = connect(current_app.config["DATABASE_PATH"])
    return g.db


def close_db(_error=None) -> None:
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_schema(path: str) -> None:
    conn = connect(path)
    try:
        conn.executescript(SCHEMA)
    finally:
        conn.close()


@contextmanager
def transaction(db: sqlite3.Connection):
    """Yozish tranzaksiyasi: xatoda hammasi bekor qilinadi, omborda 'minusga ketish' bo'lmaydi."""
    db.execute("BEGIN IMMEDIATE")
    try:
        yield db
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise
