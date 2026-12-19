'use strict';

const HunterGist = ((Hunter, System, Store) => {
  const key = 'hunter-system-v1-gist-sync';
  const filename = 'hunter-leveler-save.json';
  const maxBytes = 4 * 1024 * 1024;
  const etag = Symbol('response ETag');
  const interval = 30_000;

  function normalizeId(value) {
    const input = value.trim();
    if (!input) return '';
    const url = /^https:\/\/gist\.github\.com\/(?:[\w-]+\/)?([\da-f]+)\/?(?:[?#].*)?$/i.exec(input);
    const id = url?.[1] ?? input;
    if (!/^[\da-f]{1,64}$/i.test(id)) throw new Error('Enter a Gist ID or an https://gist.github.com URL.');
    return id.toLowerCase();
  }

  function connected(token, gistId) {
    return {
      token, gistId, auto: true, lastSyncedRemoteVersion: null, lastSyncedLocalFingerprint: null,
      hasUnsyncedLocalChanges: true, lastSyncedAt: null, conflictVersion: null,
    };
  }

  function readConfig(storage) {
    try {
      const value = JSON.parse(storage.getItem(key));
      if (typeof value?.token === 'string' && value.token && normalizeId(value.gistId) === value.gistId && value.gistId) {
        return { ...connected(value.token, value.gistId), ...value };
      }
    } catch { /* A missing or unreadable connection can be set up again. */ }
    return null;
  }

  function versionOf(gist) {
    return gist.history?.[0]?.version || gist.updated_at;
  }

  const capacityError = 'Cloud backup exceeds 4 MiB. Both saves are retained. Download the cloud file from Gist Revisions and export a local full backup.';

  async function boundedText(response, limit) {
    if (Number(response.headers.get('Content-Length')) > limit) throw new Error(capacityError);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('GitHub returned an empty response.');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunks = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > limit) throw new Error(capacityError);
        chunks.push(decoder.decode(value, { stream: true }));
      }
      chunks.push(decoder.decode());
      return chunks.join('');
    } finally { await reader.cancel().catch(() => {}); }
  }

  function readRemote(gist) {
    if (gist?.public !== false) throw new Error('Choose a secret Gist. This Gist could not be verified as secret.');
    const version = versionOf(gist);
    if (typeof version !== 'string' || !version) throw new Error('GitHub did not return a Gist version. Try Sync Now again.');
    const file = gist.files?.[filename];
    if (file?.truncated === true) {
      throw new Error('GitHub truncated the cloud backup. Download the complete Gist file and review it with Import JSON.');
    }
    if (typeof file?.content !== 'string') throw new Error('This Gist is missing ' + filename + '. Check the Gist ID.');
    const size = new TextEncoder().encode(file.content).length;
    if (file.size > maxBytes || size > maxBytes) throw new Error(capacityError);
    if (file.size !== undefined && file.size !== size) throw new Error('Incomplete cloud backup. Both copies are retained.');
    try {
      const incoming = System.readBackup(file.content, { fullVersion: [2, System.activityVersion] });
      return { ...incoming, version };
    } catch {
      throw new Error('The cloud file is not a valid Full v2 or v3 backup. Check the Gist file and try again.');
    }
  }

  function hasData({ save, extra }) {
    const defaults = System.newExtra();
    return Object.keys(extra.journey ?? {}).length > 0 || save.skills.length > 0 || save.soundEnabled !== Hunter.emptySave().soundEnabled
      || Object.keys(extra.days).length > 0 || Object.keys(extra.practice).length > 0
      || Object.keys(defaults.preferences).some((name) =>
        JSON.stringify(extra.preferences[name]) !== JSON.stringify(defaults.preferences[name]));
  }

  function decide(config, remoteVersion, localHasData, remoteHasData) {
    if (config.conflictVersion) return 'conflict';
    if (!config.lastSyncedRemoteVersion) {
      if (localHasData && remoteHasData) return 'conflict';
      return localHasData ? 'push' : 'pull';
    }
    if (remoteVersion !== config.lastSyncedRemoteVersion) {
      return config.hasUnsyncedLocalChanges ? 'conflict' : 'pull';
    }
    return config.hasUnsyncedLocalChanges ? 'push' : 'current';
  }

  function gistBody({ save, extra }, create = false) {
    Hunter.validateSave(save);
    System.validateExtra(extra, save);
    const content = System.exportBackup(save, extra);
    if (new TextEncoder().encode(content).length > maxBytes) {
      throw new Error(capacityError);
    }
    const files = { [filename]: { content } };
    return create ? { description: 'Hunter System Sync Data', public: false, files } : { files };
  }

  function completed(config, version, fingerprint, dirty, now) {
    return {
      ...config, lastSyncedRemoteVersion: version, lastSyncedLocalFingerprint: fingerprint,
      hasUnsyncedLocalChanges: dirty, lastSyncedAt: now, conflictVersion: null,
    };
  }

  function create({ storage, locks, getLocal, applyRemote, onChange, fetchGist = fetch, online = () => navigator.onLine,
    digest = (data) => globalThis.crypto?.subtle?.digest('SHA-256', data), now = Date.now }) {
    let verified = false;
    let busy = false;
    let message = '';
    let timer;
    let lastAttempt = -Infinity;
    let retryAt = -Infinity;

    const config = () => readConfig(storage);
    const localLock = (action) => Store.exclusive(locks, action);

    function saveConfig(value) {
      try {
        if (value) storage.setItem(key, JSON.stringify(value));
        else storage.removeItem(key);
      } catch {
        throw new Error('Could not save sync settings on this device. Check browser storage and try again.');
      }
    }

    function status() {
      const value = config();
      return {
        verified, busy, message, gistId: value?.gistId, auto: value?.auto, conflict: Boolean(value?.conflictVersion),
        pending: value?.hasUnsyncedLocalChanges, lastSyncedAt: value?.lastSyncedAt,
      };
    }

    async function fingerprint(local) {
      const encoded = new TextEncoder().encode(JSON.stringify([local.rawCore, local.rawExtra]));
      const bytes = await digest(encoded);
      if (!bytes) throw new Error('Cloud sync needs a secure page. Open the app over HTTPS or localhost.');
      // Detect a local write interrupted before its sync flag could be saved.
      return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    async function request(method, token, id = '', body, expectedTag) {
      if (!online()) throw new Error('Offline — saved locally');
      const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2026-03-10',
      };
      if (expectedTag) headers['If-Match'] = expectedTag;
      if (body) headers['Content-Type'] = 'application/json';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        let response;
        try {
          response = await fetchGist('https://api.github.com/gists' + (id ? '/' + id : ''), {
            method, headers, body: body && JSON.stringify(body),
            cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
          });
        } catch {
          throw new Error(online() ? 'GitHub is unreachable — saved locally. Try Sync Now again.' : 'Offline — saved locally');
        }
        const limited = response.status === 429 || (response.status === 403
          && (response.headers.has('Retry-After') || response.headers.get('X-RateLimit-Remaining') === '0'));
        if (limited) {
          const delay = Number(response.headers.get('Retry-After')) * 1000;
          const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
          retryAt = Math.max(now() + Math.max(interval, delay), reset);
          throw new Error('GitHub rate limit reached — saved locally. Try again after ' + new Date(retryAt).toLocaleTimeString() + '.');
        }
        if ([401, 403].includes(response.status)) throw new Error('Auth error — check token and Gists Read & Write access.');
        if (response.status === 404) throw new Error('Gist not found — check the Gist ID and token access.');
        if (response.status === 412) throw new Error('The cloud changed before upload. Sync again to review both copies.');
        if (response.status === 422) throw new Error('GitHub rejected the backup. Check the Gist limits and try again.');
        if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + ' — saved locally. Try Sync Now again.');
        try {
          const gist = JSON.parse(await boundedText(response, maxBytes * 2));
          gist[etag] = response.headers.get('ETag');
          return gist;
        } catch (error) {
          if (error.message === capacityError) throw error;
          throw new Error('GitHub returned an unreadable response. Try Sync Now again.');
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    async function completeRemote(gist, value) {
      if (gist.id !== value.gistId || gist.public !== false) throw new Error('GitHub returned an unexpected Gist identity or visibility.');
      const file = gist.files?.[filename];
      if (!file?.truncated) return readRemote(gist);
      if (file.size > maxBytes) throw new Error(capacityError);
      const version = gist.history?.[0]?.version;
      const invalid = 'Cannot verify the truncated file against the reviewed Gist revision. Export a full backup and retry.';
      if (!/^[a-f0-9]{40}$/i.test(version ?? '') || !Number.isSafeInteger(file.size) || file.size <= 0) throw new Error(invalid);
      let url;
      try { url = new URL(file.raw_url); } catch { throw new Error(invalid); }
      const parts = url.pathname.split('/');
      if (url.origin !== 'https://gist.githubusercontent.com' || url.username || url.password || url.search || url.hash
        || parts.length !== 6 || !/^[a-z0-9-]+$/i.test(parts[1]) || parts[2] !== value.gistId || parts[3] !== 'raw'
        || !/^[a-f0-9]{40}$/i.test(parts[4]) || parts[5] !== filename || file.filename !== filename) throw new Error(invalid);
      // GitHub may use a blob SHA in raw_url. Bind that URL to the immutable API revision.
      if (parts[4] !== version) {
        const pinned = await request('GET', value.token, value.gistId + '/' + version);
        const reviewed = pinned.files?.[filename];
        if (pinned.id !== value.gistId || pinned.public !== false || reviewed?.raw_url !== file.raw_url
          || reviewed.filename !== filename || reviewed.size !== file.size) throw new Error(invalid);
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetchGist(url.href, { method: 'GET', cache: 'no-store', redirect: 'error',
          credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
        if (response.status !== 200 || response.redirected) throw new Error('Could not read the complete cloud file. Both copies are retained.');
        const content = await boundedText(response, maxBytes);
        if (new TextEncoder().encode(content).length !== file.size) throw new Error('Incomplete cloud backup. Both copies are retained.');
        return readRemote({ ...gist, files: { [filename]: { content } } });
      } finally { clearTimeout(timer); }
    }

    function schedule() {
      clearTimeout(timer);
      const value = config();
      if (value?.auto && value.hasUnsyncedLocalChanges && !value.conflictVersion) {
        timer = setTimeout(() => {
          if (config()?.hasUnsyncedLocalChanges) void sync(undefined, true);
        }, 1500);
      }
    }

    async function verifyLocal() {
      verified = false;
      onChange();
      try {
        await localLock(async () => {
          const value = config();
          if (!value || value.hasUnsyncedLocalChanges) return;
          const local = getLocal();
          if (await fingerprint(local) !== value.lastSyncedLocalFingerprint) localChanged();
          else verified = true;
        });
      } catch (error) { message = error.message; }
      onChange();
    }

    function requireResolution() {
      const value = config();
      if (value) saveConfig({ ...value, conflictVersion: 'review-after-recovery', hasUnsyncedLocalChanges: true });
    }

    function localChanged() {
      verified = false;
      const value = config();
      if (!value) return;
      try {
        if (!value.hasUnsyncedLocalChanges) saveConfig({ ...value, hasUnsyncedLocalChanges: true });
      } catch (error) {
        message = error.message;
      }
      schedule();
      onChange();
    }

    async function run(action, automatic = false) {
      if (busy || (automatic && now() < retryAt)) return;
      const task = async (lock) => {
        if (lock === null) return;
        busy = true;
        message = '';
        lastAttempt = now();
        onChange();
        try {
          await action();
        } catch (error) {
          message = error.message;
        } finally {
          busy = false;
          onChange();
        }
      };
      if (locks?.request) {
        // Keep network work out of the local-save lock. Prevent duplicate uploads from other tabs.
        busy = true;
        try {
          await locks.request(key, { ifAvailable: automatic }, task);
        } finally {
          busy = false;
        }
      } else {
        await task();
      }
    }

    async function finishUpload(value, local, localFingerprint, gist, checkedVersion) {
      if (gist.files?.[filename]?.truncated && !gist.history?.[0]?.version) {
        // Some mutation responses omit history. Accept a fresh head only if
        // complete content below matches the exact local snapshot just sent.
        gist = await request('GET', value.token, value.gistId);
      }
      const remote = await completeRemote(gist, value);
      if (System.exportBackup(remote.save, remote.extra) !== System.exportBackup(local.save, local.extra)) {
        await localLock(() => saveConfig({ ...(config() ?? value), conflictVersion: remote.version, hasUnsyncedLocalChanges: true }));
        throw new Error('GitHub returned different progress after upload. Review the cloud copy before syncing.');
      }
      await localLock(() => {
        const current = config() ?? value;
        const latest = getLocal();
        const dirty = local.rawCore !== latest.rawCore || local.rawExtra !== latest.rawExtra;
        const predecessor = gist.history?.[1]?.version;
        const overlapped = /^[a-f\d]{40}$/i.test(checkedVersion ?? '') &&
          remote.version !== checkedVersion && predecessor !== checkedVersion;
        if (current.conflictVersion === 'review-after-recovery' || overlapped) {
          saveConfig({ ...current, conflictVersion: remote.version, hasUnsyncedLocalChanges: true });
          message = 'Another cloud write overlapped this upload. Review the earlier copy in Gist Revisions before choosing.';
          return;
        }
        verified = !dirty;
        saveConfig(completed(current, remote.version, localFingerprint, dirty, now()));
        if (dirty) schedule();
      });
    }

    async function exchange(value, choice) {
      const reviewedGist = await request('GET', value.token, value.gistId);
      const remote = await completeRemote(reviewedGist, value);
      async function checkReviewedHead() {
        const latest = await request('GET', value.token, value.gistId);
        if (latest.public !== false || latest.id !== value.gistId || versionOf(latest) !== remote.version) {
          throw new Error('The cloud changed during download. Both saves are retained. Sync again to review.');
        }
      }
      const push = await localLock(async () => {
        const local = getLocal();
        const localFingerprint = await fingerprint(local);
        const current = config() ?? value;
        const dirty = current.hasUnsyncedLocalChanges || current.lastSyncedLocalFingerprint !== localFingerprint;
        const pending = { ...current, hasUnsyncedLocalChanges: dirty };
        // A conflict choice only authorizes the cloud revision the user saw.
        const reviewed = choice && current.conflictVersion === remote.version;
        const action = reviewed ? choice : decide(pending, remote.version, hasData(local), hasData(remote));
        if (action === 'conflict') {
          saveConfig({ ...pending, conflictVersion: remote.version });
          if (choice) message = 'The cloud changed again. Review your choice before continuing.';
        } else if (action === 'pull') {
          if (reviewedGist.files[filename].truncated) await checkReviewedHead();
          const next = await applyRemote(local, remote);
          verified = true;
          saveConfig(completed(pending, remote.version, await fingerprint(next), false, now()));
        } else if (action === 'current') {
          verified = true;
          saveConfig(completed(pending, remote.version, localFingerprint, false, now()));
        } else {
          saveConfig(pending);
          return { local, localFingerprint, body: gistBody(local) };
        }
        return null;
      });
      if (push) {
        if (reviewedGist.files[filename].truncated) await checkReviewedHead();
        const gist = await request('PATCH', value.token, value.gistId, push.body, reviewedGist[etag]);
        await finishUpload(value, push.local, push.localFingerprint, gist, remote.version);
      }
    }

    function sync(choice, automatic = false) {
      return run(async () => {
        const value = config();
        if (value && (!automatic || (value.auto && !value.conflictVersion))) await exchange(value, choice);
      }, automatic);
    }

    return {
      status, verifyLocal, localChanged, requireResolution, sync,
      withRecoveryLock: async (action) => {
        if (locks?.request) return locks.request(key, action);
        if (busy) throw new Error('Cloud sync is running. Wait for it to finish and review the checkpoint again.');
        busy = true;
        try { return await action(); } finally { busy = false; onChange(); }
      },
      connect: (token, input) => run(async () => {
        if (config()) return;
        token = token.trim();
        if (!token || !/^[\x21-\x7e]+$/.test(token)) throw new Error('Enter a GitHub personal access token.');
        const id = normalizeId(input);
        if (id) {
          await exchange(connected(token, id));
          return;
        }
        const { local, localFingerprint, body } = await localLock(async () => {
          const local = getLocal();
          return { local, localFingerprint: await fingerprint(local), body: gistBody(local, true) };
        });
        const gist = await request('POST', token, '', body);
        const gistId = normalizeId(gist.id ?? '');
        if (!gistId) throw new Error('GitHub did not return a Gist ID. Check your Gists before trying again.');
        // Keep the new ID even if reading back a large upload fails.
        const value = connected(token, gistId);
        saveConfig(value);
        await finishUpload(value, local, localFingerprint, gist);
      }),
      disconnect: () => run(() => localLock(() => {
        saveConfig(null);
        clearTimeout(timer);
        retryAt = -Infinity;
      })),
      setAuto: (auto) => localLock(() => {
        const value = config();
        if (value) saveConfig({ ...value, auto });
        schedule();
        onChange();
      }),
      foreground: () => {
        const value = config();
        if (value?.auto && !value.conflictVersion && now() - lastAttempt >= interval) void sync(undefined, true);
      },
      online: () => {
        if (config()?.auto) void sync(undefined, true);
      },
    };
  }

  return { key, filename, maxBytes, normalizeId, connected, readConfig, readRemote, hasData, decide, gistBody, create };
})(
  typeof module === 'undefined' ? Hunter : require('./logic.js'),
  typeof module === 'undefined' ? HunterSystem : require('./system.js'),
  typeof module === 'undefined' ? HunterStorage : require('./storage.js'),
);

if (typeof module !== 'undefined') module.exports = HunterGist;
