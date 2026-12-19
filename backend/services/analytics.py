"""Admin analitikasi: KPI, oylik/yillik hisobot, talab darajasi."""
from __future__ import annotations

from datetime import timedelta

from ..constants import ACTIVE_STATUSES
from ..utils import dt_to_str, utcnow

MONTH_LABELS = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"]
ACTIVE_SQL = "('" + "','".join(ACTIVE_STATUSES) + "')"


def _pct_change(current: float, previous: float):
    if not previous:
        return None
    return round((current - previous) / previous * 100, 1)


def kpis(db) -> dict:
    totals = db.execute(
        """SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue, COALESCE(SUM(total_kg), 0) AS kg,
                  COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END), 0) AS paid,
                  COALESCE(SUM(goods_total - cogs), 0) AS margin
           FROM orders WHERE status != 'cancelled'"""
    ).fetchone()
    delivered_kg = db.execute("SELECT COALESCE(SUM(total_kg), 0) AS v FROM orders WHERE status = 'delivered'").fetchone()["v"]
    active = db.execute(f"SELECT COUNT(*) AS c FROM orders WHERE status IN {ACTIVE_SQL}").fetchone()["c"]
    in_transit = db.execute("SELECT COUNT(*) AS c FROM orders WHERE status = 'in_transit'").fetchone()["c"]
    customers = db.execute("SELECT COUNT(*) AS c FROM users WHERE role = 'customer'").fetchone()["c"]
    stock = db.execute(
        "SELECT COALESCE(SUM(stock_kg), 0) AS kg, COALESCE(SUM(stock_kg * cost_usd), 0) AS value FROM varieties WHERE is_active = 1"
    ).fetchone()
    low = db.execute(
        "SELECT COUNT(*) AS c FROM varieties WHERE is_active = 1 AND stock_kg <= min_stock_kg"
    ).fetchone()["c"]
    inbound = db.execute(
        """SELECT COALESCE(SUM(kg), 0) AS kg, COALESCE(SUM(kg * unit_cost), 0) AS cost
           FROM inventory_movements WHERE kind IN ('harvest', 'import')"""
    ).fetchone()
    imported = db.execute("SELECT COALESCE(SUM(kg), 0) AS kg FROM inventory_movements WHERE kind = 'import'").fetchone()["kg"]

    now = utcnow()
    this_month = now.strftime("%Y-%m")
    prev_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")

    def month_revenue(key, up_to_day):
        # Joriy oy hali tugamagan: o'tgan oyning xuddi shu kunlari (1..bugun) bilan solishtiriladi
        return db.execute(
            """SELECT COALESCE(SUM(total), 0) AS v FROM orders WHERE status != 'cancelled'
               AND strftime('%Y-%m', created_at) = ? AND CAST(strftime('%d', created_at) AS INTEGER) <= ?""",
            (key, up_to_day),
        ).fetchone()["v"]

    current, previous = month_revenue(this_month, now.day), month_revenue(prev_month, now.day)
    return {
        "revenue": round(totals["revenue"], 2),
        "paid_revenue": round(totals["paid"], 2),
        "goods_margin": round(totals["margin"], 2),
        "export_kg": round(totals["kg"], 1),
        "delivered_kg": round(delivered_kg, 1),
        "orders_total": totals["orders"],
        "active_contracts": active,
        "in_transit": in_transit,
        "customers": customers,
        "avg_order_value": round(totals["revenue"] / totals["orders"], 2) if totals["orders"] else 0,
        "stock_kg": round(stock["kg"], 1),
        "stock_value": round(stock["value"], 2),
        "low_stock_count": low,
        "inbound_kg": round(inbound["kg"], 1),
        "inbound_cost": round(inbound["cost"], 2),
        "imported_kg": round(imported, 1),
        "month_revenue": round(current, 2),
        "prev_month_revenue": round(previous, 2),
        "month_change_pct": _pct_change(current, previous),
    }


def available_years(db) -> list[int]:
    rows = db.execute(
        """SELECT DISTINCT strftime('%Y', created_at) AS y FROM orders
           UNION SELECT DISTINCT strftime('%Y', created_at) FROM inventory_movements ORDER BY y"""
    ).fetchall()
    years = sorted({int(r["y"]) for r in rows if r["y"]})
    current = utcnow().year
    if current not in years:
        years.append(current)
    return sorted(years)


