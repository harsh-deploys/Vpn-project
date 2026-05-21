// src/components/ConfigModal.js

import React from "react";
import toast from "react-hot-toast";
import { X, Copy, Download, AlertTriangle } from "lucide-react";

export default function ConfigModal({ deviceName, config, onClose }) {
  const copy = () => {
    navigator.clipboard.writeText(config);
    toast.success("Copied to clipboard");
  };

  const download = () => {
    const blob = new Blob([config], { type: "text/plain" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `${deviceName}.conf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>WireGuard Config — {deviceName}</h3>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="warning-banner">
          <AlertTriangle size={16} />
          <span>Save this config now. The private key will not be shown again.</span>
        </div>

        <pre className="config-pre">{config}</pre>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={copy}><Copy size={15} /> Copy</button>
          <button className="btn-primary" onClick={download}><Download size={15} /> Download .conf</button>
          <button className="btn-secondary" onClick={onClose}>Close</button>
        </div>

        <p className="config-hint">
          Import this file into the WireGuard app on your device.<br />
          Android/iOS: use the QR code option instead.
        </p>
      </div>
    </div>
  );
}
