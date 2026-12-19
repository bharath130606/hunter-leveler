'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const Hunter = require('../logic.js');
const titles = require('../titles.js');
const System = require('../system.js');
const Store = require('../storage.js');
const Media = require('../media.js');
const Gist = require('../gist-sync.js');

function withSkill(name = 'Typing') {
  return Hunter.addSkill(Hunter.emptySave(), 'one', name);
}

test('zero minutes starts at level 1, E-Rank and the first title', () => {
  assert.deepEqual(Hunter.progress(0), {
    xp: 0n, level: 1n, xpIntoLevel: 0, rank: 'E-Rank', title: 'Unawakened',
  });
});

test('both tracks earn 500 XP per hour and the first skill level takes four hours', () => {
  for (const [minutes, xp] of [[1, 8n], [15, 125n], [30, 250n], [45, 375n], [60, 500n], [120, 1000n]]) {
    assert.equal(Hunter.progress(minutes).xp, xp);
    assert.equal(Hunter.progress(minutes, Hunter.OVERALL_XP_PER_LEVEL).xp, xp);
  }
  assert.equal(Hunter.XP_PER_LEVEL, 2000);
  assert.equal(Hunter.progress(239).level, 1n);
  assert.equal(Hunter.progress(239).xpIntoLevel, 1991);
  assert.equal(Hunter.progress(240).xp, 2000n);
  assert.equal(Hunter.progress(240).level, 2n);
  assert.equal(Hunter.progress(240).xpIntoLevel, 0);
});

test('rank thresholds and the preceding minute', () => {
  const ranks = [
    [0, 'E-Rank'], [1500, 'D-Rank'], [6000, 'C-Rank'], [30000, 'B-Rank'],
    [120000, 'A-Rank'], [300000, 'S-Rank'], [600000, 'National / Monarch'],
  ];
  for (const xpPerLevel of [Hunter.XP_PER_LEVEL, Hunter.OVERALL_XP_PER_LEVEL]) {
    ranks.forEach(([minutes, rank], index) => {
      assert.equal(Hunter.progress(minutes, xpPerLevel).rank, rank);
      if (index > 0) assert.equal(Hunter.progress(minutes - 1, xpPerLevel).rank, ranks[index - 1][1]);
    });
  }
});

test('skill and Overall Hunter titles share exact practice boundaries', () => {
  const boundaries = [
    [0, 'Unawakened'], [2999, 'Unawakened'], [3000, 'First Awakening'],
    [5999, 'First Awakening'], [6000, 'Ember Seeker'], [8999, 'Ember Seeker'],
    [9000, 'Gate Initiate'], [596999, 'Absolute Monarch'], [597000, 'Eternal Monarch'],
  ];
  for (const [minutes, title] of boundaries) {
    assert.equal(Hunter.progress(minutes).title, title);
    assert.equal(Hunter.progress(minutes, Hunter.OVERALL_XP_PER_LEVEL).title, title);
  }
  for (const [index, title] of titles.entries()) {
    const minutes = BigInt(index) * 3000n;
    assert.equal(Hunter.progress(minutes).title, title);
    assert.equal(Hunter.progress(minutes, Hunter.OVERALL_XP_PER_LEVEL).title, title);
    assert.deepEqual(System.titleAt(index), { kind: 'title', title, minutes });
    if (index > 0) assert.equal(System.roadmap(minutes - 1n).titleIndex, index - 1);
  }
});

test('the approved 200 titles are unique and in their exact order', () => {
  assert.equal(titles.length, 200);
  assert.equal(new Set(titles).size, 200);
  const fingerprint = createHash('sha256').update(JSON.stringify(titles)).digest('hex');
  assert.equal(fingerprint, '5914e54d11a0d5a60c2fbae4cc27ef2935f229d450b351110ad8300f91ca1272');
});

test('10,000 hours reaches skill level 2,501 and Overall Hunter level 501', () => {
  const expected = { xp: 5000000n, xpIntoLevel: 0, rank: 'National / Monarch', title: 'Eternal Monarch' };
  assert.deepEqual(Hunter.progress(600000), { ...expected, level: 2501n });
  const save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  save.skills[0].totalMinutes = 400000;
  save.skills[1].totalMinutes = 200000;
  assert.deepEqual(Hunter.progress(Hunter.overallMinutes(save), Hunter.OVERALL_XP_PER_LEVEL), {
    ...expected, level: 501n,
  });
});

test('level growth continues beyond 10,000 hours with the final rank and title', () => {
  for (const [xpPerLevel, level] of [[Hunter.XP_PER_LEVEL, 6251n], [Hunter.OVERALL_XP_PER_LEVEL, 1251n]]) {
    const later = Hunter.progress(25000 * 60, xpPerLevel);
    assert.equal(later.level, level);
    assert.equal(later.rank, 'National / Monarch');
    assert.equal(later.title, 'Eternal Monarch');
  }
});

test('Overall Hunter sums exact skill minutes before deriving progress', () => {
  let save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  save = Hunter.logMinutes(save, 'one', 2).save;
  save = Hunter.logMinutes(save, 'two', 1).save;
  assert.equal(Hunter.overallMinutes(save), 3n);
  assert.equal(Hunter.progress(Hunter.overallMinutes(save), Hunter.OVERALL_XP_PER_LEVEL).xp, 25n);

  save.skills.forEach((skill) => { skill.totalMinutes = Number.MAX_SAFE_INTEGER; });
  const sum = Hunter.overallMinutes(save);
  assert.equal(sum, 18014398509481982n);
  assert.equal(Hunter.progress(sum, Hunter.OVERALL_XP_PER_LEVEL).xp, sum * 25n / 3n);
  assert.throws(() => Hunter.logMinutes(save, 'one', 1), /stored exactly/);
});

test('log, rename, undo and delete preserve skill IDs and independent progress', () => {
  let save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  assert.equal(Hunter.overallMinutes(save), 0n);
  save = Hunter.logMinutes(save, 'one', 15).save;
  save = Hunter.logMinutes(save, 'one', 30).save;
  save = Hunter.logMinutes(save, 'two', 60).save;
  save = Hunter.renameSkill(save, 'one', 'Typing practice');
  assert.deepEqual(save.skills[0], { id: 'one', name: 'Typing practice', totalMinutes: 45, lastLogMinutes: 30 });
  save = Hunter.undoLog(save, 'one');
  assert.deepEqual(save.skills[0], { id: 'one', name: 'Typing practice', totalMinutes: 15, lastLogMinutes: null });
  assert.equal(save.skills[1].lastLogMinutes, 60);
  assert.equal(Hunter.undoLog(save, 'one'), save);
  save = Hunter.deleteSkill(save, 'one');
  assert.equal(Hunter.overallMinutes(save), 60n);
  assert.deepEqual(save.skills.map((skill) => skill.id), ['two']);
});

test('a single log collects simultaneous skill and overall level, rank and title changes', () => {
  let result = Hunter.logMinutes(withSkill(), 'one', 15);
  assert.deepEqual(result.upgrades, []);
  const cases = [
    [599999, [
      ['skill', 'level', 2500n, 2501n], ['skill', 'rank', 'S-Rank', 'National / Monarch'],
      ['overall', 'level', 500n, 501n], ['overall', 'rank', 'S-Rank', 'National / Monarch'],
    ]],
    [5999, [
      ['skill', 'level', 25n, 26n], ['skill', 'rank', 'D-Rank', 'C-Rank'], ['skill', 'title', 'First Awakening', 'Ember Seeker'],
      ['overall', 'level', 5n, 6n], ['overall', 'rank', 'D-Rank', 'C-Rank'], ['overall', 'title', 'First Awakening', 'Ember Seeker'],
    ]],
  ];
  for (const [before, changes] of cases) {
    const save = withSkill();
    save.skills[0].totalMinutes = before;
    result = Hunter.logMinutes(save, 'one', 1);
    assert.deepEqual(result.upgrades, changes.map(([target, kind, from, to]) => ({ kind, target, from, to })));
  }
});

test('an upgrade can affect Overall Hunter alone', () => {
  const save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  save.skills[0].totalMinutes = 600;
  save.skills[1].totalMinutes = 599;
  assert.deepEqual(Hunter.logMinutes(save, 'two', 1).upgrades, [
    { kind: 'level', target: 'overall', from: 1n, to: 2n },
  ]);
});

test('Overall Hunter rolls over at 10,000 earned XP while skills roll over at 2,000', () => {
  assert.equal(Hunter.OVERALL_XP_PER_LEVEL, 10000);
  const thirteenHours = Hunter.progress(780n, Hunter.OVERALL_XP_PER_LEVEL);
  assert.equal(thirteenHours.xp, 6500n);
  assert.equal(thirteenHours.level, 1n);
  assert.equal(thirteenHours.xpIntoLevel, 6500);
  const before = Hunter.progress(1199n, Hunter.OVERALL_XP_PER_LEVEL);
  assert.equal(before.xpIntoLevel, 9991);
  assert.equal(before.level, 1n);
  const after = Hunter.progress(1200n, Hunter.OVERALL_XP_PER_LEVEL);
  assert.equal(after.level, 2n);
  assert.equal(after.xpIntoLevel, 0);
  assert.equal(after.xp, 10000n);
  assert.equal(Hunter.progress(1200n).level, 6n);
  assert.equal(Hunter.progress(1200n).xp, after.xp);
});

