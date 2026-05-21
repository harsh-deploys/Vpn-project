"""
Bandwidth routes
  GET /api/bandwidth/<device_id>?hours=24   — time-series data for one device
  GET /api/bandwidth/summary                — totals for all user devices
"""

from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from sqlalchemy import func

from extensions import db
from models import Device, BandwidthSnapshot

bandwidth_bp = Blueprint("bandwidth", __name__)


def _deltas(snapshots: list) -> list[dict]:
    """
    Convert a list of cumulative BandwidthSnapshot rows into per-interval deltas.
    WireGuard counters reset when the interface restarts, so we clamp negative
    deltas to zero.
    """
    if not snapshots:
        return []

    points = []
    for i, snap in enumerate(snapshots):
        if i == 0:
            # First point — no previous to diff against, emit zeros
            points.append({
                "t":  snap.recorded_at.isoformat(),
                "rx": 0,
                "tx": 0,
            })
        else:
            prev = snapshots[i - 1]
            rx_delta = max(snap.rx_bytes - prev.rx_bytes, 0)
            tx_delta = max(snap.tx_bytes - prev.tx_bytes, 0)
            points.append({
                "t":  snap.recorded_at.isoformat(),
                "rx": rx_delta,
                "tx": tx_delta,
            })
    return points


@bandwidth_bp.route("/<device_id>", methods=["GET"])
@jwt_required()
def device_bandwidth(device_id):
    user_id = get_jwt_identity()
    device  = Device.query.filter_by(id=device_id, user_id=user_id).first_or_404()

    hours = int(request.args.get("hours", 24))
    hours = min(hours, 168)   # cap at 7 days
    since = datetime.utcnow() - timedelta(hours=hours)

    snapshots = (
        BandwidthSnapshot.query
        .filter(
            BandwidthSnapshot.device_id == device.id,
            BandwidthSnapshot.recorded_at >= since,
        )
        .order_by(BandwidthSnapshot.recorded_at.asc())
        .all()
    )

    # Latest cumulative totals
    latest = snapshots[-1] if snapshots else None
    total_rx = latest.rx_bytes if latest else 0
    total_tx = latest.tx_bytes if latest else 0

    return jsonify({
        "device_id":   device.id,
        "device_name": device.device_name,
        "hours":       hours,
        "points":      _deltas(snapshots),
        "total_rx":    total_rx,
        "total_tx":    total_tx,
    }), 200


@bandwidth_bp.route("/summary", methods=["GET"])
@jwt_required()
def bandwidth_summary():
    """Return per-device totals and last-24h usage for all user devices."""
    user_id = get_jwt_identity()
    devices = Device.query.filter_by(user_id=user_id).all()
    since   = datetime.utcnow() - timedelta(hours=24)

    result = []
    for device in devices:
        # Latest snapshot for total
        latest = (
            BandwidthSnapshot.query
            .filter_by(device_id=device.id)
            .order_by(BandwidthSnapshot.recorded_at.desc())
            .first()
        )

        # First snapshot in last 24h for delta
        first_24h = (
            BandwidthSnapshot.query
            .filter(
                BandwidthSnapshot.device_id == device.id,
                BandwidthSnapshot.recorded_at >= since,
            )
            .order_by(BandwidthSnapshot.recorded_at.asc())
            .first()
        )

        total_rx = latest.rx_bytes    if latest    else 0
        total_tx = latest.tx_bytes    if latest    else 0
        rx_24h   = max((latest.rx_bytes - first_24h.rx_bytes), 0) if latest and first_24h else 0
        tx_24h   = max((latest.tx_bytes - first_24h.tx_bytes), 0) if latest and first_24h else 0

        result.append({
            "device_id":   device.id,
            "device_name": device.device_name,
            "vpn_ip":      device.vpn_ip,
            "total_rx":    total_rx,
            "total_tx":    total_tx,
            "rx_24h":      rx_24h,
            "tx_24h":      tx_24h,
        })

    return jsonify({"devices": result}), 200
