const express = require('express');
const router = express.Router();
const itemsController = require('./items.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

// Found items
router.get('/found', itemsController.getFoundItems);
router.post('/found', authenticate, upload.single('photo'), itemsController.createFoundItem);

// Lost reports
router.get('/lost', itemsController.getLostReports);
router.post('/lost', authenticate, upload.single('photo'), itemsController.createLostReport);

// Location request
router.post('/:id/request-location', authenticate, itemsController.requestLocation);

module.exports = router;