test('custom minutes accept whole numbers from 1 to 120 only', () => {
  for (const [input, expected] of [[1, 1], ['120', 120], [' 05 ', 5]]) {
    assert.equal(Hunter.parseMinutes(input), expected);
  }
  for (const input of ['', ' ', 0, -1, 121, 1.5, '1.5', '120.0', '1e2', '0x10', NaN, Infinity, null, [15], {}]) {
    assert.throws(() => Hunter.parseMinutes(input), /whole number/);
  }
});

test('JSON save and import retain only persisted data, with sound and undo restored', () => {
  const save = { ...Hunter.logMinutes(withSkill(), 'one', 15).save, soundEnabled: true };
  assert.equal(Hunter.emptySave().soundEnabled, false);
  const json = Hunter.exportJson(save);
  assert.deepEqual(JSON.parse(json), {
    version: 1, soundEnabled: true,
    skills: [{ id: 'one', name: 'Typing', totalMinutes: 15, lastLogMinutes: 15 }],
  });
  const restored = Hunter.importJson(json);
  assert.deepEqual(restored, save);
  assert.deepEqual(Hunter.undoLog(restored, 'one').skills[0], {
    id: 'one', name: 'Typing', totalMinutes: 0, lastLogMinutes: null,
  });
});

test('the UTF-8 Base64 save code round-trips Telugu and emoji', () => {
  const save = withSkill('తెలుగు 🐉');
  const code = Hunter.encodeSave(save);
  assert.equal(code, Buffer.from(Hunter.exportJson(save), 'utf8').toString('base64'));
  assert.deepEqual(Hunter.decodeSave(' ' + code + '\n'), save);
  assert.throws(() => Hunter.decodeSave('###'), /Invalid save code/);
  assert.throws(() => Hunter.decodeSave('/w=='), /Invalid save code/);
});

test('malformed imports are rejected before a valid save can be replaced', () => {
  const original = Hunter.logMinutes(withSkill(), 'one', 15).save;
  const skill = original.skills[0];
  const invalidSkills = [
    { id: '' }, { id: null }, { name: '' }, { name: '   ' }, { name: 5 }, { name: 'A\nB' },
    { totalMinutes: -1 }, { totalMinutes: 1.5 }, { totalMinutes: '15' }, { totalMinutes: 2 ** 53 },
    { lastLogMinutes: 0 }, { lastLogMinutes: 16 }, { lastLogMinutes: 1.5 }, { lastLogMinutes: '15' },
    { totalMinutes: 200, lastLogMinutes: 121 }, { lastLogMinutes: undefined },
  ];
  const invalidSaves = [
    null, {}, { ...original, version: 2 }, { ...original, soundEnabled: 'true' },
    { ...original, skills: {} }, { ...original, skills: [skill, skill] }, { ...original, skills: [null] },
    ...invalidSkills.map((fields) => ({ ...original, skills: [{ ...skill, ...fields }] })),
  ];
  const invalidJson = ['{', ...invalidSaves.map((item) => JSON.stringify(item))];
  let active = original;
  for (const json of invalidJson) {
    assert.throws(() => { active = Hunter.importJson(json); });
    assert.equal(active, original);
  }
});

const legacyJson = '{"version":1,"soundEnabled":true,"skills":[{"id":"legacy-01","name":"తెలుగు 🐉","totalMinutes":2879,"lastLogMinutes":119},{"id":"__proto__","name":"Sword Practice","totalMinutes":60,"lastLogMinutes":null}]}';
const legacyCode = 'eyJ2ZXJzaW9uIjoxLCJzb3VuZEVuYWJsZWQiOnRydWUsInNraWxscyI6W3siaWQiOiJsZWdhY3ktMDEiLCJuYW1lIjoi4LCk4LGG4LCy4LGB4LCX4LGBIPCfkIkiLCJ0b3RhbE1pbnV0ZXMiOjI4NzksImxhc3RMb2dNaW51dGVzIjoxMTl9LHsiaWQiOiJfX3Byb3RvX18iLCJuYW1lIjoiU3dvcmQgUHJhY3RpY2UiLCJ0b3RhbE1pbnV0ZXMiOjYwLCJsYXN0TG9nTWludXRlcyI6bnVsbH1dfQ==';
const firstDay = '2024-02-29';
const nextDay = '2024-03-01';

function memoryStorage(raw = legacyJson) {
  const data = new Map();
  if (raw !== null) data.set(Store.coreKey, raw);
  return {
    data,
    beforeWrite() {},
    getItem(key) { return data.get(key) ?? null; },
    setItem(key, value) {
      this.beforeWrite(key, value);
      data.set(key, value);
    },
    removeItem(key) {
      this.beforeWrite(key, null);
      data.delete(key);
    },
  };
}

test('legacy storage fixtures and canonical UTF-8 JSON and Save Code stay byte-compatible', () => {
  const disk = memoryStorage();
  const original = Store.read(disk);
  assert.deepEqual(original.save, Hunter.importJson(legacyJson));
  assert.deepEqual(original.extra, System.newExtra());
  assert.equal(disk.getItem(Store.extraKey), null);
  assert.equal(disk.getItem('hunter-system-v0.1'), legacyJson);
  assert.deepEqual(Hunter.decodeSave(legacyCode), original.save);
  assert.equal(Hunter.encodeSave(original.save), legacyCode);
  assert.equal(Hunter.exportJson(original.save), legacyJson);
  assert.throws(() => Hunter.decodeSave(legacyCode.slice(0, -2)), /Invalid save code/);
  const edited = Store.write(disk, original, {
    save: Hunter.renameSkill(original.save, 'legacy-01', 'మరో పేరు 🐉'),
    extra: original.extra,
  });
  assert.deepEqual(Hunter.importJson(disk.getItem(Store.coreKey)), edited.save);
  assert.deepEqual(edited.save.skills[0], {
    id: 'legacy-01', name: 'మరో పేరు 🐉', totalMinutes: 2879, lastLogMinutes: 119,
  });
});

test('BigInt progression uses the exact minute flooring beyond the maximum stored per-skill integer', () => {
  const veryLarge = 90071992547409929999999n;
  for (let offset = 0n; offset < 7n; offset++) {
    const total = veryLarge + offset;
    const result = Hunter.progress(total);
    assert.equal(result.xp, total * 500n / 60n);
    assert.equal(result.level, total / 240n + 1n);
    assert.equal(result.xpIntoLevel, Number(result.xp % 2000n));
    assert.equal(result.title, 'Eternal Monarch');
    assert.equal(result.rank, 'National / Monarch');
  }
});

test('a full backup preserves Unicode identity, order, preferences, and the original undoable log fields', () => {
  const base = Hunter.decodeSave(legacyCode);
  const start = System.withPreferences(System.newExtra(), { hunterName: 'వేటగాడు 🗡️', theme: 'shadow', volume: 73, dailyTarget: 35 });
  const log = System.log(base, start, '__proto__', 25, firstDay);
  const extra = System.togglePin(log.extra, '__proto__');
  const text = System.exportBackup(log.save, extra);
  const restored = System.readBackup(text);
  assert.deepEqual(restored, { save: log.save, extra });
  assert.equal(Hunter.importJson(Hunter.exportJson(restored.save)).skills[1].lastLogMinutes, 25);
  assert.deepEqual(Object.keys(restored.extra.undo), ['__proto__']);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['activity', 'format', 'progress', 'version']);
  assert.deepEqual(System.readBackup(legacyJson), { save: base, extra: null });
});

test('invalid full backups fail validation without replacing an active save', () => {
  const disk = memoryStorage();
  const snapshot = Store.read(disk);
  const logged = System.log(snapshot.save, snapshot.extra, 'legacy-01', 15, firstDay);
  const before = Store.write(disk, snapshot, logged);
  const valid = System.exportBackup(before.save, before.extra);
  const attacks = [
    (data) => { data.activity.preferences.volume = 150; },
    (data) => { data.activity.days[firstDay].minutes = '14'; },
    (data) => { data.activity.days['2024-02-30'] = { minutes: '30', celebrated: false }; },
    (data) => { data.activity.undo['legacy-01'].date = [firstDay]; },
    (data) => { data.activity.undo['legacy-01'].minutes = 14; },
    (data) => { data.activity.pins = ['a-skill-not-in-the-save']; },
    (data) => { data.activity.order = ['legacy-01', 'legacy-01']; },
    (data) => { data.progress.skills[0].totalMinutes = -4; },
    (data) => { data.media = { sound: 'bogus' }; },
    (data) => { data.version = 4; },
    (data) => { data.version = 1; },
    (data) => { data.activity.practice[firstDay].skills['legacy-01'] = '0'; },
    (data) => { data.activity.practice[firstDay].skills['legacy-01'] = '9007199254740993'; },
    (data) => { data.activity.practice[firstDay].skills = { other: '15' }; },
    (data) => { data.activity.practice[firstDay].target = '120'; },
    (data) => {
      data.activity.days[nextDay] = { minutes: '2880', celebrated: true };
      data.activity.practice[nextDay] = { skills: { 'legacy-01': '2880' }, target: 120 };
    },
    (data) => { data.activity.preferences.presets = [15, 30, 30]; },
  ];
  for (const modify of attacks) {
    const candidate = JSON.parse(valid);
    modify(candidate);
    assert.throws(() => {
      const next = System.readBackup(JSON.stringify(candidate));
      Store.write(disk, before, next, { replace: true });
    });
    assert.equal(disk.getItem(Store.coreKey), before.rawCore);
    assert.equal(disk.getItem(Store.extraKey), before.rawExtra);
  }
});

