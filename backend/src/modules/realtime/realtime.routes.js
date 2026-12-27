const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middlewares/auth.middleware');
const { subscribe } = require('../../realtime/eventHub');

function streamEvents(res, role) {
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();

  const unsubscribe = subscribe(res, role);
  const heartbeat = setInterval(() => {
    try {
      if (!res.write(': keep-alive\n\n')) {
        clearInterval(heartbeat);
        unsubscribe();
      }
    } catch (_) {
      clearInterval(heartbeat);
      unsubscribe();
    }
  }, 25000);

  res.write('retry: 3000\nevent: connected\ndata: {}\n\n');
  res.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

router.get('/', authenticate, (req, res) => streamEvents(res, req.user.role));
router.get('/public', (req, res) => streamEvents(res, 'public'));

module.exports = router;
