/* LostLink AI chatbot widget — 3D assistant docked at the bottom-right corner.
 * Loaded as its own file on the finder and item-owner panels (after api.js).
 * Talks to POST /api/v1/ai/chat (SSE stream); the Groq key lives on the server. */
(function () {
  'use strict';

  if (document.getElementById('llBotRoot')) return;

  var panel = window.LL_PANEL || {};
  var llapi = window.LLApi || {};
  var API_BASE = llapi.API_BASE || 'http://localhost:5000/api/v1';

  var role = panel.role === 'item_owner' ? 'item_owner' : 'finder';
  var storageKey = 'lostlink_bot_' + role;
  var roleTitle = role === 'finder' ? 'Finder Assistant' : 'Item Owner Assistant';
  var quickPrompts = role === 'finder'
    ? ['How do I post a found item?', 'How do ownership claims work?', 'Is my location kept private?']
    : ['How to report a lost item?', 'How do I claim a found item?', 'How to chat with a finder?'];

  var MAX_HISTORY = 20;
  var MAX_INPUT = 4000;

  function escapeHtml(value) {
    if (llapi && typeof llapi.escapeHtml === 'function') return llapi.escapeHtml(value);
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Safe minimal markdown: bold + bullet lists, everything else escaped. */
  function formatReply(text) {
    var safe = escapeHtml(text || '');
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/(?:^|\n)[-•*]\s+(.+)/g, function (_, item) { return '<li>' + item + '</li>'; });
    safe = safe.replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>');
    return safe.replace(/\n/g, '<br>');
  }

  function botSvg(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 48 48" fill="none" aria-hidden="true">' +
      '<defs>' +
        '<radialGradient id="llBotBody" cx="35%" cy="28%" r="72%">' +
          '<stop offset="0%" stop-color="#ffffff"/>' +
          '<stop offset="55%" stop-color="#dbeafe"/>' +
          '<stop offset="100%" stop-color="#93c5fd"/>' +
        '</radialGradient>' +
        '<linearGradient id="llBotVisor" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#0f172a"/>' +
          '<stop offset="100%" stop-color="#1e293b"/>' +
        '</linearGradient>' +
      '</defs>' +
      '<line x1="24" y1="5" x2="24" y2="11" stroke="#bfdbfe" stroke-width="2.6" stroke-linecap="round"/>' +
      '<circle cx="24" cy="4.5" r="3" fill="#4ade80"/>' +
      '<rect x="9" y="11" width="30" height="25" rx="11" fill="url(#llBotBody)"/>' +
      '<rect x="13.5" y="17.5" width="21" height="11" rx="5.5" fill="url(#llBotVisor)"/>' +
      '<circle cx="19.5" cy="23" r="2.3" fill="#38bdf8"/>' +
      '<circle cx="28.5" cy="23" r="2.3" fill="#38bdf8"/>' +
      '<path d="M18 39c2.2 2.2 9.8 2.2 12 0" stroke="#bfdbfe" stroke-width="2.4" stroke-linecap="round"/>' +
    '</svg>';
  }

  /* ---------- history ---------- */
  var history = [];
  try {
    var saved = sessionStorage.getItem(storageKey);
    if (saved) history = JSON.parse(saved) || [];
    if (!Array.isArray(history)) history = [];
  } catch (_) { history = []; }

  function saveHistory() {
    try { sessionStorage.setItem(storageKey, JSON.stringify(history.slice(-MAX_HISTORY))); } catch (_) {}
  }

  /* ---------- DOM ---------- */
  var root = document.createElement('div');
  root.id = 'llBotRoot';
  root.className = 'll-bot-root';
  root.innerHTML =
    '<div class="ll-bot-panel" id="llBotPanel" role="dialog" aria-modal="false" aria-label="LostLink AI Assistant">' +
      '<div class="ll-bot-head">' +
        '<div class="ll-bot-head-left">' +
          '<div class="ll-bot-orb">' + botSvg(26) + '</div>' +
          '<div class="ll-bot-head-text">' +
            '<div class="ll-bot-title">LostLink AI</div>' +
            '<div class="ll-bot-sub"><span class="ll-bot-dot"></span><span>' + escapeHtml(roleTitle) + '</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="ll-bot-head-actions">' +
          '<button type="button" class="ll-bot-icon-btn" id="llBotClear" title="Clear chat" aria-label="Clear chat">&#8635;</button>' +
          '<button type="button" class="ll-bot-icon-btn" id="llBotClose" title="Close" aria-label="Close chat">&times;</button>' +
        '</div>' +
      '</div>' +
      '<div class="ll-bot-messages" id="llBotMessages" role="log" aria-live="polite"></div>' +
      '<form class="ll-bot-form" id="llBotForm">' +
        '<textarea class="ll-bot-input" id="llBotInput" rows="1" maxlength="' + MAX_INPUT +
          '" placeholder="Ask anything about LostLink..." aria-label="Message"></textarea>' +
        '<button type="submit" class="ll-bot-send" id="llBotSend">Send</button>' +
      '</form>' +
    '</div>' +
    '<div class="ll-bot-fab-wrap">' +
      '<button type="button" class="ll-bot-fab" id="llBotFab" aria-label="Open LostLink AI Assistant" aria-expanded="false" aria-controls="llBotPanel">' +
        '<span class="ll-bot-fab-ring"></span>' +
        '<span class="ll-bot-fab-badge">AI</span>' +
        botSvg(34) +
      '</button>' +
    '</div>' +
    '<div class="ll-bot-tooltip" role="tooltip">Ask LostLink AI</div>';
  document.body.appendChild(root);

  var fab = document.getElementById('llBotFab');
  var panelEl = document.getElementById('llBotPanel');
  var closeBtn = document.getElementById('llBotClose');
  var clearBtn = document.getElementById('llBotClear');
  var messagesEl = document.getElementById('llBotMessages');
  var formEl = document.getElementById('llBotForm');
  var inputEl = document.getElementById('llBotInput');
  var sendBtn = document.getElementById('llBotSend');
  var busy = false;

  function scrollBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderMessages() {
    messagesEl.innerHTML = '';

    if (!history.length) {
      var welcome = document.createElement('div');
      welcome.className = 'll-bot-msg assistant';
      welcome.innerHTML = 'Hi! I\'m <strong>LostLink AI</strong> (' + escapeHtml(roleTitle) +
        '). Ask me anything about posting items, claims, or safe handoffs.';
      messagesEl.appendChild(welcome);

      var chips = document.createElement('div');
      chips.className = 'll-bot-chips';
      quickPrompts.forEach(function (q) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'll-bot-chip';
        btn.textContent = q;
        btn.addEventListener('click', function () { sendMessage(q); });
        chips.appendChild(btn);
      });
      messagesEl.appendChild(chips);
    } else {
      history.forEach(function (m) {
        var div = document.createElement('div');
        div.className = 'll-bot-msg ' + (m.role === 'user' ? 'user' : 'assistant');
        if (m.role === 'user') div.textContent = m.content;
        else div.innerHTML = formatReply(m.content);
        messagesEl.appendChild(div);
      });
    }
    scrollBottom();
  }

  function setOpen(open) {
    panelEl.classList.toggle('is-open', open);
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    fab.setAttribute('aria-label', open ? 'Close LostLink AI Assistant' : 'Open LostLink AI Assistant');
    if (open) {
      window.setTimeout(function () { inputEl.focus(); scrollBottom(); }, 90);
    } else {
      fab.focus();
    }
  }

  function autoGrow() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 96) + 'px';
  }

  /* ---------- send (SSE stream) ---------- */
  async function sendMessage(text) {
    var clean = String(text || '').trim();
    if (!clean || busy) return;

    busy = true;
    sendBtn.disabled = true;
    inputEl.value = '';
    autoGrow();

    history.push({ role: 'user', content: clean.slice(0, MAX_INPUT) });
    saveHistory();
    renderMessages();

    var botEl = document.createElement('div');
    botEl.className = 'll-bot-msg assistant';
    botEl.innerHTML = '<span class="ll-bot-typing" aria-label="Typing"><span></span><span></span><span></span></span>';
    messagesEl.appendChild(botEl);
    scrollBottom();

    var fullReply = '';
    try {
      var resp = await fetch(API_BASE + '/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: role, messages: history.slice(-14) })
      });

      if (!resp.ok || !resp.body) {
        var errData = await resp.json().catch(function () { return {}; });
        throw new Error(errData.message || 'Could not reach LostLink AI');
      }

      var reader = resp.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buf = '';

      while (true) {
        var step = await reader.read();
        if (step.done) break;
        buf += decoder.decode(step.value, { stream: true });
        var lines = buf.split('\n');
        buf = lines.pop() || '';
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (!line || line.indexOf('data:') !== 0) continue;
          var payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          var parsed;
          try { parsed = JSON.parse(payload); } catch (_) { continue; }
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.delta) {
            fullReply += parsed.delta;
            botEl.innerHTML = formatReply(fullReply);
            scrollBottom();
          }
        }
      }

      if (!fullReply) throw new Error('No reply received. Please try again.');
      botEl.innerHTML = formatReply(fullReply);
      history.push({ role: 'assistant', content: fullReply });
      saveHistory();
    } catch (err) {
      var msg = (err && err.message) ? err.message : 'Unable to connect to AI assistant.';
      botEl.innerHTML = '<span class="ll-bot-error">' + escapeHtml(msg) + '</span>';
    } finally {
      busy = false;
      sendBtn.disabled = false;
      scrollBottom();
    }
  }

  /* ---------- events ---------- */
  fab.addEventListener('click', function () {
    setOpen(!panelEl.classList.contains('is-open'));
  });
  closeBtn.addEventListener('click', function () { setOpen(false); });

  clearBtn.addEventListener('click', function () {
    if (busy) return;
    history = [];
    try { sessionStorage.removeItem(storageKey); } catch (_) {}
    renderMessages();
    inputEl.focus();
  });

  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    sendMessage(inputEl.value);
  });

  inputEl.addEventListener('input', autoGrow);
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputEl.value);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && panelEl.classList.contains('is-open')) setOpen(false);
  });

  document.addEventListener('click', function (e) {
    if (!panelEl.classList.contains('is-open')) return;
    var target = e.target;
    // The message list re-renders during the click (chip/send), detaching the
    // original node — ignore detached nodes so the panel stays open.
    if (!target || !target.isConnected || root.contains(target)) return;
    setOpen(false);
  });

  renderMessages();
})();
