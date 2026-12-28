const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');

const apiRoutes = require('./routes');
const { notFoundHandler, errorHandler } = require('./middlewares/error.middleware');
const { publishDataChanged } = require('./realtime/eventHub');
const compression = require('./middlewares/compress.middleware');
const cache = require('./utils/cache');

const app = express();

// Security HTTP headers
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// CORS Configuration — CLIENT_ORIGIN accepts a comma-separated list so the
// admin (5500), finder (5501) and item owner (5502) panels can all connect.
const allowedOrigins = String(process.env.CLIENT_ORIGIN || '*')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: function (origin, cb) {
    if (!origin) return cb(null, true); // server-to-server / curl
    if (allowedOrigins.includes('*')) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    // allow Vercel preview/prod deployments automatically
    if (/\.vercel\.app$/.test(new URL(origin).hostname)) return cb(null, true);
    return cb(null, false);
  },
  credentials: true
}));

// HTTP Request Logger
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Request Body Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Gzip JSON/text responses (skipped for SSE and small payloads)
app.use(compression);

app.use((req, res, next) => {
  res.once('finish', () => {
    if (
      req.user &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !req.path.startsWith('/api/v1/users/live-location') &&
      !req.path.startsWith('/api/v1/ai') &&
      res.statusCode >= 200 &&
      res.statusCode < 300
    ) {
      cache.clear('admin:');
      cache.clear('items:');
      publishDataChanged();
    }
  });
  next();
});

// Static directory for uploaded files (photos, proofs). Filenames are unique,
// so a long cache lifetime is safe and avoids repeat downloads.
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads'), {
  maxAge: '7d',
  immutable: true
}));

// Root route
app.get('/', (req, res) => {
  res.json({
    name: 'LostLink API',
    version: '1.0.0',
    description: 'Lost and Found Platform REST API',
    endpoints: '/api/v1'
  });
});

// API Routes (never cache sensitive API responses in browser/proxy caches)
app.use('/api/v1', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
}, apiRoutes);

// 404 Handler for undefined routes
app.use(notFoundHandler);

// Centralized Error Handler
app.use(errorHandler);

module.exports = app;