test('full validation rejects aggregate undo entries that exceed a shared day', () => {
  const save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  const first = System.log(save, System.newExtra(), 'one', 20, firstDay);
  const second = System.log(first.save, first.extra, 'two', 20, firstDay);
  const extra = { ...second.extra, days: { [firstDay]: { minutes: '30', celebrated: false } } };
  assert.throws(() => System.validateExtra(extra, second.save), /does not cover/);
});

test('daily completion follows genuine logs across skills and adds only practice XP', () => {
  const start = Hunter.addSkill(withSkill(), 'two', 'DSA');
  const first = System.log(start, System.newExtra(), 'one', 75, firstDay);
  assert.equal(first.reward.events.some(({ kind }) => kind === 'daily'), false);
  const second = System.log(first.save, first.extra, 'two', 45, firstDay);
  assert.equal(second.reward.kind, 'daily');
  assert.equal(second.xpDelta, 375n);
  assert.deepEqual(second.reward.events.find(({ kind }) => kind === 'daily'),
    { kind: 'daily', target: 'daily', from: 75n, to: 120n, goal: 120n });
  assert.equal(Hunter.overallMinutes(second.save), 120n);
  assert.equal(Hunter.progress(Hunter.overallMinutes(second.save), Hunter.OVERALL_XP_PER_LEVEL).xp, 1000n);
});

test('once celebrated, a date cannot pay out another daily reward after undo, relog or a goal change', () => {
  const first = System.log(withSkill(), System.newExtra(), 'one', 120, firstDay);
  const undone = System.undo(first.save, first.extra, 'one');
  assert.deepEqual(undone.extra.days[firstDay], { minutes: '0', celebrated: true });
  assert.deepEqual(System.records(undone.extra, firstDay), { current: 0, longest: 0, active: 0, best: null });
  const changed = System.withPreferences(undone.extra, { dailyTarget: 30 });
  const relog = System.log(undone.save, changed, 'one', 30, firstDay);
  assert.equal(relog.reward, null);
  const next = System.log(relog.save, relog.extra, 'one', 30, nextDay);
  assert.equal(next.reward.kind, 'daily');
});

test('setting a target below today’s practice does not manufacture a crossing', () => {
  const logged = System.log(withSkill(), System.newExtra(), 'one', 45, firstDay);
  const lower = System.withPreferences(logged.extra, { dailyTarget: 30 });
  assert.equal(lower.days[firstDay].celebrated, false);
  const later = System.log(logged.save, lower, 'one', 5, firstDay);
  assert.equal(later.extra.days[firstDay].celebrated, false);
  assert.equal(later.reward, null);
});

test('calendar keys track local midnight and undo subtracts from the date originally logged', () => {
  assert.equal(System.dateKey(new Date(2024, 1, 29, 23, 59)), firstDay);
  assert.equal(System.dateKey(new Date(2024, 2, 1, 0, 0)), nextDay);
  const save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  const first = System.log(save, System.newExtra(), 'one', 20, firstDay);
  assert.equal(System.dayMinutes(first.extra, nextDay), 0n);
  const next = System.log(first.save, first.extra, 'two', 30, nextDay);
  const restored = System.readBackup(System.exportBackup(next.save, next.extra));
  assert.deepEqual(restored.extra.undo.one, { date: firstDay, minutes: 20 });
  const undone = System.undo(restored.save, restored.extra, 'one');
  assert.equal(Object.hasOwn(undone.extra.days, firstDay), false);
  assert.equal(System.dayMinutes(undone.extra, nextDay), 30n);
  assert.equal(undone.save.skills[0].lastLogMinutes, null);
});

test('undo targets the most recent eligible log and preserves older genuine activity', () => {
  const first = System.log(withSkill(), System.newExtra(), 'one', 20, firstDay);
  const next = System.log(first.save, first.extra, 'one', 30, nextDay);
  const undone = System.undo(next.save, next.extra, 'one');
  assert.equal(System.dayMinutes(undone.extra, firstDay), 20n);
  assert.equal(System.dayMinutes(undone.extra, nextDay), 0n);
  assert.equal(undone.save.skills[0].totalMinutes, 20);
  assert.deepEqual(System.undo(undone.save, undone.extra, 'one'), undone);
});

test('legacy undo and legacy replacement never construct daily practice from lifetime minutes', () => {
  const disk = memoryStorage();
  const snapshot = Store.read(disk);
  const undone = System.undo(snapshot.save, snapshot.extra, 'legacy-01');
  assert.equal(undone.save.skills[0].totalMinutes, 2760);
  assert.equal(undone.save.skills[0].lastLogMinutes, null);
  assert.deepEqual(undone.extra.days, {});
  const logged = System.log(undone.save, undone.extra, 'legacy-01', 15, firstDay);
  const before = Store.write(disk, snapshot, logged);
  const incoming = System.readBackup(legacyJson);
  const replaced = Store.write(disk, before, {
    save: incoming.save, extra: System.newExtra(before.extra.preferences),
  }, { replace: true });
  assert.equal(replaced.rawCore, legacyJson);
  assert.deepEqual(replaced.extra.undo, {});
  assert.deepEqual(replaced.extra.days, {});
});

test('streaks use consecutive calendar days, allow a pending today, and derive the best day', () => {
  const extra = {
    ...System.newExtra(),
    days: {
      '2024-02-28': { minutes: '30', celebrated: false },
      '2024-02-29': { minutes: '90', celebrated: false },
      '2024-03-01': { minutes: '40', celebrated: false },
      '2024-03-02': { minutes: '0', celebrated: true },
      '2024-03-03': { minutes: '90', celebrated: false },
      '2024-03-04': { minutes: '15', celebrated: false },
    },
  };
  const best = { date: firstDay, minutes: 90n };
  assert.deepEqual(System.records(extra, '2024-03-05'), { current: 2, longest: 3, active: 5, best });
  assert.deepEqual(System.records(extra, '2024-03-06'), { current: 0, longest: 3, active: 5, best });
  assert.deepEqual(System.records(extra, '2024-03-02'), { current: 3, longest: 3, active: 5, best });
});

test('undo updates active days and best records, while deletion keeps genuine practice on record', () => {
  const start = Hunter.addSkill(withSkill(), 'two', 'DSA');
  const logged = System.log(start, System.newExtra(), 'one', 30, firstDay);
  const later = System.log(logged.save, logged.extra, 'two', 60, nextDay);
  const undone = System.undo(later.save, later.extra, 'two');
  assert.deepEqual(System.records(undone.extra, nextDay), {
    current: 1, longest: 1, active: 1, best: { date: firstDay, minutes: 30n },
  });
  const removed = System.remove(later.save, later.extra, 'two');
  assert.equal(System.dayMinutes(removed.extra, nextDay), 60n);
  assert.equal(Object.hasOwn(removed.extra.undo, 'two'), false);
  assert.equal(Hunter.overallMinutes(removed.save), 30n);
});

test('each milestone fires at its exact crossing and one coordinated reward groups both targets', () => {
  for (const hours of [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 7500, 10000]) {
    const save = withSkill();
    save.skills[0].totalMinutes = hours * 60 - 1;
    const next = System.log(save, System.newExtra(), 'one', 1, firstDay);
    const milestone = next.reward.events.filter(({ kind }) => kind === 'milestone');
    assert.deepEqual(milestone, ['skill', 'overall'].map((target) =>
      ({ kind: 'milestone', target, from: BigInt(hours * 60 - 1), to: BigInt(hours * 60), hours })));
    const after = System.log(next.save, next.extra, 'one', 1, firstDay);
    assert.equal(after.reward?.events.some(({ kind }) => kind === 'milestone') ?? false, false);
  }
});

test('rank dominates simultaneous level, milestone, and daily rewards, including Monarch', () => {
  const save = withSkill();
  const extra = System.withPreferences(System.newExtra(), { dailyTarget: 1 });
  save.skills[0].totalMinutes = 1439;
  const rank = System.log(save, extra, 'one', 61, firstDay);
  assert.equal(rank.reward.kind, 'rank');
  assert.equal(rank.reward.effect, 'rank');
  assert.deepEqual(new Set(rank.reward.events.map(({ kind }) => kind)), new Set(['rank', 'daily', 'level', 'milestone']));
  save.skills[0].totalMinutes = 599999;
  const monarch = System.log(save, extra, 'one', 1, firstDay);
  assert.equal(monarch.reward.kind, 'rank');
  assert.equal(monarch.reward.effect, 'monarch');
  assert.deepEqual(monarch.reward.events.filter(({ kind }) => kind === 'rank').map(({ target }) => target), ['skill', 'overall']);
});

