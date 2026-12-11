const express = require('express');
const router = express.Router();
const adminController = require('./admin.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');

router.use(authenticate, authorize('admin'));

router.get('/summary', adminController.getSummary);
router.get('/pending-cases', adminController.getPendingCases);
router.get('/users', adminController.getUsers);
router.get('/found-items', adminController.getFoundItemsAdmin);
router.get('/lost-reports', adminController.getLostReportsAdmin);
router.get('/claims', adminController.getClaimsAdmin);
router.get('/map-points', adminController.getMapPoints);
router.patch('/chat-permissions/:id', adminController.reviewChatPermission);
router.patch('/location-requests/:id', adminController.reviewLocationRequest);
router.get('/audit-logs', adminController.getAuditLogs);
router.post('/factory-reset', adminController.factoryReset);

module.exports = router;
