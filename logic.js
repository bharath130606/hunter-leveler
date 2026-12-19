'use strict';

const Hunter = ((titles) => {
  const VERSION = 1;
  const XP_PER_LEVEL = 2000;
  const OVERALL_XP_PER_LEVEL = 10000;
  const MINUTES_PER_TITLE = 3000n;
  const lastTitleIndex = BigInt(titles.length - 1);
  const ranks = Object.freeze([
    [0n, 'E-Rank'],
    [1500n, 'D-Rank'],
    [6000n, 'C-Rank'],
    [30000n, 'B-Rank'],
    [120000n, 'A-Rank'],
    [300000n, 'S-Rank'],
    [600000n, 'National / Monarch'],
  ].map(Object.freeze));
  const starterSkills = Object.freeze([
    'DSA', 'Aptitude', 'Communication', 'Typing', 'Science', 'Reasoning', 'Fullstack', 'AI', 'Vibe Coding',
  ]);

  function titleIndex(totalMinutes) {
    const index = BigInt(totalMinutes) / MINUTES_PER_TITLE;
    return Number(index < lastTitleIndex ? index : lastTitleIndex);
  }

  function progress(totalMinutes, xpPerLevel = XP_PER_LEVEL) {
    const minutes = BigInt(totalMinutes);
    const xp = minutes * 500n / 60n;
    const levelCost = BigInt(xpPerLevel);
    const level = xp / levelCost + 1n;
    const [, rank] = ranks.findLast(([threshold]) => minutes >= threshold);
    return { xp, level, xpIntoLevel: Number(xp % levelCost), rank, title: titles[titleIndex(minutes)] };
  }

  function included(extra, id) {
    return !extra?.meta || !Object.hasOwn(extra.meta, id) || !extra.meta[id].excluded;
  }

  function overallMinutes(save, extra) {
    return save.skills.reduce((total, skill) => total + (included(extra, skill.id) ? BigInt(skill.totalMinutes) : 0n), 0n);
  }

  function emptySave() {
    return { version: VERSION, soundEnabled: false, skills: [] };
  }

  function parseMinutes(input) {
    if (typeof input !== 'string' && typeof input !== 'number') {
      throw new Error('Enter a whole number from 1 to 120.');
    }
    const text = String(input).trim();
    const minutes = Number(text);
    if (!/^\d+$/.test(text) || minutes < 1 || minutes > 120) {
      throw new Error('Enter a whole number from 1 to 120.');
    }
    return minutes;
  }

  function validId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);
  }

  function validName(name) {
    return typeof name === 'string' && name.length > 0 && name === name.trim() && !/[\u0000-\u001f\u007f]/.test(name);
  }

  function cleanName(input) {
    const name = input.trim();
    if (!validName(name)) throw new Error('Enter a skill name without control characters.');
    return name;
  }

  function addSkill(save, id, name) {
    if (!validId(id) || save.skills.some((skill) => skill.id === id)) {
      throw new Error('Could not create a unique skill ID.');
    }
    const skill = { id, name: cleanName(name), totalMinutes: 0, lastLogMinutes: null };
    return { ...save, skills: [...save.skills, skill] };
  }

  function findSkill(save, id) {
    const skill = save.skills.find((item) => item.id === id);
    if (!skill) throw new Error('Skill not found.');
    return skill;
  }

  function filterSkills(skills, query) {
    const match = query.trim().toLowerCase().normalize('NFC');
    return match
      ? skills.filter(({ name }) => name.toLowerCase().normalize('NFC').includes(match))
      : skills.slice();
  }

  function replaceSkill(save, changed) {
    return { ...save, skills: save.skills.map((skill) => skill.id === changed.id ? changed : skill) };
  }

  function renameSkill(save, id, name) {
    return replaceSkill(save, { ...findSkill(save, id), name: cleanName(name) });
  }

  function deleteSkill(save, id) {
    return { ...save, skills: save.skills.filter((skill) => skill.id !== id) };
  }

  function undoLog(save, id) {
    const skill = findSkill(save, id);
    if (skill.lastLogMinutes === null) return save;
    return replaceSkill(save, {
      ...skill,
      totalMinutes: skill.totalMinutes - skill.lastLogMinutes,
      lastLogMinutes: null,
    });
  }

  function upgrades(target, before, after) {
    return ['level', 'rank', 'title']
      .filter((kind) => before[kind] !== after[kind])
      .map((kind) => ({ kind, target, from: before[kind], to: after[kind] }));
  }

  function logMinutes(save, id, input, extra) {
    const minutes = parseMinutes(input);
    const skill = findSkill(save, id);
    const totalMinutes = skill.totalMinutes + minutes;
    if (!Number.isSafeInteger(totalMinutes)) throw new Error('This total cannot be stored exactly.');

    const next = replaceSkill(save, { ...skill, totalMinutes, lastLogMinutes: minutes });
    const previousOverall = overallMinutes(save, extra);
    return {
      save: next,
      upgrades: [
        ...upgrades('skill', progress(skill.totalMinutes), progress(totalMinutes)),
        ...(included(extra, id) ? upgrades('overall', progress(previousOverall, OVERALL_XP_PER_LEVEL),
          progress(previousOverall + BigInt(minutes), OVERALL_XP_PER_LEVEL)) : []),
      ],
    };
  }

  function hasFields(value, fields) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).length === fields.length
      && fields.every((key) => Object.hasOwn(value, key));
  }

  function validateSave(save) {
    if (!hasFields(save, ['version', 'soundEnabled', 'skills']) || save.version !== VERSION
      || typeof save.soundEnabled !== 'boolean' || !Array.isArray(save.skills)) {
      throw new Error('Invalid save format or unsupported version.');
    }

    const ids = new Set();
    for (const skill of save.skills) {
      if (!hasFields(skill, ['id', 'name', 'totalMinutes', 'lastLogMinutes'])
        || !validId(skill.id) || ids.has(skill.id) || !validName(skill.name)
        || !Number.isSafeInteger(skill.totalMinutes) || skill.totalMinutes < 0) {
        throw new Error('The save contains an invalid skill.');
      }
      const { lastLogMinutes, totalMinutes } = skill;
      if (lastLogMinutes !== null && (!Number.isInteger(lastLogMinutes)
        || lastLogMinutes < 1 || lastLogMinutes > 120 || lastLogMinutes > totalMinutes)) {
        throw new Error('The save contains invalid undo data.');
      }
      ids.add(skill.id);
    }
    return save;
  }

  function exportJson(save) {
    return JSON.stringify(save);
  }

  function importJson(json) {
    let save;
    try {
      save = JSON.parse(json);
    } catch {
      throw new Error('Invalid JSON save.');
    }
    return validateSave(save);
  }

  function encodeSave(save) {
    const bytes = new TextEncoder().encode(exportJson(save));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function decodeSave(code) {
    let json;
    try {
      const encoded = code.trim();
      const binary = atob(encoded);
      if (btoa(binary) !== encoded) throw new Error('Invalid Base64 encoding.');
      json = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (byte) => byte.charCodeAt(0)));
    } catch {
      throw new Error('Invalid save code.');
    }
    return importJson(json);
  }

  return {
    XP_PER_LEVEL, OVERALL_XP_PER_LEVEL, MINUTES_PER_TITLE, ranks, starterSkills, progress, titleIndex,
    included, overallMinutes, emptySave, parseMinutes, validId, addSkill, filterSkills, renameSkill, deleteSkill,
    undoLog, logMinutes, validateSave, exportJson, importJson, encodeSave, decodeSave,
  };
})(typeof module === 'undefined' ? HUNTER_TITLES : require('./titles.js'));

if (typeof module !== 'undefined') module.exports = Hunter;
