const express = require('express');
const router = express.Router();
const authRoutes = require('../modules/auth/auth.routes');
const categoriesRoutes = require('../modules/categories/categories.routes');
const usersRoutes = require('../modules/users/users.routes');
const itemsRoutes = require('../modules/items/items.routes');
const claimsRoutes = require('../modules/claims/claims.routes');
const reportsRoutes = require('../modules/reports/reports.routes');
const chatRoutes = require('../modules/chat/chat.routes');
const notificationsRoutes = require('../modules/notifications/notifications.routes');
const adminRoutes = require('../modules/admin/admin.routes');
const paymentsRoutes = require('../modules/payments/payments.routes');
const aiRoutes = require('../modules/ai/ai.routes');
const realtimeRoutes = require('../modules/realtime/realtime.routes');

// Health check endpoint
router.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'LostLink API is running healthy',
    timestamp: new Date().toISOString()
  });
});

router.use('/events', realtimeRoutes);

// Phase 1: Authentication
router.use('/auth', authRoutes);

// Phase 2: Categories & User Profiles
router.use('/categories', categoriesRoutes);
router.use('/users', usersRoutes);

// Phase 3: Found & Lost Items
router.use('/items', itemsRoutes);

// Phase 4: Claims, Proofs, Disputes & Reports
router.use('/claims', claimsRoutes);
router.use('/reports', reportsRoutes);

// Phase 5: Secure Chat, Notifications & Admin Moderation
router.use('/chat', chatRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/admin', adminRoutes);
router.use('/payments', paymentsRoutes);
router.use('/ai', aiRoutes);

// Remaining modules (Items, Claims, Chat, Admin, etc.) will be added step by step per README.md plan

module.exports = router;
