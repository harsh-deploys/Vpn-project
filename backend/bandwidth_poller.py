"""
bandwidth_poller.py
-------------------
Background daemon that runs alongside Gunicorn.
Every 60 seconds it reads `wg show wg0 dump`, matches peers to DB devices,
and inserts a BandwidthSnapshot row for each active peer.

Run as a separate systemd service:
    ExecStart=/opt/vpn-app/venv/bin/python bandwidth_poller.py
"""

import os
import sys
import time
import subprocess
import logging
from datetime import datetime

from dotenv import load_dotenv
load_dotenv()

# We need an app context to use SQLAlchemy outside of a request
sys.path.insert(0, os.path.dirname(__file__))
from app import create_app
from extensions import db
from models import Device, BandwidthSnapshot

POLL_INTERVAL = int(os.getenv("BANDWIDTH_POLL_INTERVAL", 60))  # seconds
WG_INTERFACE  = os.getenv("WG_INTERFACE", "wg0")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [poller] %(levelname)s %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)


def parse_wg_dump() -> dict[str, dict]:
    """
    Run `wg show <iface> dump` and return a dict keyed by public_key.
    Each value has rx_bytes and tx_bytes (cumulative since WireGuard started).
    """
    try:
        result = subprocess.run(
            ["wg", "show", WG_INTERFACE, "dump"],
            capture_output=True, text=True, check=True
        )
    except (subprocess.CalledProcessError, FileNotFoundError) as e:
        log.warning(f"wg show failed: {e}")
        return {}

    peers = {}
    lines = result.stdout.strip().splitlines()
    for line in lines[1:]:          # first line is the interface itself
        parts = line.split("\t")
        if len(parts) >= 7:
            pub_key  = parts[0]
            try:
                rx = int(parts[5])
                tx = int(parts[6])
            except ValueError:
                rx = tx = 0
            peers[pub_key] = {"rx_bytes": rx, "tx_bytes": tx}
    return peers


def poll_once(app):
    """Single poll cycle — called every POLL_INTERVAL seconds."""
    with app.app_context():
        peer_stats = parse_wg_dump()
        if not peer_stats:
            log.debug("No peers found or WireGuard not running.")
            return

        now     = datetime.utcnow()
        devices = Device.query.filter(Device.public_key.in_(peer_stats.keys())).all()

        count = 0
        for device in devices:
            stats = peer_stats.get(device.public_key)
            if not stats:
                continue

            snap = BandwidthSnapshot(
                device_id   = device.id,
                recorded_at = now,
                rx_bytes    = stats["rx_bytes"],
                tx_bytes    = stats["tx_bytes"],
            )
            db.session.add(snap)
            count += 1

        db.session.commit()
        log.info(f"Recorded {count} bandwidth snapshot(s).")


def main():
    log.info(f"Bandwidth poller starting — interval: {POLL_INTERVAL}s, interface: {WG_INTERFACE}")
    app = create_app()

    # Ensure tables exist
    with app.app_context():
        db.create_all()

    while True:
        try:
            poll_once(app)
        except Exception as e:
            log.error(f"Poll error: {e}", exc_info=True)
        time.sleep(POLL_INTERVAL)


if __name__ == "__main__":
    main()
