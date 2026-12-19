'use strict';

const HunterSystem = ((Hunter, titles) => {
  const milestoneHours = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 7500, 10000];
  const milestones = milestoneHours.map((hours) => ({ kind: 'milestone', hours, minutes: BigInt(hours) * 60n }));
  const rankIds = Object.freeze(['e', 'd', 'c', 'b', 'a', 's', 'monarch']);
  const rewardPriority = ['rank', 'title', 'daily', 'level', 'milestone', 'seal', 'goal'];
  const backupFormat = 'hunter-system-full';
  const activityVersion = 3;
  const dayLength = 86_400_000;
  const defaultPresets = Object.freeze([15, 30, 60]);
  const legacyPreferences = { hunterName: 'Hunter', theme: 'blue', volume: 40, dailyTarget: 120 };
  const newPreferences = { presets: defaultPresets, compact: false, collapsed: false, haptics: false };
  const defaultPreferences = Object.freeze({ ...legacyPreferences, ...newPreferences });
  const changes = new WeakMap();
  const latestDates = new WeakMap();

  function newExtra(preferences = defaultPreferences) {
    return { preferences: { ...preferences }, days: {}, undo: {}, order: [], pins: [], practice: {} };
  }

  function fields(value, keys) {
    return value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  }

  function integer(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }

  function parsePresets(values) {
    if (!Array.isArray(values) || values.length !== defaultPresets.length) throw new Error('Enter three quick-log presets.');
    const presets = Array.from(values, Hunter.parseMinutes);
    if (new Set(presets).size !== presets.length) throw new Error('Use three different quick-log presets.');
    return presets;
  }

  function validatePreferences(preferences, version = activityVersion) {
    if (!fields(preferences, Object.keys(version === 1 ? legacyPreferences : defaultPreferences))) throw new Error('Invalid preferences.');
    const { hunterName, theme, volume, dailyTarget } = preferences;
    if (typeof hunterName !== 'string' || hunterName.length > 120 || !hunterName
      || hunterName !== hunterName.trim() || /[\u0000-\u001f\u007f]/.test(hunterName)) {
      throw new Error('Enter a Hunter name of 1–120 characters without control characters.');
    }
    if (!['blue', 'shadow'].includes(theme)) throw new Error('Invalid theme.');
    if (!integer(volume, 0, 100)) throw new Error('Volume must be 0–100.');
    if (!integer(dailyTarget, 1, 1440)) throw new Error('Enter a whole daily target from 1 to 1,440 minutes.');
    if (version === 1) return { ...preferences, ...newPreferences };
    const { presets, compact, collapsed, haptics } = preferences;
    if (!Array.isArray(presets) || presets.length !== defaultPresets.length
      || new Set(presets).size !== presets.length || Array.from(presets).some((minutes) => !integer(minutes, 1, 120))
      || [compact, collapsed, haptics].some((value) => typeof value !== 'boolean')) throw new Error('Invalid preferences.');
    return preferences;
  }

  function withPreferences(extra, updates, date) {
    const preferences = validatePreferences({ ...extra.preferences, ...updates });
    if (date && Object.hasOwn(updates, 'dailyTarget')) {
      if (!validDate(date)) throw new Error('This device has an invalid local date.');
      const record = extra.practice[date];
      if (record?.target !== preferences.dailyTarget) {
        const practice = { ...extra.practice, [date]: { skills: record?.skills ?? {}, target: preferences.dailyTarget } };
        if (latestDates.has(extra.practice)) latestDates.set(practice, latestDates.get(extra.practice));
        return changeDay(extra, date, { preferences, practice });
      }
    }
    return { ...extra, preferences };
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

  function dateFromDay(day) {
    return new Date(day * dayLength).toISOString().slice(0, 10);
  }

  function datesEnding(today, length) {
    const end = dayNumber(today);
    return Array.from({ length }, (_, index) => dateFromDay(end - length + index + 1));
  }

  function weekday(key) {
    return new Date(dayNumber(key) * dayLength).getUTCDay();
  }

  function validDate(key) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    const day = dayNumber(key);
    return Number.isFinite(day) && dateFromDay(day) === key;
  }

  function dictionary(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function changeDay(extra, date, updates) {
    const next = { ...extra, ...updates };
    changes.set(next, { extra, date });
    return next;
  }

  const maxGoal = Math.floor(Number.MAX_SAFE_INTEGER / 60);
  const sealCount = (total) => Number(BigInt(total) >= 600000n ? 10n : BigInt(total) / 60000n);

  function metadata(extra, id) {
    return extra.meta && Object.hasOwn(extra.meta, id) ? extra.meta[id] : {};
  }

  function updateSkill(extra, id, updates) {
    const entry = { ...metadata(extra, id), ...updates };
    for (const key of Object.keys(entry)) if (entry[key] === null) delete entry[key];
    validateMeta(entry);
    return { ...extra, meta: { ...extra.meta, [id]: entry } };
  }

  function validateMeta(entry) {
    if (!dictionary(entry) || Object.entries(entry).some(([key, value]) => {
      if (key === 'archived' || key === 'excluded') return typeof value !== 'boolean';
      if (key === 'goal') return !integer(value, 1, maxGoal);
      return key !== 'breakthroughs' || !integer(value, 0, Number.MAX_SAFE_INTEGER);
    })) throw new Error('Invalid skill settings or count.');
  }

  function threshold(key) {
    const index = Number(key.slice(1));
    if (!Number.isInteger(index) || index < 1 || String(index) !== key.slice(1)) return null;
    if (key[0] === 'r') return Hunter.ranks[index]?.[0] ?? null;
    if (key[0] === 't' && index < titles.length) return BigInt(index) * Hunter.MINUTES_PER_TITLE;
    if (key[0] === 's' && index <= 10) return BigInt(index) * 60000n;
    return null;
  }

  function questMinutes(extra, date) {
    return dayMinutes(extra, date) - BigInt(extra.days[date]?.excluded ?? 0);
  }

  function validateExtra(extra, save, version = activityVersion, previous) {
    if (![1, 2, activityVersion].includes(version)) throw new Error('Unsupported activity version.');
    const keys = ['preferences', 'days', 'undo', 'order', 'pins'];
    if (version >= 2) keys.push('practice');
    if (version >= 3) for (const key of ['meta', 'journey']) {
      if (Object.hasOwn(extra ?? {}, key)) keys.push(key);
    }
    if (!fields(extra, keys) || !dictionary(extra.days) || !dictionary(extra.undo)
      || (version >= 2 && !dictionary(extra.practice))) throw new Error('Invalid activity format.');
    const preferences = validatePreferences(extra.preferences, version);
    const skills = new Map(save.skills.map((skill) => [skill.id, skill]));
    if (Object.hasOwn(extra, 'meta')) {
      if (!dictionary(extra.meta)) throw new Error('Invalid skill settings.');
      for (const [id, entry] of Object.entries(extra.meta)) {
        if (!skills.has(id)) throw new Error('Unknown skill settings.');
        validateMeta(entry);
      }
    }
    if (Object.hasOwn(extra, 'journey') && extra.journey !== previous?.journey) {
      if (!dictionary(extra.journey)) throw new Error('Invalid journey.');
      for (const [key, date] of Object.entries(extra.journey)) {
        if (!validDate(date) || !(threshold(key) || (key.startsWith('g:') && Hunter.validId(key.slice(2))
          && skillDayMinutes(extra, date, key.slice(2)) > 0n))) {
          throw new Error('Invalid journey achievement.');
        }
      }
    }
    for (const ids of [extra.order, extra.pins]) {
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some((id) => !skills.has(id))) {
        throw new Error('Invalid skill order or pins.');
      }
    }
    // A committed timeline is already validated. Normal logs and undo change just one date.
    const change = changes.get(extra);
    const practiceByDay = extra.practice ?? {};
    const sameTimeline = previous && previous.days === extra.days && previous.practice === extra.practice;
    const oneChange = previous && change?.extra === previous;
    const totals = !sameTimeline && !oneChange ? new Map() : null;
    const dailyKeys = oneChange ? [change.date]
      : sameTimeline ? [] : new Set([...Object.keys(extra.days), ...Object.keys(practiceByDay)]);
    for (const date of dailyKeys) {
      const record = extra.days[date];
      if (!validDate(date) || (Object.hasOwn(extra.days, date)
        && (!fields(record, version >= 3 && Object.hasOwn(record ?? {}, 'excluded') ? ['minutes', 'celebrated', 'excluded'] : ['minutes', 'celebrated']) || typeof record.minutes !== 'string'
          || !/^(0|[1-9]\d*)$/.test(record.minutes) || typeof record.celebrated !== 'boolean'
          || (record.minutes === '0' && !record.celebrated)))) throw new Error('Invalid daily activity.');
      if (record && Object.hasOwn(record, 'excluded') && (typeof record.excluded !== 'string'
        || !/^[1-9]\d*$/.test(record.excluded) || questMinutes(extra, date) < 0n)) throw new Error('Invalid excluded practice.');
      if (!Object.hasOwn(practiceByDay, date)) continue;
      const practice = practiceByDay[date];
      if (!fields(practice, ['skills', 'target']) || !dictionary(practice.skills)
        || (practice.target !== null && !integer(practice.target, 1, 1440))) throw new Error('Invalid daily practice.');
      let attributed = 0n;
      for (const [id, minutes] of Object.entries(practice.skills)) {
        if (!Hunter.validId(id) || typeof minutes !== 'string' || !/^[1-9]\d*$/.test(minutes)) throw new Error('Invalid skill practice.');
        const duration = BigInt(minutes);
        attributed += duration;
        if (totals && skills.has(id)) {
          const lifetime = (totals.get(id) ?? 0n) + duration;
          if (lifetime > BigInt(skills.get(id).totalMinutes)) throw new Error('Skill practice exceeds lifetime minutes.');
          totals.set(id, lifetime);
        }
      }
      if (attributed > dayMinutes(extra, date)) throw new Error('Daily activity does not cover recorded skill practice.');
    }
    const reversible = new Map();
    const migrated = {};
    const claimed = new Set();
    for (const [id, entry] of Object.entries(extra.undo)) {
      const optional = version === 3 ? ['excluded', 'awards', 'goal'].filter((key) => Object.hasOwn(entry ?? {}, key)) : [];
      if (optional.includes('excluded') && entry.excluded !== true) throw new Error('Invalid log eligibility.');
      if (optional.includes('awards')) {
        if (!Array.isArray(entry.awards) || !entry.awards.length || entry.awards.some((key) => {
          if (typeof key !== 'string' || claimed.has(key) || extra.journey?.[key] !== entry.date
            || !(threshold(key) || key === 'g:' + id)) return true;
          claimed.add(key);
          return false;
        })) throw new Error('Invalid reversible achievement.');
      }
      if (Boolean(entry?.awards?.includes('g:' + id)) !== optional.includes('goal')
        || (optional.includes('goal') && !integer(entry.goal, 1, maxGoal))) throw new Error('Invalid reversible goal.');
      if (!fields(entry, ['date', 'minutes', ...optional]) || !validDate(entry.date) || !skills.has(id) || !integer(entry.minutes, 1, 120)
        || skills.get(id).lastLogMinutes !== entry.minutes || !Object.hasOwn(extra.days, entry.date)) {
        throw new Error('Activity does not match the undoable logs.');
      }
      const bucket = entry.date + (entry.excluded ? 'x' : '');
      const count = (reversible.get(bucket) ?? 0n) + BigInt(entry.minutes);
      if (count > (entry.excluded ? BigInt(extra.days[entry.date].excluded ?? 0) : questMinutes(extra, entry.date))) throw new Error('Activity does not cover the undoable logs.');
      reversible.set(bucket, count);
      if (version === 1) {
        const practice = migrated[entry.date] ??= { skills: {}, target: null };
        Object.defineProperty(practice.skills, id, { value: String(entry.minutes), enumerable: true });
      } else if (skillDayMinutes(extra, entry.date, id) < BigInt(entry.minutes)) {
        throw new Error('Skill practice does not cover the undoable log.');
      }
    }
    return version === 1 ? { ...extra, preferences, practice: migrated } : extra;
  }

  function exportBackup(save, extra) {
    return JSON.stringify({ format: backupFormat, version: activityVersion, progress: save, activity: extra });
  }

  function readBackup(text, { fullVersion } = {}) {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error('Invalid JSON save.');
    }
    if (fullVersion !== undefined && (value?.format !== backupFormat || !(Array.isArray(fullVersion) ? fullVersion : [fullVersion]).includes(value.version))) {
      throw new Error('Unsupported full backup format.');
    }
    if (value?.format !== backupFormat) return { save: Hunter.validateSave(value), extra: null };
    if (!fields(value, ['format', 'version', 'progress', 'activity']) || ![1, 2, activityVersion].includes(value.version)) {
      throw new Error('Unsupported full backup format.');
    }
    const save = Hunter.validateSave(value.progress);
    return { save, extra: validateExtra(value.activity, save, value.version) };
  }

  function dayMinutes(extra, key) {
    return BigInt(extra.days[key]?.minutes ?? '0');
  }

  function skillDayMinutes(extra, date, id) {
    const skills = extra.practice[date]?.skills;
    return skills && Object.hasOwn(skills, id) ? BigInt(skills[id]) : 0n;
  }

  function setSkillDay(extra, date, id, minutes, target) {
    const record = extra.practice[date];
    const skills = { ...record?.skills, [id]: String(minutes) };
    if (!minutes) delete skills[id];
    const practice = { ...extra.practice, [date]: { skills, target } };
    if (target === null && !Object.keys(skills).length) delete practice[date];
    const known = latestDates.get(extra.practice);
    if (known) {
      const latest = known.get(id);
      if (minutes && (!latest || date > latest)) {
        latestDates.set(practice, new Map(known).set(id, date));
      } else if (!minutes && latest === date) {
        let older;
        for (const key of Object.keys(practice)) {
          if ((!older || key > older) && Object.hasOwn(practice[key].skills, id)) older = key;
        }
        const revised = new Map(known);
        if (older) revised.set(id, older);
        else revised.delete(id);
        latestDates.set(practice, revised);
      } else latestDates.set(practice, known);
    }
    return practice;
  }

  function lastPracticed(extra, skill, today) {
    let dates = latestDates.get(extra.practice);
    if (!dates) {
      dates = new Map();
      for (const [date, { skills }] of Object.entries(extra.practice)) {
        for (const id of Object.keys(skills)) {
          if (!dates.has(id) || date > dates.get(id)) dates.set(id, date);
        }
      }
      latestDates.set(extra.practice, dates);
    }
    const date = dates.get(skill.id);
    if (!date) return { label: skill.totalMinutes ? 'Unknown' : 'Never practiced' };
    const age = dayNumber(today) - dayNumber(date);
    const label = age === 0 ? 'Today' : age === 1 ? 'Yesterday' : age > 1 ? age + ' days ago' : '';
    return { label, date };
  }

  function percentTenths(minutes, total) {
    return total ? (minutes * 1000n + total / 2n) / total : 0n;
  }

  function dailyCompletion(minutes, target) {
    return {
      percent: percentTenths(minutes, target),
      excess: minutes > target ? minutes - target : 0n,
      reached: minutes >= target,
    };
  }

  function activity(extra, date, id = '') {
    const total = dayMinutes(extra, date);
    const practice = extra.practice[date];
    const contributions = Object.entries(practice?.skills ?? {}).map(([skillId, minutes]) => [skillId, BigInt(minutes)]);
    const unattributed = total - contributions.reduce((sum, [, minutes]) => sum + minutes, 0n);
    const target = practice?.target ?? null;
    return { total, contributions, unattributed, target, minutes: id ? skillDayMinutes(extra, date, id) : total };
  }

  function intensity(minutes, target = null) {
    const scale = BigInt(target ?? legacyPreferences.dailyTarget);
    if (!minutes) return 0;
    if (minutes >= scale) return 4;
    if (minutes * 3n >= scale * 2n) return 3;
    return minutes * 3n >= scale ? 2 : 1;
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
    return { kind: 'title', title: titles[index], minutes: BigInt(index) * Hunter.MINUTES_PER_TITLE };
  }

  function roadmap(total) {
    const minutes = BigInt(total);
    const titleIndex = Hunter.titleIndex(minutes);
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
    return { kind, effect: monarch ? 'monarch' : ['goal', 'seal'].includes(kind) ? 'milestone' : kind, events, preview: false };
  }

  function log(save, extra, id, input, date) {
    if (!validDate(date)) throw new Error('This device has an invalid local date.');
    const result = Hunter.logMinutes(save, id, input, extra);
    const skill = result.save.skills.find((item) => item.id === id);
    const minutes = skill.lastLogMinutes;
    const previousSkill = skill.totalMinutes - minutes;
    const previousOverall = Hunter.overallMinutes(save, extra);
    const eligible = Hunter.included(extra, id);
    const previousDay = questMinutes(extra, date);
    const delta = eligible ? BigInt(minutes) : 0n;
    const currentDay = previousDay + delta;
    const afterOverall = previousOverall + delta;
    const target = BigInt(extra.preferences.dailyTarget);
    const wasCelebrated = extra.days[date]?.celebrated ?? false;
    const completed = !wasCelebrated && previousDay < target && currentDay >= target;
    const events = [
      ...result.upgrades,
      ...milestoneEvents('skill', previousSkill, skill.totalMinutes),
      ...milestoneEvents('overall', previousOverall, afterOverall),
    ];
    const entry = { date, minutes };
    const record = { minutes: String(dayMinutes(extra, date) + BigInt(minutes)), celebrated: wasCelebrated || completed };
    const excluded = BigInt(extra.days[date]?.excluded ?? 0) + (eligible ? 0n : BigInt(minutes));
    if (excluded) record.excluded = String(excluded);
    if (!eligible) entry.excluded = true;
    let journey = extra.journey;
    function earn(key) {
      if (journey?.[key]) return false;
      journey = { ...journey, [key]: date };
      (entry.awards ??= []).push(key);
      return true;
    }
    for (const [target, before, after] of [['skill', previousSkill, skill.totalMinutes], ['overall', previousOverall, afterOverall]]) {
      const from = sealCount(before);
      const to = sealCount(after);
      if (to > from) {
        events.push({ kind: 'seal', target, from, to });
        if (target === 'overall') earn('s' + to);
      }
    }
    if (eligible) {
      for (const event of result.upgrades) {
        if (event.target !== 'overall') continue;
        if (event.kind === 'rank') earn('r' + Hunter.ranks.findIndex(([, name]) => name === event.to));
        if (event.kind === 'title') earn('t' + Hunter.titleIndex(afterOverall));
      }
    }
    const goal = metadata(extra, id).goal;
    if (goal && previousSkill < goal * 60 && skill.totalMinutes >= goal * 60 && earn('g:' + id)) {
      entry.goal = goal;
      events.push({ kind: 'goal', target: 'skill', from: previousSkill, to: skill.totalMinutes });
    }
    if (completed) events.push({ kind: 'daily', target: 'daily', from: previousDay, to: currentDay, goal: target });
    return {
      save: result.save,
      extra: changeDay(extra, date, {
        days: { ...extra.days, [date]: record },
        undo: { ...extra.undo, [id]: entry },
        ...(journey && { journey }),
        practice: setSkillDay(extra, date, id, skillDayMinutes(extra, date, id) + BigInt(minutes), Number(target)),
      }),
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
    if (days[date] && log.excluded) {
      const excluded = BigInt(days[date].excluded) - BigInt(minutes);
      if (excluded) days[date].excluded = String(excluded);
      else delete days[date].excluded;
    }
    let journey = extra.journey;
    for (const key of log.awards ?? []) {
      const valid = key === 'g:' + id ? next.skills.find((skill) => skill.id === id).totalMinutes >= log.goal * 60
        : Hunter.overallMinutes(next, extra) >= threshold(key);
      if (!valid) {
        journey = { ...journey };
        delete journey[key];
      }
    }
    const practice = setSkillDay(extra, date, id, skillDayMinutes(extra, date, id) - BigInt(minutes), extra.practice[date].target);
    return { save: next, extra: changeDay(extra, date, { days, undo: undoable, practice, ...(journey && { journey }) }) };
  }

  function remove(save, extra, id) {
    const undoable = { ...extra.undo };
    delete undoable[id];
    const clean = { ...extra };
    if (extra.meta) { clean.meta = { ...extra.meta }; delete clean.meta[id]; }
    return {
      save: Hunter.deleteSkill(save, id),
      extra: { ...clean, undo: undoable, order: extra.order.filter((item) => item !== id), pins: extra.pins.filter((item) => item !== id) },
    };
  }

  function orderedSkills(save, extra, includeArchived = false) {
    const byId = new Map(save.skills.map((skill) => [skill.id, skill]));
    const ids = new Set([...extra.order, ...byId.keys()]);
    const pins = new Set(extra.pins);
    const pinned = [];
    const others = [];
    for (const id of ids) {
      const skill = byId.get(id);
      if (skill && (includeArchived || !metadata(extra, id).archived)) (pins.has(id) ? pinned : others).push(skill);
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
    const all = orderedSkills(save, extra, true).map((skill) => skill.id);
    let active = 0;
    return { ...extra, order: all.map((key) => metadata(extra, key).archived ? key : order[active++]) };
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

  function createHaptics(device, now = () => performance.now()) {
    const supported = typeof device.vibrate === 'function';
    const patterns = [12, [20, 35, 25], [30, 45, 40]];
    let lastAt = -Infinity;
    let lastPriority = 0;
    return {
      supported,
      play(enabled, reward) {
        if (!supported || !enabled || reward?.preview) return;
        const priority = reward?.effect === 'rank' || reward?.effect === 'monarch' ? 2
          : reward?.events.some(({ kind }) => kind === 'level') ? 1 : 0;
        const time = now();
        if (time - lastAt < 180 && priority <= lastPriority) return;
        lastAt = time;
        lastPriority = priority;
        try { device.vibrate(patterns[priority]); } catch { /* Vibration is optional. */ }
      },
    };
  }

  return {
    changedDay: (extra) => changes.get(extra), metadata, updateSkill, maxGoal, sealCount, questMinutes, activityVersion, rankIds, titleCount: titles.length, defaultPresets, newExtra, withPreferences,
    parsePresets, validateExtra, validatePreferences, exportBackup, readBackup,
    dateKey, datesEnding, weekday, dayMinutes, skillDayMinutes, lastPracticed, percentTenths,
    dailyCompletion, activity, intensity, records, titleAt, roadmap, nextAwakening,
    log, undo, remove, orderedSkills, togglePin, moveSkill, preview, createHaptics,
  };
})(
  typeof module === 'undefined' ? Hunter : require('./logic.js'),
  typeof module === 'undefined' ? HUNTER_TITLES : require('./titles.js'),
);

if (typeof module !== 'undefined') module.exports = HunterSystem;
