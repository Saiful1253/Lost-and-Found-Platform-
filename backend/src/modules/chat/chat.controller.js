const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Request chat permission between the finder of an item and the requesting
 * item owner. The finder id is derived server-side so it can never be spoofed
 * or learned from the client.
 */
const requestChatPermission = async (req, res, next) => {
  try {
    const owner_id = req.user.id;
    const found_item_id = Number.parseInt(req.body.found_item_id, 10);

    if (!found_item_id) {
      return next(new AppError('found_item_id is required', 400));
    }

    const itemRes = await query(
      'SELECT id, finder_id, status FROM found_items WHERE id = $1',
      [found_item_id]
    );
    if (itemRes.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }

    const item = itemRes.rows[0];
    if (!['active', 'matched'].includes(item.status)) {
      return next(new AppError('This listing is no longer active', 400));
    }
    if (item.finder_id === owner_id) {
      return next(new AppError('You cannot request chat on your own listing', 400));
    }

    const result = await query(
      `INSERT INTO chat_permissions (finder_id, owner_id, found_item_id, requested_by)
       VALUES ($1, $2, $3, $2)
       ON CONFLICT (finder_id, owner_id, found_item_id) DO NOTHING
       RETURNING *`,
      [item.finder_id, owner_id, found_item_id]
    );

    if (result.rowCount === 0) {
      return next(new AppError('You have already requested chat for this item', 409));
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Chat request submitted for admin approval',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Chat permission state for the logged-in owner on one found item.
 */
const getChatRequestState = async (req, res, next) => {
  try {
    const found_item_id = Number.parseInt(req.params.foundItemId, 10);
    if (!found_item_id) {
      return next(new AppError('Invalid item id', 400));
    }

    const result = await query(
      `SELECT cp.id, cp.status::text AS status, cp.review_note, cp.created_at,
              c.id AS conversation_id
       FROM chat_permissions cp
       LEFT JOIN conversations c ON c.permission_id = cp.id
       WHERE cp.found_item_id = $1 AND cp.owner_id = $2
       ORDER BY cp.created_at DESC
       LIMIT 1`,
      [found_item_id, req.user.id]
    );

    return sendSuccess(res, { data: result.rowCount ? result.rows[0] : null });
  } catch (error) {
    next(error);
  }
};

/**
 * Every chat permission involving the logged-in user (owner or finder).
 */
const getMyChatPermissions = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await query(
      `SELECT cp.id, cp.status::text AS status, cp.review_note, cp.created_at,
              cp.found_item_id, fi.title AS item_title,
              c.id AS conversation_id
       FROM chat_permissions cp
       LEFT JOIN found_items fi ON fi.id = cp.found_item_id
       LEFT JOIN conversations c ON c.permission_id = cp.id
       WHERE cp.finder_id = $1 OR cp.owner_id = $1
       ORDER BY cp.created_at DESC`,
      [userId]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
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
      `SELECT c.id, c.permission_id, c.finder_id, c.owner_id, c.found_item_id,
              c.status::text AS status, c.created_at, c.updated_at,
              u_finder.full_name AS finder_name,
              u_owner.full_name AS owner_name,
              fi.title AS item_title,
              lm.body AS last_message,
              lm.sent_at AS last_message_at,
              COALESCE(unread.count, 0)::int AS unread_count
       FROM conversations c
       JOIN users u_finder ON c.finder_id = u_finder.id
       JOIN users u_owner ON c.owner_id = u_owner.id
       LEFT JOIN found_items fi ON c.found_item_id = fi.id
       LEFT JOIN LATERAL (
         SELECT m.body, m.sent_at
         FROM messages m
         WHERE m.conversation_id = c.id
         ORDER BY m.sent_at DESC
         LIMIT 1
       ) lm ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM messages m
         WHERE m.conversation_id = c.id
           AND m.sender_id <> $1
           AND m.is_read = FALSE
       ) unread ON TRUE
       WHERE c.finder_id = $1 OR c.owner_id = $1
       ORDER BY COALESCE(lm.sent_at, c.updated_at, c.created_at) DESC`,
      [userId]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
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
    const conversationId = Number.parseInt(req.params.id, 10);
    if (!conversationId) return next(new AppError('Invalid conversation id', 400));

    const conv = await query(
      `SELECT c.id, c.finder_id, c.owner_id, c.found_item_id, c.status::text AS status,
              u_finder.full_name AS finder_name, u_owner.full_name AS owner_name,
              fi.title AS item_title
       FROM conversations c
       JOIN users u_finder ON c.finder_id = u_finder.id
       JOIN users u_owner ON c.owner_id = u_owner.id
       LEFT JOIN found_items fi ON c.found_item_id = fi.id
       WHERE c.id = $1 AND (c.finder_id = $2 OR c.owner_id = $2)`,
      [conversationId, userId]
    );
    if (conv.rowCount === 0) {
      return next(new AppError('Conversation not found or access denied', 404));
    }

    await query(
      `UPDATE messages
       SET is_read = TRUE, read_at = COALESCE(read_at, now())
       WHERE conversation_id = $1 AND sender_id <> $2 AND is_read = FALSE`,
      [conversationId, userId]
    );

    const messages = await query(
      `SELECT m.id, m.conversation_id, m.sender_id, m.body, m.is_read, m.sent_at, m.read_at,
              u.full_name AS sender_name
       FROM messages m
       JOIN users u ON m.sender_id = u.id
       WHERE m.conversation_id = $1
       ORDER BY m.sent_at ASC`,
      [conversationId]
    );

    return sendSuccess(res, { data: { conversation: conv.rows[0], messages: messages.rows } });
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
    const conversationId = Number.parseInt(req.params.id, 10);
    const body = String(req.body && req.body.body ? req.body.body : '').trim();

    if (!conversationId) return next(new AppError('Invalid conversation id', 400));
    if (!body) return next(new AppError('Message body cannot be empty', 400));
    if (body.length > 2000) return next(new AppError('Message is too long (max 2000 characters)', 400));

    const conv = await query(
      'SELECT id, status::text AS status FROM conversations WHERE id = $1 AND (finder_id = $2 OR owner_id = $2)',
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
       RETURNING id, conversation_id, sender_id, body, is_read, sent_at, read_at`,
      [conversationId, senderId, body]
    );

    await query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversationId]);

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
  getChatRequestState,
  getMyChatPermissions,
  getConversations,
  getMessages,
  sendMessage
};
