"""Backend sinovlari:  python -m pytest -q   yoki   python -m unittest discover -s tests"""
import os
import tempfile
import unittest

from backend import create_app


def make_app(seed_demo: bool):
    handle, path = tempfile.mkstemp(suffix=".db")
    os.close(handle)
    app = create_app({"DATABASE_PATH": path, "SEED_DEMO_DATA": seed_demo, "TESTING": True})
    app._db_path = path
    return app


def auth(token):
    return {"Authorization": f"Bearer {token}"}


class CleanDbTests(unittest.TestCase):
    """Bo'sh baza: aniq hisob-kitoblarni tekshirish."""

    @classmethod
    def setUpClass(cls):
        cls.app = make_app(seed_demo=False)
        cls.c = cls.app.test_client()

    @classmethod
    def tearDownClass(cls):
        for suffix in ("", "-wal", "-shm"):
            try:
                os.remove(cls.app._db_path + suffix)
            except OSError:
                pass

    def admin_token(self):
        r = self.c.post("/api/auth/admin/login", json={"email": "admin@uzgrape.example", "password": "Admin12345"})
        self.assertEqual(r.status_code, 200)
        return r.json["token"]

    def register(self, email="buyer@test.example"):
        r = self.c.post("/api/auth/register", json={
            "name": "Test Buyer", "company": "Test Co", "email": email, "phone": "+7 900 000 00 00",
            "country": "Rossiya", "password": "Secret123"})
        self.assertEqual(r.status_code, 201, r.json)
        return r.json["token"]

    def order_payload(self, boxes=100, mode="truck", country="RU"):
        return {
            "items": [{"variety_id": 1, "pack_type": "box10", "boxes": boxes}],
            "country_code": country, "mode": mode, "city": "Moskva", "address": "Test street 5",
            "contact_name": "Test Buyer", "contact_phone": "+7 900 000 00 00", "payment_method": "bank_transfer",
        }

    # ---------- ochiq API
    def test_catalog_and_search(self):
        r = self.c.get("/api/varieties")
        self.assertEqual(r.json["count"], 9)
        self.assertNotIn("cost_usd", r.json["items"][0])  # xarid narxi ochiq emas
        r = self.c.get("/api/varieties?q=kishmish")
        self.assertEqual(r.json["count"], 2)
        r = self.c.get("/api/varieties?region=Samarqand")
        self.assertEqual({i["region"] for i in r.json["items"]}, {"Samarqand"})

    def test_quote_math(self):
        r = self.c.post("/api/quote", json={"items": [{"variety_id": 1, "pack_type": "box5", "boxes": 10}],
                                            "country_code": "KZ", "mode": "truck"})
        self.assertEqual(r.status_code, 200, r.json)
        p, t = r.json["price"], r.json["totals"]
        self.assertEqual(t["net_kg"], 50)
        self.assertEqual(p["subtotal"], 92.5)  # 50 kg * 1.85
        self.assertEqual(p["discount"], 0)
        self.assertEqual(p["packaging"], 5.5)  # 10 * 0.55
        self.assertEqual(p["freight"], 180.0)  # minimal tarif
        self.assertAlmostEqual(
            p["total"], p["goods_total"] + p["packaging"] + p["freight"] + p["insurance"] + p["docs_fee"], places=2)
        self.assertIn("date_from", r.json["eta"])

    def test_volume_discount(self):
        for boxes, expected in ((50, 0.0), (150, 3.0), (600, 5.0), (1000, 8.0)):  # 500 / 1500 / 6000 / 10000 kg
            r = self.c.post("/api/quote", json={"items": [{"variety_id": 1, "pack_type": "box10", "boxes": boxes}],
                                                "country_code": "RU", "mode": "truck"})
            self.assertEqual(r.json["price"]["discount_pct"], expected, boxes)

    def test_quote_validation(self):
        bad = [
            {"items": [], "country_code": "RU", "mode": "truck"},
            {"items": [{"variety_id": 1, "pack_type": "box99", "boxes": 5}], "country_code": "RU", "mode": "truck"},
            {"items": [{"variety_id": 1, "pack_type": "box5", "boxes": -3}], "country_code": "RU", "mode": "truck"},
            {"items": [{"variety_id": 1, "pack_type": "box5", "boxes": 5}], "country_code": "XX", "mode": "truck"},
            {"items": [{"variety_id": 1, "pack_type": "box5", "boxes": 5}], "country_code": "AE", "mode": "truck"},
            {"items": [{"variety_id": 999, "pack_type": "box5", "boxes": 5}], "country_code": "RU", "mode": "truck"},
        ]
        for payload in bad:
            r = self.c.post("/api/quote", json=payload)
            self.assertIn(r.status_code, (422,), payload)
        r = self.c.post("/api/quote", data="not json", content_type="application/json")
        self.assertEqual(r.status_code, 400)

    # ---------- kirish / huquqlar
    def test_roles_are_separated(self):
        customer = self.register("roles@test.example")
        # mijoz tokeni admin API'ga kira olmaydi
        self.assertEqual(self.c.get("/api/admin/kpis", headers=auth(customer)).status_code, 403)
        self.assertEqual(self.c.get("/api/admin/kpis").status_code, 401)
        self.assertEqual(self.c.get("/api/admin/kpis", headers={"Authorization": "Bearer junk"}).status_code, 401)
        # admin mijoz kirishidan kira olmaydi va aksincha
        r = self.c.post("/api/auth/login", json={"email": "admin@uzgrape.example", "password": "Admin12345"})
        self.assertEqual(r.status_code, 401)
        r = self.c.post("/api/auth/admin/login", json={"email": "roles@test.example", "password": "Secret123"})
        self.assertEqual(r.status_code, 401)
        # mijoz buyurtmasi admin ro'yxatidan boshqa mijozga ko'rinmaydi
        admin = self.admin_token()
        self.assertEqual(self.c.get("/api/admin/kpis", headers=auth(admin)).status_code, 200)

    def test_register_validation_and_duplicates(self):
        self.register("dup@test.example")
        r = self.c.post("/api/auth/register", json={
            "name": "X Y", "email": "dup@test.example", "phone": "123456", "country": "KZ", "password": "Secret123"})
        self.assertEqual(r.status_code, 409)
        r = self.c.post("/api/auth/register", json={
            "name": "X Y", "email": "weak@test.example", "phone": "123456", "country": "KZ", "password": "short"})
        self.assertEqual(r.status_code, 422)
        r = self.c.post("/api/auth/register", json={
            "name": "X Y", "email": "not-an-email", "phone": "123456", "country": "KZ", "password": "Secret123"})
        self.assertEqual(r.status_code, 422)

    # ---------- buyurtma + ombor
    def test_order_deducts_stock_and_cancel_restores(self):
        admin = self.admin_token()
        buyer = self.register("stock@test.example")
        before = self.c.get("/api/varieties/1").json["stock_kg"]

        r = self.c.post("/api/orders", json=self.order_payload(boxes=50), headers=auth(buyer))
        self.assertEqual(r.status_code, 201, r.json)
        order = r.json["order"]
        self.assertEqual(order["status"], "new")
        self.assertTrue(order["code"].startswith("UZG-"))
        self.assertEqual(order["total_kg"], 500)
        self.assertEqual(self.c.get("/api/varieties/1").json["stock_kg"], round(before - 500, 1))

        # kirdi-chiqdi jurnalida ko'rinadi
        moves = self.c.get("/api/admin/inventory/movements?limit=5", headers=auth(admin)).json["items"]
        self.assertEqual(moves[0]["kind"], "export")
        self.assertEqual(moves[0]["kg"], -500)

        # bekor qilinsa qoldiq qaytadi
        r = self.c.post(f"/api/orders/{order['id']}/cancel", headers=auth(buyer))
        self.assertEqual(r.status_code, 200, r.json)
        self.assertEqual(r.json["order"]["status"], "cancelled")
        self.assertEqual(self.c.get("/api/varieties/1").json["stock_kg"], before)
        # ikkinchi marta bekor qilib bo'lmaydi
        self.assertEqual(self.c.post(f"/api/orders/{order['id']}/cancel", headers=auth(buyer)).status_code, 409)

    def test_insufficient_stock_rejected_without_side_effects(self):
        buyer = self.register("short@test.example")
        before = self.c.get("/api/varieties/1").json["stock_kg"]
        r = self.c.post("/api/orders", json=self.order_payload(boxes=5000), headers=auth(buyer))  # 50 000 kg
        self.assertEqual(r.status_code, 409)
        self.assertTrue(r.json["details"])
        self.assertEqual(self.c.get("/api/varieties/1").json["stock_kg"], before)
        self.assertEqual(self.c.get("/api/orders", headers=auth(buyer)).json["items"], [])

    def test_customer_cannot_see_others_orders(self):
        a, b = self.register("a@test.example"), self.register("b@test.example")
        order = self.c.post("/api/orders", json=self.order_payload(boxes=10), headers=auth(a)).json["order"]
        self.assertEqual(self.c.get(f"/api/orders/{order['id']}", headers=auth(b)).status_code, 404)
        self.assertEqual(self.c.get(f"/api/orders/{order['id']}/documents/invoice", headers=auth(b)).status_code, 404)
        self.assertEqual(self.c.get(f"/api/orders/{order['id']}", headers=auth(a)).status_code, 200)

    def test_status_flow_tracking_and_documents(self):
        admin = self.admin_token()
        buyer = self.register("flow@test.example")
        order = self.c.post("/api/orders", json=self.order_payload(boxes=40), headers=auth(buyer)).json["order"]
        oid, code = order["id"], order["code"]

        # ochiq kuzatuv shaxsiy ma'lumot/narx bermaydi
        public = self.c.get(f"/api/track/{code.lower()}").json
        self.assertNotIn("total", public)
        self.assertNotIn("contact_name", public)
        self.assertEqual(public["status"], "new")

        for status in ("packing", "customs", "in_transit"):
            r = self.c.patch(f"/api/admin/orders/{oid}/status", json={"status": status}, headers=auth(admin))
            self.assertEqual(r.status_code, 200, r.json)
        r = self.c.patch(f"/api/admin/orders/{oid}/status",
                         json={"status": "in_transit", "location": "Orenburg", "note": "Chegara o'tildi"}, headers=auth(admin))
        self.assertEqual(r.status_code, 200)
        t = r.json["order"]["tracking"]
        self.assertEqual(t["status"], "in_transit")
        self.assertIsNotNone(t["position"])
        self.assertEqual(t["last_reported_location"]["location"], "Orenburg")
        self.assertGreater(t["progress"], 50)

        # orqaga qaytib bo'lmaydi
        r = self.c.patch(f"/api/admin/orders/{oid}/status", json={"status": "packing"}, headers=auth(admin))
        self.assertEqual(r.status_code, 409)

        # hujjatlar
        inv = self.c.get(f"/api/orders/{oid}/documents/invoice", headers=auth(buyer)).json
        self.assertEqual(inv["title"], "COMMERCIAL INVOICE")
        self.assertTrue(inv["number"].startswith("INV-"))
        charge_sum = round(sum(c["amount"] for c in inv["charges"]), 2)
        self.assertEqual(charge_sum, inv["total"])
        self.assertTrue(inv["total_words"].endswith("only"))
        pl = self.c.get(f"/api/orders/{oid}/documents/packing-list", headers=auth(admin)).json
        self.assertEqual(pl["totals"]["boxes"], 40)
        self.assertGreater(pl["totals"]["gross_kg"], pl["totals"]["net_kg"])
        self.assertEqual(self.c.get(f"/api/orders/{oid}/documents/other", headers=auth(admin)).status_code, 404)

        # yetkazildi
        r = self.c.patch(f"/api/admin/orders/{oid}/status", json={"status": "delivered"}, headers=auth(admin))
        self.assertEqual(r.json["order"]["progress"], 100)
        self.assertEqual(self.c.post(f"/api/orders/{oid}/cancel", headers=auth(buyer)).status_code, 409)

    def test_customer_can_cancel_only_new(self):
        admin = self.admin_token()
        buyer = self.register("late@test.example")
        order = self.c.post("/api/orders", json=self.order_payload(boxes=10), headers=auth(buyer)).json["order"]
        self.c.patch(f"/api/admin/orders/{order['id']}/status", json={"status": "packing"}, headers=auth(admin))
        self.assertEqual(self.c.post(f"/api/orders/{order['id']}/cancel", headers=auth(buyer)).status_code, 409)

    # ---------- admin: ombor
    def test_admin_inventory_and_new_variety(self):
        admin = self.admin_token()
        r = self.c.post("/api/admin/varieties", headers=auth(admin), json={
            "name": "Test Nav", "name_en": "Test Grape", "region": "Xorazm", "price_usd": 2.5, "cost_usd": 1.4,
            "color_hex": "#336699", "shape": "round", "stock_kg": 100})
        self.assertEqual(r.status_code, 201, r.json)
        vid = r.json["item"]["id"]
        self.assertEqual(self.c.post("/api/admin/varieties", headers=auth(admin), json={
            "name": "test nav", "region": "X", "price_usd": 1}).status_code, 409)

        r = self.c.post("/api/admin/inventory", headers=auth(admin), json={"variety_id": vid, "kind": "harvest", "kg": 400})
        self.assertEqual(r.json["new_stock_kg"], 500)
        r = self.c.post("/api/admin/inventory", headers=auth(admin), json={"variety_id": vid, "kind": "waste", "kg": 50})
        self.assertEqual(r.json["new_stock_kg"], 450)
        r = self.c.post("/api/admin/inventory", headers=auth(admin), json={"variety_id": vid, "kind": "waste", "kg": 99999})
        self.assertEqual(r.status_code, 409)
        r = self.c.post("/api/admin/inventory", headers=auth(admin), json={"variety_id": vid, "kind": "bogus", "kg": 5})
        self.assertEqual(r.status_code, 422)

        r = self.c.patch(f"/api/admin/varieties/{vid}", headers=auth(admin), json={"price_usd": 3.1, "is_active": False})
        self.assertEqual(r.json["item"]["price_usd"], 3.1)
        ids = [i["id"] for i in self.c.get("/api/varieties").json["items"]]
        self.assertNotIn(vid, ids)  # faol emas — katalogda ko'rinmaydi

    def test_login_rate_limit(self):
        for _ in range(8):
            self.c.post("/api/auth/login", json={"email": "ghost@test.example", "password": "x"})
        r = self.c.post("/api/auth/login", json={"email": "ghost@test.example", "password": "x"})
        self.assertEqual(r.status_code, 429)

    def test_unknown_api_returns_json_404(self):
        r = self.c.get("/api/nope")
        self.assertEqual(r.status_code, 404)
        self.assertIn("error", r.json)


