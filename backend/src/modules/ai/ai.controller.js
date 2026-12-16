const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');
const { AppError } = require('../../middlewares/error.middleware');
const { sendSuccess } = require('../../utils/response');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-120b';
const JWT_SECRET = process.env.JWT_SECRET || 'secret';

// Lightweight 5-minute in-memory cache for category names
let _catCache = { text: '', expiresAt: 0 };

async function getCategoriesSummary() {
  if (Date.now() < _catCache.expiresAt && _catCache.text) return _catCache.text;
  try {
    const res = await query('SELECT name FROM categories ORDER BY name LIMIT 20');
    const names = res.rows.map((r) => r.name).filter(Boolean);
    _catCache = {
      text: names.length ? names.join(', ') : '',
      expiresAt: Date.now() + 5 * 60 * 1000
    };
    return _catCache.text;
  } catch (_) {
    return '';
  }
}

function getOptionalUserId(req) {
  try {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return null;
    const decoded = jwt.verify(auth.slice(7).trim(), JWT_SECRET);
    return decoded && decoded.id ? decoded.id : null;
  } catch (_) {
    return null;
  }
}

async function getUserContextLine(userId, panelRole) {
  if (!userId) return 'User status: browsing as guest (not signed in yet).';
  try {
    const uRes = await query('SELECT full_name, role FROM users WHERE id = $1', [userId]);
    if (uRes.rowCount === 0) return '';
    const u = uRes.rows[0];
    if (panelRole === 'finder' || u.role === 'finder') {
      const cRes = await query(
        `SELECT
          (SELECT count(*)::int FROM found_items WHERE finder_id = $1) AS posts,
          (SELECT count(*)::int FROM claims c JOIN found_items f ON f.id = c.found_item_id WHERE f.finder_id = $1 AND c.status = 'pending') AS pending_claims`,
        [userId]
      );
      const c = cRes.rows[0] || {};
      return `Signed-in user: ${u.full_name} (Finder, ${c.posts || 0} found posts, ${c.pending_claims || 0} pending claims to review).`;
    }
    const cRes = await query(
      `SELECT
        (SELECT count(*)::int FROM lost_reports WHERE owner_id = $1) AS reports,
        (SELECT count(*)::int FROM claims WHERE claimant_id = $1) AS claims`,
      [userId]
    );
    const c = cRes.rows[0] || {};
    return `Signed-in user: ${u.full_name} (Item Owner, ${c.reports || 0} lost reports, ${c.claims || 0} submitted claims).`;
  } catch (_) {
    return '';
  }
}

async function buildSystemPrompt(panelRole, userId) {
  const roleDesc = panelRole === 'finder'
    ? 'The user is on the **Finder** panel (people who found lost items and want to return them safely).'
    : panelRole === 'item_owner'
      ? 'The user is on the **Item Owner** panel (people who lost an item and want to find and claim it).'
      : 'The user is on the LostLink Lost & Found Platform.';

  const [cats, userCtx] = await Promise.all([
    getCategoriesSummary(),
    getUserContextLine(userId, panelRole)
  ]);

  return [
    'You are **LostLink AI**, the helpful 3D assistant for the LostLink Lost & Found Platform.',
    roleDesc,
    userCtx,
    cats ? `Available item categories: ${cats}.` : '',
    'Help users with LostLink workflows:',
    '- **Finder**: Post found items (`Post found item`), manage listings (`My found posts`), review ownership claims & proofs (`Claims`), approve/decline chat or exact location requests, and safely return items.',
    '- **Item Owner**: Browse found items, report a lost item (`Report a lost item`), submit a claim with verification proof (`Claims` / `My claims`), request chat/location access, and track claim status.',
    '- **Safety & Privacy**: Exact pickup locations and direct chat are protected until approved; advise verifying ownership details and meeting in safe public places.',
    'Be concise, direct, and friendly (2-5 short sentences or bullet points unless more detail is asked). Reply in the same language the user uses (English, Bangla, or Banglish).'
  ].filter(Boolean).join('\n');
}

