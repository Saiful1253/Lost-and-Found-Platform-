const express = require('express');
const router = express.Router();
const categoriesController = require('./categories.controller');
const { authenticate, authorize } = require('../../middlewares/auth.middleware');

router.get('/', categoriesController.getAllCategories);
router.post('/', authenticate, authorize('admin'), categoriesController.createCategory);
router.patch('/:id', authenticate, authorize('admin'), categoriesController.updateCategory);
router.delete('/:id', authenticate, authorize('admin'), categoriesController.deleteCategory);

module.exports = router;
