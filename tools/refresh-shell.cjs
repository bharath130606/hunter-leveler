'use strict';

// Release maintenance only. The checked-in site runs directly from GitHub Pages.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file));
const write = (file, text) => fs.writeFileSync(path.join(root, file), text);
const digest = (data, encoding) => createHash('sha256').update(data).digest(encoding);
const integrity = (file) => 'sha256-' + digest(read(file), 'base64');

const html = read('index.html').toString().replace(
  /(<(?:script src|link rel="stylesheet" href)="\.\/([^"]+)")(?: integrity="[^"]+")?/g,
  (_, tag, file) => tag + ' integrity="' + integrity(file) + '"',
);
write('index.html', html);
const worker = read('sw.js').toString();
const manifest = /const assets = (\{[\s\S]*?\});/;
const files = Object.keys(JSON.parse(worker.match(manifest)[1])).sort();
const pins = JSON.stringify(Object.fromEntries(files.map((file) => [file, integrity(file)])), null, 2);
write('sw.js', worker.replace(manifest, 'const assets = ' + pins + ';')
  .replace(/const cacheName = prefix \+ '[^']+';/, "const cacheName = prefix + 'v1.1-" + digest(pins, 'hex').slice(0, 12) + "';"));