def _period_rows(db, fmt: str, year: int | None):
    where_o = "status != 'cancelled'" + (" AND strftime('%Y', created_at) = ?" if year else "")
    where_m = "kind IN ('harvest', 'import')" + (" AND strftime('%Y', created_at) = ?" if year else "")
    args = (str(year),) if year else ()
    orders = db.execute(
        f"""SELECT strftime('{fmt}', created_at) AS p, COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue,
                   COALESCE(SUM(total_kg), 0) AS kg, COALESCE(SUM(goods_total - cogs), 0) AS margin,
                   COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END), 0) AS paid
            FROM orders WHERE {where_o} GROUP BY p""",
        args,
    ).fetchall()
    moves = db.execute(
        f"""SELECT strftime('{fmt}', created_at) AS p,
                   COALESCE(SUM(CASE WHEN kind = 'harvest' THEN kg END), 0) AS harvest_kg,
                   COALESCE(SUM(CASE WHEN kind = 'import' THEN kg END), 0) AS import_kg,
                   COALESCE(SUM(kg * unit_cost), 0) AS inbound_cost
            FROM inventory_movements WHERE {where_m} GROUP BY p""",
        args,
    ).fetchall()
    return {r["p"]: dict(r) for r in orders}, {r["p"]: dict(r) for r in moves}


def _merge(order_row: dict | None, move_row: dict | None) -> dict:
    o, m = order_row or {}, move_row or {}
    harvest, imported = m.get("harvest_kg", 0), m.get("import_kg", 0)
    return {
        "orders": o.get("orders", 0),
        "revenue": round(o.get("revenue", 0), 2),
        "paid": round(o.get("paid", 0), 2),
        "export_kg": round(o.get("kg", 0), 1),
        "goods_margin": round(o.get("margin", 0), 2),
        "harvest_kg": round(harvest, 1),
        "import_kg": round(imported, 1),
        "inbound_kg": round(harvest + imported, 1),
        "inbound_cost": round(m.get("inbound_cost", 0), 2),
    }


def monthly(db, year: int) -> list[dict]:
    orders, moves = _period_rows(db, "%m", year)
    result = []
    for month in range(1, 13):
        key = f"{month:02d}"
        item = _merge(orders.get(key), moves.get(key))
        item.update({"month": month, "label": MONTH_LABELS[month - 1]})
        result.append(item)
    return result


def yearly(db) -> list[dict]:
    orders, moves = _period_rows(db, "%Y", None)
    years = sorted(set(orders) | set(moves))
    return [{"year": int(y), **_merge(orders.get(y), moves.get(y))} for y in years]


def demand(db) -> dict:
    now = utcnow()
    d30, d60 = dt_to_str(now - timedelta(days=30)), dt_to_str(now - timedelta(days=60))
    rows = db.execute(
        """SELECT v.id, v.name, v.region, v.color_hex, v.price_usd, v.stock_kg, v.min_stock_kg,
                  COALESCE(SUM(CASE WHEN t.created_at >= ? THEN t.kg END), 0) AS kg_30,
                  COALESCE(SUM(CASE WHEN t.created_at >= ? AND t.created_at < ? THEN t.kg END), 0) AS kg_prev30,
                  COALESCE(SUM(CASE WHEN t.created_at >= ? THEN t.kg END), 0) AS kg_year,
                  COALESCE(SUM(CASE WHEN t.created_at >= ? THEN t.line_total END), 0) AS revenue_year,
                  COUNT(DISTINCT CASE WHEN t.created_at >= ? THEN t.oid END) AS orders_year
           FROM varieties v
           LEFT JOIN (
               SELECT oi.variety_id, oi.kg, oi.line_total, o.id AS oid, o.created_at
               FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled'
           ) t ON t.variety_id = v.id
           WHERE v.is_active = 1
           GROUP BY v.id ORDER BY kg_30 DESC, kg_year DESC""",
        (d30, d60, d30, dt_to_str(now - timedelta(days=365)), dt_to_str(now - timedelta(days=365)), dt_to_str(now - timedelta(days=365))),
    ).fetchall()

    top = max((r["kg_30"] for r in rows), default=0)
    varieties = []
    for r in rows:
        share = (r["kg_30"] / top) if top else 0
        level = "high" if share >= 0.66 else ("medium" if share >= 0.33 else "low")
        daily = r["kg_30"] / 30
        varieties.append(
            {
                "id": r["id"],
                "name": r["name"],
                "region": r["region"],
                "color_hex": r["color_hex"],
                "kg_30": round(r["kg_30"], 1),
                "kg_prev30": round(r["kg_prev30"], 1),
                "trend_pct": _pct_change(r["kg_30"], r["kg_prev30"]),
                "kg_year": round(r["kg_year"], 1),
                "revenue_year": round(r["revenue_year"], 2),
                "orders_year": r["orders_year"],
                "stock_kg": round(r["stock_kg"], 1),
                "min_stock_kg": r["min_stock_kg"],
                "days_of_cover": round(r["stock_kg"] / daily) if daily > 0 else None,
                "level": level,
                "level_label": {"high": "Yuqori", "medium": "O'rtacha", "low": "Past"}[level],
                "score": round(share * 100),
            }
        )
    total_30 = sum(v["kg_30"] for v in varieties)
    total_prev = sum(v["kg_prev30"] for v in varieties)
    return {
        "varieties": varieties,
        "total_kg_30": round(total_30, 1),
        "total_kg_prev30": round(total_prev, 1),
        "trend_pct": _pct_change(total_30, total_prev),
    }


