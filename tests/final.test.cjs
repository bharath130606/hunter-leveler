'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const vm = require('node:vm');
const Hunter = require('../logic.js');
const System = require('../system.js');
const Store = require('../storage.js');
const Gist = require('../gist-sync.js');
const Recovery = require('../recovery.js');
const { fixture, measure } = require('./longevity.cjs');

const date = '2024-02-29';
function start(minutes = 0) {
  const save = Hunter.addSkill(Hunter.emptySave(), '__proto__', 'Typing 技能 🐉');
  save.skills[0].totalMinutes = minutes;
  return { save, extra: System.newExtra() };
}
function disk() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, val) => map.set(key, val), removeItem: (key) => map.delete(key) };
}

test('archiving and restoring keeps eligible totals, order, pins, last log and metadata', () => {
  let { save, extra } = start();
  save = Hunter.addSkill(save, 'other', 'Other');
  extra = System.togglePin(extra, '__proto__');
  extra = System.updateSkill(extra, '__proto__', { breakthroughs: 2, goal: 1 });
  ({ save, extra } = System.log(save, extra, '__proto__', 30, date));
  extra = System.updateSkill(extra, '__proto__', { archived: true });
  assert.deepEqual(System.orderedSkills(save, extra).map((s) => s.id), ['other']);
  assert.equal(Hunter.overallMinutes(save, extra), 30n);
  extra = System.updateSkill(extra, 'other', { archived: true });
  assert.deepEqual(System.orderedSkills(save, extra), []);
  extra = System.updateSkill(extra, '__proto__', { archived: false });
  assert.equal(System.orderedSkills(save, extra)[0].id, '__proto__');
  const undone = System.undo(save, extra, '__proto__');
  assert.equal(System.metadata(undone.extra, '__proto__').breakthroughs, 2);
  assert.deepEqual(System.readBackup(System.exportBackup(undone.save, undone.extra)), undone);
});

test('excluded log crosses individual thresholds and Undo uses original date and eligibility', () => {
  let { save, extra } = start(59999);
  extra = System.updateSkill(extra, '__proto__', { excluded: true, goal: 1000 });
  const log = System.log(save, extra, '__proto__', 120, date);
  assert.equal(Hunter.overallMinutes(log.save, log.extra), 0n);
  assert.ok(log.reward.events.every((e) => e.target === 'skill'));
  assert.ok(log.reward.events.some((e) => e.kind === 'seal'));
  assert.equal(System.questMinutes(log.extra, date), 0n);
  assert.equal(System.activity(log.extra, date).total, 120n);
  extra = System.updateSkill(log.extra, '__proto__', { excluded: false });
  assert.equal(Hunter.overallMinutes(log.save, extra), 60119n);
  assert.deepEqual(Object.keys(extra.journey), ['g:__proto__']);
  const undone = System.undo(log.save, extra, '__proto__');
  assert.equal(System.questMinutes(undone.extra, date), 0n);
  assert.deepEqual(undone.extra.journey, {});
  const next = System.log(undone.save, undone.extra, '__proto__', 120, date);
  extra = System.updateSkill(next.extra, '__proto__', { excluded: true });
  assert.equal(System.questMinutes(extra, date), 120n);
  assert.equal(System.questMinutes(System.undo(next.save, extra, '__proto__').extra, date), 0n);
});

test('genuine simultaneous rank, seal, goal and title dates are deduplicated and reversible', () => {
  for (const [minutes, keys] of [[599999, ['s10','r6','g:__proto__']], [59999, ['s1','t20','g:__proto__']]]) {
    let { save, extra } = start(minutes);
    extra = System.updateSkill(extra, '__proto__', { goal: (minutes + 1) / 60 });
    const log = System.log(save, extra, '__proto__', 1, date);
    assert.deepEqual(new Set(Object.keys(log.extra.journey)), new Set(keys));
    assert.deepEqual(System.readBackup(System.exportBackup(log.save, log.extra)).extra, log.extra);
    const changed = System.updateSkill(log.extra, '__proto__', { goal: 2, archived: true, breakthroughs: 7 });
    const undone = System.undo(log.save, changed, '__proto__');
    assert.deepEqual(undone.extra.journey, {});
    const again = System.log(undone.save, undone.extra, '__proto__', 1, '2024-03-01');
    assert.equal(again.extra.journey['g:__proto__'], undefined);
    assert.equal(again.extra.journey[keys[0]], '2024-03-01');
    assert.equal(System.metadata(again.extra, '__proto__').breakthroughs, 7);
    const another = System.log(again.save, again.extra, '__proto__', 1, '2024-03-02');
    assert.deepEqual(another.extra.journey, again.extra.journey);
    const removed = System.remove(log.save, log.extra, '__proto__');
    assert.equal(removed.extra.journey[keys[0]], date);
    assert.equal(removed.extra.journey['g:__proto__'], date);
    System.validateExtra(removed.extra, removed.save);
  }
});

