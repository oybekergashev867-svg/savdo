"""UzGrape Export — ishga tushirish fayli.

Mahalliy ishga tushirish:
    python main.py

Ishlab chiqarish (Render va boshqalar):
    gunicorn main:app
"""
import os

from backend import create_app

app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"\n  UzGrape Export ishga tushdi:  http://127.0.0.1:{port}")
    print(f"  Admin kirish sahifasi:         http://127.0.0.1:{port}/admin-login.html\n")
    app.run(host="0.0.0.0", port=port, debug=debug)
