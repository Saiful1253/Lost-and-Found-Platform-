/* LostLink panel — profile, avatar and password settings. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var validate = global.LLValidate;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var nameEl = document.getElementById('profileName');
  var emailEl = document.getElementById('profileEmail');
  var phoneEl = document.getElementById('profilePhone');
  var profileForm = document.getElementById('profileForm');
  var profileError = document.getElementById('profileError');
  var profileBtn = document.getElementById('profileBtn');
  var avatarImg = document.getElementById('profileAvatarImg');
  var avatarInitials = document.getElementById('profileAvatarInitials');
  var avatarInput = document.getElementById('avatarInput');
  var avatarBtn = document.getElementById('avatarBtn');
  var passwordForm = document.getElementById('passwordForm');
  var currentPassword = document.getElementById('currentPassword');
  var newPassword = document.getElementById('newPassword');
  var confirmPassword = document.getElementById('confirmPassword');
  var passwordError = document.getElementById('passwordError');
  var passwordBtn = document.getElementById('passwordBtn');
  var profileDirty = false;

  function paintAvatar(user) {
    if (user.avatar_url) {
      avatarImg.src = api.mediaUrl(user.avatar_url);
      avatarImg.classList.remove('hidden');
      avatarInitials.classList.add('hidden');
    } else {
      avatarImg.classList.add('hidden');
      avatarInitials.textContent = ui.initials(user.full_name);
      avatarInitials.classList.remove('hidden');
    }
  }

  async function loadProfile() {
    try {
      var res = await api.apiRequest('/users/profile');
      var user = res.data;
      if (profileDirty) return;
      nameEl.value = user.full_name || '';
      emailEl.value = user.email || '';
      phoneEl.value = user.phone || '';
      paintAvatar(user);
    } catch (error) {
      ui.toast(error.message, true);
    }
  }

  profileForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    profileError.textContent = '';
    if (validate.text(nameEl.value).length < 2) {
      return validate.showError('profileError', 'Enter your full name.');
    }

    var restore = ui.setBusy(profileBtn, 'Saving…');
    try {
      var res = await api.apiRequest('/users/profile', {
        method: 'PUT',
        body: { full_name: nameEl.value.trim(), phone: phoneEl.value.trim() }
      });
      api.updateStoredUser(res.data);
      profileDirty = false;
      ui.toast(res.message || 'Profile updated.');
      ui.renderChrome();
      loadProfile();
    } catch (error) {
      validate.showError('profileError', error.message);
    } finally {
      restore();
    }
  });

  profileForm.addEventListener('input', function () { profileDirty = true; });
  api.onDataChanged(function () {
    if (!profileDirty) loadProfile();
  });

  if (avatarBtn && avatarInput) {
    avatarBtn.addEventListener('click', async function () {
      var file = avatarInput.files && avatarInput.files[0];
      if (!file) {
        ui.toast('Choose an image first.', true);
        return;
      }
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
        ui.toast('Please choose a JPG, PNG or WEBP image.', true);
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        ui.toast('The image must be 5 MB or smaller.', true);
        return;
      }

      var formData = new FormData();
      formData.append('avatar', file);
      var restore = ui.setBusy(avatarBtn, 'Uploading…');
      try {
        var res = await api.apiRequest('/users/avatar', { method: 'POST', body: formData });
        api.updateStoredUser(res.data);
        paintAvatar(res.data);
        avatarInput.value = '';
        ui.toast(res.message || 'Profile picture updated.');
      } catch (error) {
        ui.toast(error.message, true);
      } finally {
        restore();
      }
    });
  }

  passwordForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    passwordError.textContent = '';

    if (!currentPassword.value) return validate.showError('passwordError', 'Enter your current password.');
    var problem = validate.passwordIssue(newPassword.value);
    if (problem) return validate.showError('passwordError', problem);
    if (newPassword.value !== confirmPassword.value) {
      return validate.showError('passwordError', 'New passwords do not match.');
    }

    var restore = ui.setBusy(passwordBtn, 'Updating…');
    try {
      var res = await api.apiRequest('/users/change-password', {
        method: 'PUT',
        body: { current_password: currentPassword.value, new_password: newPassword.value }
      });
      passwordForm.reset();
      ui.toast(res.message || 'Password changed.');
    } catch (error) {
      validate.showError('passwordError', error.message);
    } finally {
      restore();
    }
  });

  loadProfile();
})(window);
