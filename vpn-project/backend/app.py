"""
Multi-Device Secure VPN Management System — Flask App Factory
"""

from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from dotenv import load_dotenv
import os

from extensions import db, bcrypt, jwt
from routes.auth      import auth_bp
from routes.devices   import devices_bp
from routes.status    import status_bp
from routes.bandwidth import bandwidth_bp
from routes.admin     import admin_bp

load_dotenv()


def create_app():
    app = Flask(__name__)

    # ── Config ─────────────────────────────────────────────────
    app.config["SECRET_KEY"]                      = os.getenv("SECRET_KEY", "dev-secret")
    app.config["JWT_SECRET_KEY"]                  = os.getenv("JWT_SECRET_KEY", "dev-jwt")
    app.config["JWT_ACCESS_TOKEN_EXPIRES"]        = 86400
    app.config["JWT_BLACKLIST_ENABLED"]           = True          # ← required
    app.config["JWT_BLACKLIST_TOKEN_CHECKS"]      = ["access"]    # ← check access tokens
    app.config["SQLALCHEMY_DATABASE_URI"]         = os.getenv(
        "DATABASE_URL", "postgresql://vpnuser:password@localhost:5432/vpndb"
    )
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"]  = False

    # ── Extensions ─────────────────────────────────────────────
    db.init_app(app)
    bcrypt.init_app(app)
    jwt.init_app(app)

    frontend_url = os.getenv("FRONTEND_URL", "*")
    CORS(app, resources={r"/api/*": {"origins": [frontend_url, "http://localhost:3000"]}})

    # ── Block check — called on EVERY @jwt_required() route ────
    from models import User

    @jwt.token_in_blocklist_loader
    def check_if_blocked(jwt_header, jwt_data):
        """
        Return True  → token treated as revoked → 401 returned immediately.
        Return False → token is valid, request proceeds.
        This is called for every protected route automatically.
        """
        user_id = jwt_data.get("sub")
        if not user_id:
            return False
        user = User.query.get(user_id)
        # If user doesn't exist OR is blocked → reject
        return (user is None) or user.is_blocked

    @jwt.revoked_token_loader
    def revoked_token_response(jwt_header, jwt_data):
        return jsonify({
            "error": "Your account has been suspended. Contact the administrator."
        }), 401

    @jwt.invalid_token_loader
    def invalid_token_response(reason):
        return jsonify({"error": f"Invalid token: {reason}"}), 422

    @jwt.expired_token_loader
    def expired_token_response(jwt_header, jwt_data):
        return jsonify({"error": "Session expired. Please log in again."}), 401

    @jwt.unauthorized_loader
    def missing_token_response(reason):
        return jsonify({"error": "Authentication required."}), 401

    # ── Blueprints ─────────────────────────────────────────────
    app.register_blueprint(auth_bp,      url_prefix="/api/auth")
    app.register_blueprint(devices_bp,   url_prefix="/api/devices")
    app.register_blueprint(status_bp,    url_prefix="/api")
    app.register_blueprint(bandwidth_bp, url_prefix="/api/bandwidth")
    app.register_blueprint(admin_bp,     url_prefix="/api/admin")

    # ── DB init ─────────────────────────────────────────────────
    with app.app_context():
        db.create_all()

    return app


if __name__ == "__main__":
    app = create_app()
    app.run(host="0.0.0.0", port=5000, debug=False)
