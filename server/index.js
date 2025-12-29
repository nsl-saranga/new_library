const express = require('express');
const path = require('path');
const { createSecureUploader } = require('../new_library');

const app = express();

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

/* ----------- SIMPLE, CLEAN CONFIG ----------- */
const uploadMiddleware = createSecureUploader({
  uploadDir: path.join(__dirname, '..', 'uploads'),
  maxFileSize: 2 * 1024 * 1024, // optional
  allowedExts: ['.jpg', '.png', '.pdf', '.docx'] // optional
});

app.post('/upload', uploadMiddleware, (req, res) => {
  const { size } = res.locals.uploadResult;
  res.send(`Upload successful (${(size / 1024).toFixed(2)} KB)`);
});

app.listen(3000, () => console.log('Server running on port 3000'));