test('title rewards fire for both tracks when a log crosses the practice threshold', () => {
  const save = withSkill();
  save.skills[0].totalMinutes = 2998;
  const before = System.log(save, System.newExtra(), 'one', 1, firstDay);
  assert.equal(before.reward, null);
  const result = System.log(before.save, before.extra, 'one', 1, firstDay);
  assert.equal(result.reward.kind, 'title');
  assert.equal(result.reward.events.some(({ kind }) => kind === 'level'), false);
  assert.deepEqual(result.reward.events.filter(({ kind }) => kind === 'title'), ['skill', 'overall'].map((target) =>
    ({ kind: 'title', target, from: 'Unawakened', to: 'First Awakening' })));
});

test('nearest awakening and roadmap use exact title, rank and milestone distances', () => {
  assert.deepEqual(System.nextAwakening(0), { kind: 'milestone', hours: 1, minutes: 60n, remaining: 60n });
  assert.deepEqual(System.nextAwakening(1499), { kind: 'rank', rank: 'D-Rank', minutes: 1500n, remaining: 1n });
  assert.deepEqual(System.nextAwakening(2877), { kind: 'title', title: 'First Awakening', minutes: 3000n, remaining: 123n });
  assert.equal(System.nextAwakening(2999).remaining, 1n);
  assert.deepEqual(System.nextAwakening(596999), { kind: 'title', title: 'Eternal Monarch', minutes: 597000n, remaining: 1n });
  assert.equal(System.nextAwakening(599999).rank, 'National / Monarch');
  assert.equal(System.nextAwakening(600000), null);
  assert.equal(System.nextAwakening(998877665544332211n), null);
  assert.equal(System.roadmap(60n).nextRank.minutes - 60n, 1440n);
  for (const [minutes, index, remaining] of [
    [0n, 0, 3000n], [2877n, 0, 123n], [2999n, 0, 1n], [3000n, 1, 3000n],
    [5999n, 1, 1n], [6000n, 2, 3000n], [596999n, 198, 1n],
  ]) {
    const roadmap = System.roadmap(minutes);
    assert.equal(roadmap.titleIndex, index);
    assert.deepEqual(roadmap.nextTitle, System.titleAt(index + 1));
    assert.equal(roadmap.nextTitle.minutes - minutes, remaining);
  }
  assert.equal(System.roadmap(597000).nextTitle, null);
  assert.equal(System.roadmap(600000).nextRank, null);
});

test('floating XP uses the difference of the two cumulative floors for quick logs and custom durations', () => {
  const first = System.log(withSkill(), System.newExtra(), 'one', 1, firstDay);
  const second = System.log(first.save, first.extra, 'one', 1, firstDay);
  const third = System.log(second.save, second.extra, 'one', 1, firstDay);
  assert.deepEqual([first.xpDelta, second.xpDelta, third.xpDelta], [8n, 8n, 9n]);
  for (const [minutes, xp] of [[15, 125n], [30, 250n], [60, 500n]]) {
    assert.equal(System.log(second.save, second.extra, 'one', minutes, firstDay).xpDelta, xp);
  }
});

test('FX previews yield display-only samples and leave core progress and extension bytes untouched', () => {
  const disk = memoryStorage();
  const before = Store.read(disk);
  const logged = Store.write(disk, before, System.log(before.save, before.extra, 'legacy-01', 15, firstDay));
  const bytes = [...disk.data];
  for (const key of ['level', 'rank', 'title', 'daily', 'monarch']) {
    const fx = System.preview(key);
    assert.equal(fx.preview, true);
    assert.equal(fx.effect, key);
    assert.equal(fx.events.length, 1);
    assert.deepEqual([...disk.data], bytes);
  }
  assert.equal(System.preview('constructor'), null);
  assert.deepEqual(Store.read(disk).extra, logged.extra);
});

test('preferences are validated and a preferences-only write retains the exact legacy JSON bytes', () => {
  const disk = memoryStorage(' ' + legacyJson + '\n');
  const snapshot = Store.read(disk);
  for (const bad of [{ volume: -1 }, { volume: 1.5 }, { theme: 'red' }, { dailyTarget: 0 },
    { dailyTarget: '120' }, { dailyTarget: 1441 }, { hunterName: ' A ' }, { hunterName: 'A\nB' }, { extra: true }]) {
    assert.throws(() => System.withPreferences(snapshot.extra, bad));
  }
  const extra = System.withPreferences(snapshot.extra, { theme: 'shadow', volume: 0, dailyTarget: 1, hunterName: 'వేటగాడు 🐉' });
  const next = Store.write(disk, snapshot, { save: snapshot.save, extra });
  assert.equal(disk.getItem(Store.coreKey), ' ' + legacyJson + '\n');
  assert.equal(next.save.soundEnabled, true);
  assert.deepEqual(Store.read(disk).extra.preferences, extra.preferences);
});

test('a preference before the first skill does not create or overwrite a legacy save', () => {
  const disk = memoryStorage(null);
  const snapshot = Store.read(disk);
  const extra = System.withPreferences(snapshot.extra, { theme: 'shadow' });
  Store.write(disk, snapshot, { save: snapshot.save, extra });
  assert.equal(disk.getItem(Store.coreKey), null);
  assert.equal(Store.read(disk).extra.preferences.theme, 'shadow');
});

test('pinning and reorder persist separately from the original IDs and core order', () => {
  const disk = memoryStorage(Hunter.exportJson(Hunter.addSkill(Hunter.addSkill(withSkill(), 'two', 'DSA'), 'three', 'AI')));
  const original = Store.read(disk);
  const { save } = original;
  const order = (extra) => System.orderedSkills(save, extra).map(({ id }) => id);
  const pinned = System.togglePin(original.extra, 'three');
  assert.deepEqual(order(pinned), ['three', 'one', 'two']);
  assert.equal(System.moveSkill(save, pinned, 'three', 1), pinned);
  const moved = System.moveSkill(save, pinned, 'two', -1);
  assert.deepEqual(order(moved), ['three', 'two', 'one']);
  Store.write(disk, original, { save, extra: moved });
  assert.deepEqual(order(Store.read(disk).extra), ['three', 'two', 'one']);
  assert.equal(disk.getItem(Store.coreKey), original.rawCore);
  const removed = System.remove(save, moved, 'three');
  assert.deepEqual(removed.extra.pins, []);
  assert.deepEqual(removed.extra.order, ['two', 'one']);
});

test('a second tab with stale progress or activity is rejected before writing', () => {
  const disk = memoryStorage();
  const first = Store.read(disk);
  const stale = Store.read(disk);
  const next = Store.write(disk, first, {
    save: first.save, extra: System.withPreferences(first.extra, { theme: 'shadow' }),
  });
  const result = System.log(stale.save, stale.extra, 'legacy-01', 30, firstDay);
  assert.throws(() => Store.write(disk, stale, result), /changed in another tab/);
  assert.equal(disk.getItem(Store.extraKey), next.rawExtra);
  const written = Store.write(disk, next, System.log(next.save, next.extra, 'legacy-01', 45, firstDay));
  assert.throws(() => Store.write(disk, next, { save: next.save, extra: next.extra }), /changed in another tab/);
  assert.equal(disk.getItem(Store.coreKey), written.rawCore);
});

test('an external legacy write keeps its core progress and does not inherit unrelated activity', () => {
  const disk = memoryStorage();
  const before = Store.read(disk);
  const prefs = System.withPreferences(before.extra, { theme: 'shadow' });
  Store.write(disk, before, System.log(before.save, prefs, 'legacy-01', 10, firstDay));
  const external = '{"version":1,"soundEnabled":false,"skills":[]}';
  disk.setItem(Store.coreKey, external);
  const recovered = Store.read(disk);
  assert.equal(recovered.rawCore, external);
  assert.deepEqual(recovered.save, Hunter.emptySave());
  assert.deepEqual(recovered.extra.days, {});
  assert.deepEqual(recovered.extra.undo, {});
  assert.equal(recovered.extra.preferences.theme, 'shadow');
  assert.match(recovered.warning, /could not be matched/);
});

test('a legacy write during staging is detected before v1 can overwrite the newer progress', () => {
  const disk = memoryStorage();
  const before = Store.read(disk);
  const external = Hunter.exportJson(Hunter.logMinutes(before.save, 'legacy-01', 2).save);
  disk.beforeWrite = (key) => {
    if (key === Store.extraKey) disk.data.set(Store.coreKey, external);
  };
  const result = System.log(before.save, before.extra, 'legacy-01', 15, firstDay);
  assert.throws(() => Store.write(disk, before, result), /changed in another tab/);
  const recovered = Store.read(disk);
  assert.equal(recovered.rawCore, external);
  assert.deepEqual(recovered.extra.days, {});
  assert.match(recovered.warning, /could not be matched/);
});

