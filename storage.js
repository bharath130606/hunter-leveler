'use strict';

const HunterStorage = ((Hunter, System) => {
  const coreKey = 'hunter-system-v0.1';
  const extraKey = 'hunter-system-v1.0';
  const changed = 'The local save changed in another tab. Reload before saving.';

  function preferencesFrom(slot) {
    try {
      return System.validatePreferences(slot?.extra?.preferences);
    } catch {
      return undefined;
    }
  }

  function read(storage) {
    let rawCore;
    let rawExtra;
    let save = Hunter.emptySave();
    let extra = System.newExtra();
    let coreInvalid = false;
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
        if (envelope?.version !== 1 || !envelope.current) throw new Error('Invalid storage version.');
        // The core value is the commit marker. An interrupted write can leave either slot active.
        const slot = envelope.pending?.basis === rawCore ? envelope.pending : envelope.current;
        extra = System.newExtra(preferencesFrom(slot));
        if (!coreInvalid && slot.basis === rawCore) {
          extra = System.validateExtra(slot.extra, save);
        } else if (!coreInvalid) {
          warning = 'Progress changed outside this version. Activity and skill ordering could not be matched to this save.';
        }
      }
    } catch {
      if (!warning) warning = rawExtra === undefined ? 'Extended storage is unavailable.' : 'Extended settings or activity could not be read.';
    }
    return { save, extra, rawCore, rawExtra, coreInvalid, warning };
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

  function write(storage, previous, next, { replace = false } = {}) {
    if (previous.coreInvalid && !replace) throw new Error('Reload or restore a backup before changing this save.');
    const { save, extra } = next;
    Hunter.validateSave(save);
    System.validateExtra(extra, save);
    assertCurrent(storage, previous.rawCore, previous.rawExtra);
    const rawCore = save === previous.save && !replace ? previous.rawCore : Hunter.exportJson(save);
    const current = { basis: rawCore, extra };
    let rawExtra = JSON.stringify({ version: 1, current });
    if (rawCore === previous.rawCore) {
      try {
        if (rawExtra !== previous.rawExtra) storage.setItem(extraKey, rawExtra);
      } catch {
        throw new Error('Saving settings and activity failed. Your previous save is still active.');
      }
      assertCurrent(storage, rawCore, rawExtra);
    } else {
      const staged = JSON.stringify({
        version: 1, current: { basis: previous.rawCore, extra: previous.extra }, pending: current,
      });
      try {
        storage.setItem(extraKey, staged);
      } catch {
        throw new Error('Saving activity failed. Your previous progress is still active.');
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
    return { save, extra, rawCore, rawExtra, coreInvalid: false, warning: '' };
  }

  function exclusive(locks, action) {
    return locks?.request ? locks.request(extraKey, action) : Promise.resolve().then(action);
  }

  return { coreKey, extraKey, changed, read, write, assertCurrent, exclusive };
})(
  typeof module === 'undefined' ? Hunter : require('./logic.js'),
  typeof module === 'undefined' ? HunterSystem : require('./system.js'),
);

if (typeof module !== 'undefined') module.exports = HunterStorage;
