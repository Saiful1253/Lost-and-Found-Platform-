const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Report spam/fake listing (found_item, lost_report, or message)
 */
const createReport = async (req, res, next) => {
  try {
    const reporter_id = req.user.id;
    const { target_type, target_id, reason, details } = req.body;

    if (!['found_item', 'lost_report', 'message'].includes(target_type)) {
      return next(new AppError('target_type must be found_item, lost_report, or message', 400));
    }
    if (!target_id || !reason) {
      return next(new AppError('target_id and reason are required', 400));
    }

    const result = await query(
      `INSERT INTO listing_reports (reporter_id, target_type, target_id, reason, details)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [reporter_id, target_type, target_id, reason.trim(), details || null]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Report submitted for moderation',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createReport
};
