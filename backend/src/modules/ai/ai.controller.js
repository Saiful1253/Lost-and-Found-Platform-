const { AppError } = require('../../middlewares/error.middleware');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-120b';

function buildSystemPrompt(panelRole) {
  const roleDesc = panelRole === 'finder'
    ? 'The user is currently on the **Finder** panel (people who found lost items and want to return them safely).'
    : panelRole === 'item_owner'
      ? 'The user is currently on the **Item Owner** panel (people who lost an item and want to find and claim it).'
      : 'The user is on the LostLink Lost & Found Platform.';

  return [
    'You are **LostLink AI**, the helpful, friendly 3D assistant for the LostLink Lost & Found Platform.',
    roleDesc,
    'Help users with LostLink workflows:',
    '- **Finder**: Posting a found item (Post found item), managing listings (My found posts), reviewing ownership claims & proof (Claims), approving/declining chat or exact location requests, and safely returning items.',
    '- **Item Owner**: Browsing found items, reporting a lost item (Report a lost item), submitting a claim with verification proof (Claims / My claims), requesting chat/location access, and tracking claim status.',
    '- **Safety & Privacy**: Exact pickup locations and direct chat are protected until approved; advise users to verify ownership details and meet in safe public places.',
    'Keep answers concise, clear, and practical. Reply in the same language the user uses (English, Bangla, or Banglish).'
  ].join('\n');
}

const chat = async (req, res, next) => {
  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return next(new AppError('Groq API key is not configured on the server', 500));
    }

    const { messages, role } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return next(new AppError('Messages array is required', 400));
    }

    const sanitized = messages
      .slice(-16)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) }));

    if (sanitized.length === 0) {
      return next(new AppError('At least one valid message is required', 400));
    }

    const upstream = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: buildSystemPrompt(role) },
          ...sanitized
        ],
        temperature: 1,
        max_completion_tokens: 2048,
        top_p: 1,
        reasoning_effort: 'medium',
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

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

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
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (delta) {
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        } catch (_) {
          // Ignore malformed partial SSE chunks
        }
      }
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (error) {
    if (!res.headersSent) return next(error);
    res.write(`data: ${JSON.stringify({ error: error.message || 'Stream error' })}\n\n`);
    res.end();
  }
};

module.exports = { chat };
