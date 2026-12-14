const express = require('express');
const router = express.Router();
const chatController = require('./chat.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');

router.post('/permissions', authenticate, authorize('item_owner'), chatController.requestChatPermission);
router.get('/permissions/my', authenticate, chatController.getMyChatPermissions);
router.get('/permissions/state/:foundItemId', authenticate, authorize('item_owner'), chatController.getChatRequestState);
router.get('/conversations', authenticate, chatController.getConversations);
router.get('/conversations/:id/messages', authenticate, chatController.getMessages);
router.post('/conversations/:id/messages', authenticate, chatController.sendMessage);

module.exports = router;
