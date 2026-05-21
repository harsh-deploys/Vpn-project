// src/pages/BandwidthPage.js

import React, { useEffect, useState, useCallback } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, BarChart, Bar
} from "recharts";
import { Download, Upload, Activity, RefreshCw, ChevronDown } from "lucide-react";
import api from "../utils/api";

// ── Formatters ────────────────────────────────────────────────
function fmtBytes(bytes) {
  if (bytes === 0) return "0 B";
  const k     = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i     = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function fmtTime(isoStr) {
  const d = new Date(isoStr);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function fmtDate(isoStr) {
  const d = new Date(isoStr);
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) +
    " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ── Custom Tooltip ─────────────────────────────────────────────
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="bw-tooltip">
      <p className="bw-tooltip-time">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color }}>
          {p.name}: <strong>{fmtBytes(p.value)}</strong>
        </p>
      ))}
    </div>
  );
}

// ── Summary Card ───────────────────────────────────────────────
function SummaryCard({ icon, label, value, color }) {
  return (
    <div className="bw-summary-card" style={{ borderColor: color }}>
      <div className="bw-summary-icon" style={{ color }}>{icon}</div>
      <div>
        <div className="bw-summary-value">{value}</div>
        <div className="bw-summary-label">{label}</div>
      </div>
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────
export default function BandwidthPage() {
  const [summary, setSummary]         = useState([]);
  const [selected, setSelected]       = useState(null);   // device id
  const [chartData, setChartData]     = useState(null);
  const [hours, setHours]             = useState(24);
  const [loadingSummary, setLoadingS] = useState(true);
  const [loadingChart, setLoadingC]   = useState(false);
  const [lastRefresh, setLastRefresh] = useState(null);

  // ── Fetch summary (all devices) ───────────────────────────
  const fetchSummary = useCallback(async () => {
    setLoadingS(true);
    try {
      const res = await api.get("/bandwidth/summary");
      setSummary(res.data.devices || []);
      setLastRefresh(new Date());
      // Auto-select first device if none selected
      if (!selected && res.data.devices?.length > 0) {
        setSelected(res.data.devices[0].device_id);
      }
    } catch {
      /* silently fail */
    } finally {
      setLoadingS(false);
    }
  }, [selected]);

  // ── Fetch chart data for selected device ──────────────────
  const fetchChart = useCallback(async () => {
    if (!selected) return;
    setLoadingC(true);
    try {
      const res = await api.get(`/bandwidth/${selected}?hours=${hours}`);
      const raw = res.data.points || [];

      // Format for Recharts — label x-axis based on hours range
      const formatted = raw.map((p) => ({
        ...p,
        label: hours <= 24 ? fmtTime(p.t) : fmtDate(p.t),
        rx:    p.rx,
        tx:    p.tx,
      }));

      setChartData({
        points:    formatted,
        total_rx:  res.data.total_rx,
        total_tx:  res.data.total_tx,
        device_name: res.data.device_name,
      });
    } catch {
      setChartData(null);
    } finally {
      setLoadingC(false);
    }
  }, [selected, hours]);

  useEffect(() => { fetchSummary(); }, [fetchSummary]);
  useEffect(() => { fetchChart();   }, [fetchChart]);

  // Auto-refresh every 60 seconds
  useEffect(() => {
    const t = setInterval(() => {
      fetchSummary();
      fetchChart();
    }, 60000);
    return () => clearInterval(t);
  }, [fetchSummary, fetchChart]);

  // Totals across all devices
  const totalRx24h = summary.reduce((s, d) => s + (d.rx_24h || 0), 0);
  const totalTx24h = summary.reduce((s, d) => s + (d.tx_24h || 0), 0);
  const totalRx    = summary.reduce((s, d) => s + (d.total_rx || 0), 0);
  const totalTx    = summary.reduce((s, d) => s + (d.total_tx || 0), 0);

  const selectedDevice = summary.find((d) => d.device_id === selected);

  return (
    <div className="bw-page">

      {/* ── Header ── */}
      <div className="bw-header">
        <div>
          <h2>Bandwidth Usage</h2>
          <p className="ss-subtitle">
            Real-time transfer data across all your devices.
            {lastRefresh && (
              <span className="ss-refresh-time">
                {" "}· Updated {lastRefresh.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>
        <button className="btn-icon" onClick={() => { fetchSummary(); fetchChart(); }}>
          <RefreshCw size={16} />
        </button>
      </div>

      {/* ── Global summary cards ── */}
      <div className="bw-summary-row">
        <SummaryCard
          icon={<Download size={18} />}
          label="Total Downloaded (24h)"
          value={fmtBytes(totalRx24h)}
          color="#4f8ef7"
        />
        <SummaryCard
          icon={<Upload size={18} />}
          label="Total Uploaded (24h)"
          value={fmtBytes(totalTx24h)}
          color="#22c55e"
        />
        <SummaryCard
          icon={<Download size={18} />}
          label="All-Time Downloaded"
          value={fmtBytes(totalRx)}
          color="#a78bfa"
        />
        <SummaryCard
          icon={<Activity size={18} />}
          label="Active Devices"
          value={summary.length}
          color="#f59e0b"
        />
      </div>

      {/* ── Per-device summary table ── */}
      <div className="bw-section">
        <h3 className="ss-section-title"><Activity size={15} /> Device Summary (Last 24h)</h3>
        {loadingSummary ? (
          <div className="bw-loading"><div className="spinner" /></div>
        ) : summary.length === 0 ? (
          <div className="bw-empty">
            <p>No bandwidth data yet. Data is recorded every 60 seconds once devices connect.</p>
          </div>
        ) : (
          <div className="bw-table-wrap">
            <table className="bw-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>VPN IP</th>
                  <th><Download size={12} /> Downloaded (24h)</th>
                  <th><Upload size={12} /> Uploaded (24h)</th>
                  <th>Total RX</th>
                  <th>Total TX</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {summary.map((d) => (
                  <tr
                    key={d.device_id}
                    className={selected === d.device_id ? "selected" : ""}
                    onClick={() => setSelected(d.device_id)}
                  >
                    <td className="bw-td-name">{d.device_name}</td>
                    <td><code>{d.vpn_ip}</code></td>
                    <td className="bw-td-rx">{fmtBytes(d.rx_24h)}</td>
                    <td className="bw-td-tx">{fmtBytes(d.tx_24h)}</td>
                    <td>{fmtBytes(d.total_rx)}</td>
                    <td>{fmtBytes(d.total_tx)}</td>
                    <td>
                      <button
                        className="btn-action"
                        onClick={(e) => { e.stopPropagation(); setSelected(d.device_id); }}
                        style={{ fontSize: 11, padding: "4px 8px" }}
                      >
                        View Graph
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Detail chart ── */}
      {selected && (
        <div className="bw-section">
          <div className="bw-chart-header">
            <h3 className="ss-section-title" style={{ margin: 0 }}>
              <Activity size={15} />
              {selectedDevice?.device_name || "Device"} — Transfer History
            </h3>
            {/* Hours selector */}
            <div className="bw-hours-select">
              <select
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                className="bw-select"
              >
                <option value={6}>Last 6 hours</option>
                <option value={24}>Last 24 hours</option>
                <option value={48}>Last 48 hours</option>
                <option value={168}>Last 7 days</option>
              </select>
              <ChevronDown size={14} className="bw-select-icon" />
            </div>
          </div>

          {loadingChart ? (
            <div className="bw-loading"><div className="spinner" /></div>
          ) : !chartData || chartData.points.length === 0 ? (
            <div className="bw-empty">
              <Activity size={36} opacity={0.3} />
              <p>No data for this period. Connect the device and wait 60 seconds for first reading.</p>
            </div>
          ) : (
            <>
              {/* Area chart */}
              <div className="bw-chart-container">
                <p className="bw-chart-label">Data transferred per interval (bytes)</p>
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={chartData.points} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="rxGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#4f8ef7" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#4f8ef7" stopOpacity={0}   />
                      </linearGradient>
                      <linearGradient id="txGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#22c55e" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#22c55e" stopOpacity={0}   />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2e3347" />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#8892a4", fontSize: 11 }}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tickFormatter={(v) => fmtBytes(v)}
                      tick={{ fill: "#8892a4", fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={70}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend
                      formatter={(value) => (
                        <span style={{ color: "#e2e8f0", fontSize: 12 }}>{value}</span>
                      )}
                    />
                    <Area
                      type="monotone"
                      dataKey="rx"
                      name="Downloaded"
                      stroke="#4f8ef7"
                      fill="url(#rxGrad)"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="tx"
                      name="Uploaded"
                      stroke="#22c55e"
                      fill="url(#txGrad)"
                      strokeWidth={2}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              {/* Bar chart — hourly breakdown */}
              {chartData.points.length > 2 && (
                <div className="bw-chart-container" style={{ marginTop: "1.5rem" }}>
                  <p className="bw-chart-label">Download vs Upload comparison</p>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData.points} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#2e3347" />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: "#8892a4", fontSize: 10 }}
                        tickLine={false}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        tickFormatter={(v) => fmtBytes(v)}
                        tick={{ fill: "#8892a4", fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        width={70}
                      />
                      <Tooltip content={<CustomTooltip />} />
                      <Legend
                        formatter={(v) => (
                          <span style={{ color: "#e2e8f0", fontSize: 12 }}>{v}</span>
                        )}
                      />
                      <Bar dataKey="rx" name="Downloaded" fill="#4f8ef7" radius={[3, 3, 0, 0]} maxBarSize={20} />
                      <Bar dataKey="tx" name="Uploaded"   fill="#22c55e" radius={[3, 3, 0, 0]} maxBarSize={20} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
