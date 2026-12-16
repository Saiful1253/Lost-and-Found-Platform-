const express = require('express');
const router = express.Router();
const aiController = require('./ai.controller');

router.post('/chat', aiController.chat);
router.post('/session/end', aiController.endSession);

module.exports = router;
