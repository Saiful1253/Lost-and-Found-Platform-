const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Request chat permission between finder and owner
 */
const requestChatPermission = async (req, res, next) => {
  try {
    const requested_by = req.user.id;
    const { finder_id, owner_id, found_item_id } = req.body;

    if (!finder_id || !owner_id) {
      return next(new AppError('finder_id and owner_id are required', 400));
    }
    if (finder_id === owner_id) {
      return next(new AppError('Cannot request chat with yourself', 400));
    }

    const result = await query(
      `INSERT INTO chat_permissions (finder_id, owner_id, found_item_id, requested_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (finder_id, owner_id, found_item_id) DO NOTHING
       RETURNING *`,
      [finder_id, owner_id, found_item_id || null, requested_by]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Chat permission request already exists', 409));
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Chat permission requested for admin approval',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List conversations for the logged-in user
 */
const getConversations = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await query(
      `SELECT c.*,
              u_finder.full_name AS finder_name,
              u_owner.full_name AS owner_name,
              fi.title AS item_title
       FROM conversations c
       JOIN users u_finder ON c.finder_id = u_finder.id
       JOIN users u_owner ON c.owner_id = u_owner.id
       LEFT JOIN found_items fi ON c.found_item_id = fi.id
       WHERE c.finder_id = $1 OR c.owner_id = $1
       ORDER BY c.updated_at DESC`,
      [userId]
    );

    return sendSuccess(res, { data: result.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Get messages inside a conversation
 */
const getMessages = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const conversationId = req.params.id;

    const conv = await query(
      'SELECT id FROM conversations WHERE id = $1 AND (finder_id = $2 OR owner_id = $2)',
      [conversationId, userId]
    );
    if (conv.rowCount === 0) {
      return next(new AppError('Conversation not found or access denied', 404));
    }

    const messages = await query(
      `SELECT m.*, u.full_name AS sender_name
       FROM messages m
       JOIN users u ON m.sender_id = u.id
       WHERE m.conversation_id = $1
       ORDER BY m.sent_at ASC`,
      [conversationId]
    );

    return sendSuccess(res, { data: messages.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Send a message in a conversation
 */
const sendMessage = async (req, res, next) => {
  try {
    const senderId = req.user.id;
    const conversationId = req.params.id;
    const { body } = req.body;

    if (!body || !body.trim()) {
      return next(new AppError('Message body cannot be empty', 400));
    }

    const conv = await query(
      'SELECT id, status FROM conversations WHERE id = $1 AND (finder_id = $2 OR owner_id = $2)',
      [conversationId, senderId]
    );
    if (conv.rowCount === 0) {
      return next(new AppError('Conversation not found or access denied', 404));
    }
    if (conv.rows[0].status === 'closed') {
      return next(new AppError('This conversation is closed', 400));
    }

    const result = await query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [conversationId, senderId, body.trim()]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Message sent',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  requestChatPermission,
  getConversations,
  getMessages,
  sendMessage
};
