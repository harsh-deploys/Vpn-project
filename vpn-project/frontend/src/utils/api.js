// src/utils/api.js — Axios instance with JWT + suspension handling

import axios from "axios";
import toast from "react-hot-toast";

const API_BASE = process.env.REACT_APP_API_URL || "/api";

const api = axios.create({ baseURL: API_BASE });

// Attach JWT to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Handle auth errors globally
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const status  = err.response?.status;
    const message = err.response?.data?.error || "";

    if (status === 401) {
      // Session expired or token revoked (blocked user mid-session)
      localStorage.removeItem("token");
      if (message.toLowerCase().includes("suspended")) {
        // Show suspension message before redirect
        toast.error("Your account has been suspended.", { duration: 5000 });
      }
      // Small delay so toast is visible before redirect
      setTimeout(() => { window.location.href = "/login"; }, 1000);
    }

    if (status === 403 && message.toLowerCase().includes("suspended")) {
      // Blocked at login attempt — don't redirect, let LoginPage handle it
      return Promise.reject(err);
    }

    return Promise.reject(err);
  }
);

export default api;
