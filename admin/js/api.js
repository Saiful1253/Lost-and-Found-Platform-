const API_BASE = 'http://localhost:5000/api/v1';

function getAdminToken() {
  return localStorage.getItem('lostlink_admin_token');
}

function getAdminUser() {
  const raw = localStorage.getItem('lostlink_admin_user');
  return raw ? JSON.parse(raw) : null;
}

function saveAdminAuth(token, user) {
  localStorage.setItem('lostlink_admin_token', token);
  localStorage.setItem('lostlink_admin_user', JSON.stringify(user));
}

function adminLogout() {
  try {
    localStorage.removeItem('lostlink_admin_token');
    localStorage.removeItem('lostlink_admin_user');
  } catch (_) {}
  window.location.replace('./index.html');
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.style.background = isError ? '#dc2626' : '#0f172a';
  toast.style.display = 'block';
  setTimeout(() => {
    toast.style.display = 'none';
  }, 3000);
}

async function apiRequest(endpoint, options = {}) {
  const token = getAdminToken();
  const headers = { ...(options.headers || {}) };

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers, signal: controller.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('API request timed out. Check backend server.');
    throw new Error('Cannot connect to API server. Make sure backend is running on http://localhost:5000');
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !endpoint.includes('/auth/login')) {
      adminLogout();
    }
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

