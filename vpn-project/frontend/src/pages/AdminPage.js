// src/pages/AdminPage.js

import React, { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
  Users, Monitor, ShieldCheck, ShieldOff, Trash2,
  TrendingUp, RefreshCw, Activity, Download, Upload,
  Crown, AlertTriangle, Search
} from "lucide-react";
import api from "../utils/api";
import { useAuth } from "../utils/AuthContext";

// ── Helpers ───────────────────────────────────────────────────
function fmtBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024, sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function StatCard({ icon, label, value, color = "#4f8ef7", sub }) {
  return (
    <div className="adm-stat-card" style={{ borderColor: color }}>
      <div className="adm-stat-icon" style={{ color }}>{icon}</div>
      <div>
        <div className="adm-stat-value">{value}</div>
        <div className="adm-stat-label">{label}</div>
        {sub && <div className="adm-stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────
export default function AdminPage() {
  const { user: me } = useAuth();
  const [tab, setTab]             = useState("overview");
  const [overview, setOverview]   = useState(null);
  const [users, setUsers]         = useState([]);
  const [devices, setDevices]     = useState([]);
  const [bwData, setBwData]       = useState([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState("");

  // ── Fetch helpers ─────────────────────────────────────────
  const fetchOverview = useCallback(async () => {
    try {
      const res = await api.get("/admin/overview");
      setOverview(res.data);
    } catch { toast.error("Failed to load overview"); }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await api.get("/admin/users");
      setUsers(res.data.users);
    } catch { toast.error("Failed to load users"); }
  }, []);

  const fetchDevices = useCallback(async () => {
    try {
      const res = await api.get("/admin/devices");
      setDevices(res.data.devices);
    } catch { toast.error("Failed to load devices"); }
  }, []);

  const fetchBandwidth = useCallback(async () => {
    try {
      const res = await api.get("/admin/bandwidth");
      setBwData(res.data.users);
    } catch { toast.error("Failed to load bandwidth"); }
  }, []);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([fetchOverview(), fetchUsers(), fetchDevices(), fetchBandwidth()]);
    setLoading(false);
  }, [fetchOverview, fetchUsers, fetchDevices, fetchBandwidth]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // ── Actions ───────────────────────────────────────────────
  const toggleBlock = async (user) => {
    const action = user.is_blocked ? "Unblock" : "Block";
    if (!window.confirm(`${action} "${user.username}"?`)) return;
    try {
      const res = await api.put(`/admin/users/${user.id}/block`);
      toast.success(res.data.message);
      fetchUsers();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed");
    }
  };

  const deleteUser = async (user) => {
    if (!window.confirm(`Permanently delete "${user.username}" and ALL their devices?`)) return;
    try {
      await api.delete(`/admin/users/${user.id}`);
      toast.success("User deleted");
      fetchUsers(); fetchDevices(); fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed");
    }
  };

  const forceDeleteDevice = async (device) => {
    if (!window.confirm(`Remove device "${device.device_name}"?`)) return;
    try {
      await api.delete(`/admin/devices/${device.id}`);
      toast.success("Device removed");
      fetchDevices(); fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed");
    }
  };

  const promoteUser = async (user) => {
    if (!window.confirm(`Make "${user.username}" an admin?`)) return;
    try {
      await api.post(`/admin/users/${user.id}/promote`);
      toast.success(`${user.username} is now an admin`);
      fetchUsers();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed");
    }
  };

  // ── Filtered lists ────────────────────────────────────────
  const filteredUsers   = users.filter((u) =>
    u.username.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase())
  );
  const filteredDevices = devices.filter((d) =>
    d.device_name.toLowerCase().includes(search.toLowerCase()) ||
    (d.username || "").toLowerCase().includes(search.toLowerCase())
  );

  if (!me?.is_admin) {
    return (
      <div className="adm-denied">
        <AlertTriangle size={48} color="#ef4444" />
        <h3>Access Denied</h3>
        <p>You need admin privileges to view this page.</p>
      </div>
    );
  }

  return (
    <div className="adm-page">

      {/* ── Header ── */}
      <div className="adm-header">
        <div>
          <h2><Crown size={18} style={{ marginRight: 8, color: "#f59e0b" }} />Admin Dashboard</h2>
          <p className="ss-subtitle">Full control over users, devices and server activity.</p>
        </div>
        <button className="btn-icon" onClick={fetchAll}><RefreshCw size={16} /></button>
      </div>

      {/* ── Tab bar ── */}
      <div className="adm-tabs">
        {["overview", "users", "devices", "bandwidth"].map((t) => (
          <button
            key={t}
            className={`adm-tab ${tab === t ? "active" : ""}`}
            onClick={() => setTab(t)}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bw-loading"><div className="spinner" /></div>
      ) : (
        <>
          {/* ════════════════════ OVERVIEW ════════════════════ */}
          {tab === "overview" && overview && (
            <div className="adm-overview">
              <div className="adm-stat-grid">
                <StatCard icon={<Users size={20} />}   label="Total Users"      value={overview.total_users}    color="#4f8ef7" />
                <StatCard icon={<Monitor size={20} />} label="Total Devices"    value={overview.total_devices}  color="#22c55e" />
                <StatCard icon={<Activity size={20}/>} label="Online Now"       value={overview.online_now}     color="#a78bfa" />
                <StatCard icon={<Users size={20} />}   label="New Users (7d)"   value={overview.new_users_7d}   color="#f59e0b" />
                <StatCard icon={<ShieldOff size={20}/>}label="Blocked Users"    value={overview.blocked_users}  color="#ef4444" />
                <StatCard
                  icon={<Download size={20} />}
                  label="Server Total RX"
                  value={fmtBytes(overview.total_rx)}
                  color="#4f8ef7"
                  sub="All time"
                />
                <StatCard
                  icon={<Upload size={20} />}
                  label="Server Total TX"
                  value={fmtBytes(overview.total_tx)}
                  color="#22c55e"
                  sub="All time"
                />
              </div>

              {/* Quick user list */}
              <div className="adm-section">
                <h3 className="ss-section-title"><Users size={14} /> Recent Users</h3>
                <div className="adm-quick-list">
                  {users.slice(0, 6).map((u) => (
                    <div key={u.id} className="adm-quick-row">
                      <div className="adm-quick-left">
                        <div className={`adm-avatar ${u.is_admin ? "admin" : ""}`}>
                          {u.username[0].toUpperCase()}
                        </div>
                        <div>
                          <div className="adm-quick-name">
                            {u.username}
                            {u.is_admin && <span className="adm-crown-badge">Admin</span>}
                          </div>
                          <div className="adm-quick-email">{u.email}</div>
                        </div>
                      </div>
                      <div className="adm-quick-right">
                        <span className={`adm-status-badge ${u.is_blocked ? "blocked" : "active"}`}>
                          {u.is_blocked ? "Blocked" : "Active"}
                        </span>
                        <span className="adm-device-count">{u.device_count} device{u.device_count !== 1 ? "s" : ""}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ════════════════════ USERS ════════════════════════ */}
          {tab === "users" && (
            <div className="adm-section">
              <div className="adm-search-bar">
                <Search size={15} />
                <input
                  placeholder="Search users by name or email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="adm-search-input"
                />
              </div>
              <div className="adm-table-wrap">
                <table className="bw-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Email</th>
                      <th>Devices</th>
                      <th>Joined</th>
                      <th>Last Login</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="adm-user-cell">
                            <div className={`adm-avatar sm ${u.is_admin ? "admin" : ""}`}>
                              {u.username[0].toUpperCase()}
                            </div>
                            <span>
                              {u.username}
                              {u.is_admin && <span className="adm-crown-badge">Admin</span>}
                              {u.id === me.id && <span className="adm-you-badge">You</span>}
                            </span>
                          </div>
                        </td>
                        <td className="adm-muted">{u.email}</td>
                        <td>{u.device_count}</td>
                        <td className="adm-muted">{new Date(u.created_at).toLocaleDateString()}</td>
                        <td className="adm-muted">
                          {u.last_login ? new Date(u.last_login).toLocaleDateString() : "Never"}
                        </td>
                        <td>
                          <span className={`adm-status-badge ${u.is_blocked ? "blocked" : "active"}`}>
                            {u.is_blocked ? "Blocked" : "Active"}
                          </span>
                        </td>
                        <td>
                          <div className="adm-action-row">
                            {u.id !== me.id && !u.is_admin && (
                              <>
                                <button
                                  className={`btn-action ${u.is_blocked ? "" : "danger"}`}
                                  onClick={() => toggleBlock(u)}
                                  title={u.is_blocked ? "Unblock" : "Block"}
                                >
                                  {u.is_blocked
                                    ? <><ShieldCheck size={13} /> Unblock</>
                                    : <><ShieldOff size={13} />  Block</>
                                  }
                                </button>
                                <button
                                  className="btn-action"
                                  onClick={() => promoteUser(u)}
                                  title="Make admin"
                                >
                                  <Crown size={13} />
                                </button>
                                <button
                                  className="btn-action danger"
                                  onClick={() => deleteUser(u)}
                                  title="Delete user"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════════════════════ DEVICES ══════════════════════ */}
          {tab === "devices" && (
            <div className="adm-section">
              <div className="adm-search-bar">
                <Search size={15} />
                <input
                  placeholder="Search devices by name or owner…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="adm-search-input"
                />
              </div>
              <div className="adm-table-wrap">
                <table className="bw-table">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>Owner</th>
                      <th>VPN IP</th>
                      <th>Registered</th>
                      <th>Last Connected</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDevices.map((d) => (
                      <tr key={d.id}>
                        <td className="adm-device-name-cell">
                          <Monitor size={14} style={{ marginRight: 6, opacity: 0.6 }} />
                          {d.device_name}
                        </td>
                        <td className="adm-muted">{d.username}</td>
                        <td><code>{d.vpn_ip}</code></td>
                        <td className="adm-muted">{new Date(d.created_at).toLocaleDateString()}</td>
                        <td className="adm-muted">
                          {d.last_connected
                            ? new Date(d.last_connected).toLocaleDateString()
                            : "Never"}
                        </td>
                        <td>
                          <button
                            className="btn-action danger"
                            onClick={() => forceDeleteDevice(d)}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════════════════════ BANDWIDTH ════════════════════ */}
          {tab === "bandwidth" && (
            <div className="adm-section">
              <h3 className="ss-section-title"><TrendingUp size={14} /> Bandwidth by User (Last 24h)</h3>
              {bwData.length === 0 ? (
                <div className="bw-empty"><p>No bandwidth data recorded yet.</p></div>
              ) : (
                <div className="adm-table-wrap">
                  <table className="bw-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Devices</th>
                        <th><Download size={12} /> Downloaded (24h)</th>
                        <th><Upload size={12} /> Uploaded (24h)</th>
                        <th>Total (24h)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bwData.map((u) => (
                        <tr key={u.user_id}>
                          <td className="adm-user-cell">
                            <div className="adm-avatar sm">
                              {u.username[0].toUpperCase()}
                            </div>
                            {u.username}
                          </td>
                          <td>{u.device_count}</td>
                          <td className="bw-td-rx">{fmtBytes(u.rx_24h)}</td>
                          <td className="bw-td-tx">{fmtBytes(u.tx_24h)}</td>
                          <td>
                            <div className="adm-bw-bar-wrap">
                              <span>{fmtBytes(u.rx_24h + u.tx_24h)}</span>
                              <div className="adm-bw-bar">
                                <div
                                  className="adm-bw-fill"
                                  style={{
                                    width: `${Math.min(
                                      ((u.rx_24h + u.tx_24h) /
                                        Math.max(...bwData.map((x) => x.rx_24h + x.tx_24h), 1)) * 100,
                                      100
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
