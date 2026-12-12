/* LostLink panel — tiny form validation helpers. */
(function (global) {
  'use strict';

  function text(value) { return String(value == null ? '' : value).trim(); }

  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(value));
  }

  function minLength(value, length) { return text(value).length >= length; }

  function showError(id, message) {
    var el = typeof id === 'string' ? document.getElementById(id) : id;
    if (el) el.textContent = message || '';
  }

  function clearErrors(ids) {
    (ids || []).forEach(function (id) { showError(id, ''); });
  }

  function passwordIssue(password) {
    if (text(password).length < 6) return 'Password must be at least 6 characters.';
    return '';
  }

  function dateNotFuture(value) {
    if (!value) return '';
    var selected = new Date(value);
    var today = new Date();
    today.setHours(23, 59, 59, 999);
    if (isNaN(selected.getTime())) return 'Please choose a valid date.';
    if (selected > today) return 'The date cannot be in the future.';
    return '';
  }

  global.LLValidate = {
    text: text,
    isEmail: isEmail,
    minLength: minLength,
    showError: showError,
    clearErrors: clearErrors,
    passwordIssue: passwordIssue,
    dateNotFuture: dateNotFuture
  };
})(window);
