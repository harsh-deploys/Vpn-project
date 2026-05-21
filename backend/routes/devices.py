"""
Device management routes:
  GET    /api/devices          — list user's devices
  POST   /api/devices          — register a new device
  DELETE /api/devices/<id>     — remove a device
  GET    /api/devices/<id>/config   — download WireGuard config
  GET    /api/devices/<id>/qr       — get config as QR code PNG (base64)
"""

import io
import base64
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify, Response
from flask_jwt_extended import jwt_required, get_jwt_identity

from extensions import db
from models import Device, User, ConnectionLog
import wireguard

try:
    import qrcode
    HAS_QR = True
except ImportError:
    HAS_QR = False

devices_bp = Blueprint("devices", __name__)


# ─────────────────────────────────────────────────────────────
# List devices
# ─────────────────────────────────────────────────────────────
@devices_bp.route("", methods=["GET"])
@jwt_required()
def list_devices():
    user_id = get_jwt_identity()
    devices = Device.query.filter_by(user_id=user_id).order_by(Device.created_at.desc()).all()

    # Enrich with live WireGuard handshake data
    try:
        peer_status = wireguard.get_connected_peers()
    except Exception:
        peer_status = {}

    result = []
    for d in devices:
        info = d.to_dict()
        peer = peer_status.get(d.public_key, {})
        hs = peer.get("latest_handshake", 0)
        # Considered "online" if handshake within last 3 minutes
        info["online"] = hs > 0 and (datetime.now(timezone.utc).timestamp() - hs) < 180
        result.append(info)

    return jsonify({"devices": result}), 200


# ─────────────────────────────────────────────────────────────
# Register device
# ─────────────────────────────────────────────────────────────
@devices_bp.route("", methods=["POST"])
@jwt_required()
def register_device():
    user_id = get_jwt_identity()
    data = request.get_json()
    device_name = data.get("device_name", "").strip()

    if not device_name:
        return jsonify({"error": "device_name is required"}), 400

    if len(device_name) > 100:
        return jsonify({"error": "device_name too long (max 100 chars)"}), 400

    # Collect used IPs to avoid collisions
    used_ips = [d.vpn_ip for d in Device.query.with_entities(Device.vpn_ip).all()]

    try:
        vpn_ip = wireguard.allocate_vpn_ip(used_ips)
        private_key, public_key = wireguard.generate_keypair()
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    device = Device(
        user_id=user_id,
        device_name=device_name,
        public_key=public_key,
        vpn_ip=vpn_ip,
    )
    db.session.add(device)

    try:
        wireguard.add_peer_to_server(public_key, vpn_ip)
    except Exception as e:
        db.session.rollback()
        return jsonify({"error": f"Failed to update WireGuard server: {str(e)}"}), 500

    db.session.commit()

    # Build config string — private key only returned here, never stored
    config = wireguard.generate_client_config(private_key, vpn_ip)

    return jsonify({
        "device": device.to_dict(),
        "config": config,
        "message": "Device registered. Download or copy the config now — the private key will not be shown again.",
    }), 201


# ─────────────────────────────────────────────────────────────
# Delete device
# ─────────────────────────────────────────────────────────────
@devices_bp.route("/<device_id>", methods=["DELETE"])
@jwt_required()
def delete_device(device_id):
    user_id = get_jwt_identity()
    device = Device.query.filter_by(id=device_id, user_id=user_id).first_or_404()

    try:
        wireguard.remove_peer_from_server(device.public_key)
    except Exception as e:
        return jsonify({"error": f"Failed to remove peer from WireGuard: {str(e)}"}), 500

    db.session.delete(device)
    db.session.commit()
    return jsonify({"message": "Device removed successfully"}), 200


# ─────────────────────────────────────────────────────────────
# Download config (re-generate requires stored public key + fresh priv key)
# NOTE: Because private keys are never stored, downloading config again
#       generates a NEW key pair and updates the server peer.
# ─────────────────────────────────────────────────────────────
@devices_bp.route("/<device_id>/config", methods=["GET"])
@jwt_required()
def download_config(device_id):
    user_id = get_jwt_identity()
    device = Device.query.filter_by(id=device_id, user_id=user_id).first_or_404()

    private_key, public_key = wireguard.generate_keypair()

    # Remove old peer, add new one with fresh key
    try:
        wireguard.remove_peer_from_server(device.public_key)
        wireguard.add_peer_to_server(public_key, device.vpn_ip)
    except Exception as e:
        return jsonify({"error": f"WireGuard update failed: {str(e)}"}), 500

    device.public_key = public_key
    db.session.commit()

    config = wireguard.generate_client_config(private_key, device.vpn_ip)

    return Response(
        config,
        mimetype="text/plain",
        headers={"Content-Disposition": f'attachment; filename="{device.device_name}.conf"'},
    )


# ─────────────────────────────────────────────────────────────
# QR code
# ─────────────────────────────────────────────────────────────
@devices_bp.route("/<device_id>/qr", methods=["GET"])
@jwt_required()
def get_qr(device_id):
    if not HAS_QR:
        return jsonify({"error": "qrcode library not installed"}), 501

    user_id = get_jwt_identity()
    device = Device.query.filter_by(id=device_id, user_id=user_id).first_or_404()

    # Generate fresh config for QR
    private_key, public_key = wireguard.generate_keypair()
    try:
        wireguard.remove_peer_from_server(device.public_key)
        wireguard.add_peer_to_server(public_key, device.vpn_ip)
    except Exception as e:
        return jsonify({"error": f"WireGuard update failed: {str(e)}"}), 500

    device.public_key = public_key
    db.session.commit()

    config = wireguard.generate_client_config(private_key, device.vpn_ip)

    img = qrcode.make(config)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode()

    return jsonify({"qr": f"data:image/png;base64,{encoded}"}), 200


# ─────────────────────────────────────────────────────────────
# Connection logs
# ─────────────────────────────────────────────────────────────
@devices_bp.route("/<device_id>/logs", methods=["GET"])
@jwt_required()
def get_logs(device_id):
    user_id = get_jwt_identity()
    device = Device.query.filter_by(id=device_id, user_id=user_id).first_or_404()
    logs = (
        ConnectionLog.query
        .filter_by(device_id=device.id)
        .order_by(ConnectionLog.connection_time.desc())
        .limit(50)
        .all()
    )
    return jsonify({"logs": [l.to_dict() for l in logs]}), 200
