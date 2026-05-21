"""
Admin routes — only accessible by users with is_admin=True
  GET    /api/admin/overview          — global stats
  GET    /api/admin/users             — all users
  PUT    /api/admin/users/<id>/block  — block/unblock user
  DELETE /api/admin/users/<id>        — delete user + all devices
  GET    /api/admin/devices           — all devices across all users
  DELETE /api/admin/devices/<id>      — force-remove any device
  GET    /api/admin/bandwidth         — server-wide bandwidth totals
  POST   /api/admin/promote/<id>      — make user admin
"""

from datetime import datetime, timedelta
from functools import wraps

from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required, get_jwt_identity

from extensions import db
from models import User, Device, BandwidthSnapshot, ConnectionLog
import wireguard

admin_bp = Blueprint("admin", __name__)


# ── Admin guard decorator ──────────────────────────────────────
def admin_required(fn):
    @wraps(fn)
    @jwt_required()
    def wrapper(*args, **kwargs):
        user_id = get_jwt_identity()
        user    = User.query.get(user_id)
        if not user or not user.is_admin:
            return jsonify({"error": "Admin access required"}), 403
        return fn(*args, **kwargs)
    return wrapper


# ── Overview ───────────────────────────────────────────────────
@admin_bp.route("/overview", methods=["GET"])
@admin_required
def overview():
    total_users   = User.query.count()
    total_devices = Device.query.count()
    active_devices= Device.query.filter_by(is_active=True).count()
    blocked_users = User.query.filter_by(is_blocked=True).count()
    new_users_7d  = User.query.filter(
        User.created_at >= datetime.utcnow() - timedelta(days=7)
    ).count()

    # Server-wide bandwidth totals (latest snapshot per device)
    total_rx = total_tx = 0
    devices = Device.query.all()
    for device in devices:
        snap = (
            BandwidthSnapshot.query
            .filter_by(device_id=device.id)
            .order_by(BandwidthSnapshot.recorded_at.desc())
            .first()
        )
        if snap:
            total_rx += snap.rx_bytes
            total_tx += snap.tx_bytes

    # Online peers from WireGuard
    try:
        peers      = wireguard.get_connected_peers()
        online_now = sum(
            1 for p in peers.values()
            if p.get("latest_handshake", 0) > 0 and
               (__import__("time").time() - p["latest_handshake"]) < 180
        )
    except Exception:
        online_now = 0

    return jsonify({
        "total_users":    total_users,
        "total_devices":  total_devices,
        "active_devices": active_devices,
        "blocked_users":  blocked_users,
        "new_users_7d":   new_users_7d,
        "online_now":     online_now,
        "total_rx":       total_rx,
        "total_tx":       total_tx,
    }), 200


# ── Users list ─────────────────────────────────────────────────
@admin_bp.route("/users", methods=["GET"])
@admin_required
def list_users():
    users = User.query.order_by(User.created_at.desc()).all()
    return jsonify({"users": [u.to_dict() for u in users]}), 200


# ── Block / unblock user ───────────────────────────────────────
@admin_bp.route("/users/<user_id>/block", methods=["PUT"])
@admin_required
def toggle_block(user_id):
    me   = get_jwt_identity()
    user = User.query.get_or_404(user_id)

    if user.id == me:
        return jsonify({"error": "Cannot block yourself"}), 400
    if user.is_admin:
        return jsonify({"error": "Cannot block another admin"}), 400

    user.is_blocked = not user.is_blocked
    db.session.commit()
    action = "blocked" if user.is_blocked else "unblocked"
    return jsonify({"message": f"User {action}", "is_blocked": user.is_blocked}), 200


# ── Delete user ────────────────────────────────────────────────
@admin_bp.route("/users/<user_id>", methods=["DELETE"])
@admin_required
def delete_user(user_id):
    me   = get_jwt_identity()
    user = User.query.get_or_404(user_id)

    if user.id == me:
        return jsonify({"error": "Cannot delete yourself"}), 400
    if user.is_admin:
        return jsonify({"error": "Cannot delete another admin"}), 400

    # Remove all WireGuard peers for this user
    for device in user.devices:
        try:
            wireguard.remove_peer_from_server(device.public_key)
        except Exception:
            pass

    db.session.delete(user)
    db.session.commit()
    return jsonify({"message": "User and all their devices deleted"}), 200


# ── Promote to admin ───────────────────────────────────────────
@admin_bp.route("/users/<user_id>/promote", methods=["POST"])
@admin_required
def promote_user(user_id):
    user = User.query.get_or_404(user_id)
    user.is_admin = True
    db.session.commit()
    return jsonify({"message": f"{user.username} is now an admin"}), 200


# ── All devices ────────────────────────────────────────────────
@admin_bp.route("/devices", methods=["GET"])
@admin_required
def list_all_devices():
    devices = Device.query.order_by(Device.created_at.desc()).all()

    # Enrich with owner username
    result = []
    for d in devices:
        info = d.to_dict()
        info["username"] = d.owner.username if d.owner else "unknown"
        result.append(info)

    return jsonify({"devices": result}), 200


# ── Force-remove any device ────────────────────────────────────
@admin_bp.route("/devices/<device_id>", methods=["DELETE"])
@admin_required
def force_delete_device(device_id):
    device = Device.query.get_or_404(device_id)
    try:
        wireguard.remove_peer_from_server(device.public_key)
    except Exception:
        pass
    db.session.delete(device)
    db.session.commit()
    return jsonify({"message": "Device removed"}), 200


# ── Server-wide bandwidth (last 24h per user) ──────────────────
@admin_bp.route("/bandwidth", methods=["GET"])
@admin_required
def admin_bandwidth():
    since   = datetime.utcnow() - timedelta(hours=24)
    users   = User.query.all()
    result  = []

    for user in users:
        rx_total = tx_total = 0
        for device in user.devices:
            latest = (
                BandwidthSnapshot.query
                .filter_by(device_id=device.id)
                .order_by(BandwidthSnapshot.recorded_at.desc())
                .first()
            )
            first_24h = (
                BandwidthSnapshot.query
                .filter(
                    BandwidthSnapshot.device_id == device.id,
                    BandwidthSnapshot.recorded_at >= since,
                )
                .order_by(BandwidthSnapshot.recorded_at.asc())
                .first()
            )
            if latest and first_24h:
                rx_total += max(latest.rx_bytes - first_24h.rx_bytes, 0)
                tx_total += max(latest.tx_bytes - first_24h.tx_bytes, 0)

        result.append({
            "user_id":      user.id,
            "username":     user.username,
            "device_count": len(user.devices),
            "rx_24h":       rx_total,
            "tx_24h":       tx_total,
        })

    result.sort(key=lambda x: x["rx_24h"] + x["tx_24h"], reverse=True)
    return jsonify({"users": result}), 200
