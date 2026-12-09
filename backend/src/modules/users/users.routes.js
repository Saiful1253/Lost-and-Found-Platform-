const express = require('express');
const router = express.Router();
const usersController = require('./users.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

router.get('/profile', authenticate, usersController.getProfile);
router.put('/profile', authenticate, usersController.updateProfile);
router.put('/change-password', authenticate, usersController.changePassword);
router.post('/avatar', authenticate, upload.single('avatar'), usersController.uploadAvatar);

module.exports = router;
