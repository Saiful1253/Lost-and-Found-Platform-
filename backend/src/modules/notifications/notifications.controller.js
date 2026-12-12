const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');

/**
 * Get notifications for logged-in user
 */
const getMyNotifications = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await query(
      `SELECT * FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );

    return sendSuccess(res, { data: result.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Mark a notification as read
 */
const markAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const notificationId = req.params.id;

    await query(
      'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2',
      [notificationId, userId]
    );

    return sendSuccess(res, { message: 'Notification marked as read' });
  } catch (error) {
    next(error);
  }
};

/**
 * Mark all notifications as read for the logged-in user
 */
const markAllAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await query(
      'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
      [userId]
    );

    return sendSuccess(res, {
      message: 'All notifications marked as read',
      data: { updated: result.rowCount }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getMyNotifications,
  markAsRead,
  markAllAsRead
};
