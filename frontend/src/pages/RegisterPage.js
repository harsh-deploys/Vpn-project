// src/pages/RegisterPage.js

import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../utils/AuthContext";
import { ShieldCheck } from "lucide-react";

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", email: "", password: "", confirm: "" });
  const [loading, setLoading] = useState(false);

  const handle = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) {
      toast.error("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await register(form.username, form.email, form.password);
      toast.success("Account created!");
      navigate("/dashboard");
    } catch (err) {
      toast.error(err.response?.data?.error || "Registration failed");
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
        <h2>Create Account</h2>
        <form onSubmit={submit}>
          <div className="field">
            <label>Username</label>
            <input name="username" value={form.username} onChange={handle} required autoFocus />
          </div>
          <div className="field">
            <label>Email</label>
            <input name="email" type="email" value={form.email} onChange={handle} required />
          </div>
          <div className="field">
            <label>Password</label>
            <input name="password" type="password" value={form.password} onChange={handle} required />
          </div>
          <div className="field">
            <label>Confirm Password</label>
            <input name="confirm" type="password" value={form.confirm} onChange={handle} required />
          </div>
          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? "Creating…" : "Create Account"}
          </button>
        </form>
        <p className="auth-footer">
          Have an account? <Link to="/login">Sign In</Link>
        </p>
      </div>
    </div>
  );
}
