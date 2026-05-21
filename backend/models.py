"""
SQLAlchemy models — Users, Devices, ConnectionLogs, BandwidthSnapshots
"""

import uuid
from datetime import datetime
from extensions import db


def gen_uuid():
    return str(uuid.uuid4())


class User(db.Model):
    __tablename__ = "users"

    id            = db.Column(db.String(36), primary_key=True, default=gen_uuid)
    username      = db.Column(db.String(50),  unique=True, nullable=False)
    email         = db.Column(db.String(100), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    is_admin      = db.Column(db.Boolean, default=False)   # ← NEW
    is_blocked    = db.Column(db.Boolean, default=False)   # ← NEW
    created_at    = db.Column(db.DateTime, default=datetime.utcnow)
    last_login    = db.Column(db.DateTime, nullable=True)

    devices = db.relationship("Device", backref="owner", lazy=True, cascade="all, delete-orphan")

    def to_dict(self, admin_view=False):
        base = {
            "id":           self.id,
            "username":     self.username,
            "email":        self.email,
            "is_admin":     self.is_admin,
            "is_blocked":   self.is_blocked,
            "created_at":   self.created_at.isoformat(),
            "last_login":   self.last_login.isoformat() if self.last_login else None,
            "device_count": len(self.devices),
        }
        return base


class Device(db.Model):
    __tablename__ = "devices"

    id             = db.Column(db.String(36), primary_key=True, default=gen_uuid)
    user_id        = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False)
    device_name    = db.Column(db.String(100), nullable=False)
    public_key     = db.Column(db.String(255), unique=True, nullable=False)
    vpn_ip         = db.Column(db.String(20),  unique=True, nullable=False)
    created_at     = db.Column(db.DateTime, default=datetime.utcnow)
    last_connected = db.Column(db.DateTime, nullable=True)
    is_active      = db.Column(db.Boolean, default=True)

    logs       = db.relationship("ConnectionLog",    backref="device", lazy=True, cascade="all, delete-orphan")
    bandwidth  = db.relationship("BandwidthSnapshot", backref="device", lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id":             self.id,
            "device_name":    self.device_name,
            "vpn_ip":         self.vpn_ip,
            "user_id":        self.user_id,
            "created_at":     self.created_at.isoformat(),
            "last_connected": self.last_connected.isoformat() if self.last_connected else None,
            "is_active":      self.is_active,
        }


class ConnectionLog(db.Model):
    __tablename__ = "connection_logs"

    id              = db.Column(db.String(36), primary_key=True, default=gen_uuid)
    device_id       = db.Column(db.String(36), db.ForeignKey("devices.id"), nullable=False)
    connection_time = db.Column(db.DateTime, default=datetime.utcnow)
    ip_address      = db.Column(db.String(50), nullable=True)
    action          = db.Column(db.String(20), nullable=False)  # connect | disconnect

    def to_dict(self):
        return {
            "id":              self.id,
            "device_id":       self.device_id,
            "connection_time": self.connection_time.isoformat(),
            "ip_address":      self.ip_address,
            "action":          self.action,
        }


class BandwidthSnapshot(db.Model):
    """
    Periodic snapshots of cumulative WireGuard transfer bytes per device.
    The poller (bandwidth_poller.py) inserts one row every 60 seconds.
    The API returns delta (bytes transferred in each interval) for graphing.
    """
    __tablename__ = "bandwidth_snapshots"

    id         = db.Column(db.String(36), primary_key=True, default=gen_uuid)
    device_id  = db.Column(db.String(36), db.ForeignKey("devices.id"), nullable=False)
    recorded_at = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    rx_bytes   = db.Column(db.BigInteger, default=0)   # cumulative received
    tx_bytes   = db.Column(db.BigInteger, default=0)   # cumulative sent

    def to_dict(self):
        return {
            "recorded_at": self.recorded_at.isoformat(),
            "rx_bytes":    self.rx_bytes,
            "tx_bytes":    self.tx_bytes,
        }
