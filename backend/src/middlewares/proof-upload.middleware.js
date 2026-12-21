const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const { AppError } = require('./error.middleware');

const directory = path.resolve(__dirname, '../../private-proofs');
fs.mkdirSync(directory, { recursive: true });

const extensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf'
};

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, directory),
  filename: (_req, file, callback) => {
    callback(null, crypto.randomBytes(20).toString('hex') + extensions[file.mimetype]);
  }
});

const maxMb = Number.parseInt(process.env.MAX_FILE_SIZE_MB || '5', 10);
if (!Number.isSafeInteger(maxMb) || maxMb < 1) {
  throw new Error('MAX_FILE_SIZE_MB must be a positive integer');
}
const upload = multer({
  storage,
  limits: { fileSize: maxMb * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (!extensions[file.mimetype]) {
      return callback(new AppError('Invalid proof type. Only JPEG, PNG, WEBP and PDF are permitted.', 400));
    }
    callback(null, true);
  }
});

function proofUpload(fieldName) {
  const uploadField = upload.single(fieldName);
  return (req, res, next) => {
    uploadField(req, res, (error) => {
      if (error instanceof multer.MulterError) {
        const statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const message = error.code === 'LIMIT_FILE_SIZE'
          ? `Proof file must be ${maxMb} MB or smaller`
          : error.message;
        return next(new AppError(message, statusCode));
      }
      next(error);
    });
  };
}

proofUpload.directory = directory;

module.exports = proofUpload;
