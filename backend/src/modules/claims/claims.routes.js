const express = require('express');
const router = express.Router();
const claimsController = require('./claims.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

router.post('/', authenticate, claimsController.submitClaim);
router.get('/my', authenticate, claimsController.getMyClaims);
router.post('/:id/proofs', authenticate, upload.single('proof'), claimsController.uploadClaimProof);
router.patch('/:id/status', authenticate, claimsController.updateClaimStatus);
router.post('/:id/dispute', authenticate, claimsController.openDispute);

module.exports = router;
