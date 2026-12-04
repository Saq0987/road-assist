/* ============================================
   RoadAssist — middleware/upload.js
   Multer configuration for image uploads
   ============================================ */

const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const isServerless = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL
);

/* Ensure writable upload directory exists (use /tmp on serverless platforms) */
const uploadDir = isServerless
  ? path.join(os.tmpdir(), 'roadassist-uploads')
  : path.join(__dirname, '../uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

/* Strictly map verified image MIME types to safe extensions */
const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp'
};

const ALLOWED_CLIENT_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

/* Storage configuration */
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const safeExt = MIME_TO_EXT[file.mimetype] || '.jpg';
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `req-${uniqueSuffix}${safeExt}`);
  }
});

/* File filter - only safe raster images */
const fileFilter = (req, file, cb) => {
  const mimeOk = Object.prototype.hasOwnProperty.call(MIME_TO_EXT, file.mimetype);
  const origExt = path.extname(file.originalname || '').toLowerCase();
  const extOk = !origExt || ALLOWED_CLIENT_EXTS.has(origExt);

  if (mimeOk && extOk) {
    cb(null, true);
  } else {
    const err = new Error('Only JPEG, PNG, GIF, or WebP image files are allowed');
    err.status = 400;
    cb(err, false);
  }
};

/* Multer instance */
const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB max
});

upload.uploadDir = uploadDir;
module.exports = upload;
