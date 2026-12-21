const express = require('express');
const router = express.Router();
const usersController = require('./users.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

router.get('/profile', authenticate, usersController.getProfile);
router.put('/profile', authenticate, usersController.updateProfile);
router.put('/change-password', authenticate, usersController.changePassword);
router.post('/avatar', authenticate, upload.single('avatar'), usersController.uploadAvatar);
router.post('/live-location/start', authenticate, authorize('finder', 'item_owner'), usersController.startLiveLocationSharing);
router.post('/live-location', authenticate, authorize('finder', 'item_owner'), usersController.updateLiveLocation);
router.delete('/live-location', authenticate, authorize('finder', 'item_owner'), usersController.stopLiveLocationSharing);

module.exports = router;
