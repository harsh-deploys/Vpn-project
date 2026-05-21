"""
System status endpoint — returns detailed VPN server and system metrics.
"""

import os
import subprocess
from datetime import datetime, timezone
from flask import Blueprint, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity

from models import User, Device
import wireguard

status_bp = Blueprint("status", __name__)
WG_INTERFACE = os.getenv("WG_INTERFACE", "wg0")


def _uptime_seconds() -> int:
    try:
        with open("/proc/uptime") as f:
            return int(float(f.read().split()[0]))
    except Exception:
        return 0


def _format_uptime(seconds: int) -> str:
    days    = seconds // 86400
    hours   = (seconds % 86400) // 3600
    minutes = (seconds % 3600) // 60
    parts   = []
    if days:    parts.append(f"{days}d")
    if hours:   parts.append(f"{hours}h")
    if minutes: parts.append(f"{minutes}m")
    return " ".join(parts) if parts else "< 1m"


def _wg_interface_stats() -> dict:
    try:
        result = subprocess.run(
            ["wg", "show", WG_INTERFACE],
            capture_output=True, text=True, check=True
        )
        lines = result.stdout.strip().splitlines()
        info, peers, cur_peer = {}, [], None

        for line in lines:
            line = line.strip()
            if line.startswith("interface:"):
                info["interface"] = line.split(":", 1)[1].strip()
            elif line.startswith("public key:"):
                info["public_key"] = line.split(":", 1)[1].strip()
            elif line.startswith("listening port:"):
                info["port"] = line.split(":", 1)[1].strip()
            elif line.startswith("peer:"):
                if cur_peer:
                    peers.append(cur_peer)
                cur_peer = {"public_key": line.split(":", 1)[1].strip()}
            elif cur_peer is not None:
                if line.startswith("endpoint:"):
                    cur_peer["endpoint"] = line.split(":", 1)[1].strip()
                elif line.startswith("allowed ips:"):
                    cur_peer["allowed_ips"] = line.split(":", 1)[1].strip()
                elif line.startswith("latest handshake:"):
                    hs_str = line.split(":", 1)[1].strip()
                    cur_peer["latest_handshake"] = hs_str
                    try:
                        if "second" in hs_str:
                            secs = int(hs_str.split()[0])
                        elif "minute" in hs_str:
                            secs = int(hs_str.split()[0]) * 60
                        elif "hour" in hs_str:
                            secs = int(hs_str.split()[0]) * 3600
                        else:
                            secs = 9999
                        cur_peer["online"] = secs < 180
                    except Exception:
                        cur_peer["online"] = False
                elif line.startswith("transfer:"):
                    cur_peer["transfer"] = line.split(":", 1)[1].strip()

        if cur_peer:
            peers.append(cur_peer)

        info["peers"]      = peers
        info["peer_count"] = len(peers)
        return info

    except subprocess.CalledProcessError:
        return {"error": "WireGuard interface not running"}
    except FileNotFoundError:
        return {"error": "wg command not found"}


def _system_load() -> dict:
    result = {}
    try:
        with open("/proc/loadavg") as f:
            parts = f.read().split()
            result["load_1m"]  = float(parts[0])
            result["load_5m"]  = float(parts[1])
            result["load_15m"] = float(parts[2])
    except Exception:
        result["load_1m"] = result["load_5m"] = result["load_15m"] = 0.0

    try:
        mem = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":")
                mem[k.strip()] = int(v.strip().split()[0])
        total     = mem.get("MemTotal", 0)
        available = mem.get("MemAvailable", 0)
        used      = total - available
        result["mem_total_mb"]  = round(total / 1024)
        result["mem_used_mb"]   = round(used / 1024)
        result["mem_percent"]   = round((used / total * 100) if total else 0, 1)
    except Exception:
        result["mem_total_mb"] = result["mem_used_mb"] = result["mem_percent"] = 0

    return result


@status_bp.route("/status", methods=["GET"])
@jwt_required()
def status():
    user_id = get_jwt_identity()
    user    = User.query.get_or_404(user_id)

    total_devices = Device.query.filter_by(user_id=user_id).count()
    wg_stats      = _wg_interface_stats()
    wg_ok         = "error" not in wg_stats

    user_devices  = Device.query.filter_by(user_id=user_id).all()
    user_pub_keys = {d.public_key: d.device_name for d in user_devices}

    online_count, enriched_peers = 0, []
    if wg_ok:
        for peer in wg_stats.get("peers", []):
            pk = peer.get("public_key", "")
            if pk in user_pub_keys:
                peer["device_name"] = user_pub_keys[pk]
                if peer.get("online"):
                    online_count += 1
                enriched_peers.append(peer)

    uptime_secs = _uptime_seconds()
    sys_load    = _system_load()

    return jsonify({
        "vpn_server":     "online" if wg_ok else "offline",
        "user":           user.to_dict(),
        "total_devices":  total_devices,
        "online_devices": online_count,
        "wireguard": {
            "interface":  wg_stats.get("interface", WG_INTERFACE),
            "public_key": wg_stats.get("public_key", "N/A"),
            "port":       wg_stats.get("port", "51820"),
            "peer_count": wg_stats.get("peer_count", 0),
            "peers":      enriched_peers,
            "error":      wg_stats.get("error"),
        },
        "system": {
            "uptime":         _format_uptime(uptime_secs),
            "uptime_seconds": uptime_secs,
            "load_1m":        sys_load["load_1m"],
            "load_5m":        sys_load["load_5m"],
            "load_15m":       sys_load["load_15m"],
            "mem_total_mb":   sys_load["mem_total_mb"],
            "mem_used_mb":    sys_load["mem_used_mb"],
            "mem_percent":    sys_load["mem_percent"],
        },
    }), 200


@status_bp.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"}), 200
