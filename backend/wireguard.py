"""
WireGuard utility functions:
  - Key pair generation
  - IP allocation within VPN subnet
  - Config file generation (server + client)
  - Live server config sync via wg commands
"""

import os
import subprocess
import ipaddress
import base64
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.serialization import (
    Encoding, PublicFormat, PrivateFormat, NoEncryption
)

from dotenv import load_dotenv
load_dotenv()

WG_INTERFACE        = os.getenv("WG_INTERFACE", "wg0")
WG_SERVER_PUBLIC_IP = os.getenv("WG_SERVER_PUBLIC_IP", "YOUR_IP")
WG_SERVER_PORT      = int(os.getenv("WG_SERVER_PORT", 51820))
WG_CONFIG_PATH      = os.getenv("WG_CONFIG_PATH", "/etc/wireguard/wg0.conf")
WG_SERVER_PUB_KEY_PATH = os.getenv("WG_SERVER_PUBLIC_KEY_PATH", "/etc/wireguard/server_public.key")
WG_VPN_SUBNET       = os.getenv("WG_VPN_SUBNET", "10.8.0.0/24")
WG_DNS              = os.getenv("WG_DNS", "8.8.8.8")

# Reserve .1 for the server
_RESERVED_IPS = {"10.8.0.1"}


# ─────────────────────────────────────────────────────────────
# Key generation
# ─────────────────────────────────────────────────────────────

def generate_keypair() -> tuple[str, str]:
    """Return (private_key_b64, public_key_b64) using X25519."""
    private_key = X25519PrivateKey.generate()
    private_bytes = private_key.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    public_bytes  = private_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    return (
        base64.b64encode(private_bytes).decode(),
        base64.b64encode(public_bytes).decode(),
    )


def get_server_public_key() -> str:
    """Read the server's public key from disk."""
    try:
        return Path(WG_SERVER_PUB_KEY_PATH).read_text().strip()
    except FileNotFoundError:
        raise RuntimeError(
            f"Server public key not found at {WG_SERVER_PUB_KEY_PATH}. "
            "Run the setup script first."
        )


# ─────────────────────────────────────────────────────────────
# IP allocation
# ─────────────────────────────────────────────────────────────

def allocate_vpn_ip(used_ips: list[str]) -> str:
    """
    Find the next free IP in WG_VPN_SUBNET that is not in used_ips or _RESERVED_IPS.
    Raises RuntimeError if the subnet is exhausted.
    """
    network = ipaddress.IPv4Network(WG_VPN_SUBNET, strict=False)
    taken = set(used_ips) | _RESERVED_IPS
    for host in network.hosts():
        ip = str(host)
        if ip not in taken:
            return ip
    raise RuntimeError("VPN subnet exhausted — no free IP addresses available.")


# ─────────────────────────────────────────────────────────────
# Config generation
# ─────────────────────────────────────────────────────────────

def generate_client_config(private_key: str, vpn_ip: str) -> str:
    """Build a WireGuard client .conf string."""
    server_pub = get_server_public_key()
    return (
        f"[Interface]\n"
        f"Address = {vpn_ip}/24\n"
        f"PrivateKey = {private_key}\n"
        f"DNS = {WG_DNS}\n\n"
        f"[Peer]\n"
        f"PublicKey = {server_pub}\n"
        f"Endpoint = {WG_SERVER_PUBLIC_IP}:{WG_SERVER_PORT}\n"
        f"AllowedIPs = 0.0.0.0/0\n"
        f"PersistentKeepalive = 25\n"
    )


# ─────────────────────────────────────────────────────────────
# Live server config management
# ─────────────────────────────────────────────────────────────

def add_peer_to_server(public_key: str, vpn_ip: str) -> None:
    """
    Add a peer to the live WireGuard interface AND persist to wg0.conf.
    Requires the backend to run as root (or via sudo).
    """
    allowed = f"{vpn_ip}/32"

    # Add to live interface
    subprocess.run(
        ["wg", "set", WG_INTERFACE, "peer", public_key, "allowed-ips", allowed],
        check=True, capture_output=True, text=True
    )

    # Persist the running config back to file
    subprocess.run(
        ["wg-quick", "save", WG_INTERFACE],
        check=True, capture_output=True, text=True
    )

    # Also append a [Peer] block if not already present
    _append_peer_block(public_key, allowed)


def remove_peer_from_server(public_key: str) -> None:
    """Remove a peer from the live WireGuard interface and persist."""
    subprocess.run(
        ["wg", "set", WG_INTERFACE, "peer", public_key, "remove"],
        check=True, capture_output=True, text=True
    )
    subprocess.run(
        ["wg-quick", "save", WG_INTERFACE],
        check=True, capture_output=True, text=True
    )
    _remove_peer_block(public_key)


def _append_peer_block(public_key: str, allowed_ips: str) -> None:
    """Append a [Peer] block to wg0.conf if the key is not already there."""
    config_text = Path(WG_CONFIG_PATH).read_text()
    if public_key in config_text:
        return  # already present
    peer_block = f"\n[Peer]\nPublicKey = {public_key}\nAllowedIPs = {allowed_ips}\n"
    with open(WG_CONFIG_PATH, "a") as f:
        f.write(peer_block)


def _remove_peer_block(public_key: str) -> None:
    """Remove a [Peer] block from wg0.conf by matching its public key."""
    lines = Path(WG_CONFIG_PATH).read_text().splitlines(keepends=True)
    new_lines, skip = [], False
    for line in lines:
        if line.strip() == "[Peer]":
            # Look ahead: collect this block
            skip = False
            block = [line]
            continue
        if skip:
            if line.strip().startswith("["):
                skip = False
                new_lines.append(line)
            # else: still in the block to skip
            continue
        if f"PublicKey = {public_key}" in line:
            # The previous [Peer] header is in block — mark for removal
            skip = True
            block = []  # discard buffered [Peer] header
            continue
        if 'block' in dir() and block:
            new_lines.extend(block)
            block = []
        new_lines.append(line)

    Path(WG_CONFIG_PATH).write_text("".join(new_lines))


def get_connected_peers() -> dict[str, dict]:
    """
    Parse `wg show wg0 dump` output.
    Returns dict keyed by public_key with latest_handshake and transfer info.
    """
    try:
        result = subprocess.run(
            ["wg", "show", WG_INTERFACE, "dump"],
            capture_output=True, text=True, check=True
        )
    except subprocess.CalledProcessError:
        return {}

    peers = {}
    lines = result.stdout.strip().splitlines()
    for line in lines[1:]:  # skip server line
        parts = line.split("\t")
        if len(parts) >= 7:
            pub_key = parts[0]
            peers[pub_key] = {
                "endpoint":           parts[2],
                "allowed_ips":        parts[3],
                "latest_handshake":   int(parts[4]),
                "transfer_rx":        int(parts[5]),
                "transfer_tx":        int(parts[6]),
            }
    return peers
