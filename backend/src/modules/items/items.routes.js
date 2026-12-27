const express = require('express');
const router = express.Router();
const itemsController = require('./items.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');
const proofUpload = require('../../middlewares/proof-upload.middleware');
const { AppError } = require('../../middlewares/error.middleware');

const forbidUserListingDelete = (req, res, next) =>
  next(new AppError('Only administrators can delete or archive listings', 403));

// Found items
router.get('/found', itemsController.getFoundItems);
router.get('/found/mine', authenticate, authorize('finder'), itemsController.getFoundItemsMine);
router.post('/found/:id/verification-request', authenticate, authorize('item_owner'), proofUpload('proof'), itemsController.requestOwnershipVerification);
router.get('/found/:id/location', authenticate, itemsController.getFoundItemLocation);
router.get('/found/:id', authenticate, itemsController.getFoundItemById);
router.post('/found', authenticate, authorize('finder'), upload.foundItemFiles, itemsController.createFoundItem);
router.put('/found/:id', authenticate, authorize('finder'), upload.foundItemFiles, itemsController.updateFoundItem);
router.delete('/found/:id', authenticate, authorize('finder'), forbidUserListingDelete);
router.patch('/found/:id/status', authenticate, authorize('finder'), itemsController.updateFoundItemStatus);

// Lost reports
router.get('/lost', itemsController.getLostReports);
router.get('/lost/mine', authenticate, authorize('item_owner'), itemsController.getLostReportsMine);
router.post('/lost', authenticate, authorize('item_owner'), upload.single('photo'), itemsController.createLostReport);
router.put('/lost/:id', authenticate, authorize('item_owner'), itemsController.updateLostReport);
router.delete('/lost/:id', authenticate, authorize('item_owner'), forbidUserListingDelete);
router.patch('/lost/:id/status', authenticate, authorize('item_owner'), itemsController.updateLostReportStatus);

// Location request
router.post('/:id/request-location', authenticate, authorize('item_owner'), itemsController.requestLocation);

module.exports = router;
