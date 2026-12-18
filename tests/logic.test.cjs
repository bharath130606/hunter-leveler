'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const Hunter = require('../logic.js');
const titles = require('../titles.js');
const System = require('../system.js');
const Store = require('../storage.js');

function withSkill(name = 'Typing') {
  return Hunter.addSkill(Hunter.emptySave(), 'one', name);
}

test('zero minutes starts at level 1, E-Rank and the first title', () => {
  assert.deepEqual(Hunter.progress(0), {
    xp: 0n, level: 1n, xpIntoLevel: 0, rank: 'E-Rank', title: 'Unawakened',
  });
});

test('quick-log XP and the first level boundary', () => {
  for (const [minutes, xp] of [[15, 250n], [30, 500n], [45, 750n], [60, 1000n]]) {
    assert.equal(Hunter.progress(minutes).xp, xp);
  }
  assert.equal(Hunter.progress(1).xp, 16n);
  assert.equal(Hunter.progress(119).level, 1n);
  assert.equal(Hunter.progress(120).level, 2n);
  assert.equal(Hunter.progress(120).xpIntoLevel, 0);
});

test('rank thresholds and the preceding minute', () => {
  const ranks = [
    [0, 'E-Rank'], [1500, 'D-Rank'], [6000, 'C-Rank'], [30000, 'B-Rank'],
    [120000, 'A-Rank'], [300000, 'S-Rank'], [600000, 'National / Monarch'],
  ];
  ranks.forEach(([minutes, rank], index) => {
    assert.equal(Hunter.progress(minutes).rank, rank);
    if (index > 0) assert.equal(Hunter.progress(minutes - 1).rank, ranks[index - 1][1]);
  });
});

test('title boundaries at levels 24, 25, 49, 50, 4974 and 4975', () => {
  const boundaries = [
    [24, 'Unawakened'], [25, 'First Awakening'], [49, 'First Awakening'],
    [50, 'Ember Seeker'], [4974, 'Absolute Monarch'], [4975, 'Eternal Monarch'],
  ];
  for (const [level, title] of boundaries) {
    const result = Hunter.progress((level - 1) * 120);
    assert.equal(result.level, BigInt(level));
    assert.equal(result.title, title);
  }
});

test('the approved 200 titles are unique and in their exact order', () => {
  assert.equal(titles.length, 200);
  assert.equal(new Set(titles).size, 200);
  const fingerprint = createHash('sha256').update(JSON.stringify(titles)).digest('hex');
  assert.equal(fingerprint, '5914e54d11a0d5a60c2fbae4cc27ef2935f229d450b351110ad8300f91ca1272');
});

test('9,948 hours unlocks the final title and 10,000 hours reaches the top rank', () => {
  const finalTitle = Hunter.progress(9948 * 60);
  assert.equal(finalTitle.level, 4975n);
  assert.equal(finalTitle.title, 'Eternal Monarch');
  assert.deepEqual(Hunter.progress(10000 * 60), {
    xp: 10000000n, level: 5001n, xpIntoLevel: 0, rank: 'National / Monarch', title: 'Eternal Monarch',
  });
});

test('level growth continues beyond 10,000 hours with the final rank and title', () => {
  const later = Hunter.progress(25000 * 60);
  assert.equal(later.level, 12501n);
  assert.equal(later.rank, 'National / Monarch');
  assert.equal(later.title, 'Eternal Monarch');
});

test('Overall Hunter sums exact skill minutes before deriving progress', () => {
  let save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  save = Hunter.logMinutes(save, 'one', 1).save;
  save = Hunter.logMinutes(save, 'two', 2).save;
  assert.equal(Hunter.overallMinutes(save), 3n);
  assert.equal(Hunter.progress(Hunter.overallMinutes(save)).xp, 50n);

  save.skills.forEach((skill) => { skill.totalMinutes = Number.MAX_SAFE_INTEGER; });
  const sum = Hunter.overallMinutes(save);
  assert.equal(sum, 18014398509481982n);
  assert.equal(Hunter.progress(sum).xp, sum * 50n / 3n);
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
    [599999, [['level', 5000n, 5001n], ['rank', 'S-Rank', 'National / Monarch']]],
    [2879, [['level', 24n, 25n], ['title', 'Unawakened', 'First Awakening']]],
  ];
  for (const [before, changes] of cases) {
    const save = withSkill();
    save.skills[0].totalMinutes = before;
    result = Hunter.logMinutes(save, 'one', 1);
    assert.deepEqual(result.upgrades, ['skill', 'overall'].flatMap((target) =>
      changes.map(([kind, from, to]) => ({ kind, target, from, to }))));
  }
});

test('an upgrade can affect Overall Hunter alone', () => {
  let save = Hunter.addSkill(withSkill(), 'two', 'DSA');
  save = Hunter.logMinutes(save, 'one', 60).save;
  assert.deepEqual(Hunter.logMinutes(save, 'two', 60).upgrades, [
    { kind: 'level', target: 'overall', from: 1n, to: 2n },
  ]);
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
    assert.equal(result.xp, total * 1000n / 60n);
    assert.equal(result.level, total / 120n + 1n);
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
    (data) => { data.version = 2; },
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
  assert.equal(second.xpDelta, 750n);
  assert.deepEqual(second.reward.events.find(({ kind }) => kind === 'daily'),
    { kind: 'daily', target: 'daily', from: 75n, to: 120n, goal: 120n });
  assert.equal(Hunter.overallMinutes(second.save), 120n);
  assert.equal(Hunter.progress(Hunter.overallMinutes(second.save)).xp, 2000n);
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
  save.skills[0].totalMinutes = 1499;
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

test('title changes take the dominant treatment at their level boundary', () => {
  const save = withSkill();
  save.skills[0].totalMinutes = 2879;
  const result = System.log(save, System.newExtra(), 'one', 1, firstDay);
  assert.equal(result.reward.kind, 'title');
  assert.deepEqual(result.reward.events.filter(({ kind }) => kind === 'title').map(({ from, to }) => [from, to]),
    [['Unawakened', 'First Awakening'], ['Unawakened', 'First Awakening']]);
});

test('nearest awakening and roadmap use exact title, rank and milestone distances', () => {
  assert.deepEqual(System.nextAwakening(0), { kind: 'milestone', hours: 1, minutes: 60n, remaining: 60n });
  assert.deepEqual(System.nextAwakening(1499), { kind: 'rank', rank: 'D-Rank', minutes: 1500n, remaining: 1n });
  assert.deepEqual(System.nextAwakening(2877), { kind: 'title', title: 'First Awakening', level: 25, minutes: 2880n, remaining: 3n });
  assert.equal(System.nextAwakening(599999).rank, 'National / Monarch');
  assert.equal(System.nextAwakening(600000), null);
  assert.equal(System.nextAwakening(998877665544332211n), null);
  assert.deepEqual(System.titleAt(0), { kind: 'title', title: 'Unawakened', level: 1, minutes: 0n });
  assert.equal(System.titleAt(199).minutes, 9948n * 60n);
  assert.equal(System.roadmap(60).nextRank.minutes - 60n, 1440n);
  assert.equal(System.roadmap(9948 * 60).nextTitle, null);
  assert.equal(System.roadmap(10000 * 60).nextRank, null);
});

test('floating XP uses the difference of the two cumulative floors', () => {
  const first = System.log(withSkill(), System.newExtra(), 'one', 1, firstDay);
  const second = System.log(first.save, first.extra, 'one', 1, firstDay);
  assert.equal(first.xpDelta, 16n);
  assert.equal(second.xpDelta, 17n);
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
});