test('failure to stage a transaction leaves old core progress and activity bytes intact', () => {
  const disk = memoryStorage();
  const before = Store.read(disk);
  disk.beforeWrite = (key) => {
    if (key === Store.extraKey) throw new Error('QuotaExceededError');
  };
  assert.throws(() => Store.write(disk, before, System.log(before.save, before.extra, 'legacy-01', 15, firstDay)),
    /previous progress is still active/);
  assert.equal(disk.getItem(Store.coreKey), legacyJson);
  assert.equal(disk.getItem(Store.extraKey), null);
});

test('core-write failure rolls staging back and remains recoverable if the rollback also fails', () => {
  for (const failRollback of [false, true]) {
    const disk = memoryStorage();
    const initial = Store.read(disk);
    const previous = Store.write(disk, initial, System.log(initial.save, initial.extra, 'legacy-01', 30, firstDay));
    disk.beforeWrite = (key, raw) => {
      if (key === Store.coreKey || (failRollback && raw === previous.rawExtra)) throw new Error('QuotaExceededError');
    };
    const next = System.log(previous.save, previous.extra, 'legacy-01', 15, nextDay);
    assert.throws(() => Store.write(disk, previous, next), /Saving progress failed/);
    const recovered = Store.read(disk);
    assert.equal(recovered.rawCore, previous.rawCore);
    assert.equal(recovered.rawExtra === previous.rawExtra, !failRollback);
    assert.deepEqual(recovered.extra, previous.extra);
    assert.equal(recovered.warning, '');
  }
});

test('finalization failure keeps the newly matched activity and can be compacted by the next write', () => {
  const disk = memoryStorage();
  const before = Store.read(disk);
  let block = true;
  disk.beforeWrite = (key, raw) => {
    if (block && key === Store.extraKey && !JSON.parse(raw).pending) throw new Error('QuotaExceededError');
  };
  const result = System.log(before.save, before.extra, 'legacy-01', 15, firstDay);
  const next = Store.write(disk, before, result);
  assert.equal(next.rawCore, Hunter.exportJson(result.save));
  assert.ok(JSON.parse(next.rawExtra).pending);
  assert.deepEqual(Store.read(disk).extra, result.extra);
  block = false;
  const after = Store.write(disk, Store.read(disk), { save: next.save, extra: next.extra });
  assert.equal(JSON.parse(after.rawExtra).pending, undefined);
  assert.deepEqual(Store.read(disk).extra, result.extra);
});

test('an unreadable core stays intact until a validated, explicit replacement', () => {
  const disk = memoryStorage('{broken');
  const before = Store.read(disk);
  assert.equal(before.coreInvalid, true);
  assert.equal(disk.getItem(Store.coreKey), '{broken');
  const replacement = { save: Hunter.decodeSave(legacyCode), extra: System.newExtra() };
  assert.throws(() => Store.write(disk, before, replacement), /restore a backup/);
  assert.equal(disk.getItem(Store.coreKey), '{broken');
  Store.write(disk, before, replacement, { replace: true });
  assert.equal(disk.getItem(Store.coreKey), legacyJson);
});

test('unavailable localStorage and corrupted extension data cannot silently reset valid core minutes', () => {
  const inaccessible = { getItem() { throw new Error('SecurityError'); } };
  const blocked = Store.read(inaccessible);
  assert.equal(blocked.coreInvalid, true);
  assert.match(blocked.warning, /unavailable/);
  assert.throws(() => Store.write(inaccessible, blocked, { save: Hunter.emptySave(), extra: System.newExtra() }, { replace: true }), /unavailable/);
  const disk = memoryStorage();
  disk.setItem(Store.extraKey, 'malformed');
  const snapshot = Store.read(disk);
  assert.equal(snapshot.coreInvalid, false);
  assert.match(snapshot.warning, /could not be read/);
  assert.equal(Hunter.overallMinutes(snapshot.save), 2939n);
  assert.equal(disk.getItem(Store.coreKey), legacyJson);
  assert.throws(() => Store.write(disk, snapshot, System.log(snapshot.save, snapshot.extra, 'legacy-01', 15, firstDay)), /restore a backup/);
  assert.equal(disk.getItem(Store.extraKey), 'malformed');
});

function v1Activity() {
  return {
    preferences: { hunterName: 'యోధుడు 🐉', theme: 'shadow', volume: 35, dailyTarget: 100 },
    days: {
      '2024-02-28': { minutes: '90', celebrated: false },
      [firstDay]: { minutes: '170', celebrated: true },
    },
    undo: { 'legacy-01': { date: firstDay, minutes: 119 } },
    order: ['__proto__', 'legacy-01'],
    pins: ['__proto__'],
  };
}

test('v1 local storage and full backups load with exact history, verified undo and new defaults', () => {
  const original = v1Activity();
  const disk = memoryStorage();
  const raw = JSON.stringify({ version: 1, current: { basis: legacyJson, extra: original } });
  disk.setItem(Store.extraKey, raw);
  const local = Store.read(disk);
  const restored = System.readBackup(JSON.stringify({
    format: 'hunter-system-full', version: 1, progress: JSON.parse(legacyJson), activity: original,
  }));
  assert.deepEqual({ save: local.save, extra: local.extra }, restored);
  assert.equal(local.warning, '');
  assert.equal(disk.getItem(Store.extraKey), raw);
  assert.deepEqual(local.extra.days, original.days);
  assert.deepEqual(local.extra.undo, original.undo);
  assert.deepEqual(local.extra.order, original.order);
  assert.deepEqual(local.extra.pins, original.pins);
  assert.deepEqual(local.extra.preferences, {
    ...original.preferences, presets: [15, 30, 60], compact: false, collapsed: false, haptics: false,
  });
  assert.deepEqual(System.records(local.extra, nextDay), {
    current: 2, longest: 2, active: 2, best: { date: firstDay, minutes: 170n },
  });
  assert.deepEqual(System.activity(local.extra, firstDay), {
    total: 170n, minutes: 170n, contributions: [['legacy-01', 119n]], unattributed: 51n, target: null,
  });
  assert.equal(System.activity(local.extra, '2024-02-28', '__proto__').unattributed, 90n);
  assert.equal(System.skillDayMinutes(local.extra, '2024-02-28', '__proto__'), 0n);
  const rewritten = Store.write(disk, local, { save: local.save, extra: local.extra });
  assert.equal(JSON.parse(rewritten.rawExtra).version, 3);
  assert.equal(rewritten.rawCore, legacyJson);
  assert.equal(JSON.parse(System.exportBackup(local.save, local.extra)).version, 3);
});

test('both sides of an interrupted v1 envelope upgrade with the matching undo attribution', () => {
  const original = v1Activity();
  const renamed = Hunter.exportJson(Hunter.renameSkill(Hunter.importJson(legacyJson), 'legacy-01', 'Updated 🐉'));
  const pending = { basis: renamed, extra: v1Activity() };
  pending.extra.preferences.volume = 87;
  for (const core of [legacyJson, renamed]) {
    const disk = memoryStorage(core);
    disk.setItem(Store.extraKey, JSON.stringify({ version: 1, current: { basis: legacyJson, extra: original }, pending }));
    const matched = Store.read(disk);
    assert.equal(matched.warning, '');
    assert.equal(matched.extra.preferences.volume, core === legacyJson ? 35 : 87);
    assert.equal(System.skillDayMinutes(matched.extra, firstDay, 'legacy-01'), 119n);
    const after = Store.write(disk, matched, System.log(matched.save, matched.extra, '__proto__', 20, nextDay));
    assert.equal(Store.read(disk).extra.practice[nextDay].skills.__proto__, '20');
    assert.equal(System.activity(after.extra, firstDay).unattributed, 51n);
  }
});

test('undo after a v1 upgrade removes only the dated log and leaves the legacy remainder', () => {
  const disk = memoryStorage();
  disk.setItem(Store.extraKey, JSON.stringify({ version: 1, current: { basis: legacyJson, extra: v1Activity() } }));
  const { save, extra } = Store.read(disk);
  assert.equal(System.lastPracticed(extra, save.skills[0], nextDay).label, 'Yesterday');
  assert.equal(System.lastPracticed(extra, save.skills[1], nextDay).label, 'Unknown');
  const undone = System.undo(save, extra, 'legacy-01');
  assert.deepEqual(System.activity(undone.extra, firstDay), {
    total: 51n, minutes: 51n, contributions: [], unattributed: 51n, target: null,
  });
  assert.equal(undone.save.skills[0].totalMinutes, 2760);
  assert.equal(undone.extra.days[firstDay].celebrated, true);
  assert.equal(System.lastPracticed(undone.extra, undone.save.skills[0], nextDay).label, 'Unknown');
});

