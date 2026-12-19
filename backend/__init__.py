"""UzGrape Export — Flask ilovasi (backend)."""
from __future__ import annotations

import os

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

from .config import Config
from .database import close_db, connect, init_schema
from .routes import register_blueprints
from .seed import ensure_admin, seed_demo, seed_reference
from .utils import ApiError


def create_app(overrides: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config.from_object(Config)
    if overrides:
        app.config.update(overrides)

    if app.config["SECRET_KEY"].startswith("dev-only"):
        print("[ogohlantirish] SECRET_KEY o'rnatilmagan — ishlab chiqarishda albatta o'rnating.")

    # Bazani tayyorlash
    init_schema(app.config["DATABASE_PATH"])
    db = connect(app.config["DATABASE_PATH"])
    try:
        seed_reference(db)
        ensure_admin(db, app.config)
        if app.config["SEED_DEMO_DATA"]:
            seed_demo(db)
    finally:
        db.close()

    app.teardown_appcontext(close_db)
    register_blueprints(app)
    _register_static(app)
    _register_errors(app)
    _register_cors(app)
    return app


def _register_static(app: Flask) -> None:
    frontend = app.config["FRONTEND_DIR"]

    @app.get("/")
    def index():
        return send_from_directory(frontend, "index.html")

    @app.get("/<path:filename>")
    def assets(filename: str):
        if filename.startswith("api/"):
            raise ApiError("So'ralgan API manzili topilmadi", 404)
        full = os.path.join(frontend, filename)
        if os.path.isdir(full):
            filename = os.path.join(filename, "index.html")
        response = send_from_directory(frontend, filename)
        if filename.endswith((".html", ".js", ".css")):
            response.headers["Cache-Control"] = "no-cache"
        return response


def _register_errors(app: Flask) -> None:
    @app.errorhandler(ApiError)
    def api_error(err: ApiError):
        body = {"error": err.message}
        if err.details is not None:
            body["details"] = err.details
        return jsonify(body), err.status

    @app.errorhandler(HTTPException)
    def http_error(err: HTTPException):
        if request.path.startswith("/api/"):
            messages = {404: "Manzil topilmadi", 405: "Bu usul qo'llab-quvvatlanmaydi", 413: "So'rov hajmi juda katta"}
            return jsonify({"error": messages.get(err.code, err.description)}), err.code
        if err.code == 404:
            return (
                "<h1>404</h1><p>Sahifa topilmadi. <a href='/'>Bosh sahifaga qaytish</a></p>",
                404,
            )
        return err

    @app.errorhandler(Exception)
    def unexpected(err: Exception):
        app.logger.exception("Kutilmagan xato: %s", err)
        return jsonify({"error": "Serverda kutilmagan xato yuz berdi"}), 500


def _register_cors(app: Flask) -> None:
    origins = app.config["CORS_ORIGINS"]

    @app.after_request
    def add_cors(response):
        if request.path.startswith("/api/"):
            origin = request.headers.get("Origin")
            if origins == "*":
                response.headers["Access-Control-Allow-Origin"] = "*"
            elif origin and origin in [o.strip() for o in origins.split(",")]:
                response.headers["Access-Control-Allow-Origin"] = origin
                response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    @app.route("/api/<path:_any>", methods=["OPTIONS"])
    def preflight(_any):
        return ("", 204)