async function resolveOrCreateSession(sessionId, userId) {
  const parsedId = sessionId ? Number(sessionId) : null;
  if (parsedId && Number.isInteger(parsedId) && parsedId > 0) {
    const existing = await query(
      'SELECT id, user_id FROM chatbot_sessions WHERE id = $1 AND ended_at IS NULL',
      [parsedId]
    );
    if (existing.rowCount > 0) {
      if (userId && !existing.rows[0].user_id) {
        await query('UPDATE chatbot_sessions SET user_id = $1 WHERE id = $2', [userId, parsedId]);
      }
      return parsedId;
    }
  }
  const created = await query(
    'INSERT INTO chatbot_sessions (user_id) VALUES ($1) RETURNING id',
    [userId || null]
  );
  return created.rows[0].id;
}

const chat = async (req, res, next) => {
  const upstreamAbort = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) upstreamAbort.abort();
  });

  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return next(new AppError('Groq API key is not configured on the server', 500));
    }

    const { messages, role, session_id } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return next(new AppError('Messages array is required', 400));
    }

    const sanitized = messages
      .slice(-14)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 3000) }));

    if (sanitized.length === 0) {
      return next(new AppError('At least one valid message is required', 400));
    }

    const userId = getOptionalUserId(req);
    const [activeSessionId, systemPrompt] = await Promise.all([
      resolveOrCreateSession(session_id, userId),
      buildSystemPrompt(role, userId)
    ]);

    const lastUserMsg = [...sanitized].reverse().find((m) => m.role === 'user');
    if (lastUserMsg) {
      await query(
        "INSERT INTO chatbot_messages (session_id, sender, body) VALUES ($1, 'user', $2)",
        [activeSessionId, lastUserMsg.content]
      );
    }

    const upstream = await fetch(GROQ_API_URL, {
      method: 'POST',
      signal: upstreamAbort.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          ...sanitized
        ],
        temperature: 0.75,
        max_completion_tokens: 2048,
        top_p: 1,
        reasoning_effort: 'low',
        stream: true,
        stop: null
      })
    });

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      return next(new AppError(`AI service error (${upstream.status}): ${errText.slice(0, 200)}`, 502));
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    res.write(`data: ${JSON.stringify({ session_id: activeSessionId })}\n\n`);

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullReply = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          if (fullReply.trim()) {
            await query(
              "INSERT INTO chatbot_messages (session_id, sender, body) VALUES ($1, 'bot', $2)",
              [activeSessionId, fullReply.trim()]
            ).catch((e) => console.error('[AI] Failed to save bot message:', e.message));
          }
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (delta) {
            fullReply += delta;
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        } catch (_) {
          // Ignore malformed partial SSE chunks
        }
      }
    }

    if (fullReply.trim()) {
      await query(
        "INSERT INTO chatbot_messages (session_id, sender, body) VALUES ($1, 'bot', $2)",
        [activeSessionId, fullReply.trim()]
      ).catch((e) => console.error('[AI] Failed to save bot message:', e.message));
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (error) {
    if (error && error.name === 'AbortError') {
      if (!res.writableEnded) res.end();
      return;
    }
    if (!res.headersSent) return next(error);
    res.write(`data: ${JSON.stringify({ error: error.message || 'Stream error' })}\n\n`);
    res.end();
  }
};

const endSession = async (req, res, next) => {
  try {
    const sessionId = Number(req.body && req.body.session_id);
    if (sessionId && Number.isInteger(sessionId) && sessionId > 0) {
      await query('UPDATE chatbot_sessions SET ended_at = now() WHERE id = $1 AND ended_at IS NULL', [sessionId]);
    }
    return sendSuccess(res, { message: 'Chatbot session ended' });
  } catch (error) {
    next(error);
  }
};

module.exports = { chat, endSession };
