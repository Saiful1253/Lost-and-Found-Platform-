require('dotenv').config();
const app = require('./app');
const { query, pool } = require('./config/db');
const { closeAll: closeLiveClients } = require('./realtime/eventHub');
const { ensureFoundVisibilitySetup, archiveExpiredFoundItems } = require('./utils/foundVisibility');

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // Test PostgreSQL database connection
    const res = await query('SELECT NOW() as db_time, current_database() as db_name;');
    console.log(`[Database] Connected to PostgreSQL: ${res.rows[0].db_name} at ${res.rows[0].db_time}`);

    await ensureFoundVisibilitySetup();
    const initialArchived = await archiveExpiredFoundItems();
    if (initialArchived > 0) {
      console.log(`[Visibility] Auto-archived ${initialArchived} expired found item(s) on startup.`);
    }

    const expiryTimer = setInterval(() => {
      archiveExpiredFoundItems().catch((err) => {
        console.error('[Visibility] Auto-archive error:', err.message);
      });
    }, 5 * 60 * 1000);
    if (typeof expiryTimer.unref === 'function') expiryTimer.unref();

    const server = app.listen(PORT, () => {
      console.log(`===============================================`);
      console.log(`🚀 LostLink Server is running on port: ${PORT}`);
      console.log(`📡 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`🔗 API Base URL: http://localhost:${PORT}/api/v1`);
      console.log(`💓 Health Check: http://localhost:${PORT}/api/v1/health`);
      console.log(`===============================================`);
    });
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;

    // Graceful Shutdown
    const shutdown = async (signal) => {
      console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
      closeLiveClients();
      server.close(async () => {
        console.log('[Server] HTTP server closed.');
        await pool.end();
        console.log('[Database] Pool connections closed.');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('unhandledRejection', (reason) => {
      console.error('[Unhandled Rejection]:', reason && reason.stack ? reason.stack : reason);
    });
    process.on('uncaughtException', (error) => {
      console.error('[Uncaught Exception]:', error && error.stack ? error.stack : error);
    });

  } catch (error) {
    console.error('[Startup Error] Failed to start server:', error.message);
    process.exit(1);
  }
}

// When imported as a serverless function (Vercel), don't start a listener.
if (require.main === module) {
  startServer();
}

module.exports = app;
