'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const Hunter = require('../logic.js');
const titles = require('../titles.js');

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
