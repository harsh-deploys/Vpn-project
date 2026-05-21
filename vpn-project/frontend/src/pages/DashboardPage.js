// src/pages/DashboardPage.js

import React, { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
  ShieldCheck, Plus, Trash2, Download, QrCode,
  Wifi, WifiOff, LogOut, RefreshCw, Server,
  Monitor, Activity, Crown
} from "lucide-react";
import { useAuth } from "../utils/AuthContext";
import api from "../utils/api";
import AddDeviceModal from "../components/AddDeviceModal";
import ConfigModal from "../components/ConfigModal";
import QRModal from "../components/QRModal";
import ServerStatusPage from "./ServerStatusPage";
import BandwidthPage from "./BandwidthPage";
import AdminPage from "./AdminPage";

export default function DashboardPage() {
  const { user, logout } = useAuth();
  const [activeTab, setActiveTab]     = useState("devices");
  const [devices, setDevices]         = useState([]);
  const [status, setStatus]           = useState(null);
  const [loadingDevices, setLoading]  = useState(true);
  const [showAdd, setShowAdd]         = useState(false);
  const [configData, setConfigData]   = useState(null);
  const [qrData, setQrData]           = useState(null);
  const [deletingId, setDeletingId]   = useState(null);
  const [downloadingId, setDLId]      = useState(null);
  const [qrLoadingId, setQrLoadingId] = useState(null);

  const fetchDevices = useCallback(async () => {
    try {
      const res = await api.get("/devices");
      setDevices(res.data.devices);
    } catch {
      toast.error("Could not load devices");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await api.get("/status");
      setStatus(res.data);
    } catch {}
  }, []);

  useEffect(() => {
    fetchDevices();
    fetchStatus();
    const interval = setInterval(fetchDevices, 30000);
    return () => clearInterval(interval);
  }, [fetchDevices, fetchStatus]);

  const handleDeviceAdded = (newDevice, config) => {
    setDevices((prev) => [{ ...newDevice, online: false }, ...prev]);
    setConfigData({ deviceName: newDevice.device_name, config });
    toast.success("Device registered!");
  };

  const handleDelete = async (device) => {
    if (!window.confirm(`Remove "${device.device_name}" from VPN?`)) return;
    setDeletingId(device.id);
    try {
      await api.delete(`/devices/${device.id}`);
      setDevices((prev) => prev.filter((d) => d.id !== device.id));
      toast.success("Device removed");
    } catch (err) {
      toast.error(err.response?.data?.error || "Delete failed");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownload = async (device) => {
    setDLId(device.id);
    try {
      const res = await api.get(`/devices/${device.id}/config`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data]));
      const a   = document.createElement("a");
      a.href     = url;
      a.download = `${device.device_name}.conf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Config downloaded — old config is now invalid");
      fetchDevices();
    } catch {
      toast.error("Download failed");
    } finally {
      setDLId(null);
    }
  };

  const handleQR = async (device) => {
    setQrLoadingId(device.id);
    try {
      const res = await api.get(`/devices/${device.id}/qr`);
      setQrData({ deviceName: device.device_name, qr: res.data.qr });
      fetchDevices();
    } catch {
      toast.error("QR generation failed");
    } finally {
      setQrLoadingId(null);
    }
  };

  const navItems = [
    { id: "devices",  label: "Devices",       icon: <Monitor size={18} /> },
    { id: "bandwidth",label: "Bandwidth",      icon: <Activity size={18} /> },
    { id: "server",   label: "Server Status",  icon: <Server size={18} /> },
    ...(user?.is_admin
      ? [{ id: "admin", label: "Admin", icon: <Crown size={18} /> }]
      : []),
  ];

  return (
    <div className="dashboard">
      {/* ── Sidebar ── */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <ShieldCheck size={28} color="#4f8ef7" />
          <span>VPN Manager</span>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeTab === item.id ? "active" : ""}`}
              onClick={() => setActiveTab(item.id)}
            >
              {item.icon} {item.label}
              {item.id === "admin" && (
                <span className="nav-admin-badge">Admin</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <span className="username">{user?.username}</span>
            {user?.is_admin && <span className="adm-crown-badge">Admin</span>}
          </div>
          <button className="btn-icon" title="Logout" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      {/* ── Main content ── */}
      <main className="main-content">

        {/* Stats bar — always visible */}
        <div className="stats-bar">
          <div className="stat-card">
            <span className="stat-num">{devices.length}</span>
            <span className="stat-label">Registered Devices</span>
          </div>
          <div className="stat-card">
            <span className="stat-num">{devices.filter((d) => d.online).length}</span>
            <span className="stat-label">Online Now</span>
          </div>
          <div className="stat-card">
            <span className={`stat-badge ${status?.vpn_server === "online" ? "green" : "red"}`}>
              {status?.vpn_server === "online" ? "● Server Online" : "● Server Offline"}
            </span>
            <span className="stat-label">VPN Server</span>
          </div>
        </div>

        {/* ── Tab: Devices ── */}
        {activeTab === "devices" && (
          <section className="section">
            <div className="section-header">
              <h2>My Devices</h2>
              <div className="header-actions">
                <button className="btn-icon" title="Refresh" onClick={fetchDevices}>
                  <RefreshCw size={16} />
                </button>
                <button className="btn-primary" onClick={() => setShowAdd(true)}>
                  <Plus size={16} /> Add Device
                </button>
              </div>
            </div>

            {loadingDevices ? (
              <div className="empty-state"><div className="spinner" /></div>
            ) : devices.length === 0 ? (
              <div className="empty-state">
                <ShieldCheck size={48} color="#4f8ef7" opacity={0.4} />
                <p>No devices yet. Add your first device to get started.</p>
                <button className="btn-primary" onClick={() => setShowAdd(true)}>
                  <Plus size={16} /> Add Device
                </button>
              </div>
            ) : (
              <div className="device-grid">
                {devices.map((d) => (
                  <div key={d.id} className="device-card">
                    <div className="device-header">
                      <div className="device-name-row">
                        <Monitor size={18} />
                        <span className="device-name">{d.device_name}</span>
                      </div>
                      <span className={`status-badge ${d.online ? "online" : "offline"}`}>
                        {d.online ? <Wifi size={12} /> : <WifiOff size={12} />}
                        {d.online ? "Online" : "Offline"}
                      </span>
                    </div>
                    <div className="device-meta">
                      <div><span>VPN IP</span><code>{d.vpn_ip}</code></div>
                      <div>
                        <span>Added</span>
                        <code>{new Date(d.created_at).toLocaleDateString()}</code>
                      </div>
                      {d.last_connected && (
                        <div>
                          <span>Last seen</span>
                          <code>{new Date(d.last_connected).toLocaleString()}</code>
                        </div>
                      )}
                    </div>
                    <div className="device-actions">
                      <button
                        className="btn-action"
                        onClick={() => handleDownload(d)}
                        disabled={downloadingId === d.id}
                      >
                        <Download size={15} />
                        {downloadingId === d.id ? "…" : "Config"}
                      </button>
                      <button
                        className="btn-action"
                        onClick={() => handleQR(d)}
                        disabled={qrLoadingId === d.id}
                      >
                        <QrCode size={15} />
                        {qrLoadingId === d.id ? "…" : "QR"}
                      </button>
                      <button
                        className="btn-action danger"
                        onClick={() => handleDelete(d)}
                        disabled={deletingId === d.id}
                      >
                        <Trash2 size={15} />
                        {deletingId === d.id ? "…" : "Remove"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === "bandwidth" && <BandwidthPage />}
        {activeTab === "server"    && <ServerStatusPage />}
        {activeTab === "admin"     && user?.is_admin && <AdminPage />}

      </main>

      {/* ── Modals ── */}
      {showAdd && (
        <AddDeviceModal onClose={() => setShowAdd(false)} onAdded={handleDeviceAdded} />
      )}
      {configData && (
        <ConfigModal
          deviceName={configData.deviceName}
          config={configData.config}
          onClose={() => setConfigData(null)}
        />
      )}
      {qrData && (
        <QRModal
          deviceName={qrData.deviceName}
          qr={qrData.qr}
          onClose={() => setQrData(null)}
        />
      )}
    </div>
  );
}
