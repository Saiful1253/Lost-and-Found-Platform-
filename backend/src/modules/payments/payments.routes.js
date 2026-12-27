const express = require('express');
const router = express.Router();
const paymentsController = require('./payments.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');

router.get('/bkash/config', authenticate, paymentsController.getBkashConfig);
router.post('/bkash/:claimId/confirm', authenticate, authorize('item_owner'), paymentsController.confirmBkashPayment);

module.exports = router;
