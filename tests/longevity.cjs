'use strict';

const assert = require('node:assert/strict');
const Hunter = require('../logic.js');
const System = require('../system.js');
const Store = require('../storage.js');
const Gist = require('../gist-sync.js');

function fixture(years, perDay) {
  const save = Hunter.emptySave();
  const extra = System.newExtra();
  extra.meta = {};
  extra.journey = {};
  for (let n = 0; n < 100; n++) {
    const id = (n + 1).toString(16).padStart(32, '0');
    save.skills.push({ id, name: 'Practice 技能 🐉 ' + n, totalMinutes: 0, lastLogMinutes: 90 });
    extra.meta[id] = { goal: 3, breakthroughs: n % 13, archived: n < 5, excluded: n % 12 === 0 };
  }
  let overall = 0n;
  const date = new Date('2000-01-01T00:00:00Z');
  const end = Date.UTC(2000 + years, 0, 1);
  for (let n = 0; date < end; n++, date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    const skills = {};
    let excluded = 0;
    for (let j = 0; j < perDay; j++) {
      const skill = save.skills[(n * 7 + j) % 100];
      skill.totalMinutes += 90;
      skills[skill.id] = '90';
      const entry = { date: key, minutes: 90 };
      if (extra.meta[skill.id].excluded) {
        entry.excluded = true;
        excluded += 90;
      } else {
        const after = overall + 90n;
        const rank = Hunter.ranks.findIndex(([minutes]) => overall < minutes && minutes <= after);
        if (rank !== -1) extra.journey['r' + rank] = key;
        if (Hunter.titleIndex(after) > Hunter.titleIndex(overall)) extra.journey['t' + Hunter.titleIndex(after)] = key;
        if (System.sealCount(after) > System.sealCount(overall)) extra.journey['s' + System.sealCount(after)] = key;
        overall = after;
      }
      if (skill.totalMinutes === 180) extra.journey['g:' + skill.id] = key;
      extra.undo[skill.id] = entry;
    }
    extra.days[key] = { minutes: String(perDay * 90), celebrated: perDay * 90 - excluded >= 120, ...(excluded && { excluded: String(excluded) }) };
    extra.practice[key] = { target: 120, skills };
  }
  return { save, extra };
}

function measure(years, perDay) {
  const data = fixture(years, perDay);
  const content = Gist.gistBody(data).files[Gist.filename].content;
  const start = performance.now();
  assert.deepEqual(System.readBackup(content), data);
  assert.equal(Object.keys(data.extra.journey).length, 315);
  const validation = Math.round(performance.now() - start);
  const values = new Map();
  let peak = 0;
  const disk = {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      values.set(key, value);
      peak = Math.max(peak, [...values].reduce((sum, [k, v]) => sum + 2 * (k.length + v.length), 0));
    },
  };
  const before = Store.write(disk, Store.read(disk), data);
  const skill = data.save.skills[11];
  const log = System.log(before.save, before.extra, skill.id, 15, '2021-01-01');
  const time = performance.now();
  const after = Store.write(disk, before, log);
  const writeMs = Math.round(performance.now() - time);
  assert.deepEqual(Store.read(disk).extra, after.extra);
  const checkpoint = { id: '00000000-0000-4000-8000-000000000001', reason: 'Backup import', time: 1609459200000, content };
  return { years, perDay, fullUTF8: Buffer.byteLength(content), extendedUTF16: 2 * before.rawExtra.length,
    stagedUTF16: peak, checkpointUTF8: Buffer.byteLength(JSON.stringify(checkpoint)), validationMs: validation, writeMs };
}
module.exports = { fixture, measure };
if (require.main === module) for (const years of [10, 20]) for (const n of [3, 5, 8]) console.log(JSON.stringify(measure(years, n)));
