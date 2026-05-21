// src/components/AddDeviceModal.js

import React, { useState } from "react";
import toast from "react-hot-toast";
import { X, Monitor } from "lucide-react";
import api from "../utils/api";

export default function AddDeviceModal({ onClose, onAdded }) {
  const [deviceName, setDeviceName] = useState("");
  const [loading, setLoading]       = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!deviceName.trim()) { toast.error("Enter a device name"); return; }
    setLoading(true);
    try {
      const res = await api.post("/devices", { device_name: deviceName.trim() });
      onAdded(res.data.device, res.data.config);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to add device");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3><Monitor size={18} /> Add Device</h3>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label>Device Name</label>
            <input
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="e.g. My Laptop, Phone, Office PC"
              autoFocus
              required
            />
            <small>Give it a recognisable name. Max 100 characters.</small>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? "Registering…" : "Register Device"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
