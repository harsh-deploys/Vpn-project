// src/pages/ServerStatusPage.js

import React, { useEffect, useState, useCallback } from "react";
import {
  ShieldCheck, Server, Wifi, WifiOff, Clock,
  Cpu, MemoryStick, Key, Globe, RefreshCw,
  Activity, Users, Radio
} from "lucide-react";
import api from "../utils/api";

// ── Helpers ───────────────────────────────────────────────────
function StatCard({ icon, label, value, sub, accent }) {
  return (
    <div className="ss-stat-card" style={accent ? { borderColor: accent } : {}}>
      <div className="ss-stat-icon" style={accent ? { color: accent } : {}}>{icon}</div>
      <div className="ss-stat-body">
        <div className="ss-stat-value">{value}</div>
        <div className="ss-stat-label">{label}</div>
        {sub && <div className="ss-stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

function LoadBar({ label, value, max = 100, color = "#4f8ef7" }) {
  const pct = Math.min((value / max) * 100, 100);
  return (
    <div className="ss-loadbar">
      <div className="ss-loadbar-header">
        <span>{label}</span>
        <span style={{ color }}>{value}{typeof max === "number" && max !== 100 ? `/${max}` : "%"}</span>
      </div>
      <div className="ss-loadbar-track">
        <div
          className="ss-loadbar-fill"
          style={{
            width: `${pct}%`,
            background: pct > 80 ? "#ef4444" : pct > 60 ? "#f59e0b" : color,
          }}
        />
      </div>
    </div>
  );
}

function PeerRow({ peer, index }) {
  const online = peer.online;
  return (
    <div className={`ss-peer-row ${online ? "online" : "offline"}`}>
      <div className="ss-peer-left">
        <div className={`ss-peer-dot ${online ? "online" : ""}`} />
        <div>
          <div className="ss-peer-name">
            {peer.device_name || `Peer ${index + 1}`}
          </div>
          <div className="ss-peer-ip">{peer.allowed_ips || "—"}</div>
        </div>
      </div>
      <div className="ss-peer-right">
        <div className="ss-peer-status">{online ? "Connected" : "Idle"}</div>
        {peer.latest_handshake && (
          <div className="ss-peer-hs">Last handshake: {peer.latest_handshake}</div>
        )}
        {peer.transfer && (
          <div className="ss-peer-transfer">{peer.transfer}</div>
        )}
      </div>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────
export default function ServerStatusPage() {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);

  const fetchStatus = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try {
      const res = await api.get("/status");
      setData(res.data);
      setError(null);
      setLastRefresh(new Date());
    } catch (err) {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus(true);
    const interval = setInterval(() => fetchStatus(false), 15000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  if (loading) {
    return (
      <div className="ss-loading">
        <div className="spinner" />
        <p>Fetching server status…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="ss-error">
        <Server size={40} opacity={0.4} />
        <p>{error}</p>
        <button className="btn-primary" onClick={() => fetchStatus(true)}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  const { wireguard, system, vpn_server, total_devices, online_devices } = data;
  const serverOnline = vpn_server === "online";
  const memPct       = system.mem_percent;
  const loadPct      = Math.min((system.load_1m / 2) * 100, 100); // normalise to 2-core

  return (
    <div className="ss-page">

      {/* ── Header ── */}
      <div className="ss-header">
        <div>
          <h2>Server Status</h2>
          <p className="ss-subtitle">
            Live metrics for your WireGuard VPN server.
            {lastRefresh && (
              <span className="ss-refresh-time">
                {" "}· Updated {lastRefresh.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>
        <button className="btn-icon" title="Refresh now" onClick={() => fetchStatus(true)}>
          <RefreshCw size={16} />
        </button>
      </div>

      {/* ── Server health banner ── */}
      <div className={`ss-banner ${serverOnline ? "green" : "red"}`}>
        <div className="ss-banner-dot" />
        <span>
          VPN Server is <strong>{serverOnline ? "Online" : "Offline"}</strong>
          {serverOnline && ` · Uptime ${system.uptime}`}
        </span>
        {!serverOnline && wireguard.error && (
          <span className="ss-banner-err">— {wireguard.error}</span>
        )}
      </div>

      {/* ── Top stat cards ── */}
      <div className="ss-stat-grid">
        <StatCard
          icon={<Radio size={20} />}
          label="WireGuard Interface"
          value={wireguard.interface || "wg0"}
          sub={`Port ${wireguard.port || "51820"}/UDP`}
          accent="#4f8ef7"
        />
        <StatCard
          icon={<Users size={20} />}
          label="Registered Devices"
          value={total_devices}
          sub={`${online_devices} currently connected`}
          accent="#22c55e"
        />
        <StatCard
          icon={<Clock size={20} />}
          label="Server Uptime"
          value={system.uptime}
          sub="Since last reboot"
          accent="#a78bfa"
        />
        <StatCard
          icon={<Activity size={20} />}
          label="CPU Load (1m avg)"
          value={system.load_1m.toFixed(2)}
          sub={`5m: ${system.load_5m.toFixed(2)} · 15m: ${system.load_15m.toFixed(2)}`}
          accent="#f59e0b"
        />
      </div>

      {/* ── System resources ── */}
      <div className="ss-section">
        <h3 className="ss-section-title">
          <Cpu size={16} /> System Resources
        </h3>
        <div className="ss-resources">
          <LoadBar
            label="CPU Load Average (1m)"
            value={system.load_1m.toFixed(2)}
            max={2}
            color="#f59e0b"
          />
          <LoadBar
            label={`Memory Usage — ${system.mem_used_mb} MB / ${system.mem_total_mb} MB`}
            value={memPct}
            max={100}
            color="#4f8ef7"
          />
        </div>
      </div>

      {/* ── WireGuard info ── */}
      <div className="ss-section">
        <h3 className="ss-section-title">
          <Key size={16} /> WireGuard Configuration
        </h3>
        <div className="ss-info-grid">
          <div className="ss-info-row">
            <span className="ss-info-label">Server Public Key</span>
            <code className="ss-info-val ss-pubkey">{wireguard.public_key || "N/A"}</code>
          </div>
          <div className="ss-info-row">
            <span className="ss-info-label">Listen Port</span>
            <code className="ss-info-val">{wireguard.port || "51820"}/UDP</code>
          </div>
          <div className="ss-info-row">
            <span className="ss-info-label">Interface</span>
            <code className="ss-info-val">{wireguard.interface || "wg0"}</code>
          </div>
          <div className="ss-info-row">
            <span className="ss-info-label">Total Peers</span>
            <code className="ss-info-val">{wireguard.peer_count}</code>
          </div>
        </div>
      </div>

      {/* ── Connected peers ── */}
      <div className="ss-section">
        <h3 className="ss-section-title">
          <Globe size={16} /> Your Devices on This Server
        </h3>
        {wireguard.peers && wireguard.peers.length > 0 ? (
          <div className="ss-peer-list">
            {wireguard.peers.map((peer, i) => (
              <PeerRow key={peer.public_key || i} peer={peer} index={i} />
            ))}
          </div>
        ) : (
          <div className="ss-empty-peers">
            <WifiOff size={32} opacity={0.3} />
            <p>No devices are currently registered or connected to this server.</p>
          </div>
        )}
      </div>

    </div>
  );
}
