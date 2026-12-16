const { randomUUID } = require('node:crypto');
const path = require('node:path');
const cloudinary = require('../config/cloudnary');
const error = message => Object.assign(new Error(message), { status: 400 });
const types = {
  '.pdf': ['application/pdf'], '.zip': ['application/zip', 'application/x-zip-compressed'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.png': ['image/png'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.webp': ['image/webp'],
  '.txt': ['text/plain'], '.md': ['text/plain', 'text/markdown'], '.csv': ['text/csv', 'application/vnd.ms-excel', 'text/plain'], '.json': ['application/json', 'text/plain'],
};
function validate(files) {
  if (!Array.isArray(files) || files.length > 5) throw error('Upload at most five delivery files.');
  if (files.reduce((total, file) => total + file.size, 0) > 50 * 1024 * 1024) throw error('Delivery files must total at most 50 MB.');
  for (const file of files) {
    const extension = path.extname(file.originalname || '').toLowerCase();
    if (!file.originalname || file.originalname.length > 160 || /[\\/\x00-\x1f]/.test(file.originalname)) throw error('Use a simple filename without path characters.');
    if (!types[extension]?.includes(file.mimetype)) throw error('Upload PDF, ZIP, DOCX, XLSX, PNG, JPEG, WebP, TXT, Markdown, CSV or JSON files with a matching file type.');
    if (!file.size || file.size > 10 * 1024 * 1024 || !Buffer.isBuffer(file.buffer) || file.buffer.length !== file.size) throw error('Each file must contain data and be at most 10 MB.');
    const header = file.buffer.subarray(0, 12);
    const zip = header[0] === 0x50 && header[1] === 0x4b && [0x03, 0x05, 0x07].includes(header[2]);
    const valid = extension === '.pdf' ? header.subarray(0, 5).toString() === '%PDF-' : ['.zip', '.docx', '.xlsx'].includes(extension) ? zip : extension === '.png' ? header.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : ['.jpg', '.jpeg'].includes(extension) ? header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff : extension === '.webp' ? header.subarray(0,4).toString() === 'RIFF' && header.subarray(8,12).toString() === 'WEBP' : !file.buffer.includes(0);
    if (!valid) throw error(`The contents of ${file.originalname} do not match its file type.`);
  }
}
async function remove(assets) {
  await Promise.allSettled(assets.filter(a => a.publicId).map(asset => cloudinary.uploader.destroy(asset.publicId, { resource_type: 'raw', type: 'authenticated' })));
}
async function upload(files, {folder='justfai-deliveries'}={}) {
  if (files.length && (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET)) throw Object.assign(new Error('Delivery file storage is unavailable. Try again later or submit delivery links.'), { status: 503 });
  const assets = [];
  try {
    for (const file of files) {
      const publicId = `${folder}/${randomUUID()}${path.extname(file.originalname).toLowerCase()}`;
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({ resource_type: 'raw', type: 'authenticated', public_id: publicId, overwrite: false }, (err, value) => err ? reject(err) : resolve(value));
        stream.end(file.buffer);
      });
      assets.push({ type: 'file', name: file.originalname, publicId: result.public_id, bytes: file.size, mime: file.mimetype });
    }
    return assets;
  } catch (err) { await remove(assets); throw Object.assign(new Error('Delivery files could not be stored. Your delivery has not been submitted; retry the upload.'), { status: 503 }); }
}
function downloadUrl(asset) {
  return cloudinary.utils.private_download_url(asset.publicId, '', { resource_type: 'raw', type: 'authenticated', attachment: true, expires_at: Math.floor(Date.now() / 1000) + 120 });
}
module.exports = { validate, upload, remove, downloadUrl };