test('v1 validation still rejects combined undo attribution beyond the legacy day total', () => {
  const original = v1Activity();
  original.undo = { ...original.undo, ['__proto__']: { date: firstDay, minutes: 60 } };
  const save = Hunter.importJson(legacyJson);
  save.skills[1].lastLogMinutes = 60;
  assert.throws(() => System.validateExtra(original, save, 1), /does not cover/);
});

test('private media keeps the four original audio IDs and emblem, with exactly three new audio slots', () => {
  assert.deepEqual(Media.slots.filter(({ image }) => !image).map(({ id }) => id),
    ['level', 'rank', 'click', 'daily', 'xp', 'title', 'monarch']);
  assert.deepEqual(Media.slots.filter(({ image }) => image).map(({ id }) => id), ['emblem']);
});

test('quick-log presets validate, preserve order and log through normal XP and Undo rules', () => {
  const initial = Store.read(memoryStorage(null));
  const { extra } = initial;
  assert.deepEqual(extra.preferences.presets, [15, 30, 60]);
  for (const bad of [[], [1, 2], [1, 2, 3, 4], [1, 2, ''], [1, '2.5', 3], [1, 0, 3], [1, 2, 121], [1, '01', 2], [1, null, 3], [1, , 3]]) {
    assert.throws(() => System.parsePresets(bad));
  }
  const ordinary = System.log(withSkill(), extra, 'one', extra.preferences.presets[0], firstDay);
  assert.equal(ordinary.minutes, 15);
  assert.equal(ordinary.xpDelta, 125n);
  const prefs = System.withPreferences(ordinary.extra, { presets: System.parsePresets(['120', '20', '45']) });
  assert.deepEqual(prefs.preferences.presets, [120, 20, 45]);
  const log = System.log(ordinary.save, prefs, 'one', prefs.preferences.presets[2], firstDay);
  const custom = System.log(log.save, log.extra, 'one', '7', firstDay);
  assert.equal(custom.minutes, 7);
  assert.equal(custom.xpDelta, 58n);
  assert.equal(System.skillDayMinutes(custom.extra, firstDay, 'one'), 67n);
  assert.equal(System.skillDayMinutes(System.undo(custom.save, custom.extra, 'one').extra, firstDay, 'one'), 60n);
  assert.equal(System.withPreferences(custom.extra, { presets: System.defaultPresets }).preferences.presets[2], 60);
});

test('portable compact, collapsed, preset and haptic settings persist independently', () => {
  const disk = memoryStorage();
  const original = Store.read(disk);
  assert.throws(() => System.withPreferences(original.extra, { compact: 'true' }));
  const extra = System.withPreferences(original.extra, { compact: true, presets: [45, 1, 120], haptics: true });
  const changed = Store.write(disk, original, { save: original.save, extra });
  assert.equal(changed.rawCore, legacyJson);
  assert.equal(Store.read(disk).extra.preferences.collapsed, false);
  const toggled = System.withPreferences(changed.extra, { collapsed: true });
  Store.write(disk, changed, { save: changed.save, extra: toggled });
  const restored = System.readBackup(System.exportBackup(changed.save, toggled));
  assert.deepEqual(restored.extra.preferences, Store.read(disk).extra.preferences);
  assert.deepEqual(restored.extra.preferences.presets, [45, 1, 120]);
  assert.equal(restored.extra.preferences.compact, true);
  assert.equal(restored.extra.preferences.collapsed, true);
  assert.equal(restored.extra.preferences.haptics, true);
});

test('backup metadata follows successful actions and stays outside progress and full backup formats', async () => {
  const disk = memoryStorage();
  const original = Store.read(disk);
  const time = 1_800_000_000_000;
  assert.equal(Store.lastBackup(disk), null);
  for (const failure of [() => Promise.reject(new Error('clipboard denied')), () => { throw new Error('download failed'); }]) {
    await assert.rejects(Store.backupAction(disk, failure, () => time));
    assert.equal(Store.lastBackup(disk), null);
  }
  let complete;
  const action = Store.backupAction(disk, () => new Promise((resolve) => { complete = resolve; }), () => time);
  assert.equal(Store.lastBackup(disk), null);
  complete();
  await action;
  assert.equal(Store.lastBackup(disk), time);
  const log = Store.write(disk, original, System.log(original.save, original.extra, 'legacy-01', 15, firstDay));
  assert.equal(Store.lastBackup(disk), time);
  await assert.rejects(Store.backupAction(disk, () => Promise.reject(new Error('denied')), () => time + 30_000));
  assert.equal(Store.lastBackup(disk), time);
  await Store.backupAction(disk, () => {}, () => time + 60_000);
  assert.equal(Store.lastBackup(disk), time + 60_000);
  assert.ok(!System.exportBackup(log.save, log.extra).includes(String(time)));
  assert.deepEqual(System.readBackup(System.exportBackup(log.save, log.extra)), { save: log.save, extra: log.extra });
});

test('per-skill days count consecutive and mixed logs, and Last Practiced follows undo across midnight', () => {
  const save = Hunter.addSkill(withSkill(), 'two', 'AI 🤖');
  const initial = System.newExtra();
  assert.equal(System.lastPracticed(initial, save.skills[0], firstDay).label, 'Never practiced');
  let next = System.log(save, initial, 'one', 20, firstDay);
  assert.equal(System.lastPracticed(next.extra, next.save.skills[0], firstDay).label, 'Today');
  next = System.log(next.save, next.extra, 'one', 25, firstDay);
  next = System.log(next.save, next.extra, 'two', 30, firstDay);
  assert.equal(System.dayMinutes(next.extra, firstDay), 75n);
  assert.equal(System.skillDayMinutes(next.extra, firstDay, 'one'), 45n);
  assert.equal(System.skillDayMinutes(next.extra, firstDay, 'two'), 30n);
  assert.equal(System.lastPracticed(next.extra, next.save.skills[0], nextDay).label, 'Yesterday');
  next = System.log(next.save, next.extra, 'one', 15, nextDay);
  const undone = System.undo(next.save, next.extra, 'one');
  assert.equal(System.skillDayMinutes(undone.extra, nextDay, 'one'), 0n);
  assert.equal(System.skillDayMinutes(undone.extra, firstDay, 'one'), 45n);
  assert.equal(System.lastPracticed(undone.extra, undone.save.skills[0], '2024-03-03').label, '3 days ago');
  assert.equal(System.activity(undone.extra, nextDay).target, 120);
});

test('reports and filters keep stable-ID attribution through rename, deletion and backup', () => {
  const original = Hunter.addSkill(withSkill(), 'two', 'AI');
  const log = System.log(original, System.newExtra(), 'one', 90, firstDay);
  const mixed = System.log(log.save, log.extra, 'two', 30, firstDay);
  const renamed = Hunter.renameSkill(mixed.save, 'one', 'తెలుగు 🐉');
  const deleted = System.remove(renamed, mixed.extra, 'two');
  const restored = System.readBackup(System.exportBackup(deleted.save, deleted.extra));
  assert.deepEqual(restored, deleted);
  assert.equal(Hunter.overallMinutes(restored.save), 90n);
  assert.deepEqual(System.activity(restored.extra, firstDay, 'one'), {
    total: 120n, minutes: 90n, contributions: [['one', 90n], ['two', 30n]], unattributed: 0n, target: 120,
  });
  assert.equal(System.activity(restored.extra, firstDay, 'two').minutes, 30n);
  assert.equal(System.activity(restored.extra, nextDay).target, null);
});

test('daily overflow is exact for completion, excess, Undo and totals beyond safe integers', () => {
  const initial = Hunter.addSkill(withSkill(), 'two', 'AI');
  const exact = System.log(initial, System.newExtra(), 'one', 120, firstDay);
  const overflow = System.log(exact.save, exact.extra, 'two', 42, firstDay);
  assert.equal(overflow.reward, null);
  assert.deepEqual(System.dailyCompletion(System.dayMinutes(exact.extra, firstDay), 120n), { percent: 1000n, excess: 0n, reached: true });
  assert.deepEqual(System.dailyCompletion(System.dayMinutes(overflow.extra, firstDay), 120n), { percent: 1350n, excess: 42n, reached: true });
  assert.equal(System.dailyCompletion(195n, 120n).percent, 1625n);
  assert.equal(System.dailyCompletion(10n ** 36n, 1n).percent, 10n ** 39n);
  const undone = System.undo(overflow.save, overflow.extra, 'two');
  assert.equal(System.dayMinutes(undone.extra, firstDay), 120n);
  assert.equal(System.dayMinutes(undone.extra, nextDay), 0n);
});

test('target edits record the current date only and preserve historical targets and celebrations', () => {
  const first = System.log(withSkill(), System.newExtra(), 'one', 105, firstDay);
  const updated = System.withPreferences(first.extra, { dailyTarget: 60 }, nextDay);
  assert.equal(System.activity(updated, firstDay).target, 120);
  assert.equal(System.activity(updated, nextDay).target, 60);
  assert.equal(System.activity(updated, nextDay).total, 0n);
  const logged = System.log(first.save, updated, 'one', 65, nextDay);
  assert.ok(logged.reward.events.some(({ kind }) => kind === 'daily'));
  const raised = System.withPreferences(logged.extra, { dailyTarget: 80 }, nextDay);
  assert.equal(System.activity(raised, nextDay).target, 80);
  assert.deepEqual(System.dailyCompletion(System.dayMinutes(raised, nextDay), 80n), { percent: 813n, excess: 0n, reached: false });
  const more = System.log(logged.save, raised, 'one', 15, nextDay);
  assert.ok(!more.reward?.events.some(({ kind }) => kind === 'daily'));
  assert.equal(System.activity(more.extra, firstDay).target, 120);
});

