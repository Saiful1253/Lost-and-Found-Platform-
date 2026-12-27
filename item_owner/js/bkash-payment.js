/* LostLink — dedicated bKash Merchant Sandbox payment module. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var ui = global.LLUI;

  var BKASH_CONFIG = {
    MERCHANT_NAME: 'LostLink Admin',
    MERCHANT_NUMBER: '01841156753',
    FIXED_AMOUNT: 500,
    SANDBOX_URL: 'https://merchantdemo.sandbox.bka.sh/',
    HELPLINE: '16247'
  };

  function openBkashSandbox(opts) {
    var options = opts || {};
    var claimId = options.claimId;
    var existing = document.getElementById('llBkashSandboxDialog');
    if (existing) existing.remove();

    var dialog = document.createElement('dialog');
    dialog.id = 'llBkashSandboxDialog';
    dialog.setAttribute('aria-label', 'bKash Checkout');
    dialog.style.cssText = 'position:fixed;inset:0;margin:auto;width:min(380px,calc(100vw - 24px));max-height:92vh;padding:0;border:none;border-radius:6px;overflow:hidden;background:#f3f4f6;color:#111827;box-shadow:0 24px 60px rgba(0,0,0,0.55);z-index:9999;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';

    var bKashLogoSvg =
      '<svg width="118" height="44" viewBox="0 0 180 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="bKash">' +
        '<text x="8" y="44" fill="#E2136E" font-size="32" font-weight="700" font-family="Noto Sans Bengali, Hind Siliguri, sans-serif">বিকাশ</text>' +
        '<polygon points="102,8 134,18 122,42" fill="#D12053"/>' +
        '<polygon points="134,18 156,22 142,30" fill="#E2136E"/>' +
        '<polygon points="122,42 142,30 130,52" fill="#9E103B"/>' +
        '<polygon points="102,8 122,42 114,56" fill="#B51748"/>' +
      '</svg>';

    dialog.innerHTML =
      '<form id="llBkashSandboxForm" style="background:#fff;">' +
        '<div style="background:#fff;padding:14px 16px 10px;display:flex;justify-content:center;align-items:center;border-bottom:3px solid #E2136E;">' +
          bKashLogoSvg +
        '</div>' +
        '<div style="background:#fff;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;gap:10px;border-bottom:1px solid #e5e7eb;">' +
          '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
            '<div style="width:36px;height:36px;border-radius:50%;background:#006A4E;display:flex;align-items:center;justify-content:center;flex-shrink:0;">' +
              '<span style="width:16px;height:16px;border-radius:50%;background:#F42A41;display:block;"></span>' +
            '</div>' +
            '<div style="min-width:0;">' +
              '<div style="font-weight:700;font-size:0.9rem;color:#111827;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + api.escapeHtml(BKASH_CONFIG.MERCHANT_NAME) + '</div>' +
              '<div style="font-size:0.75rem;color:#6b7280;">' + api.escapeHtml(BKASH_CONFIG.MERCHANT_NUMBER) + ' &middot; Invoice: #' + api.escapeHtml(claimId) + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="font-weight:700;font-size:1.15rem;color:#111827;flex-shrink:0;">&#2547;' + BKASH_CONFIG.FIXED_AMOUNT.toFixed(2) + '</div>' +
        '</div>' +
        '<div style="background:linear-gradient(135deg,#e2136e 0%,#c4105c 50%,#e2136e 100%);padding:26px 22px 24px;text-align:center;color:#fff;">' +
          '<div style="font-size:0.86rem;margin-bottom:10px;font-weight:500;">Enter your bKash Account number</div>' +
          '<input id="llBkashNumber" type="text" maxlength="14" value="01770618575" placeholder="01XXXXXXXXX" required style="width:100%;padding:10px 12px;border:none;border-radius:3px;font-size:0.95rem;text-align:center;color:#111827;background:#fff;margin-bottom:14px;outline:none;letter-spacing:0.06em;">' +
          '<div id="llBkashPinLabel" style="font-size:0.86rem;margin-bottom:10px;font-weight:500;">Enter PIN of your bKash Account number (017 ** *** 575)</div>' +
          '<input id="llBkashPin" type="password" maxlength="5" value="" placeholder="•••••" required style="width:100%;padding:11px 12px;border:none;border-radius:3px;font-size:1.25rem;text-align:center;color:#111827;background:#fff;outline:none;letter-spacing:0.35em;">' +
          '<p id="llBkashError" style="color:#fef08a;font-size:0.8rem;margin:10px 0 0;min-height:1em;font-weight:600;"></p>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;background:#e5e7eb;border-top:1px solid #d1d5db;">' +
          '<button type="button" data-bkash-close style="padding:13px;border:none;border-right:1px solid #d1d5db;background:#e5e7eb;color:#4b5563;font-weight:700;font-size:0.82rem;letter-spacing:0.04em;cursor:pointer;">CLOSE</button>' +
          '<button type="submit" id="llBkashSubmitBtn" style="padding:13px;border:none;background:#e5e7eb;color:#E2136E;font-weight:700;font-size:0.82rem;letter-spacing:0.04em;cursor:pointer;">CONFIRM</button>' +
        '</div>' +
        '<div style="background:#f3f4f6;padding:12px;text-align:center;color:#E2136E;font-weight:700;font-size:0.95rem;display:flex;align-items:center;justify-content:center;gap:6px;">' +
          '<span style="width:20px;height:20px;border-radius:50%;background:#E2136E;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:11px;">&#9742;</span>' +
          '<span>' + api.escapeHtml(BKASH_CONFIG.HELPLINE) + '</span>' +
        '</div>' +
      '</form>';

    document.body.appendChild(dialog);
    var numInput = dialog.querySelector('#llBkashNumber');
    var pinLabel = dialog.querySelector('#llBkashPinLabel');
    if (numInput && pinLabel) {
      numInput.addEventListener('input', function () {
        var v = numInput.value.trim();
        var masked = v.length >= 6 ? v.slice(0, 3) + ' ** *** ' + v.slice(-3) : (v || '01X ** *** XXX');
        pinLabel.textContent = 'Enter PIN of your bKash Account number (' + masked + ')';
      });
    }
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog || event.target.closest('[data-bkash-close]')) dialog.close();
    });
    dialog.addEventListener('close', function () {
      dialog.remove();
    });

    var form = dialog.querySelector('#llBkashSandboxForm');
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var errEl = dialog.querySelector('#llBkashError');
      errEl.textContent = '';

      var accountNo = dialog.querySelector('#llBkashNumber').value.trim();
      var pin = dialog.querySelector('#llBkashPin').value.trim();

      if (!/^01\d{9}$/.test(accountNo)) {
        errEl.textContent = 'Enter a valid 11-digit bKash number (e.g. 01770618575).';
        return;
      }
      if (!pin) {
        errEl.textContent = 'Enter your bKash PIN.';
        return;
      }

      var submitBtn = dialog.querySelector('#llBkashSubmitBtn');
      var restore = ui.setBusy(submitBtn, 'Processing…');
      var generatedTrxId = 'BK' + Date.now().toString(36).toUpperCase() + Math.floor(100 + Math.random() * 900);
      try {
        var res = await api.apiRequest('/payments/bkash/' + encodeURIComponent(claimId) + '/confirm', {
          method: 'POST',
          body: {
            trx_id: generatedTrxId,
            amount: BKASH_CONFIG.FIXED_AMOUNT,
            bkash_number: accountNo,
            pin: pin
          }
        });
        dialog.close();
        ui.toast((res && res.message) || 'bKash payment successful! Ownership verified.');
        ui.refreshBadges(api.getSession());
        if (typeof options.onSuccess === 'function') await options.onSuccess(res);
      } catch (error) {
        errEl.textContent = error.message || 'Payment failed. Please try again.';
        restore();
      }
    });

    dialog.showModal();
  }

  global.LLBkash = {
    config: BKASH_CONFIG,
    openSandbox: openBkashSandbox
  };

  if (global.LLUI) {
    global.LLUI.openBkashSandbox = openBkashSandbox;
  }
})(window);
