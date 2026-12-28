// Simple static file server for the LostLink Admin Panel.
// Run from this folder:  node server.js
// Then open:             http://localhost:5500
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = __dirname; // admin/ folder (this file's folder)
const port = 5500;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

http
  .createServer((req, res) => {
    let urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/') urlPath = '/index.html';
    if (urlPath === '/server.js') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    const filePath = path.join(root, urlPath);
    if (!filePath.startsWith(root)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found: ' + urlPath);
        return;
      }
      const ext = path.extname(filePath);
      const type = types[ext] || 'application/octet-stream';
      const isHtml = ext === '.html' || urlPath === '/';
      const isAsset = ext === '.js' || ext === '.css';
      const headers = {
        'Content-Type': type,
        'Cache-Control': isHtml ? 'no-store, no-cache, must-revalidate, private' : (isAsset ? 'no-cache' : 'public, max-age=86400'),
        'Vary': 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin'
      };
      if (isHtml) {
        headers['Pragma'] = 'no-cache';
        headers['Expires'] = '0';
      }
      const accept = String(req.headers['accept-encoding'] || '');
      const compressible = /^(text\/|application\/(javascript|json|svg\+xml))/.test(type);
      if (compressible && accept.includes('gzip') && data.length > 1024) {
        zlib.gzip(data, (gzErr, gz) => {
          if (gzErr || !gz) { res.writeHead(200, headers); res.end(data); return; }
          headers['Content-Encoding'] = 'gzip';
          res.writeHead(200, headers);
          res.end(gz);
        });
        return;
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  })
  .listen(port, () => console.log(`Admin panel ready on http://localhost:${port}`));