test('calendar and strip cover local dates across the new year and leap day', () => {
  assert.deepEqual(System.datesEnding('2025-01-02', 7), [
    '2024-12-27', '2024-12-28', '2024-12-29', '2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02',
  ]);
  const calendar = System.datesEnding('2024-03-01', 365);
  assert.equal(calendar.length, new Set(calendar).size);
  assert.equal(calendar.length, 365);
  assert.equal(calendar[0], '2023-03-03');
  assert.deepEqual(calendar.slice(-3), ['2024-02-28', firstDay, nextDay]);
  assert.equal(System.weekday(firstDay), 4);
  assert.equal(System.weekday(nextDay), 5);
  assert.deepEqual([0n, 1n, 40n, 80n, 120n, 900n].map((minutes) => System.intensity(minutes)), [0, 1, 2, 3, 4, 4]);
  assert.equal(System.intensity(30n, 30), 4);
});

test('mastery contribution uses exact active minutes for zero, small and very large shares', () => {
  assert.equal(System.percentTenths(0n, 0n), 0n);
  assert.equal(System.percentTenths(1n, 100_000n), 0n);
  const max = Number.MAX_SAFE_INTEGER;
  const save = Hunter.importJson(JSON.stringify({ version: 1, soundEnabled: false, skills: [
    { id: 'a', name: 'A', totalMinutes: max, lastLogMinutes: null },
    { id: 'b', name: 'B', totalMinutes: max, lastLogMinutes: null },
    { id: 'c', name: 'C', totalMinutes: 1, lastLogMinutes: null },
  ] }));
  assert.equal(System.percentTenths(BigInt(max), Hunter.overallMinutes(save)), 500n);
  assert.equal(System.percentTenths(BigInt(max), Hunter.overallMinutes(Hunter.deleteSkill(save, 'b'))), 1000n);
});

test('haptics obey the preference, strongest event, cooldown, and browser availability', () => {
  assert.equal(System.createHaptics({}).supported, false);
  let time = 0;
  const calls = [];
  const haptics = System.createHaptics({ vibrate: (pattern) => calls.push(pattern) }, () => time);
  const levelAndDaily = { effect: 'daily', events: [{ kind: 'level' }, { kind: 'daily' }] };
  const monarch = { effect: 'monarch', events: [{ kind: 'rank' }, { kind: 'level' }] };
  haptics.play(false, null);
  haptics.play(true, System.preview('monarch'));
  haptics.play(true, null);
  haptics.play(true, null);
  haptics.play(true, levelAndDaily);
  haptics.play(true, monarch);
  haptics.play(true, levelAndDaily);
  time += 200;
  haptics.play(true, null);
  assert.deepEqual(calls, [12, [20, 35, 25], [30, 45, 40], 12]);
  assert.doesNotThrow(() => System.createHaptics({ vibrate() { throw new Error('Unavailable'); } }).play(true, null));
});

function gistReply(snapshot, version = 'revision-1', id = 'abcdef123456') {
  return {
    id, public: false, updated_at: '2026-01-01T00:00:00Z',
    history: [{ version }],
    files: { [Gist.filename]: { content: System.exportBackup(snapshot.save, snapshot.extra), truncated: false } },
  };
}

test('existing local storage, Save Codes, Full v2 backups and Gists recalculate from the same saved minutes', () => {
  const extra = {
    ...System.newExtra(),
    days: { [firstDay]: { minutes: '119', celebrated: false } },
    undo: { 'legacy-01': { date: firstDay, minutes: 119 } },
    practice: { [firstDay]: { skills: { 'legacy-01': '119' }, target: 120 } },
  };
  const save = JSON.parse(legacyJson);
  const backup = JSON.stringify({ format: 'hunter-system-full', version: 2, progress: save, activity: extra });
  const disk = memoryStorage();
  const rawExtra = JSON.stringify({ version: 2, current: { basis: legacyJson, extra } });
  disk.setItem(Store.extraKey, rawExtra);

  const local = Store.read(disk);
  const full = System.readBackup(backup);
  const gist = Gist.readRemote({
    public: false, history: [{ version: 'existing' }],
    files: { [Gist.filename]: { content: backup, truncated: false } },
  });
  assert.equal(local.warning, '');
  assert.deepEqual(local.extra, extra);
  assert.deepEqual(full.extra, extra);
  assert.deepEqual(gist.extra, extra);
  for (const restored of [local, { save: Hunter.decodeSave(legacyCode), extra: System.newExtra() }, full, gist]) {
    assert.deepEqual(restored.save, save);
    assert.deepEqual(Hunter.progress(restored.save.skills[0].totalMinutes), {
      xp: 23991n, level: 12n, xpIntoLevel: 1991, rank: 'D-Rank', title: 'Unawakened',
    });
    assert.deepEqual(Hunter.progress(Hunter.overallMinutes(restored.save), Hunter.OVERALL_XP_PER_LEVEL), {
      xp: 24491n, level: 3n, xpIntoLevel: 4491, rank: 'D-Rank', title: 'Unawakened',
    });
    assert.deepEqual(System.log(restored.save, restored.extra, 'legacy-01', 1, nextDay).reward.events, [
      { kind: 'level', target: 'skill', from: 12n, to: 13n },
    ]);
  }
  assert.equal(disk.getItem(Store.coreKey), legacyJson);
  assert.equal(disk.getItem(Store.extraKey), rawExtra);
});

test('Gist ID normalization accepts raw IDs and GitHub Gist URLs only', () => {
  assert.equal(Gist.normalizeId('  ABC123  '), 'abc123');
  assert.equal(Gist.normalizeId('https://gist.github.com/ABC123'), 'abc123');
  assert.equal(Gist.normalizeId('https://gist.github.com/example/ABC123/#file-hunter-leveler-save-json'), 'abc123');
  assert.equal(Gist.normalizeId('   '), '');
  for (const input of ['../abc123', 'abc/123', 'https://github.com/example/abc123',
    'https://gist.github.com.evil.test/abc123', 'https://gist.github.com@evil.test/abc123']) {
    assert.throws(() => Gist.normalizeId(input), /Gist ID/);
  }
});

test('Gist decisions distinguish clean pulls, pending pushes, and both kinds of conflict', () => {
  const first = Gist.connected('test-token', 'abcdef');
  assert.equal(first.auto, true);
  assert.equal(Gist.decide(first, 'r1', false, true), 'pull');
  assert.equal(Gist.decide(first, 'r1', true, false), 'push');
  assert.equal(Gist.decide(first, 'r1', true, true), 'conflict');
  const synced = { ...first, lastSyncedRemoteVersion: 'r1', hasUnsyncedLocalChanges: false };
  assert.equal(Gist.decide(synced, 'r1', true, true), 'current');
  assert.equal(Gist.decide(synced, 'r2', true, true), 'pull');
  const dirty = { ...synced, hasUnsyncedLocalChanges: true };
  assert.equal(Gist.decide(dirty, 'r1', true, true), 'push');
  assert.equal(Gist.decide(dirty, 'r2', true, true), 'conflict');
  assert.equal(Gist.decide({ ...dirty, conflictVersion: 'r2' }, 'r2', true, true), 'conflict');
});

test('inline Gist parsing rejects incomplete files, public Gists and unsupported formats', () => {
  const snapshot = System.log(withSkill(), System.newExtra(), 'one', 15, firstDay);
  const reply = gistReply(snapshot);
  assert.deepEqual(Gist.readRemote(reply), { save: snapshot.save, extra: snapshot.extra, version: 'revision-1' });
  assert.equal(Gist.readRemote({ ...reply, history: [] }).version, reply.updated_at);
  assert.throws(() => Gist.readRemote({ ...reply, public: true }), /secret Gist/);
  reply.files[Gist.filename].truncated = true;
  assert.throws(() => Gist.readRemote(reply), /truncated/);
  reply.files[Gist.filename].truncated = false;
  const v1 = JSON.parse(reply.files[Gist.filename].content);
  v1.version = 1;
  const invalid = JSON.parse(reply.files[Gist.filename].content);
  invalid.activity.days[firstDay].minutes = '14';
  for (const content of ['{', legacyJson, JSON.stringify(v1), JSON.stringify(invalid)]) {
    reply.files[Gist.filename].content = content;
    assert.throws(() => Gist.readRemote(reply), /valid Full v2 or v3 backup/);
  }
  assert.throws(() => Gist.readRemote({ ...reply, files: {} }), /missing/);
});

