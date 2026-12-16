const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 5, fields: 6, fieldSize: 30000 } }).array('files', 5);
module.exports = (req, res, next) => upload(req, res, error => {
  if (error) return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'Each delivery file must be at most 10 MB.' : 'Upload at most five files with valid delivery fields.' });
  next();
});
