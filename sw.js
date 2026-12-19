'use strict';

// SHA-256 integrity pins make a partially published release fail installation.
// Keep the allowlist, pins and cache suffix together when shipping a release.
const assets = {
  "app.js": "sha256-rtL+nb8aYeTrDtASiIMcuB4IZr/ZrKDS0Y+uqz4oug4=",
  "audio.js": "sha256-n1t3aEh2rZttFGJRbBEhQtzgHnCAf10ThMRXltExOfc=",
  "crests.svg": "sha256-1PI4UNykevpwuctPtwDlSnn+ggO61QamQECnfbDL5+Y=",
  "fonts/orbitron.woff2": "sha256-7mrMWtU0kBj5ynH6uBGBRBYOEQg4kxh0FQoaw/l9s40=",
  "fonts/rajdhani.woff2": "sha256-W35Kb5cWPCY2ck1N6QME/IlWU9z+ZMZ6eiLyYzHKXF8=",
  "fonts/share-tech-mono.woff2": "sha256-Qea58pf32aLfKqonQJL3bS9ycRoVykVff09Pksrxa3I=",
  "gist-sync.js": "sha256-uEGnZdKta/GnVBVkvpGXGyEJtoJKTpvWhsB+JRRMVRw=",
  "icons/hunter-192.png": "sha256-yyy0ueu5fZ2y0Lnmc5dEkeuoLNJ5rL3P1G5uc+3GN/E=",
  "icons/hunter-512.png": "sha256-UmgCQK5Xju6fx6JBX6TWRY9tUwOL4kUw+qnTC1aBkig=",
  "index.html": "sha256-FJqhgDl4ex7NyRZbgtzrRbO9wIht6+j76sWxZ5Cltjk=",
  "logic.js": "sha256-YH2XA2H9h2jkrGw/Qv5tY963PCIRurqa1PtU2HN9Th4=",
  "mana.js": "sha256-veqP1iR12c5RGkwGPtfoq6jeOsEX7mjqHF0t80D/ngo=",
  "manifest.webmanifest": "sha256-n1vA6TjSr0LhatdLwmXZAqVdjxd+WjEXFDlJYFZRyrk=",
  "media.js": "sha256-q3n2McktbTkWqawSGgT0N54NtPQ64aF83IsfKXlDXlI=",
  "recovery.js": "sha256-6Z1sgQnQtBHjOOuUP+/z78gvBgJdGiT6NWloMMWoOyY=",
  "storage.js": "sha256-KtvxQUwjDg9HxMektYsn81dI4njIir84bMwidT1F7lY=",
  "style.css": "sha256-ma+RbxaWMUq/yV+7TlS0PKxutVyFp6nrrRzrJYd9NQY=",
  "system.js": "sha256-z4YHG1H+XmM6wt2OPnQmdYTN3i8PvawSw3ol+w8WSwU=",
  "titles.js": "sha256-paX4b0jMQlJxckGdEvnzpHUBl/qjt/vl3Ml5kW0hHPM=",
  "views.js": "sha256-r+XWDL0/sxqAAifjjPXbcFklmDIV+GDZaW1KwoCLTDU="
};
const prefix = 'hunter-leveler-shell:' + self.registration.scope + ':';
const cacheName = prefix + 'v1.1-493d4162003a';
const root = self.registration.scope;
const paths = new Map(Object.keys(assets).map((path) => [new URL(path, root).href, path]));
paths.set(root, 'index.html');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(Object.entries(assets).map(([path, integrity]) =>
      new Request(new URL(path, root), { cache: 'reload', credentials: 'omit', redirect: 'error', integrity })));
  })());
});

// The browser waits for the old controlled tabs to close. No forced activation,
// reload, or claim of a document that loaded a different shell.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)))));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const path = paths.get(request.url);
  if (!path || request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Range')) return;
  event.respondWith(caches.open(cacheName).then(async (cache) =>
    await cache.match(new URL(path, root)) || Response.error()));
});