def countries(db) -> list[dict]:
    rows = db.execute(
        """SELECT c.code, c.name, COUNT(*) AS orders, COALESCE(SUM(o.total_kg), 0) AS kg, COALESCE(SUM(o.total), 0) AS revenue
           FROM orders o JOIN countries c ON c.code = o.country_code
           WHERE o.status != 'cancelled' GROUP BY c.code ORDER BY revenue DESC"""
    ).fetchall()
    total = sum(r["revenue"] for r in rows) or 1
    return [
        {
            "code": r["code"],
            "name": r["name"],
            "orders": r["orders"],
            "kg": round(r["kg"], 1),
            "revenue": round(r["revenue"], 2),
            "share_pct": round(r["revenue"] / total * 100, 1),
        }
        for r in rows
    ]


def modes(db) -> list[dict]:
    rows = db.execute(
        "SELECT mode, COUNT(*) AS orders, COALESCE(SUM(total_kg),0) AS kg FROM orders WHERE status != 'cancelled' GROUP BY mode"
    ).fetchall()
    return [{"mode": r["mode"], "orders": r["orders"], "kg": round(r["kg"], 1)} for r in rows]


def overview(db, year: int) -> dict:
    return {
        "year": year,
        "years": available_years(db),
        "monthly": monthly(db, year),
        "yearly": yearly(db),
        "demand": demand(db),
        "countries": countries(db),
        "modes": modes(db),
    }


def customer_summary(db, user_id: int) -> dict:
    totals = db.execute(
        """SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS spent, COALESCE(SUM(total_kg), 0) AS kg,
                  COALESCE(SUM(total_boxes), 0) AS boxes
           FROM orders WHERE user_id = ? AND status != 'cancelled'""",
        (user_id,),
    ).fetchone()
    active = db.execute(
        f"SELECT COUNT(*) AS c FROM orders WHERE user_id = ? AND status IN {ACTIVE_SQL}", (user_id,)
    ).fetchone()["c"]
    delivered = db.execute("SELECT COUNT(*) AS c FROM orders WHERE user_id = ? AND status = 'delivered'", (user_id,)).fetchone()["c"]
    by_variety = db.execute(
        """SELECT oi.variety_name AS name, v.color_hex AS color_hex, SUM(oi.kg) AS kg, SUM(oi.boxes) AS boxes,
                  SUM(oi.line_total) AS spent, COUNT(DISTINCT o.id) AS orders
           FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN varieties v ON v.id = oi.variety_id
           WHERE o.user_id = ? AND o.status != 'cancelled' GROUP BY oi.variety_id ORDER BY kg DESC""",
        (user_id,),
    ).fetchall()
    monthly_rows = db.execute(
        """SELECT strftime('%Y-%m', created_at) AS ym, COUNT(*) AS orders, SUM(total_kg) AS kg, SUM(total) AS spent
           FROM orders WHERE user_id = ? AND status != 'cancelled' AND created_at >= ?
           GROUP BY ym ORDER BY ym""",
        (user_id, dt_to_str(utcnow() - timedelta(days=366))),
    ).fetchall()
    return {
        "orders": totals["orders"],
        "active": active,
        "delivered": delivered,
        "spent": round(totals["spent"], 2),
        "kg": round(totals["kg"], 1),
        "boxes": totals["boxes"],
        "by_variety": [
            {"name": r["name"], "color_hex": r["color_hex"], "kg": round(r["kg"], 1), "boxes": r["boxes"],
             "spent": round(r["spent"], 2), "orders": r["orders"]}
            for r in by_variety
        ],
        "monthly": [
            {"ym": r["ym"], "label": MONTH_LABELS[int(r["ym"][5:7]) - 1], "orders": r["orders"],
             "kg": round(r["kg"], 1), "spent": round(r["spent"], 2)}
            for r in monthly_rows
        ],
    }
