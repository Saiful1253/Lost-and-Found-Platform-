const zlib = require('zlib');

const MIN_BYTES = 1024;
const COMPRESSIBLE = /^(application\/json|text\/plain|text\/html|application\/javascript|application\/xml|text\/css)/i;

/**
 * Lightweight gzip for JSON/text responses. Avoids a new dependency and never
 * touches streaming/event-stream responses (those use res.write/res.end).
 */
function compression(req, res, next) {
  const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  if (!acceptsGzip || req.headers.range || req.method === 'HEAD') return next();

  const originalJson = res.json.bind(res);
  let handled = false;

  res.json = (body) => {
    if (handled || body === undefined || body === null) return originalJson(body);

    const payload = Buffer.from(JSON.stringify(body));
    const type = String(res.getHeader('Content-Type') || 'application/json');
    if (payload.length < MIN_BYTES || !COMPRESSIBLE.test(type)) return originalJson(body);

    zlib.gzip(payload, (error, zipped) => {
      if (error || res.headersSent || res.destroyed) {
        if (!res.headersSent) originalJson(body);
        return;
      }
      handled = true;
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', type.includes('charset') ? type : `${type}; charset=utf-8`);
      res.status(res.statusCode).end(zipped);
    });
    return res;
  };

  next();
}

module.exports = compression;
