const express = require('express');
const router = express.Router();
const adminController = require('./admin.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');

router.use(authenticate, authorize('admin'));

router.get('/summary', adminController.getSummary);
router.get('/pending-cases', adminController.getPendingCases);
router.get('/users', adminController.getUsers);
router.get('/categories', adminController.getCategoriesAdmin);
router.get('/found-items', adminController.getFoundItemsAdmin);
router.get('/found-items/:id', adminController.getFoundItemAdminDetails);
router.patch('/found-items/:id/status', adminController.updateFoundItemAdminStatus);
router.delete('/found-items/:id', adminController.deleteFoundItemAdmin);
router.get('/lost-reports', adminController.getLostReportsAdmin);
router.get('/lost-reports/:id', adminController.getLostReportAdminDetails);
router.patch('/lost-reports/:id/status', adminController.updateLostReportAdminStatus);
router.delete('/lost-reports/:id', adminController.deleteLostReportAdmin);
router.get('/claims', adminController.getClaimsAdmin);
router.get('/map-points', adminController.getMapPoints);
router.get('/live-locations', adminController.getLiveLocations);
router.patch('/chat-permissions/:id', adminController.reviewChatPermission);
router.patch('/location-requests/:id', adminController.reviewLocationRequest);
router.patch('/verification-requests/:claimId', adminController.reviewOwnershipVerification);
router.get('/audit-logs', adminController.getAuditLogs);
router.post('/factory-reset', adminController.factoryReset);

module.exports = router;
