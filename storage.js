'use strict';

const HunterStorage = ((Hunter, System) => {
  const coreKey = 'hunter-system-v0.1';
  const extraKey = 'hunter-system-v1.0';
  const backupKey = 'hunter-system-last-backup';
  const changed = 'The local save changed in another tab. Reload before saving.';

  function preferencesFrom(slot, version) {
    try {
      return System.validatePreferences(slot?.extra?.preferences, version);
    } catch {
      return undefined;
    }
  }

  // Keep historical IDs once per local slot. Immutable month blocks let an ordinary
  // log re-encode one month while the two-slot protocol still uses atomic strings.
  const packedHistory = new WeakMap();

  function pack(extra, previous) {
    const cached = packedHistory.get(extra.practice);
    let history;
    if (cached?.days === extra.days) history = cached.history;
    else {
      const change = System.changedDay(extra);
      const prior = previous && packedHistory.get(previous.practice);
      const incremental = change?.extra === previous && prior && prior.days === previous.days;
      const ids = incremental ? [...prior.history.ids] : [];
      const indices = new Map(ids.map((id, index) => [id, index]));
      const months = incremental ? { ...prior.history.months } : {};
      const groups = new Map();
      const dates = incremental ? [change.date] : new Set([...Object.keys(extra.days), ...Object.keys(extra.practice)]);
      for (const date of dates) {
        const month = date.slice(0, 7);
        let rows = groups.get(month);
        if (!rows) {
          rows = incremental && months[month] ? JSON.parse(months[month]) : {};
          groups.set(month, rows);
        }
        const day = extra.days[date];
        const record = extra.practice[date];
        if (!day && !record) { delete rows[date.slice(8)]; continue; }
        const row = [day?.minutes ?? null, day?.celebrated ? 1 : 0, day?.excluded ?? null, record ? record.target : -1];
        for (const [id, minutes] of Object.entries(record?.skills ?? {})) {
          if (!indices.has(id)) { indices.set(id, ids.length); ids.push(id); }
          row.push(indices.get(id), minutes);
        }
        rows[date.slice(8)] = row;
      }
      for (const [month, rows] of groups) months[month] = JSON.stringify(rows);
      history = { ids, months };
      packedHistory.set(extra.practice, { days: extra.days, history });
    }
    const { days, practice, ...settings } = extra;
    return { ...settings, history };
  }

  function unpack(value) {
    const { history, ...extra } = value;
    const { ids, months } = history;
    if (!Array.isArray(ids) || !ids.every(Hunter.validId) || new Set(ids).size !== ids.length
      || !months || typeof months !== 'object' || Array.isArray(months)) throw new Error('Invalid stored history.');
    extra.days = {};
    extra.practice = {};
    for (const [month, block] of Object.entries(months)) {
      const rows = JSON.parse(block);
      if (!rows || typeof rows !== 'object' || Array.isArray(rows)) throw new Error('Invalid stored month.');
      for (const [day, row] of Object.entries(rows)) {
        const date = month + '-' + day;
        if (!Array.isArray(row) || row.length < 4 || row.length % 2 || ![0, 1].includes(row[1])) throw new Error('Invalid stored day.');
        const [minutes, celebrated, excluded, target] = row;
        if (minutes !== null) extra.days[date] = { minutes, celebrated: Boolean(celebrated), ...(excluded !== null && { excluded }) };
        if (target !== -1) {
          const skills = Object.create(null);
          for (let i = 4; i < row.length; i += 2) {
            const index = row[i];
            if (!Number.isInteger(index) || !Object.hasOwn(ids, index) || Object.hasOwn(skills, ids[index])) throw new Error('Invalid stored skill.');
            skills[ids[index]] = row[i + 1];
          }
          extra.practice[date] = { skills: { ...skills }, target };
        } else if (row.length !== 4 || minutes === null) throw new Error('Invalid stored practice.');
      }
    }
    packedHistory.set(extra.practice, { days: extra.days, history });
    return extra;
  }

  function read(storage) {
    let rawCore;
    let rawExtra;
    let save = Hunter.emptySave();
    let extra = System.newExtra();
    let checkpointId;
    let coreInvalid = false;
    let extraInvalid = false;
    let warning = '';
    try {
      rawCore = storage.getItem(coreKey);
      if (rawCore !== null) save = Hunter.importJson(rawCore);
    } catch {
      coreInvalid = true;
      warning = rawCore === undefined ? 'Local storage is unavailable.' : 'The local progress is unreadable. Reload or restore a backup.';
    }
    try {
      rawExtra = storage.getItem(extraKey);
      if (rawExtra !== null) {
        const envelope = JSON.parse(rawExtra);
        const version = envelope?.version;
        if (![1, 2, System.activityVersion].includes(version) || !envelope.current) throw new Error('Invalid storage version.');
        // The core value is the commit marker. An interrupted write can leave either slot active.
        const slot = envelope.pending?.basis === rawCore ? envelope.pending : envelope.current;
        extra = System.newExtra(preferencesFrom(slot, version));
        if (!coreInvalid && slot.basis === rawCore) {
          extra = System.validateExtra(version === 3 ? unpack(slot.extra) : slot.extra, save, version);
          checkpointId = slot.checkpointId;
        } else if (!coreInvalid) {
          extraInvalid = true;
          warning = 'Progress changed outside this version. Activity and skill ordering could not be matched to this save.';
        }
      }
    } catch {
      extraInvalid = true;
      if (!warning) warning = rawExtra === undefined ? 'Extended storage is unavailable.' : 'Extended settings or activity could not be read.';
    }
    return { save, extra, rawCore, rawExtra, coreInvalid, extraInvalid, warning, checkpointId };
  }

  function assertCurrent(storage, rawCore, rawExtra) {
    let core;
    let extra;
    try {
      core = storage.getItem(coreKey);
      extra = storage.getItem(extraKey);
    } catch {
      throw new Error('Local storage is unavailable.');
    }
    if (core !== rawCore || extra !== rawExtra) throw new Error(changed);
  }

  function write(storage, previous, next, { replace = false, checkpointId = previous.checkpointId } = {}) {
    if ((previous.coreInvalid || previous.extraInvalid) && !replace) {
      throw new Error('Reload or restore a backup before changing this save.');
    }
    const { save, extra } = next;
    Hunter.validateSave(save);
    System.validateExtra(extra, save, System.activityVersion, previous.extra);
    assertCurrent(storage, previous.rawCore, previous.rawExtra);
    const rawCore = save === previous.save && !replace ? previous.rawCore : Hunter.exportJson(save);
    const current = { basis: rawCore, extra: pack(extra, previous.extra), checkpointId };
    const version = System.activityVersion;
    let rawExtra = JSON.stringify({ version, current });
    if (rawCore === previous.rawCore) {
      try {
        if (rawExtra !== previous.rawExtra) storage.setItem(extraKey, rawExtra);
      } catch {
        throw new Error('Saving settings and activity failed. Your previous save is still active.');
      }
      assertCurrent(storage, rawCore, rawExtra);
    } else {
      const staged = JSON.stringify({
        version, current: { basis: previous.rawCore, extra: pack(previous.extra), checkpointId: previous.checkpointId }, pending: current,
      });
      try {
        storage.setItem(extraKey, staged);
      } catch {
        throw new Error('Saving activity failed. Your previous progress is still active. Export a full backup and free browser storage.');
      }
      assertCurrent(storage, previous.rawCore, staged);
      try {
        storage.setItem(coreKey, rawCore);
      } catch {
        // If rollback also fails, the old core still selects the previous activity on reload.
        try {
          assertCurrent(storage, previous.rawCore, staged);
          if (previous.rawExtra === null) storage.removeItem(extraKey);
          else storage.setItem(extraKey, previous.rawExtra);
        } catch {
          // Leave the two-slot recovery record in place.
        }
        throw new Error('Saving progress failed. Reload to check the active save.');
      }
      assertCurrent(storage, rawCore, staged);
      try {
        storage.setItem(extraKey, rawExtra);
      } catch {
        // The new progress and activity were committed together by the core write.
        rawExtra = staged;
      }
      assertCurrent(storage, rawCore, rawExtra);
    }
    return { save, extra, rawCore, rawExtra, checkpointId, coreInvalid: false, extraInvalid: false, warning: '' };
  }

  function lastBackup(storage) {
    try {
      const value = Number(storage.getItem(backupKey));
      return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15 ? value : null;
    } catch {
      return null;
    }
  }

  async function backupAction(storage, action, now = Date.now) {
    await action();
    try {
      const timestamp = now();
      if (timestamp > (lastBackup(storage) ?? 0)) storage.setItem(backupKey, String(timestamp));
    } catch {
      // A local metadata failure does not undo a copy or download request.
    }
  }

  function exclusive(locks, action) {
    return locks?.request ? locks.request(extraKey, action) : Promise.resolve().then(action);
  }

  return { coreKey, extraKey, changed, read, write, assertCurrent, exclusive, lastBackup, backupAction };
})(
  typeof module === 'undefined' ? Hunter : require('./logic.js'),
  typeof module === 'undefined' ? HunterSystem : require('./system.js'),
);

if (typeof module !== 'undefined') module.exports = HunterStorage;
