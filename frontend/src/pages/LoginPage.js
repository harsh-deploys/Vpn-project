// src/pages/LoginPage.js

import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { useAuth } from "../utils/AuthContext";

export default function LoginPage() {
  const { login }  = useAuth();
  const navigate   = useNavigate();
  const [form, setForm]           = useState({ username: "", password: "" });
  const [loading, setLoading]     = useState(false);
  const [suspended, setSuspended] = useState(false);

  const handle = (e) => {
    setSuspended(false);
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setSuspended(false);
    try {
      await login(form.username, form.password);
      toast.success("Welcome back!");
      navigate("/dashboard");
    } catch (err) {
      const msg = err.response?.data?.error || "Login failed";
      if (err.response?.status === 403 && msg.toLowerCase().includes("suspended")) {
        setSuspended(true);   // show suspension banner instead of toast
      } else {
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <ShieldCheck size={40} color="#4f8ef7" />
          <h1>VPN Manager</h1>
        </div>
        <h2>Sign In</h2>

        {/* Suspension banner */}
        {suspended && (
          <div className="auth-suspend-banner">
            <ShieldOff size={18} />
            <div>
              <strong>Account Suspended</strong>
              <p>Your account has been suspended by an administrator. Contact support for help.</p>
            </div>
          </div>
        )}

        <form onSubmit={submit}>
          <div className="field">
            <label>Username</label>
            <input
              name="username"
              value={form.username}
              onChange={handle}
              required
              autoFocus
              disabled={loading}
            />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              name="password"
              type="password"
              value={form.password}
              onChange={handle}
              required
              disabled={loading}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={loading} style={{ width: "100%", justifyContent: "center" }}>
            {loading ? "Signing in…" : "Sign In"}
          </button>
        </form>
        <p className="auth-footer">
          No account? <Link to="/register">Register</Link>
        </p>
      </div>
    </div>
  );
}
