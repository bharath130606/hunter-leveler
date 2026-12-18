'use strict';

const HunterSystem = ((Hunter, titles) => {
  const milestoneHours = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 7500, 10000];
  const milestones = milestoneHours.map((hours) => ({ kind: 'milestone', hours, minutes: BigInt(hours) * 60n }));
  const rankIds = Object.freeze(['e', 'd', 'c', 'b', 'a', 's', 'monarch']);
  const rewardPriority = ['rank', 'title', 'daily', 'level', 'milestone'];
  const backupFormat = 'hunter-system-full';
  const dayLength = 86_400_000;
  const defaultPreferences = Object.freeze({ hunterName: 'Hunter', theme: 'blue', volume: 40, dailyTarget: 120 });

  function newExtra(preferences = defaultPreferences) {
    return { preferences: { ...preferences }, days: {}, undo: {}, order: [], pins: [] };
  }

  function fields(value, keys) {
    return value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  }

  function integer(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }

  function validatePreferences(preferences) {
    if (!fields(preferences, Object.keys(defaultPreferences))) throw new Error('Invalid preferences.');
    const { hunterName, theme, volume, dailyTarget } = preferences;
    if (typeof hunterName !== 'string' || hunterName.length > 120 || !hunterName
      || hunterName !== hunterName.trim() || /[\u0000-\u001f\u007f]/.test(hunterName)) {
      throw new Error('Enter a Hunter name of 1–120 characters without control characters.');
    }
    if (!['blue', 'shadow'].includes(theme)) throw new Error('Invalid theme.');
    if (!integer(volume, 0, 100)) throw new Error('Volume must be 0–100.');
    if (!integer(dailyTarget, 1, 1440)) throw new Error('Enter a whole daily target from 1 to 1,440 minutes.');
    return preferences;
  }

  function withPreferences(extra, updates) {
    return { ...extra, preferences: validatePreferences({ ...extra.preferences, ...updates }) };
  }

  function dateKey(date = new Date()) {
    return [
      String(date.getFullYear()).padStart(4, '0'),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  }

  function dayNumber(key) {
    return Date.parse(key + 'T00:00:00Z') / dayLength;
  }

  function validDate(key) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    const day = dayNumber(key);
    return Number.isFinite(day) && new Date(day * dayLength).toISOString().slice(0, 10) === key;
  }

  function dictionary(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function validateExtra(extra, save) {
    if (!fields(extra, ['preferences', 'days', 'undo', 'order', 'pins'])
      || !dictionary(extra.days) || !dictionary(extra.undo)) throw new Error('Invalid activity format.');
    validatePreferences(extra.preferences);
    const skills = new Map(save.skills.map((skill) => [skill.id, skill]));
    for (const ids of [extra.order, extra.pins]) {
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some((id) => !skills.has(id))) {
        throw new Error('Invalid skill order or pins.');
      }
    }
    for (const [date, record] of Object.entries(extra.days)) {
      if (!validDate(date) || !fields(record, ['minutes', 'celebrated'])
        || typeof record.minutes !== 'string' || !/^(0|[1-9]\d*)$/.test(record.minutes)
        || typeof record.celebrated !== 'boolean' || (record.minutes === '0' && !record.celebrated)) {
        throw new Error('Invalid daily activity.');
      }
    }
    const reversible = new Map();
    for (const [id, entry] of Object.entries(extra.undo)) {
      if (!fields(entry, ['date', 'minutes']) || !validDate(entry.date) || !skills.has(id) || !integer(entry.minutes, 1, 120)
        || skills.get(id).lastLogMinutes !== entry.minutes || !Object.hasOwn(extra.days, entry.date)) {
        throw new Error('Activity does not match the undoable logs.');
      }
      const count = (reversible.get(entry.date) ?? 0n) + BigInt(entry.minutes);
      if (count > BigInt(extra.days[entry.date].minutes)) throw new Error('Activity does not cover the undoable logs.');
      reversible.set(entry.date, count);
    }
    return extra;
  }

  function exportBackup(save, extra) {
    return JSON.stringify({ format: backupFormat, version: 1, progress: save, activity: extra });
  }

  function readBackup(text) {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error('Invalid JSON save.');
    }
    if (value?.format !== backupFormat) return { save: Hunter.validateSave(value), extra: null };
    if (!fields(value, ['format', 'version', 'progress', 'activity']) || value.version !== 1) {
      throw new Error('Unsupported full backup format.');
    }
    const save = Hunter.validateSave(value.progress);
    return { save, extra: validateExtra(value.activity, save) };
  }

  function dayMinutes(extra, key) {
    return BigInt(extra.days[key]?.minutes ?? '0');
  }

  function records(extra, today) {
    const dates = Object.keys(extra.days).filter((key) => dayMinutes(extra, key) > 0n).sort();
    const todayNumber = dayNumber(today);
    let previous = -Infinity;
    let run = 0;
    let longest = 0;
    let current = 0;
    let best = null;
    for (const date of dates) {
      const day = dayNumber(date);
      const minutes = dayMinutes(extra, date);
      run = previous + 1 === day ? run + 1 : 1;
      previous = day;
      longest = Math.max(longest, run);
      if (day === todayNumber || day === todayNumber - 1) current = run;
      if (!best || minutes > best.minutes) best = { date, minutes };
    }
    return { current, longest, active: dates.length, best };
  }

  function titleAt(index) {
    const level = index === 0 ? 1 : index * 25;
    return { kind: 'title', title: titles[index], level, minutes: BigInt(level - 1) * 120n };
  }

  function roadmap(total) {
    const minutes = BigInt(total);
    const level = Hunter.progress(minutes).level;
    const titleIndex = Math.min(titles.length - 1, Number(level / 25n));
    const rankIndex = Hunter.ranks.findLastIndex(([threshold]) => threshold <= minutes);
    const upcomingRank = Hunter.ranks[rankIndex + 1];
    const nextTitle = titleIndex + 1 < titles.length ? titleAt(titleIndex + 1) : null;
    return {
      titleIndex, rankIndex, nextTitle,
      nextRank: upcomingRank ? { kind: 'rank', rank: upcomingRank[1], minutes: upcomingRank[0] } : null,
    };
  }

  function nextAwakening(total) {
    const minutes = BigInt(total);
    const { nextRank, nextTitle } = roadmap(minutes);
    const nextMilestone = milestones.find((milestone) => milestone.minutes > minutes);
    let nearest;
    for (const item of [nextRank, nextTitle, nextMilestone]) {
      if (item && (!nearest || item.minutes < nearest.minutes)) nearest = item;
    }
    return nearest ? { ...nearest, remaining: nearest.minutes - minutes } : null;
  }

  function milestoneEvents(target, previous, current) {
    const before = BigInt(previous);
    const after = BigInt(current);
    return milestones.filter(({ minutes }) => before < minutes && minutes <= after)
      .map(({ hours }) => ({ kind: 'milestone', target, from: before, to: after, hours }));
  }

  function rewardFor(events) {
    if (!events.length) return null;
    const kind = rewardPriority.find((candidate) => events.some((event) => event.kind === candidate));
    const monarch = events.some((event) => event.kind === 'rank' && event.to === Hunter.ranks.at(-1)[1]);
    return { kind, effect: monarch ? 'monarch' : kind, events, preview: false };
  }

  function log(save, extra, id, input, date) {
    if (!validDate(date)) throw new Error('This device has an invalid local date.');
    const result = Hunter.logMinutes(save, id, input);
    const skill = result.save.skills.find((item) => item.id === id);
    const minutes = skill.lastLogMinutes;
    const previousSkill = skill.totalMinutes - minutes;
    const previousOverall = Hunter.overallMinutes(save);
    const previousDay = dayMinutes(extra, date);
    const currentDay = previousDay + BigInt(minutes);
    const target = BigInt(extra.preferences.dailyTarget);
    const wasCelebrated = extra.days[date]?.celebrated ?? false;
    const completed = !wasCelebrated && previousDay < target && currentDay >= target;
    const events = [
      ...result.upgrades,
      ...milestoneEvents('skill', previousSkill, skill.totalMinutes),
      ...milestoneEvents('overall', previousOverall, previousOverall + BigInt(minutes)),
    ];
    if (completed) events.push({ kind: 'daily', target: 'daily', from: previousDay, to: currentDay, goal: target });
    return {
      save: result.save,
      extra: {
        ...extra,
        days: { ...extra.days, [date]: { minutes: String(currentDay), celebrated: wasCelebrated || completed } },
        undo: { ...extra.undo, [id]: { date, minutes } },
      },
      minutes,
      xpDelta: Hunter.progress(skill.totalMinutes).xp - Hunter.progress(previousSkill).xp,
      reward: rewardFor(events),
    };
  }

  function undo(save, extra, id) {
    const next = Hunter.undoLog(save, id);
    const log = Object.hasOwn(extra.undo, id) ? extra.undo[id] : null;
    if (!log || next === save) return { save: next, extra };
    const { date, minutes } = log;
    const remaining = dayMinutes(extra, date) - BigInt(minutes);
    const days = { ...extra.days };
    const undoable = { ...extra.undo };
    delete undoable[id];
    if (remaining === 0n && !days[date].celebrated) delete days[date];
    else days[date] = { ...days[date], minutes: String(remaining) };
    return { save: next, extra: { ...extra, days, undo: undoable } };
  }

  function remove(save, extra, id) {
    const undoable = { ...extra.undo };
    delete undoable[id];
    return {
      save: Hunter.deleteSkill(save, id),
      extra: { ...extra, undo: undoable, order: extra.order.filter((item) => item !== id), pins: extra.pins.filter((item) => item !== id) },
    };
  }

  function orderedSkills(save, extra) {
    const byId = new Map(save.skills.map((skill) => [skill.id, skill]));
    const ids = new Set([...extra.order, ...byId.keys()]);
    const pins = new Set(extra.pins);
    const pinned = [];
    const others = [];
    for (const id of ids) {
      const skill = byId.get(id);
      if (skill) (pins.has(id) ? pinned : others).push(skill);
    }
    return [...pinned, ...others];
  }

  function togglePin(extra, id) {
    const pins = extra.pins.includes(id) ? extra.pins.filter((item) => item !== id) : [...extra.pins, id];
    return { ...extra, pins };
  }

  function moveSkill(save, extra, id, direction) {
    const order = orderedSkills(save, extra).map((skill) => skill.id);
    const index = order.indexOf(id);
    const neighbor = order[index + direction];
    if (index === -1 || ![-1, 1].includes(direction) || !neighbor
      || extra.pins.includes(neighbor) !== extra.pins.includes(id)) return extra;
    [order[index], order[index + direction]] = [neighbor, id];
    return { ...extra, order };
  }

  function preview(effect) {
    const sampleRank = effect === 'monarch' ? ['S-Rank', 'National / Monarch'] : ['C-Rank', 'B-Rank'];
    const examples = {
      level: { kind: 'level', from: 24n, to: 25n },
      rank: { kind: 'rank', from: sampleRank[0], to: sampleRank[1] },
      title: { kind: 'title', from: titles[0], to: titles[1] },
      daily: { kind: 'daily', from: 105n, to: 120n, goal: 120n },
    };
    const key = effect === 'monarch' ? 'rank' : effect;
    const event = Object.hasOwn(examples, key) ? examples[key] : null;
    return event ? { ...rewardFor([{ target: 'overall', ...event }]), preview: true } : null;
  }

  return {
    rankIds, titleCount: titles.length, newExtra, withPreferences, validateExtra, validatePreferences,
    exportBackup, readBackup, dateKey, dayMinutes, records, titleAt, roadmap, nextAwakening,
    log, undo, remove, orderedSkills, togglePin, moveSkill, preview,
  };
})(
  typeof module === 'undefined' ? Hunter : require('./logic.js'),
  typeof module === 'undefined' ? HUNTER_TITLES : require('./titles.js'),
);

if (typeof module !== 'undefined') module.exports = HunterSystem;