test('all seal boundaries and personal goal / breakthrough integer limits are exact', () => {
  for (let i = 1; i <= 10; i++) {
    assert.equal(System.sealCount(i * 60000 - 1), i - 1);
    assert.equal(System.sealCount(i * 60000), i);
  }
  assert.equal(System.sealCount(2n ** 80n), 10);
  const { extra } = start();
  for (const value of [0,-1,1.5,System.maxGoal+1]) assert.throws(() => System.updateSkill(extra, '__proto__', { goal: value }));
  for (const value of [-1,1.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(() => System.updateSkill(extra, '__proto__', { breakthroughs: value }));
});

test('future formats and mismatched local envelopes block writes', () => {
  const storage = disk();
  storage.setItem(Store.extraKey, '{"version":4,"current":{}}');
  const local = Store.read(storage);
  assert.ok(local.extraInvalid);
  assert.throws(() => Store.write(storage, local, start()));
  assert.throws(() => System.readBackup('{"format":"hunter-system-full","version":4}'));
});

test('storage persistence reports unsupported, restricted, denied and granted outcomes', async () => {
  assert.equal(await Recovery.storageStatus(undefined), 'Unsupported or unavailable');
  assert.equal(await Recovery.storageStatus({ persisted: () => { throw Error(); } }), 'Unsupported or unavailable');
  const manager = { persisted: async () => false, persist: async () => false };
  assert.equal(await Recovery.storageStatus(manager, true), 'Standard browser storage');
  manager.persist = async () => true;
  assert.equal(await Recovery.storageStatus(manager, true), 'Persistent storage enabled');
});

const gistId = 'abcdef123456';
const sha = 'a'.repeat(40);
const nextSha = 'b'.repeat(40);
const blob = 'c'.repeat(40);
const raw = 'https://gist.githubusercontent.com/test-owner/' + gistId + '/raw/' + blob + '/' + Gist.filename;
function truncated(content, version = sha) {
  return { id: gistId, public: false, history: [{ version }, { version: sha }],
    files: { [Gist.filename]: { filename: Gist.filename, size: Buffer.byteLength(content), raw_url: raw, truncated: true, content: content.slice(0, 500) } } };
}

test('large truncated GET and PATCH use pinned revision, bounded anonymous raw reads and fresh head', async () => {
  const sample = fixture(20, 8);
  let content = System.exportBackup(sample.save, sample.extra);
  let remote = truncated(content);
  const storage = disk();
  const calls = [];
  const cloud = Gist.create({ storage, getLocal: () => Store.read(storage), onChange() {}, online: () => true,
    applyRemote: (local, incoming) => Store.write(storage, local, incoming),
    fetchGist: async (url, options) => {
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'error');
      calls.push([options.method, url]);
      if (url === raw) {
        assert.equal(options.headers?.Authorization, undefined);
        assert.equal(options.credentials, 'omit');
        return new Response(content);
      }
      assert.ok(url.startsWith('https://api.github.com/gists/' + gistId));
      assert.equal(options.headers.Authorization, 'Bearer synthetic');
      if (options.method === 'PATCH') {
        content = JSON.parse(options.body).files[Gist.filename].content;
        remote = truncated(content, nextSha);
      }
      return Response.json(remote);
    },
  });
  await cloud.connect('synthetic', gistId);
  assert.equal(cloud.status().message, '');
  assert.equal(calls.length, 4);
  assert.deepEqual(Store.read(storage).extra, sample.extra);
  await cloud.setAuto(false);
  const local = Store.read(storage);
  Store.write(storage, local, System.log(local.save, local.extra, local.save.skills[1].id, 30, '2024-03-02'));
  cloud.localChanged();
  await cloud.sync();
  assert.equal(cloud.status().message, '');
  assert.equal(cloud.status().pending, false);
  assert.equal(calls.filter(([,url]) => url === raw).length, 3);
  assert.equal(Gist.readConfig(storage).token, 'synthetic');
  assert.equal(Gist.readConfig(storage).gistId, gistId);
  assert.equal(Gist.readConfig(storage).lastSyncedRemoteVersion, nextSha);
});

test('unsafe, redirected, partial, oversized, malformed, changed raw revisions preserve local progress', async () => {
  const sample = start(100);
  const content = System.exportBackup(sample.save, sample.extra);
  for (const problem of ['host','credentials','http','wrong-id','filename','redirect','partial','too-large','bad-json','wrong-blob','head-changed','stream-limit']) {
    const storage = disk();
    const original = Store.read(storage);
    const remote = truncated(content);
    const file = remote.files[Gist.filename];
    if (problem === 'too-large') file.size = Gist.maxBytes + 1;
    if (problem === 'host') file.raw_url = raw.replace('gist.githubusercontent.com','example.com');
    if (problem === 'credentials') file.raw_url = raw.replace('https://','https://test@');
    if (problem === 'http') file.raw_url = raw.replace('https:', 'http:');
    if (problem === 'wrong-id') file.raw_url = raw.replace(gistId, 'aaaaaa');
    if (problem === 'filename') file.raw_url = raw.replace(Gist.filename, 'other.json');
    let heads = 0;
    const cloud = Gist.create({ storage, getLocal: () => original, onChange() {}, online: () => true,
      applyRemote() { assert.fail('Unexpected local replacement'); },
      fetchGist: async (url, options) => {
        assert.equal(options.method, 'GET');
        if (url === raw) {
          if (problem === 'redirect') return Response.redirect('https://example.com/');
          if (problem === 'bad-json') return new Response('!'.repeat(file.size));
          if (problem === 'stream-limit') return new Response(new Uint8Array(Gist.maxBytes + 1));
          return new Response(problem === 'partial' ? content.slice(0,-1) : content);
        }
        if (url.endsWith('/' + sha)) {
          if (problem === 'wrong-blob') return Response.json(truncated(content.replace('Typing','Different')));
        } else if (url.endsWith('/' + gistId)) {
          if (++heads > 1 && problem === 'head-changed') return Response.json(truncated(content, nextSha));
        } else assert.fail('Unexpected remote destination');
        return Response.json(remote);
      },
    });
    await cloud.connect('synthetic', gistId);
    assert.ok(cloud.status().message && !cloud.status().message.includes('Unexpected'), problem);
    assert.deepEqual(Store.read(storage), original);
  }
});

test('service worker pins match all shipped boot assets and scopes the install identity', () => {
  const read = (p) => readFileSync(require.resolve('../' + p));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const field of ['scope','start_url','id']) assert.equal(manifest[field], './');
  const context = { self: { registration: { scope:'https://example.org/hunter-leveler/' }, addEventListener() {} }, URL };
  const assets = vm.runInNewContext(read('sw.js') + '\nassets;', context);
  for (const path of read('index.html').toString().matchAll(/(?:href|src)="\.\/([^"#]+)(?:#[^"]*)?"/g)) assert.ok(assets[path[1]], path[1]);
  for (const [path, pin] of Object.entries(assets)) assert.equal(pin, 'sha256-' + createHash('sha256').update(read(path)).digest('base64'));
});

for (const years of [10,20]) for (const skills of [3,5,8]) {
  test(years + ' years × ' + skills + ' daily skills retain exact activity through staged storage', () => {
    const result = measure(years, skills);
    assert.ok(result.stagedUTF16 < 5 * 1024 * 1024);
  });
}

test('an overlapped write keeps pending progress and requires review of the remote revision', async () => {
  const storage = disk();
  const local = Store.write(storage, Store.read(storage), start(45));
  const config = Gist.connected('synthetic', gistId);
  storage.setItem(Gist.key, JSON.stringify({ ...config, auto: false, lastSyncedRemoteVersion: sha }));
  let writes = 0;
  const cloud = Gist.create({ storage, getLocal: () => local, onChange() {}, online: () => true,
    applyRemote() { assert.fail('unexpected replacement'); },
    fetchGist: async (_url, options) => {
      const patch = options.method === 'PATCH';
      if (patch) {
        writes++;
        assert.equal(options.headers['If-Match'], '"reviewed"');
      }
      return Response.json({ id: gistId, public: false, history: patch ? [{ version: nextSha }, { version: blob }] : [{ version: sha }],
        files: { [Gist.filename]: { content: System.exportBackup(local.save, local.extra) } } }, { headers: { ETag: '"reviewed"' } });
    },
  });
  await cloud.sync();
  assert.ok(cloud.status().conflict);
  assert.ok(cloud.status().pending);
  assert.equal(cloud.status().message.includes('overlapped'), true);
  await cloud.sync(undefined, true);
  assert.equal(writes, 1);
  assert.deepEqual(Store.read(storage), local);
});

test('Full v3 rejects malformed optional metadata and unsupported future keys', () => {
  const { save, extra } = start(59999);
  const log = System.log(save, System.updateSkill(extra, '__proto__', { goal: 1000 }), '__proto__', 1, date);
  const json = System.exportBackup(log.save, log.extra);
  const corruptions = [
    (a) => { a.journey.t200 = date; }, (a) => { a.journey.s0 = date; },
    (a) => { a.journey['g:no-such-skill'] = date; }, (a) => { a.journey.s1 = '2024-02-30'; },
    (a) => { a.meta.__proto__.token = 'unknown-field'; }, (a) => { a.meta.__proto__.excluded = 'false'; },
    (a) => { a.undo.__proto__.awards.push('s1'); }, (a) => { a.days[date].excluded = '1000'; },
    (a) => { a.undo.__proto__.goal = -100; },
  ];
  for (const corrupt of corruptions) {
    const candidate = JSON.parse(json);
    corrupt(candidate.activity);
    assert.throws(() => System.readBackup(JSON.stringify(candidate)));
  }
});

test('v1.0.3 normal Gist reader cannot accept Full v3; unknown activity never becomes uploadable', () => {
  const { save, extra } = start();
  assert.throws(() => System.readBackup(System.exportBackup(save, extra), { fullVersion: 2 }), /Unsupported/);
  assert.throws(() => Gist.gistBody({ save, extra: { ...extra, future: [] } }), /Invalid/);
});

// A transaction commits its staged map only on completion, as IndexedDB does.
// Browser acceptance also exercises these paths against Chromium's real DB.
function recoveryHarness() {
  let records = new Map();
  let blocked = false;
  let failCleanup = false;
  const database = {
    close() {},
    transaction() {
      const staged = new Map(records);
      let aborted = false;
      const tx = { abort() { aborted = true; } };
      const store = {
        clear: () => staged.clear(),
        put: (value, key) => staged.set(key, value),
        delete: (key) => {
          staged.delete(key);
          if (key === 'previous' && failCleanup) aborted = true;
        },
        getAll() {
          const request = { result: [...records.values()] };
          queueMicrotask(() => {
            request.onsuccess();
            if (aborted) tx.onabort();
            else { records = staged; tx.oncomplete(); }
          });
          return request;
        },
      };
      tx.objectStore = () => store;
      return tx;
    },
  };
  const indexedDB = { open(name) {
    assert.equal(name, 'hunter-system-v1-recovery');
    const request = { result: database };
    queueMicrotask(() => blocked ? request.onerror() : request.onsuccess());
    return request;
  } };
  const context = { indexedDB, crypto: globalThis.crypto, HunterSystem: System, HunterStorage: Store };
  const recovery = vm.runInNewContext(readFileSync(require.resolve('../recovery.js')) + '\nHunterRecovery;', context);
  return { recovery, count: () => records.size, block: () => { blocked = true; }, interruptCleanup: () => { failCleanup = true; } };
}

test('checkpoint changes only on protected writes, restores validated progress and survives failed replacements', async () => {
  const { recovery, count, block } = recoveryHarness();
  const storage = disk();
  let current = Store.write(storage, Store.read(storage), start(120));
  const snapshot = () => System.exportBackup(current.save, current.extra);
  const original = snapshot();
  const currentCheck = () => Store.assertCurrent(storage, current.rawCore, current.rawExtra);
  const protect = (next, reason) => recovery.protect(current, reason,
    (checkpointId) => Store.write(storage, current, next, { replace: true, checkpointId }), currentCheck);
  storage.setItem(Gist.key, JSON.stringify(Gist.connected('synthetic-secret', gistId)));
  current = await protect({ save: Hunter.emptySave(), extra: System.newExtra() }, 'Reset practice');
  const first = await recovery.previous(current.checkpointId);
  assert.equal(first.content, original);
  assert.equal(first.reason, 'Reset practice');
  assert.ok(!JSON.stringify(first).includes('synthetic-secret'));
  current = Store.write(storage, current, { save: current.save, extra: System.withPreferences(current.extra, { volume: 72 }) });
  assert.equal((await recovery.previous(current.checkpointId)).id, first.id);
  await assert.rejects(recovery.protect(current, 'Failed replacement', () => { throw new Error('Quota exceeded'); }, currentCheck), /Quota exceeded/);
  assert.equal(count(), 1);
  const displaced = snapshot();
  current = await protect(System.readBackup(first.content), 'Checkpoint restoration');
  assert.equal(snapshot(), original);
  assert.equal((await recovery.previous(current.checkpointId)).content, displaced);
  assert.equal(await recovery.previous(first.id), null);
  assert.equal(count(), 1);
  block();
  await assert.rejects(protect(start(300), 'Backup import'), /Export a full backup/);
  assert.deepEqual(Store.read(storage), current);
});

test('checkpoint cleanup failure after a successful core commit retains a recoverable matched record', async () => {
  const { recovery, interruptCleanup } = recoveryHarness();
  const storage = disk();
  const current = Store.write(storage, Store.read(storage), start(11));
  interruptCleanup();
  const next = await recovery.protect(current, 'Permanent skill deletion', (checkpointId) =>
    Store.write(storage, current, System.remove(current.save, current.extra, '__proto__'), { checkpointId }), () => {});
  assert.deepEqual(next, Store.read(storage));
  const record = await recovery.previous(next.checkpointId);
  assert.equal(System.readBackup(record.content).save.skills[0].totalMinutes, 11);
});
