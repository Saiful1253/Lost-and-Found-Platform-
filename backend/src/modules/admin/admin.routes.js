const express = require('express');
const router = express.Router();
const adminController = require('./admin.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');
const cache = require('../../utils/cache');

router.use(authenticate, authorize('admin'));

// Short server-side cache for admin GET endpoints (invalidated on any mutation by app.js).
router.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path === '/live-locations') return next(); // real-time, never cache
  const key = `admin:${req.originalUrl}`;
  const hit = cache.get(key);
  if (hit) return res.json(hit);
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 200 && res.statusCode < 300) cache.set(key, body, 15000);
    return originalJson(body);
  };
  next();
});

router.get('/summary', adminController.getSummary);
router.get('/pending-cases', adminController.getPendingCases);
router.get('/users', adminController.getUsers);
router.patch('/users/:id/status', adminController.updateUserStatus);
router.get('/categories', adminController.getCategoriesAdmin);
router.get('/found-items', adminController.getFoundItemsAdmin);
router.get('/found-items/:id', adminController.getFoundItemAdminDetails);
router.get('/found-items/:id/verification-doc', adminController.getFoundItemVerificationDoc);
router.patch('/found-items/:id/status', adminController.updateFoundItemAdminStatus);
router.patch('/found-items/:id/visibility', adminController.updateFoundItemVisibilityDays);
router.delete('/found-items/:id', adminController.deleteFoundItemAdmin);
router.get('/lost-reports', adminController.getLostReportsAdmin);
router.get('/lost-reports/:id', adminController.getLostReportAdminDetails);
router.patch('/lost-reports/:id/status', adminController.updateLostReportAdminStatus);
router.post('/lost-reports/:id/notify-owner', adminController.notifyLostReportOwner);
router.delete('/lost-reports/:id', adminController.deleteLostReportAdmin);
router.get('/claims', adminController.getClaimsAdmin);
router.get('/map-points', adminController.getMapPoints);
router.get('/live-locations', adminController.getLiveLocations);
router.patch('/chat-permissions/:id', adminController.reviewChatPermission);
router.patch('/location-requests/:id', adminController.reviewLocationRequest);
router.patch('/verification-requests/:claimId', adminController.reviewOwnershipVerification);
router.get('/audit-logs', adminController.getAuditLogs);
router.get('/settings', adminController.getPlatformSettings);
router.put('/settings', adminController.updatePlatformSettings);
router.post('/factory-reset', adminController.factoryReset);

module.exports = router;
