// src/components/QRModal.js

import React from "react";
import { X, AlertTriangle } from "lucide-react";

export default function QRModal({ deviceName, qr, onClose }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>QR Code — {deviceName}</h3>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="warning-banner">
          <AlertTriangle size={16} />
          <span>Scan now. This QR code contains a one-time private key.</span>
        </div>

        <div className="qr-container">
          <img src={qr} alt="WireGuard QR Code" className="qr-image" />
        </div>

        <p className="config-hint">
          Open the WireGuard app on your mobile device → tap "+" → "Scan from QR Code".
        </p>

        <div className="modal-actions">
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
