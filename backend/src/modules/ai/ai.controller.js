const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');
const { AppError } = require('../../middlewares/error.middleware');
const { sendSuccess } = require('../../utils/response');
const cache = require('../../utils/cache');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-120b';
const JWT_SECRET = process.env.JWT_SECRET || 'secret';

async function getCategoriesSummary() {
  return cache.wrap('ai:categories-summary', 60000, async () => {
    const res = await query('SELECT name FROM categories WHERE is_active = TRUE ORDER BY name LIMIT 20');
    return res.rows.map((r) => r.name).filter(Boolean).join(', ');
  });
}

async function getOptionalUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;

  let decoded;
  try {
    decoded = jwt.verify(auth.slice(7).trim(), JWT_SECRET);
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      throw new AppError('Invalid or expired token. Please log in again.', 401);
    }
    throw error;
  }

  if (!decoded || !decoded.id) throw new AppError('Invalid authentication token.', 401);
  const result = await query(
    'SELECT id, full_name, role, is_active FROM users WHERE id = $1',
    [decoded.id]
  );
  if (result.rowCount === 0) throw new AppError('User belonging to this token no longer exists.', 401);
  if (!result.rows[0].is_active) throw new AppError('Your account has been deactivated.', 403);
  return result.rows[0];
}

function formatUpdatedAt(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

async function getUserContextLine(user) {
  if (!user) return 'User status: browsing as guest (not signed in yet).';

  const role = user.role;
  const userContext = `Signed-in user: ${user.full_name} (${role}).`;
  if (role === 'finder') {
    const result = await query(
      `SELECT fi.title, fi.status::text AS status, fi.updated_at,
        COUNT(c.id)::int AS claims_count,
        COUNT(c.id) FILTER (WHERE c.status = 'pending')::int AS pending_claims,
        COUNT(c.id) FILTER (WHERE c.status = 'verified')::int AS verified_claims,
        COUNT(c.id) FILTER (WHERE c.status = 'rejected')::int AS rejected_claims,
        COUNT(c.id) FILTER (WHERE c.status = 'disputed')::int AS disputed_claims
      FROM found_items fi
      LEFT JOIN claims c ON c.found_item_id = fi.id
      WHERE fi.finder_id = $1
      GROUP BY fi.id
      ORDER BY fi.updated_at DESC
      LIMIT 8`,
      [user.id]
    );
    const items = result.rows.map((row) =>
      `${row.title}: status=${row.status}, claims=${row.claims_count} (pending=${row.pending_claims}, verified=${row.verified_claims}, rejected=${row.rejected_claims}, disputed=${row.disputed_claims}), updated=${formatUpdatedAt(row.updated_at)}`
    );
    return [
      userContext,
      `Live Finder data fetched from the database at ${new Date().toISOString()}: ${items.length ? items.join('; ') : 'no found-item posts yet.'}`
    ].join(' ');
  }

  if (role === 'item_owner') {
    const result = await query(
      `SELECT activity.kind, activity.title, activity.status, activity.updated_at
      FROM (
        SELECT 'lost report'::text AS kind, title, status::text AS status, updated_at
        FROM lost_reports
        WHERE owner_id = $1
        UNION ALL
        SELECT 'claim'::text AS kind, fi.title, c.status::text AS status, c.updated_at
        FROM claims c
        JOIN found_items fi ON fi.id = c.found_item_id
        WHERE c.claimant_id = $1
      ) AS activity
      ORDER BY activity.updated_at DESC
      LIMIT 8`,
      [user.id]
    );
    const items = result.rows.map((row) =>
      `${row.kind} "${row.title}": status=${row.status}, updated=${formatUpdatedAt(row.updated_at)}`
    );
    return [
      userContext,
      `Live Item Owner data fetched from the database at ${new Date().toISOString()}: ${items.length ? items.join('; ') : 'no lost reports or claims yet.'}`
    ].join(' ');
  }

  return userContext;
}

async function buildSystemPrompt(panelRole, user) {
  const roleDesc = panelRole === 'finder'
    ? 'The user is on the **Finder** panel (people who found lost items and want to return them safely).'
    : panelRole === 'item_owner'
      ? 'The user is on the **Item Owner** panel (people who lost an item and want to find and claim it).'
      : 'The user is on the LostLink Lost & Found Platform.';

  const [cats, userCtx] = await Promise.all([
    getCategoriesSummary(),
    getUserContextLine(user)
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
    'Live account data is fetched from the database for each request. Use it when answering status questions, do not infer a status, and say when the requested record is not in the supplied snapshot. Never reveal exact locations, phone numbers, email addresses, or another user’s private information.',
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
      const ownerId = existing.rows[0].user_id;
      if ((ownerId == null && userId == null) ||
        (ownerId != null && userId != null && String(ownerId) === String(userId))) {
        return parsedId;
      }
    }
  }
  const created = await query(
    'INSERT INTO chatbot_sessions (user_id) VALUES ($1) RETURNING id',
    [userId || null]
  );
  return created.rows[0].id;
}

const chat = async (req, res, next) => {
  try {
    const abortController = new AbortController();
    const onResponseClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onResponseClose);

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

    const user = await getOptionalUser(req);
    const userId = user ? user.id : null;
    const panelRole = user
      ? user.role
      : (role === 'finder' || role === 'item_owner' ? role : null);
    const [activeSessionId, systemPrompt] = await Promise.all([
      resolveOrCreateSession(session_id, userId),
      buildSystemPrompt(panelRole, user)
    ]);

    const lastUserMsg = [...sanitized].reverse().find((m) => m.role === 'user');
    if (lastUserMsg) {
      await query(
        "INSERT INTO chatbot_messages (session_id, sender, body) VALUES ($1, 'user', $2)",
        [activeSessionId, lastUserMsg.content]
      );
    }

    if (abortController.signal.aborted) return;

    const upstream = await fetch(GROQ_API_URL, {
      method: 'POST',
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
      }),
      signal: abortController.signal
    });
    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      return next(new AppError(`AI service error (${upstream.status}): ${errText.slice(0, 200)}`, 502));
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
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
          if (!res.destroyed && !res.writableEnded) {
            res.write('data: [DONE]\n\n');
            res.end();
          }
          return;
        }
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (delta) {
            fullReply += delta;
            if (!res.destroyed && !res.writableEnded) {
              res.write(`data: ${JSON.stringify({ delta })}\n\n`);
            }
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

    if (!res.destroyed && !res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } catch (error) {
    if (error && error.name === 'AbortError') {
      if (!res.destroyed && !res.writableEnded) res.end();
      return;
    }
    if (!res.headersSent) return next(error);
    if (!res.destroyed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: error.message || 'Stream error' })}\n\n`);
      res.end();
    }
  }
};

const endSession = async (req, res, next) => {
  try {
    const sessionId = Number(req.body && req.body.session_id);
    const user = await getOptionalUser(req);
    if (sessionId && Number.isInteger(sessionId) && sessionId > 0) {
      await query(
        'UPDATE chatbot_sessions SET ended_at = now() WHERE id = $1 AND ended_at IS NULL AND user_id IS NOT DISTINCT FROM $2',
        [sessionId, user ? user.id : null]
      );
    }
    return sendSuccess(res, { message: 'Chatbot session ended' });
  } catch (error) {
    next(error);
  }
};

module.exports = { chat, endSession };
