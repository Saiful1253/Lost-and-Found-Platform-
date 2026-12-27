if (!requireAdminAuth()) { /* redirected to login */ } else {

const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '');
let profile = null;

function avatarUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return API_ORIGIN + url;
}

function setAvatar(url, name) {
  const img = document.getElementById('avatarImg');
  const fallback = document.getElementById('avatarFallback');
  const letter = (name || 'A').trim().charAt(0).toUpperCase() || 'A';
  fallback.textContent = letter;
  if (url) {
    img.src = avatarUrl(url);
    img.style.display = 'block';
    fallback.style.display = 'none';
    img.onerror = () => { img.style.display = 'none'; fallback.style.display = 'block'; };
  } else {
    img.removeAttribute('src');
    img.style.display = 'none';
    fallback.style.display = 'block';
  }
}

function fillProfileForm(data) {
  profile = data;
  document.getElementById('fullName').value = data.full_name || '';
  document.getElementById('email').value = data.email || '';
  document.getElementById('phone').value = data.phone || '';
  document.getElementById('role').value = data.role || '';
  document.getElementById('profileNamePreview').textContent = data.full_name || 'Admin';
  document.getElementById('profileEmailPreview').textContent = data.email || '-';
  setAvatar(data.avatar_url, data.full_name);
  const current = getAdminUser() || {};
  const updatedUser = { ...current, ...data };
  saveAdminAuth(getAdminToken(), updatedUser);
  const nameEl = document.getElementById('adminName');
  if (nameEl) nameEl.textContent = data.full_name || 'Admin';
  if (typeof renderTopbarAvatar === 'function') renderTopbarAvatar(updatedUser);
}

async function loadPageData() {
  setApiStatus('Loading...');
  try {
    const res = await apiRequest('/users/profile');
    fillProfileForm(res.data || {});
    setApiStatus('API Connected');
  } catch (e) {
    // Keep form usable with local session data if API fails
    const local = getAdminUser();
    if (local) fillProfileForm(local);
    setApiStatus('API Error', true);
    showToast(e.message || 'Failed to load profile', true);
  }
}

document.getElementById('profileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const payload = {
      full_name: document.getElementById('fullName').value.trim(),
      phone: document.getElementById('phone').value.trim()
    };
    const res = await apiRequest('/users/profile', { method: 'PUT', body: JSON.stringify(payload) });
    fillProfileForm(res.data);
    showToast('Profile updated successfully');
  } catch (err) { showToast(err.message, true); }
});

document.getElementById('avatarInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) { showToast('Only JPG, PNG, WEBP allowed', true); e.target.value=''; return; }
  if (file.size > 5 * 1024 * 1024) { showToast('Image must be 5MB or less', true); e.target.value=''; return; }
  try {
    const fd = new FormData();
    fd.append('avatar', file);
    const res = await apiRequest('/users/avatar', { method: 'POST', body: fd });
    fillProfileForm(res.data);
    showToast('Profile picture updated');
  } catch (err) { showToast(err.message, true); }
  finally { e.target.value = ''; }
});

document.getElementById('removeAvatarBtn').addEventListener('click', async () => {
  if (!confirm('Remove profile picture?')) return;
  try {
    const res = await apiRequest('/users/profile', { method: 'PUT', body: JSON.stringify({ avatar_url: null }) });
    fillProfileForm(res.data);
    showToast('Profile picture removed');
  } catch (err) { showToast(err.message, true); }
});

document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const current_password = document.getElementById('currentPassword').value;
  const new_password = document.getElementById('newPassword').value;
  const confirmPw = document.getElementById('confirmPassword').value;
  if (new_password !== confirmPw) { showToast('New password and confirm password do not match', true); return; }
  try {
    await apiRequest('/users/change-password', { method: 'PUT', body: JSON.stringify({ current_password, new_password }) });
    e.target.reset();
    showToast('Password changed successfully');
  } catch (err) { showToast(err.message, true); }
});

document.getElementById('factoryResetBtn').addEventListener('click', async () => {
  const btn = document.getElementById('factoryResetBtn');
  const confirmText = document.getElementById('factoryConfirm').value.trim();
  if (confirmText !== 'FACTORY_RESET') { showToast('Type FACTORY_RESET to confirm', true); return; }
  if (!confirm('This will permanently delete all platform data. Continue?')) return;
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Resetting…';
  try {
    const res = await apiRequest('/admin/factory-reset', { method: 'POST', body: JSON.stringify({ confirm: confirmText }) });
    document.getElementById('factoryConfirm').value = '';
    if (typeof clearAdminPageCache === 'function') clearAdminPageCache();
    showToast(res.message || 'Factory reset completed');
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
});

try { loadPageData(); } catch (e) { setApiStatus('API Error', true); showToast(e.message || 'Settings load error', true); console.error(e); }
}
