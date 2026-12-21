/* LostLink panel — chat conversations (admin-approved only). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var listEl = document.getElementById('conversationList');
  var messagesEl = document.getElementById('chatMessages');
  var titleEl = document.getElementById('chatTitle');
  var metaEl = document.getElementById('chatMeta');
  var statusPill = document.getElementById('chatStatusPill');
  var countEl = document.getElementById('chatCount');
  var loadError = document.getElementById('chatLoadError');
  var form = document.getElementById('messageForm');
  var bodyInput = document.getElementById('messageBody');
  var sendBtn = document.getElementById('sendBtn');
  var messageError = document.getElementById('messageError');
  var refreshBtn = document.getElementById('refreshChatsBtn');
  if (!listEl || !messagesEl) return;

  var conversations = [];
  var activeId = null;
  var activeConversation = null;
  var pollTimer = null;
  var lastRenderKey = '';
  var loadingMessages = false;
  var sending = false;

  function esc(v) { return api.escapeHtml(v == null ? '' : v); }
  function myId() { return session.user && session.user.id; }

  function otherName(c) {
    return myId() === c.finder_id ? c.owner_name : c.finder_name;
  }

  function setLoadError(msg) {
    if (loadError) loadError.textContent = msg || '';
  }

  function showForm(show) {
    if (!form) return;
    form.classList.toggle('hidden', !show);
  }

  function setStatus(status) {
    if (!statusPill) return;
    if (!status) { statusPill.style.display = 'none'; return; }
    statusPill.style.display = '';
    statusPill.className = 'pill ' + (status === 'open' ? 'pill-ok' : 'pill-soft');
    statusPill.textContent = status;
  }

  function renderConversationList() {
    if (countEl) countEl.textContent = String(conversations.length);
    if (!conversations.length) {
      listEl.innerHTML = ui.emptyState('No conversations yet',
        'When an admin approves a chat request, your private conversation will appear here.');
      return;
    }
    listEl.innerHTML = conversations.map(function (c) {
      var active = Number(activeId) === Number(c.id);
      var unread = Number(c.unread_count || 0);
      var preview = c.last_message ? c.last_message : 'No messages yet.';
      var when = c.last_message_at || c.updated_at || c.created_at;
      return '<button type="button" class="chat-thread' + (active ? ' active' : '') + '" data-id="' + c.id + '">' +
        '<div class="chat-thread-top">' +
          '<strong class="chat-thread-name">' + esc(otherName(c) || 'User') + '</strong>' +
          (unread > 0 ? '<span class="pill pill-warn">' + unread + '</span>' : '<span class="small muted">' + esc(api.formatDateTime(when)) + '</span>') +
        '</div>' +
        '<div class="small muted chat-thread-item">' + esc(c.item_title || 'Found item') + '</div>' +
        '<div class="small chat-thread-preview">' + esc(preview) + '</div>' +
      '</button>';
    }).join('');
  }

  function renderEmptySelection() {
    titleEl.textContent = 'Select a conversation';
    metaEl.textContent = 'Messages appear here after you choose a conversation.';
    setStatus(null);
    showForm(false);
    messagesEl.innerHTML = '<div class="empty"><strong>No conversation selected</strong>Choose a conversation from the list.</div>';
  }

  function renderMessages(payload) {
    var conv = payload.conversation;
    var msgs = payload.messages || [];
    activeConversation = conv;
    titleEl.textContent = otherName(conv) || 'Conversation';
    metaEl.textContent = (conv.item_title ? 'About: ' + conv.item_title : 'Private conversation') + ' · Conversation #' + conv.id;
    setStatus(conv.status);
    showForm(conv.status === 'open');

    var key = conv.id + '|' + conv.status + '|' + msgs.map(function (m) { return m.id + ':' + (m.is_read ? 1 : 0); }).join(',');
    var shouldStick = (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight) < 60;
    if (key === lastRenderKey) return;
    lastRenderKey = key;

    if (!msgs.length) {
      messagesEl.innerHTML = '<div class="empty"><strong>No messages yet</strong>Say hello and share only what is needed to confirm ownership.</div>';
      return;
    }

    messagesEl.innerHTML = msgs.map(function (m) {
      var mine = Number(m.sender_id) === Number(myId());
      return '<div class="msg-row ' + (mine ? 'mine' : 'theirs') + '">' +
        '<div class="msg-bubble">' +
          '<div class="msg-meta"><span>' + esc(mine ? 'You' : (m.sender_name || 'User')) + '</span><span>' + esc(api.formatDateTime(m.sent_at)) + '</span></div>' +
          '<div class="msg-body">' + esc(m.body) + '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    if (shouldStick) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  async function loadConversations(selectId) {
    setLoadError('');
    try {
      var res = await api.apiRequest('/chat/conversations');
      conversations = (res.data || []).slice().sort(function (a, b) {
        return new Date(b.last_message_at || b.updated_at || b.created_at || 0) - new Date(a.last_message_at || a.updated_at || a.created_at || 0);
      });
      if (selectId) activeId = Number(selectId);
      if (!activeId && conversations.length) activeId = Number(conversations[0].id);
      if (activeId && !conversations.some(function (c) { return Number(c.id) === Number(activeId); })) {
        activeId = conversations.length ? Number(conversations[0].id) : null;
      }
      renderConversationList();
      if (activeId) await loadMessages(activeId, true);
      else renderEmptySelection();
    } catch (err) {
      setLoadError(err.message);
      listEl.innerHTML = '<div class="alert alert-error">' + esc(err.message) + '</div>';
    }
  }

  async function loadMessages(id, force) {
    if (!id || loadingMessages) return;
    loadingMessages = true;
    try {
      var res = await api.apiRequest('/chat/conversations/' + encodeURIComponent(id) + '/messages');
      if (Number(activeId) !== Number(id) && !force) return;
      renderMessages(res.data || { conversation: {}, messages: [] });
      // keep unread badges in sync after read
      var convo = conversations.find(function (c) { return Number(c.id) === Number(id); });
      if (convo && convo.unread_count) { convo.unread_count = 0; renderConversationList(); }
    } catch (err) {
      if (force) {
        messagesEl.innerHTML = '<div class="alert alert-error">' + esc(err.message) + '</div>';
        showForm(false);
      }
    } finally {
      loadingMessages = false;
    }
  }

  async function sendMessage(ev) {
    ev.preventDefault();
    if (!activeId || sending) return;
    if (messageError) messageError.textContent = '';
    var body = String(bodyInput.value || '').trim();
    if (!body) { if (messageError) messageError.textContent = 'Write a message first.'; return; }
    if (body.length > 2000) { if (messageError) messageError.textContent = 'Message is too long (max 2000 characters).'; return; }

    sending = true;
    var restore = ui.setBusy(sendBtn, 'Sending...');
    try {
      await api.apiRequest('/chat/conversations/' + encodeURIComponent(activeId) + '/messages', {
        method: 'POST',
        body: { body: body }
      });
      bodyInput.value = '';
      lastRenderKey = '';
      await loadMessages(activeId, true);
      await loadConversations(activeId);
      bodyInput.focus();
    } catch (err) {
      if (messageError) messageError.textContent = err.message;
      ui.toast(err.message, true);
    } finally {
      sending = false;
      restore();
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(function () {
      if (document.hidden) return;
      if (activeId) loadMessages(activeId, false);
      loadConversations(activeId);
    }, 5000);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  listEl.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-id]');
    if (!btn) return;
    activeId = Number(btn.getAttribute('data-id'));
    lastRenderKey = '';
    renderConversationList();
    loadMessages(activeId, true);
    var q = new URLSearchParams(location.search);
    q.set('conversation', String(activeId));
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  });

  if (form) form.addEventListener('submit', sendMessage);
  if (refreshBtn) refreshBtn.addEventListener('click', function () { loadConversations(activeId); });
  api.onDataChanged(function () { loadConversations(activeId); });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && activeId) { loadMessages(activeId, false); loadConversations(activeId); }
  });
  window.addEventListener('beforeunload', stopPolling);

  var qid = Number(new URLSearchParams(location.search).get('conversation'));
  activeId = qid || null;
  loadConversations(activeId).then(startPolling);
})(window);
