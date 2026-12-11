from pathlib import Path
from flask import Flask, jsonify, send_from_directory
from flask_wtf.csrf import CSRFError
from config import Config, PROJECT_ROOT
from app.extensions import cors, csrf, db, login_manager
from app.models import User
from app.routes import ALL_BLUEPRINTS
from app.utils.scripts import register_cli_commands
from app.utils.security import AppError


def create_app(config_overrides: dict | None = None) -> Flask:
    dist_dir = PROJECT_ROOT / "client" / "dist"
    app = Flask(
        __name__,
        static_folder=str(dist_dir) if dist_dir.exists() else None,
        static_url_path="",
    )
    app.config.from_object(Config)
    if config_overrides:
        app.config.update(config_overrides)

    db.init_app(app)
    login_manager.init_app(app)
    csrf.init_app(app)
    cors.init_app(
        app,
        origins=[app.config["CLIENT_ORIGIN"]],
        supports_credentials=True,
    )

    @login_manager.user_loader
    def load_user(user_id: str):
        try:
            uid = int(user_id)
        except (TypeError, ValueError):
            return None
        return db.session.get(User, uid)

    @login_manager.unauthorized_handler
    def unauthorized():
        return jsonify({"error": "Authentication required."}), 401

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        # Prevent browser caching of authenticated API responses (Back-button security)
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.get("/api/health")
    def health():
        return jsonify({"ok": True, "service": "apm-flask-api"})

    for bp in ALL_BLUEPRINTS:
        app.register_blueprint(bp)

    @app.errorhandler(AppError)
    def handle_app_error(err: AppError):
        payload = {"error": err.message}
        if err.extra:
            payload.update(err.extra)
        return jsonify(payload), err.status_code

    @app.errorhandler(CSRFError)
    def handle_csrf_error(err: CSRFError):
        return jsonify({
            "error": "CSRF token missing or invalid. Please retry.",
            "detail": err.description,
        }), 400

    @app.errorhandler(413)
    def handle_file_too_large(_err):
        max_mb = app.config.get("MAX_UPLOAD_MB", 10)
        return jsonify({"error": f"File exceeds maximum allowed size of {max_mb} MB."}), 413

    @app.errorhandler(404)
    def handle_not_found(err):
        from flask import request
        if request.path.startswith("/api/"):
            return jsonify({"error": "API route not found."}), 404
        # Fallback to built React SPA if available
        if dist_dir.exists() and (dist_dir / "index.html").exists():
            return send_from_directory(dist_dir, "index.html")
        return jsonify({"error": "Resource not found."}), 404

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_spa(path: str):
        if path.startswith("api/"):
            return jsonify({"error": "API route not found."}), 404
        if dist_dir.exists():
            target = Path(dist_dir) / path
            if path and target.is_file():
                return send_from_directory(dist_dir, path)
            if (dist_dir / "index.html").exists():
                return send_from_directory(dist_dir, "index.html")
        return jsonify({
            "service": "apm-flask-api",
            "message": "Backend running. Start Vite dev server on http://localhost:5173 or build client/dist.",
        })

    @app.errorhandler(Exception)
    def handle_unexpected_error(err: Exception):
        if app.config.get("ENV_NAME") == "development" or app.config.get("TESTING"):
            app.logger.exception("Unhandled error: %s", err)
        return jsonify({"error": "An internal server error occurred."}), 500

    register_cli_commands(app)
    return app
