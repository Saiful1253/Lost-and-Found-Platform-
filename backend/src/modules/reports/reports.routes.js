const express = require('express');
const router = express.Router();
const reportsController = require('./reports.controller');
const { authenticate } = require('../../middlewares/auth.middleware');

router.post('/', authenticate, reportsController.createReport);

module.exports = router;