test('Gist payloads preserve Unicode and decades of records within the size limit', () => {
  const id = '0'.repeat(32);
  const timeline = System.datesEnding('2060-02-29', 365 * 35).filter((_, index) => index % 7 === 0);
  const save = Hunter.logMinutes(Hunter.addSkill(Hunter.emptySave(), id, 'తెలుగు 🐉'), id, 15).save;
  const total = { ...save, skills: [{ ...save.skills[0], totalMinutes: 15 * timeline.length }] };
  const extra = System.newExtra();
  for (const date of timeline) {
    extra.days[date] = { minutes: '15', celebrated: false };
    extra.practice[date] = { skills: { [id]: '15' }, target: 120 };
  }
  const content = Gist.gistBody({ save: total, extra }).files[Gist.filename].content;
  assert.deepEqual(System.readBackup(content), { save: total, extra });
  assert.ok(Buffer.byteLength(content, 'utf8') < Gist.maxBytes);
  const oversized = {
    ...total,
    skills: Array.from({ length: 16000 }, (_, index) => ({
      id: 'skill-' + index, name: '🐉'.repeat(60), totalMinutes: 0, lastLogMinutes: null,
    })),
  };
  assert.throws(() => Gist.gistBody({ save: oversized, extra: System.newExtra() }), /exceeds 4 MiB/);
});

test('credentials stay in the dedicated device key and outside portable JSON and Save Codes', async () => {
  const disk = memoryStorage();
  const snapshot = Store.read(disk);
  const token = 'example-test-token';
  const id = 'abcdef123456';
  disk.setItem(Gist.key, JSON.stringify(Gist.connected(token, id)));
  assert.equal(Gist.readConfig(disk).token, token);
  assert.equal(Gist.readConfig(disk).gistId, id);
  const body = Gist.gistBody({ ...snapshot, token, gistId: id, media: { sound: 'custom-file' } }, true);
  assert.deepEqual(body, {
    public: false, description: 'Hunter System Sync Data',
    files: { [Gist.filename]: { content: System.exportBackup(snapshot.save, snapshot.extra) } },
  });
  for (const text of [JSON.stringify(body), Hunter.exportJson(snapshot.save),
    Buffer.from(Hunter.encodeSave(snapshot.save), 'base64').toString('utf8')]) {
    assert.ok(!text.includes(token) && !text.includes(id) && !text.includes('custom-file'));
  }
});

test('failed sync keeps pending changes across reloads and retries with a fresh GET', async () => {
  const disk = memoryStorage();
  const initial = Store.read(disk);
  let remote = gistReply({ save: Hunter.emptySave(), extra: System.newExtra() });
  let isOnline = true;
  let errorCode;
  let failPatch = false;
  let racingEdit;
  const methods = [];
  const options = {
    storage: disk, getLocal: () => Store.read(disk), onChange() {}, online: () => isOnline,
    applyRemote: (previous, next) => Store.write(disk, previous, next, { replace: true }),
    fetchGist: async (url, { method, headers, body }) => {
      assert.equal(url, 'https://api.github.com/gists/' + remote.id);
      assert.equal(headers.Authorization, 'Bearer test-token');
      assert.equal(headers.Accept, 'application/vnd.github+json');
      assert.equal(headers['X-GitHub-Api-Version'], '2026-03-10');
      methods.push(method);
      if (errorCode || (method === 'PATCH' && failPatch)) return new Response('', { status: errorCode ?? 503 });
      if (method === 'PATCH') {
        racingEdit?.();
        const uploaded = System.readBackup(JSON.parse(body).files[Gist.filename].content);
        remote = gistReply(uploaded, 'revision-' + methods.length);
      }
      return Response.json(remote);
    },
  };
  let cloud = Gist.create(options);
  await cloud.connect('test-token', remote.id);
  assert.deepEqual(methods, ['GET', 'PATCH']);
  assert.equal(cloud.status().pending, false);
  await cloud.setAuto(false);
  const local = Store.write(disk, initial, System.log(initial.save, initial.extra, 'legacy-01', 15, firstDay));
  cloud.localChanged();
  isOnline = false;
  await cloud.sync();
  assert.match(cloud.status().message, /Offline/);
  assert.equal(Gist.readConfig(disk).hasUnsyncedLocalChanges, true);
  cloud = Gist.create(options);
  isOnline = true;
  for (const code of [401, 403, 404, 429, 503]) {
    errorCode = code;
    await cloud.sync();
    assert.ok(cloud.status().message);
    assert.equal(cloud.status().pending, true);
    assert.deepEqual(Store.read(disk), local);
  }
  errorCode = undefined;
  failPatch = true;
  await cloud.sync();
  assert.equal(cloud.status().pending, true);
  assert.deepEqual(Store.read(disk), local);

  failPatch = false;
  racingEdit = () => {
    const previous = Store.read(disk);
    Store.write(disk, previous, System.log(previous.save, previous.extra, 'legacy-01', 45, nextDay));
    cloud.localChanged();
  };
  await cloud.sync();
  assert.equal(cloud.status().pending, true);
  assert.equal(Store.read(disk).save.skills[0].totalMinutes, local.save.skills[0].totalMinutes + 45);
  assert.equal(Gist.readRemote(remote).save.skills[0].totalMinutes, local.save.skills[0].totalMinutes);
  racingEdit = undefined;
  await cloud.sync();
  assert.equal(cloud.status().pending, false);
  assert.deepEqual(Gist.readRemote(remote).save, Store.read(disk).save);
  assert.deepEqual(methods.slice(-2), ['GET', 'PATCH']);
});

test('a stale conflict choice needs review again and a validated cloud pull applies once', async () => {
  const disk = memoryStorage();
  const local = Store.read(disk);
  const other = System.log(withSkill(), System.newExtra(), 'one', 120, firstDay);
  let remote = gistReply(other);
  let applied = 0;
  const cloud = Gist.create({
    storage: disk, getLocal: () => Store.read(disk), online: () => true, onChange() {},
    applyRemote: (previous, next) => {
      applied++;
      return Store.write(disk, previous, next, { replace: true });
    },
    fetchGist: async (_url, { method }) => {
      assert.equal(method, 'GET');
      return Response.json(remote);
    },
  });
  await cloud.connect('test-token', remote.id);
  assert.equal(cloud.status().conflict, true);
  assert.deepEqual(Store.read(disk), local);
  remote = gistReply(other, 'revision-2');
  await cloud.sync('pull');
  assert.equal(applied, 0);
  assert.match(cloud.status().message, /changed again/);
  await cloud.sync('pull');
  assert.equal(applied, 1);
  assert.equal(cloud.status().pending, false);
  assert.deepEqual(Store.read(disk).save, other.save);
  const changed = System.undo(other.save, other.extra, 'one');
  remote = gistReply(changed, 'revision-3');
  remote.files[Gist.filename].truncated = true;
  await cloud.sync();
  assert.equal(applied, 1);
  assert.match(cloud.status().message, /truncated/);
  remote.files[Gist.filename].truncated = false;
  await cloud.sync();
  assert.equal(applied, 2);
  assert.deepEqual(Store.read(disk).extra, changed.extra);
  await cloud.disconnect();
  assert.equal(disk.getItem(Gist.key), null);
  assert.deepEqual(Store.read(disk).save, changed.save);
});

test('skill search handles blank queries, case, and Unicode substrings', () => {
  const skills = [
    { id: 'latin', name: 'Sword Practice' },
    { id: 'telugu', name: 'తెలుగు 🐉' },
    { id: 'accent', name: 'Café' },
  ];
  for (const query of ['', '  ']) assert.deepEqual(Hunter.filterSkills(skills, query), skills);
  assert.deepEqual(Hunter.filterSkills(skills, ' PRACTice '), [skills[0]]);
  assert.deepEqual(Hunter.filterSkills(skills, 'తెలుగు'), [skills[1]]);
  assert.deepEqual(Hunter.filterSkills(skills, '🐉'), [skills[1]]);
  assert.deepEqual(Hunter.filterSkills(skills, 'CAFE\u0301'), [skills[2]]);
  assert.deepEqual(Hunter.filterSkills(skills, '<none>'), []);
});

test('skill search keeps pin and manual order without modifying the source', () => {
  const save = [
    ['a', 'Practice A'], ['b', 'Practice B'], ['c', 'Review C'],
    ['d', 'Practice D'], ['e', 'Practice E'],
  ].reduce((save, [id, name]) => Hunter.addSkill(save, id, name), Hunter.emptySave());
  const extra = { ...System.newExtra(), order: ['e', 'a', 'd', 'b', 'c'], pins: ['b', 'c'] };
  const ordered = Object.freeze(System.orderedSkills(save, extra).map(Object.freeze));
  assert.deepEqual(ordered.map(({ id }) => id), ['b', 'c', 'e', 'a', 'd']);
  assert.deepEqual(Hunter.filterSkills(ordered, 'practice').map(({ id }) => id), ['b', 'e', 'a', 'd']);
  assert.notEqual(Hunter.filterSkills(ordered, ''), ordered);
  assert.deepEqual(save.skills.map(({ id }) => id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(extra.order, ['e', 'a', 'd', 'b', 'c']);
});
