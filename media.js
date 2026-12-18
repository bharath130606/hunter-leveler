'use strict';

const HunterMedia = (() => {
  const slots = Object.freeze([
    { id: 'level', label: 'Level Up' },
    { id: 'rank', label: 'Rank Up' },
    { id: 'click', label: 'HUD Click' },
    { id: 'daily', label: 'Daily Quest' },
    { id: 'xp', label: 'XP Gain' },
    { id: 'title', label: 'New Title' },
    { id: 'monarch', label: 'Monarch' },
    { id: 'emblem', label: 'Hunter emblem', image: true },
  ]);
  const supportedTypes = {
    mp3: ['audio/mpeg', 'audio/mp3', 'audio/x-mpeg', 'audio/x-mp3'],
    wav: ['audio/wav', 'audio/wave', 'audio/x-wav', 'audio/vnd.wave'],
    png: ['image/png'],
    jpg: ['image/jpeg', 'image/pjpeg'],
    webp: ['image/webp'],
  };
  const databaseName = 'hunter-system-private-media';
  const storeName = 'assets';

  async function inspect(blob, image) {
    const max = image ? 3 : 6;
    if (!(blob instanceof Blob) || !blob.size || blob.size > max * 1024 * 1024) {
      throw new Error('Choose a nonempty file up to ' + max + ' MB.');
    }
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const ascii = String.fromCharCode(...bytes);
    let format;
    if (image) {
      if (bytes[0] === 0x89 && ascii.slice(1, 8) === 'PNG\r\n\x1a\n') format = 'png';
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) format = 'jpg';
      if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') format = 'webp';
    } else {
      if (ascii.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) format = 'mp3';
      if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WAVE') format = 'wav';
    }
    if (!format || (blob.type && !supportedTypes[format].includes(blob.type))) {
      throw new Error(image ? 'Choose a PNG, JPEG or WebP image.' : 'Choose an MP3 or WAV sound.');
    }
    return format;
  }

  async function imageUrl(blob) {
    await inspect(blob, true);
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (image.naturalWidth < 1 || image.naturalHeight < 1 || image.naturalWidth > 2048 || image.naturalHeight > 2048) {
        throw new Error('Use an emblem no larger than 2048 × 2048 pixels.');
      }
      return url;
    } catch (error) {
      URL.revokeObjectURL(url);
      if (error instanceof DOMException) throw new Error('The image could not be decoded.');
      throw error;
    }
  }

  function create() {
    const assets = new Map();
    let database;
    let load;

    function open() {
      if (!database) {
        database = new Promise((resolve, reject) => {
          const connection = window.indexedDB.open(databaseName, 1);
          let blocked = false;
          connection.onupgradeneeded = () => connection.result.createObjectStore(storeName, { keyPath: 'id' });
          connection.onerror = () => reject(connection.error);
          connection.onblocked = () => {
            blocked = true;
            reject(new Error('Private media storage is busy.'));
          };
          connection.onsuccess = () => {
            const db = connection.result;
            if (blocked) {
              db.close();
              return;
            }
            db.onversionchange = () => {
              db.close();
              database = undefined;
            };
            resolve(db);
          };
        }).catch((error) => {
          database = undefined;
          throw error;
        });
      }
      return database;
    }

    async function transaction(mode, operation) {
      try {
        const db = await open();
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const request = operation(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(request.result);
          tx.onabort = () => reject(tx.error);
        });
      } catch {
        throw new Error('Private media storage is unavailable or full.');
      }
    }

    function ready() {
      if (!load) {
        load = transaction('readonly', (store) => store.getAll()).then(async (records) => {
          await Promise.all(records.map(async ({ id, name, blob }) => {
            const slot = slots.find((item) => item.id === id);
            if (!slot || typeof name !== 'string') return;
            try {
              await inspect(blob, slot.image);
              assets.set(id, { id, name, blob });
            } catch {
              // The user can still remove a record that cannot be played or rendered.
              assets.set(id, { id, name, blob: null });
            }
          }));
        }).catch((error) => {
          load = undefined;
          throw error;
        });
      }
      return load;
    }

    async function replace(id, file, audio) {
      const slot = slots.find((item) => item.id === id);
      if (!slot) throw new Error('Unknown media slot.');
      await ready();
      let blob;
      if (slot.image) {
        const url = await imageUrl(file);
        URL.revokeObjectURL(url);
        blob = file.slice(0, file.size, file.type);
      } else {
        const format = await inspect(file, false);
        blob = file.slice(0, file.size, supportedTypes[format][0]);
        try {
          await audio.decode(blob);
        } catch (error) {
          throw new Error(error instanceof DOMException ? 'The sound could not be decoded.' : error.message);
        }
      }
      const record = { id, name: file.name, blob };
      await transaction('readwrite', (store) => store.put(record));
      assets.set(id, record);
    }

    async function remove(id) {
      await ready();
      await transaction('readwrite', (store) => store.delete(id));
      assets.delete(id);
    }

    return { ready, replace, remove, get: (id) => assets.get(id) };
  }

  return { slots, create, imageUrl };
})();

if (typeof module !== 'undefined') module.exports = HunterMedia;
