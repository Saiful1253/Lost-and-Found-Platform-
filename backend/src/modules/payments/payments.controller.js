const { withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const { BKASH_CONFIG, completeBkashVerificationPayment } = require('./bkash.service');

const parseId = (value) => {
  if (!/^\d+$/.test(String(value || ''))) return null;
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const getBkashConfig = (_req, res) => {
  return sendSuccess(res, { data: BKASH_CONFIG });
};

const confirmBkashPayment = async (req, res, next) => {
  try {
    const claimId = parseId(req.params.id || req.params.claimId);
    const ownerId = req.user.id;
    const trxId = String(req.body.trx_id || '').trim();
    if (!claimId) return next(new AppError('Invalid claim id', 400));
    if (trxId.length < 4 || trxId.length > 120) {
      return next(new AppError('Enter a valid bKash Transaction ID (TrxID)', 400));
    }

    const result = await withTransaction((client) =>
      completeBkashVerificationPayment(client, { claimId, ownerId, trxId })
    );

    return sendSuccess(res, {
      message: 'bKash payment confirmed and ownership verification completed',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getBkashConfig,
  confirmBkashPayment
};
