const busboy = require('busboy');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ------------------ INTERNAL MAGIC DATABASE ------------------ */
const MAGIC_DB = {
  '.jpg':  { bytes: [0xFF, 0xD8] },
  '.jpeg': { bytes: [0xFF, 0xD8] },
  '.png':  { bytes: [0x89, 0x50, 0x4E, 0x47] },
  '.gif':  { bytes: [0x47, 0x49, 0x46] },
  '.webp': { special: 'WEBP' },
  '.pdf':  { bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  '.docx': { bytes: [0x50, 0x4B] }, // ZIP
  '.zip':  { bytes: [0x50, 0x4B] }
};

function createSecureUploader(options = {}) {
  const {
    uploadDir,
    maxFileSize = 10 * 1024 * 1024, // 10MB default
    allowedExts = null // null = allow ANY
  } = options;

  if (!uploadDir) throw new Error('uploadDir is required');

  return function secureUploadMiddleware(req, res, next) {
    let uploadError = null;
    let responded = false;
    let totalSize = 0;

    const bb = busboy({
      headers: req.headers,
      limits: { fileSize: maxFileSize }
    });

    bb.on('file', (name, file, info) => {
      const { filename } = info;
      const ext = path.extname(filename).toLowerCase();

      /* ---------- OPTIONAL EXTENSION POLICY ---------- */
      if (Array.isArray(allowedExts) && !allowedExts.includes(ext)) {
        uploadError = `File type not allowed: ${ext}`;
        file.resume();
        return;
      }

      const safeName = crypto.randomUUID() + ext;
      const saveTo = path.join(uploadDir, safeName);
      const writeStream = fs.createWriteStream(saveTo);

      let headerBuffer = Buffer.alloc(0);
      let headerChecked = false;
      let aborted = false;

      writeStream.on('error', () => {
        if (!uploadError) uploadError = 'File write error';
        aborted = true;
        file.unpipe(writeStream);
        file.resume();
        fs.unlink(saveTo, () => {});
      });

      file.on('data', chunk => {
        if (aborted) return;

        totalSize += chunk.length;

        if (!headerChecked) {
          headerBuffer = Buffer.concat([headerBuffer, chunk]);

          const rule = MAGIC_DB[ext];
          if (rule && headerBuffer.length >= 12) {
            headerChecked = true;
            let valid = true;

            if (rule.bytes) {
              for (let i = 0; i < rule.bytes.length; i++) {
                if (headerBuffer[i] !== rule.bytes[i]) {
                  valid = false;
                  break;
                }
              }
            }

            if (rule.special === 'WEBP') {
              valid =
                headerBuffer.slice(0, 4).toString() === 'RIFF' &&
                headerBuffer.slice(8, 12).toString() === 'WEBP';
            }

            if (!valid) {
              aborted = true;
              uploadError = 'Invalid file content';
              file.unpipe(writeStream);
              writeStream.destroy();
              file.resume();
              fs.unlink(saveTo, () => {});
            }
          }
        }
      });

      file.on('limit', () => {
        if (aborted) return;
        aborted = true;
        uploadError = 'File size limit exceeded';
        file.unpipe(writeStream);
        writeStream.destroy();
        file.resume();
        fs.unlink(saveTo, () => {});
      });

      file.pipe(writeStream);
    });

    bb.on('finish', () => {
      if (responded) return;
      responded = true;

      if (uploadError) return res.status(400).send(uploadError);

      res.locals.uploadResult = { size: totalSize };
      next();
    });

    req.pipe(bb);
  };
}

module.exports = { createSecureUploader };