class SeededDbTests(unittest.TestCase):
    """Demo ma'lumotlar: hisobotlar to'liq va izchil bo'lishi kerak."""

    @classmethod
    def setUpClass(cls):
        cls.app = make_app(seed_demo=True)
        cls.c = cls.app.test_client()
        r = cls.c.post("/api/auth/admin/login", json={"email": "admin@uzgrape.example", "password": "Admin12345"})
        cls.h = auth(r.json["token"])

    @classmethod
    def tearDownClass(cls):
        for suffix in ("", "-wal", "-shm"):
            try:
                os.remove(cls.app._db_path + suffix)
            except OSError:
                pass

    def test_kpis_consistent_with_orders(self):
        k = self.c.get("/api/admin/kpis", headers=self.h).json
        orders = self.c.get("/api/admin/orders?limit=1000", headers=self.h).json["items"]
        live = [o for o in orders if o["status"] != "cancelled"]
        self.assertEqual(k["orders_total"], len(live))
        self.assertAlmostEqual(k["revenue"], sum(o["total"] for o in live), places=1)
        self.assertAlmostEqual(k["export_kg"], sum(o["total_kg"] for o in live), places=0)
        self.assertGreater(k["active_contracts"], 0)
        self.assertGreater(k["low_stock_count"], 0)

    def test_monthly_sums_match_year(self):
        data = self.c.get("/api/admin/analytics", headers=self.h).json
        self.assertEqual(len(data["monthly"]), 12)
        year = data["year"]
        yearly = next(y for y in data["yearly"] if y["year"] == year)
        self.assertAlmostEqual(sum(m["revenue"] for m in data["monthly"]), yearly["revenue"], places=1)
        self.assertEqual(sum(m["orders"] for m in data["monthly"]), yearly["orders"])
        self.assertGreaterEqual(len(data["yearly"]), 2)  # kamida 2 yil ma'lumot (13 oy)

    def test_stock_equals_ledger(self):
        for v in self.c.get("/api/admin/varieties", headers=self.h).json["items"]:
            movements = self.c.get(f"/api/admin/inventory/movements?variety_id={v['id']}&limit=500", headers=self.h).json["items"]
            if len(movements) < 500:
                self.assertAlmostEqual(sum(m["kg"] for m in movements), v["stock_kg"], delta=1.0, msg=v["name"])

    def test_demand_levels(self):
        d = self.c.get("/api/admin/analytics", headers=self.h).json["demand"]
        levels = {v["level"] for v in d["varieties"]}
        self.assertTrue(levels <= {"high", "medium", "low"})
        self.assertEqual(d["varieties"][0]["level"], "high")

    def test_demo_customer_dashboard(self):
        r = self.c.post("/api/auth/login", json={"email": "mijoz@demo.example", "password": "Demo12345"})
        self.assertEqual(r.status_code, 200)
        h = auth(r.json["token"])
        summary = self.c.get("/api/me/summary", headers=h).json
        self.assertGreater(summary["orders"], 0)
        self.assertTrue(summary["by_variety"])
        orders = self.c.get("/api/orders", headers=h).json["items"]
        self.assertEqual(len(orders), summary["orders"] + sum(1 for o in orders if o["status"] == "cancelled"))

    def test_csv_export(self):
        r = self.c.get("/api/admin/export/orders.csv", headers=self.h)
        self.assertEqual(r.status_code, 200)
        self.assertIn("text/csv", r.content_type)
        self.assertGreater(len(r.data.splitlines()), 50)


if __name__ == "__main__":
    unittest.main()
