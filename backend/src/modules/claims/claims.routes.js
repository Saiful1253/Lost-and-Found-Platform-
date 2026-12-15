const express = require('express');
const router = express.Router();
const claimsController = require('./claims.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

router.post('/', authenticate, authorize('item_owner'), claimsController.submitClaim);
router.get('/my', authenticate, authorize('item_owner'), claimsController.getMyClaims);
router.get('/received', authenticate, authorize('finder'), claimsController.getReceivedClaims);
router.get('/:id', authenticate, claimsController.getClaimById);
router.get('/:id/proofs', authenticate, claimsController.getClaimProofs);
router.post('/:id/proofs', authenticate, upload.single('proof'), claimsController.uploadClaimProof);
router.patch('/:id/status', authenticate, claimsController.updateClaimStatus);
router.post('/:id/dispute', authenticate, claimsController.openDispute);

module.exports = router;
