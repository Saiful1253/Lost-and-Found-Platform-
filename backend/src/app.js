const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');

const apiRoutes = require('./routes');
const { notFoundHandler, errorHandler } = require('./middlewares/error.middleware');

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
  origin: allowedOrigins.includes('*') ? '*' : allowedOrigins,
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

// Static directory for uploaded files (photos, proofs)
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// Root route
app.get('/', (req, res) => {
  res.json({
    name: 'LostLink API',
    version: '1.0.0',
    description: 'Lost and Found Platform REST API',
    endpoints: '/api/v1'
  });
});

// API Routes
app.use('/api/v1', apiRoutes);

// 404 Handler for undefined routes
app.use(notFoundHandler);

// Centralized Error Handler
app.use(errorHandler);

module.exports = app;

