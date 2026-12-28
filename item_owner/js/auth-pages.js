/* LostLink panel — sign in / sign up / forgot / reset flows. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var ui = global.LLUI;
  var validate = global.LLValidate;
  var panel = global.LL_PANEL || {};

  var page = document.body.getAttribute('data-auth-page');
  if (!page) return;

  var next = auth.nextTarget();

  function fail(id, message) {
    validate.showError(id, message);
  }

  function isBackForwardNav(event) {
    if (event && event.persisted) return true;
    try {
      var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if (nav && nav.type === 'back_forward') return true;
    } catch (_) {}
    return !!(performance && performance.navigation && performance.navigation.type === 2);
  }

  function clearSensitiveAuthInputs() {
    var forms = document.querySelectorAll('.auth-card form');
    forms.forEach(function (f) {
      try { f.reset(); } catch (_) {}
      f.querySelectorAll('input').forEach(function (input) {
        if (input.type !== 'hidden' && input.type !== 'submit' && input.type !== 'button') {
          input.value = '';
        }
      });
    });
    var pw = document.getElementById('signinPassword');
    if (pw) pw.type = 'password';
    var toggle = document.getElementById('signinPasswordToggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', 'false');
      toggle.setAttribute('aria-label', 'Show password');
      toggle.title = 'Show password';
    }
  }

  function finishAuth(user, token) {
    clearSensitiveAuthInputs();
    api.setSession(user, token);
    var target = next || panel.dashboardPage || 'index.html';
    location.href = target;
  }

  global.addEventListener('pagehide', clearSensitiveAuthInputs);
  global.addEventListener('pageshow', function (event) {
    if (isBackForwardNav(event)) {
      api.clearSession();
      clearSensitiveAuthInputs();
      return;
    }
    if (page === 'signin' || page === 'signup') {
      var activeSession = api.getSession();
      if (activeSession && activeSession.user.role === panel.role) {
        location.replace(next || panel.dashboardPage);
        return;
      }
    }
    clearSensitiveAuthInputs();
  });

  function roleMismatchMessage() {
    return 'This is the ' + (panel.panelLabel || 'user') + ' panel. Please use the ' +
      (panel.role === 'finder' ? 'Item Owner' : 'Finder') + ' panel to sign in with that account.';
  }

  /* ---------------- Sign in ---------------- */
  if (page === 'signin') {
    if (isBackForwardNav()) {
      api.clearSession();
      clearSensitiveAuthInputs();
    } else {
      var existing = api.getSession();
      if (existing && existing.user.role === panel.role) {
        location.replace(next || panel.dashboardPage);
        return;
      }
    }

    var form = document.getElementById('signinForm');
    var emailEl = document.getElementById('signinEmail');
    var passwordEl = document.getElementById('signinPassword');
    var passwordToggle = document.getElementById('signinPasswordToggle');
    var errorEl = document.getElementById('signinError');
    var submitBtn = document.getElementById('signinBtn');
    var forgotLink = document.getElementById('forgotLink');

    if (passwordToggle) {
      passwordToggle.addEventListener('click', function () {
        var showPassword = passwordEl.type === 'password';
        passwordEl.type = showPassword ? 'text' : 'password';
        passwordToggle.setAttribute('aria-pressed', String(showPassword));
        passwordToggle.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
        passwordToggle.title = showPassword ? 'Hide password' : 'Show password';
      });
    }

    if (forgotLink && next) {
      forgotLink.href = 'forgot-password.html?next=' + encodeURIComponent(next);
    }
    var signupLink = document.getElementById('signupLink');
    if (signupLink && next) {
      signupLink.href = 'signup.html?next=' + encodeURIComponent(next);
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      errorEl.textContent = '';
      var email = emailEl.value.trim();
      var password = passwordEl.value;

      if (!validate.isEmail(email)) return fail('signinError', 'Enter a valid email address.');
      if (!password) return fail('signinError', 'Enter your password.');

      var restore = ui.setBusy(submitBtn, 'Signing in…');
      try {
        var res = await api.apiRequest('/auth/login', {
          method: 'POST',
          body: { email: email, password: password },
          allow401: true,
          skipAuthRedirect: true
        });
        var user = res.data.user;
        if (user.role !== panel.role) {
          return fail('signinError', roleMismatchMessage());
        }
        ui.toast('Welcome back, ' + user.full_name.split(' ')[0] + '!');
        finishAuth(user, res.data.token);
      } catch (error) {
        fail('signinError', error.message);
      } finally {
        restore();
      }
    });
  }

  /* ---------------- Sign up ---------------- */
  if (page === 'signup') {
    var existingSignup = api.getSession();
    if (existingSignup && existingSignup.user.role === panel.role) {
      location.replace(next || panel.dashboardPage);
      return;
    }

    var signupForm = document.getElementById('signupForm');
    var nameEl = document.getElementById('signupName');
    var signupEmailEl = document.getElementById('signupEmail');
    var phoneEl = document.getElementById('signupPhone');
    var signupPasswordEl = document.getElementById('signupPassword');
    var confirmEl = document.getElementById('signupConfirm');
    var signupErrorEl = document.getElementById('signupError');
    var signupBtn = document.getElementById('signupBtn');
    var signinLink = document.getElementById('signinLink');
    if (signinLink && next) {
      signinLink.href = 'signin.html?next=' + encodeURIComponent(next);
    }

    signupForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      signupErrorEl.textContent = '';
      validate.clearErrors(['signupNameError', 'signupEmailError', 'signupPasswordError']);

      var fullName = nameEl.value.trim();
      var email = signupEmailEl.value.trim();
      var phone = phoneEl.value.trim();
      var password = signupPasswordEl.value;
      var confirm = confirmEl.value;

      if (fullName.length < 2) return fail('signupError', 'Enter your full name.');
      if (!validate.isEmail(email)) return fail('signupError', 'Enter a valid email address.');
      var passwordProblem = validate.passwordIssue(password);
      if (passwordProblem) return fail('signupError', passwordProblem);
      if (password !== confirm) return fail('signupError', 'Passwords do not match.');

      var restore = ui.setBusy(signupBtn, 'Creating account…');
      try {
        var res = await api.apiRequest('/auth/register', {
          method: 'POST',
          body: {
            full_name: fullName,
            email: email,
            phone: phone || undefined,
            password: password,
            role: panel.role
          }
        });
        ui.toast('Account created. Welcome to LostLink!');
        finishAuth(res.data.user, res.data.token);
      } catch (error) {
        fail('signupError', error.message);
      } finally {
        restore();
      }
    });
  }

  /* ---------------- Forgot password ---------------- */
  if (page === 'forgot') {
    var forgotForm = document.getElementById('forgotForm');
    var forgotEmail = document.getElementById('forgotEmail');
    var forgotError = document.getElementById('forgotError');
    var forgotBtn = document.getElementById('forgotBtn');
    var forgotSuccess = document.getElementById('forgotSuccess');

    forgotForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      forgotError.textContent = '';
      var email = forgotEmail.value.trim();
      if (!validate.isEmail(email)) return fail('forgotError', 'Enter a valid email address.');

      var restore = ui.setBusy(forgotBtn, 'Sending…');
      try {
        var res = await api.apiRequest('/auth/forgot-password', {
          method: 'POST',
          body: { email: email, panel: panel.role }
        });
        forgotForm.classList.add('hidden');
        forgotSuccess.classList.remove('hidden');
        forgotSuccess.querySelector('p').textContent = res.message;
      } catch (error) {
        fail('forgotError', error.message);
      } finally {
        restore();
      }
    });
  }

  /* ---------------- Reset password ---------------- */
  if (page === 'reset') {
    var params = new URLSearchParams(location.search);
    var token = params.get('token') || params.get('reset') || '';
    var resetForm = document.getElementById('resetForm');
    var resetMissing = document.getElementById('resetMissing');
    var resetPassword = document.getElementById('resetPassword');
    var resetConfirm = document.getElementById('resetConfirm');
    var resetError = document.getElementById('resetError');
    var resetBtn = document.getElementById('resetBtn');
    var resetSuccess = document.getElementById('resetSuccess');

    if (!token) {
      if (resetForm) resetForm.classList.add('hidden');
      if (resetMissing) resetMissing.classList.remove('hidden');
      return;
    }

    resetForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      resetError.textContent = '';
      var password = resetPassword.value;
      var confirm = resetConfirm.value;

      var passwordProblem = validate.passwordIssue(password);
      if (passwordProblem) return fail('resetError', passwordProblem);
      if (password !== confirm) return fail('resetError', 'Passwords do not match.');

      var restore = ui.setBusy(resetBtn, 'Updating…');
      try {
        var res = await api.apiRequest('/auth/reset-password', {
          method: 'POST',
          body: { token: token, password: password }
        });
        resetForm.classList.add('hidden');
        resetSuccess.classList.remove('hidden');
        resetSuccess.querySelector('p').textContent = res.message;
        token = '';
      } catch (error) {
        fail('resetError', error.message);
      } finally {
        restore();
      }
    });
  }
})(window);
