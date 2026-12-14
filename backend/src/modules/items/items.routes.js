const express = require('express');
const router = express.Router();
const itemsController = require('./items.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

// Found items
router.get('/found', itemsController.getFoundItems);
router.get('/found/mine', authenticate, authorize('finder'), itemsController.getFoundItemsMine);
router.get('/found/:id/location', authenticate, itemsController.getFoundItemLocation);
router.get('/found/:id', authenticate, itemsController.getFoundItemById);
router.post('/found', authenticate, authorize('finder'), upload.single('photo'), itemsController.createFoundItem);
router.put('/found/:id', authenticate, authorize('finder'), itemsController.updateFoundItem);
router.delete('/found/:id', authenticate, authorize('finder'), itemsController.deleteFoundItem);
router.patch('/found/:id/status', authenticate, authorize('finder'), itemsController.updateFoundItemStatus);

// Lost reports
router.get('/lost', itemsController.getLostReports);
router.get('/lost/mine', authenticate, authorize('item_owner'), itemsController.getLostReportsMine);
router.post('/lost', authenticate, authorize('item_owner'), upload.single('photo'), itemsController.createLostReport);
router.put('/lost/:id', authenticate, authorize('item_owner'), itemsController.updateLostReport);
router.delete('/lost/:id', authenticate, authorize('item_owner'), itemsController.deleteLostReport);
router.patch('/lost/:id/status', authenticate, authorize('item_owner'), itemsController.updateLostReportStatus);

// Location request
router.post('/:id/request-location', authenticate, itemsController.requestLocation);

module.exports = router;
