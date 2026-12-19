'use strict';

const HunterRecovery = (() => {
  const database = 'hunter-system-v1-recovery';
  const unavailable = 'Recovery storage unavailable. Export a full backup from Backup, free browser storage, then retry.';

  async function transact(mode, action) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('checkpoint');
      request.onerror = request.onblocked = () => reject(new Error(unavailable));
      request.onsuccess = () => resolve(request.result);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction('checkpoint', mode);
        const store = transaction.objectStore('checkpoint');
        const request = store.getAll();
        let result, failure;
        request.onsuccess = () => {
          try { result = action(store, request.result); }
          catch (error) { failure = error; transaction.abort(); }
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(failure ?? new Error(unavailable));
      });
    } finally { db.close(); }
  }

  async function previous(id) {
    if (!id) return null;
    return transact('readonly', (_store, records) => records.find((record) => record.id === id) ?? null);
  }

  // The matched localStorage slot selects the one visible checkpoint. A temporary
  // prepared record must be durable before touching progress. After interruption
  // either core marker still selects its original (complete) checkpoint.
  async function protect(local, reason, write, assertCurrent) {
    if (local.coreInvalid || local.extraInvalid) throw new Error('Cannot checkpoint unreadable progress. Preserve the original storage before restoring.');
    const content = HunterSystem.exportBackup(local.save, local.extra);
    HunterSystem.readBackup(content, { fullVersion: 3 });
    const record = { id: crypto.randomUUID(), reason, time: Date.now(), content };
    try {
      await transact('readwrite', (store, records) => {
        assertCurrent();
        const active = records.find((item) => item.id === local.checkpointId);
        if (local.checkpointId && !active) throw new Error('Previous checkpoint is missing. Export a full backup before recovery.');
        store.clear();
        if (active) store.put(active, 'previous');
        store.put(record, 'prepared');
      });
    } catch (error) { throw new Error(error.message === HunterStorage.changed ? error.message : unavailable); }
    let committed, failure;
    try {
      await transact('readwrite', (store, records) => {
        if (!records.some((item) => item.id === record.id)) throw new Error(HunterStorage.changed);
        assertCurrent();
        try {
          committed = write(record.id);
          store.delete('previous');
        } catch (error) {
          failure = error;
          // A clean rollback still selects the former checkpoint. On uncertain
          // or interrupted writes retain both candidates until the marker is read.
          assertCurrent();
          store.delete('prepared');
        }
      });
    } catch (error) {
      // If cleanup failed after the core commit, the prepared record was
      // already durable. The new core still identifies it after a restart.
      if (!committed) throw failure ?? error;
    }
    if (failure) throw failure;
    return committed;
  }

  async function storageStatus(manager, request = false) {
    try {
      if (!manager?.persisted) return 'Unsupported or unavailable';
      if (await manager.persisted() || (request && await manager.persist?.())) return 'Persistent storage enabled';
      return 'Standard browser storage';
    } catch { return 'Unsupported or unavailable'; }
  }

  return { previous, protect, storageStatus };
})();
if (typeof module !== 'undefined') module.exports = HunterRecovery;
