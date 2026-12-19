'use strict';

(() => {
  const System = HunterSystem;
  const Store = HunterStorage;
  const { el, button, icon, number, hours, remaining, compactDuration, percent, dayLabel, dateText, field, meter, renderProgress } = HunterViews;
  const byId = (id) => document.getElementById(id);
  const storage = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
  const ultraKey = 'hunter-system-ultra-compact';
  const listMinutesKey = 'hunter-system-ultra-compact-minutes';
  const root = document.documentElement;
  const dialog = byId('dialog');
  const dialogBody = byId('dialog-body');
  const dialogStatus = byId('dialog-status');
  const status = byId('status');
  const grid = byId('skill-grid');
  const search = byId('skill-search');
  const query = byId('skill-query');
  const ultraToggle = byId('toggle-ultra-compact');
  const clearSearch = byId('skill-clear');
  const matchCount = byId('skill-match-count');
  const noMatches = byId('skill-no-matches');
  const noMatchesText = byId('skill-no-matches-text');
  let orderedSkills = [];
  try { grid.toggleAttribute('data-ultra', storage.getItem(ultraKey) === 'true'); } catch { /* The default list still works. */ }
  const overall = byId('overall');
  const crestImage = byId('custom-emblem');
  const cards = new Map();
  const cardData = new WeakMap();
  const xpNoticeTimers = new WeakMap();
  const ambient = HunterMana.attach(byId('mana'));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const media = HunterMedia.create();
  const audio = HunterAudio.create((kind) => media.get(kind)?.blob, media.ready);
  const haptics = System.createHaptics(navigator);
  const week = Array.from({ length: 7 }, () => el('li', 'activity-cell'));
  byId('quest-week').append(...week);

  let state = Store.read(storage);
  let today = System.dateKey();
  let dateCheck;
  let returnFocus;
  let rewardBack;
  let emblemBlob;
  let emblemUrl;
  let lastOverall;
  let lastPresets;
  let refreshRecords;
  let refreshCloud;
  let clearCloudToken;
  const cloud = HunterGist.create({
    storage,
    locks: navigator.locks,
    getLocal() {
      let local = state;
      try {
        Store.assertCurrent(storage, local.rawCore, local.rawExtra);
      } catch {
        local = Store.read(storage);
      }
      if (local.coreInvalid || local.extraInvalid || local.warning) {
        throw new Error('Review the local save warning or restore a backup before syncing.');
      }
      return local;
    },
    async applyRemote(local, incoming) {
      const write = (checkpointId) => Store.write(storage, local, incoming, { replace: true, checkpointId });
      state = HunterGist.hasData(local) && System.exportBackup(local.save, local.extra) !== System.exportBackup(incoming.save, incoming.extra)
        ? await HunterRecovery.protect(local, 'Cloud replacement', write, () => Store.assertCurrent(storage, local.rawCore, local.rawExtra))
        : write(local.checkpointId);
      warn('');
      render();
      refreshRecords?.();
      return state;
    },
    onChange: updateCloud,
  });
  let listMinutes = System.defaultPresets[0];
  try {
    listMinutes = Hunter.parseMinutes(storage.getItem(listMinutesKey) ?? listMinutes);
  } catch {
    // A missing or unreadable device setting uses the default duration.
  }

  function updateCloud() {
    const current = cloud.status();
    const label = current.conflict ? 'Conflict' : current.busy ? 'Syncing' : current.message && navigator.onLine ? 'Error'
      : !current.gistId ? 'Disconnected' : !navigator.onLine ? 'Offline' : current.pending ? 'Pending'
      : !current.auto ? 'Manual sync' : current.lastSyncedAt && current.verified ? 'Synced' : 'Awaiting sync';
    const indicator = byId('sync-indicator');
    indicator.dataset.state = label;
    byId('backup').setAttribute('aria-label', 'Backup · ' + label);
    byId('backup').title = 'Cloud sync · ' + label;
    refreshCloud?.();
  }

  function feedback(node, message = '', error = false, announceOnly = false) {
    node.textContent = message;
    node.toggleAttribute('data-error', error);
    node.classList.toggle('sr-only', announceOnly);
  }

  function warn(message, reload = false) {
    byId('save-warning').hidden = !message;
    byId('warning-text').textContent = message;
    byId('reload').hidden = !reload;
  }

  function fail(error) {
    if (error.message === Store.changed) warn(Store.changed, true);
    feedback(dialog.open ? dialogStatus : status, error.message, true);
    if (dialog.open && error.message.includes('Export a full backup') && !dialogBody.querySelector('[data-recovery-export]')) {
      const download = button('Export full backup', () => run(() => Store.backupAction(storage,
        () => downloadJson('hunter-system-v1.1-backup.json', System.exportBackup(state.save, state.extra)))));
      download.dataset.recoveryExport = '';
      dialogBody.append(download);
    }
  }

  function run(action) {
    try {
      return Promise.resolve(action()).catch(fail);
    } catch (error) {
      fail(error);
    }
  }

  function refreshDay() {
    const now = new Date();
    const key = System.dateKey(now);
    if (key !== today) {
      today = key;
      renderDaily();
      for (const skill of orderedSkills) renderSkillActivity(cards.get(skill.id), skill);
      refreshRecords?.();
    }
    clearTimeout(dateCheck);
    if (!document.hidden) {
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      // The short upper bound also detects a local timezone change in a foreground tab.
      dateCheck = setTimeout(refreshDay, Math.max(200, Math.min(60_000, midnight - now + 80)));
    }
  }

  function renderDaily() {
    const minutes = System.questMinutes(state.extra, today);
    const target = BigInt(state.extra.preferences.dailyTarget);
    const completion = System.dailyCompletion(minutes, target);
    const date = byId('today-date');
    date.dateTime = today;
    date.textContent = dateText(today);
    byId('today-time').textContent = '+' + hours(minutes);
    byId('target-time').textContent = hours(target) + ' target';
    const detail = completion.reached ? percent(completion.percent) + (completion.excess
      ? ' · +' + compactDuration(completion.excess) + ' beyond target' : ' · Target reached')
      : remaining(target - minutes) + ' to go';
    byId('target-left').textContent = detail;
    meter(overall.querySelector('.quest-meter'), completion.reached ? target : minutes, target,
      compactDuration(minutes) + ' of ' + compactDuration(target) + ' · ' + percent(completion.percent));
    System.datesEnding(today, week.length).forEach((key, index) => {
      const cell = week[index];
      const recorded = System.questMinutes(state.extra, key);
      const label = dayLabel(key, recorded);
      cell.title = label;
      cell.setAttribute('aria-label', label);
      cell.dataset.intensity = System.intensity(recorded, state.extra.practice[key]?.target);
      if (key === today) cell.setAttribute('aria-current', 'date');
      else cell.removeAttribute('aria-current');
    });
  }

  function renderSkillActivity(card, skill) {
    const last = System.lastPracticed(state.extra, skill, today);
    field(card, 'today', 'Today +' + compactDuration(System.skillDayMinutes(state.extra, today, skill.id)));
    field(card, 'last-practiced', last.label || dateText(last.date, true));
  }

  function renderStatus(collapsed, name) {
    const toggle = byId('toggle-status');
    const label = (collapsed ? 'Expand' : 'Collapse') + ' Hunter status';
    overall.toggleAttribute('data-collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    byId('status-profile').inert = collapsed;
    byId('status-awakening').inert = collapsed;
    byId('hunter-name').textContent = name;
    byId('summary-name').textContent = name;
    byId('summary-level').textContent = overall.querySelector('[data-field="level"]').textContent;
    byId('summary-name').parentElement.hidden = !collapsed;
  }

  function setLogDuration(control, minutes) {
    control.dataset.minutes = minutes;
    control.textContent = '+' + (minutes % 60 === 0 ? compactDuration(minutes) : minutes + 'm');
    control.setAttribute('aria-label', 'Log ' + minutes + (minutes === 1 ? ' minute' : ' minutes'));
  }

  function renderListButton(card) {
    const control = card.querySelector('[data-action="custom"]');
    if (grid.hasAttribute('data-ultra')) {
      setLogDuration(control, listMinutes);
    } else {
      delete control.dataset.minutes;
      control.textContent = 'Custom';
      control.removeAttribute('aria-label');
    }
  }

  function renderUltraToggle() {
    const enabled = grid.hasAttribute('data-ultra');
    ultraToggle.setAttribute('aria-pressed', String(enabled));
    ultraToggle.querySelector('span').textContent = enabled ? 'On' : 'Off';
  }

  function toggleUltraCompact() {
    const enabled = !grid.hasAttribute('data-ultra');
    storage.setItem(ultraKey, String(enabled));
    grid.toggleAttribute('data-ultra', enabled);
    renderUltraToggle();
    cards.forEach(renderListButton);
  }

  function renderSkillSearch() {
    const text = query.value.trim();
    const matches = Hunter.filterSkills(orderedSkills, text);
    const matchingIds = new Set(matches.map(({ id }) => id));
    search.hidden = !orderedSkills.length;
    clearSearch.hidden = !query.value;
    for (const [id, card] of cards) {
      const slot = card.parentElement;
      const hidden = !matchingIds.has(id);
      if (slot.hidden !== hidden) slot.hidden = hidden;
    }
    const filtering = !search.hidden && Boolean(text);
    const count = filtering ? 'Showing ' + matches.length + ' of ' + orderedSkills.length + ' skills' : '';
    if (matchCount.textContent !== count) matchCount.textContent = count;
    noMatches.hidden = !filtering || Boolean(matches.length);
    if (!noMatches.hidden) noMatchesText.textContent = 'No skills match “' + text + '”';
  }

  function resetSearch() {
    query.value = '';
    renderSkillSearch();
    query.focus({ preventScroll: true });
  }

  query.addEventListener('input', renderSkillSearch);
  query.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && query.value && !event.isComposing) {
      event.preventDefault();
      resetSearch();
    }
  });
  clearSearch.addEventListener('click', resetSearch);
  byId('skill-reset-search').addEventListener('click', resetSearch);
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.key !== '/' || event.altKey || event.ctrlKey
      || event.metaKey || search.hidden || dialog.open
      || event.target.closest?.('input, textarea, select') || event.target.isContentEditable) return;
    event.preventDefault();
    query.focus();
  });

  function render() {
    const { save, extra, coreInvalid } = state;
    const { theme, hunterName, volume, compact, collapsed, presets } = extra.preferences;
    if (root.dataset.theme !== theme) {
      root.dataset.theme = theme;
      document.querySelector('[name="theme-color"]').content = theme === 'blue' ? '#030b18' : '#090411';
      ambient.refresh();
    }
    grid.toggleAttribute('data-compact', compact);
    const minutes = Hunter.overallMinutes(save, extra);
    if (minutes !== lastOverall) {
      renderProgress(overall, minutes, Hunter.OVERALL_XP_PER_LEVEL);
      lastOverall = minutes;
    }
    renderStatus(collapsed, hunterName);
    renderDaily();
    audio.configure(save.soundEnabled, volume);
    byId('sound').querySelector('span').textContent = save.soundEnabled ? 'Sound On' : 'Sound Off';
    byId('sound').querySelector('use').setAttribute('href', save.soundEnabled ? '#sound-icon' : '#mute-icon');
    byId('sound').setAttribute('aria-pressed', String(save.soundEnabled));
    byId('add').disabled = coreInvalid;
    byId('edit-hunter').disabled = coreInvalid;

    orderedSkills = System.orderedSkills(save, extra);
    byId('empty').hidden = coreInvalid || orderedSkills.length > 0;
    byId('empty').querySelector('h3').textContent = save.skills.length ? 'All skills are archived' : 'No skills yet';
    byId('empty').querySelector('p').textContent = save.skills.length ? 'Restore a skill in Hunter Archives or add a new one.' : 'Add a custom skill or load the nine starter skills.';
    byId('starter').hidden = Boolean(save.skills.length);
    const ids = new Set(orderedSkills.map(({ id }) => id));
    for (const [id, card] of cards) {
      if (!ids.has(id)) {
        card.parentElement.remove();
        cards.delete(id);
      }
    }

    const pinned = new Set(extra.pins);
    orderedSkills.forEach((skill, index) => {
      const { id, name, totalMinutes, lastLogMinutes } = skill;
      let card = cards.get(id);
      const newCard = !card;
      if (!card) {
        const slot = byId('skill-template').content.firstElementChild.cloneNode(true);
        card = slot.firstElementChild;
        card.dataset.id = id;
        cards.set(id, card);
        renderListButton(card);
      }
      const slot = card.parentElement;
      if (grid.children[index] !== slot) grid.insertBefore(slot, grid.children[index] ?? null);
      if (newCard || lastPresets !== presets) {
        card.querySelectorAll('[data-preset]').forEach((control, index) => {
          setLogDuration(control, presets[index]);
        });
      }
      if (cardData.get(card) !== skill) {
        field(card, 'name', name);
        card.querySelector('[data-field="name"]').title = name;
        card.setAttribute('aria-label', name);
        card.querySelector('[data-action="manage"]').setAttribute('aria-label', 'Manage ' + name);
        renderProgress(card, totalMinutes);
        card.querySelector('[data-action="undo"]').disabled = lastLogMinutes === null;
        cardData.set(card, skill);
      }
      renderSkillActivity(card, skill);
      card.querySelector('.pin-indicator').toggleAttribute('hidden', !pinned.has(id));
      card.querySelector('.pin-indicator').parentElement.title = pinned.has(id) ? 'Pinned skill' : '';
    });
    lastPresets = presets;
    renderSkillSearch();
  }

  function commit(change, { replace = false, reason, recovering = false, notice = '', announceOnly = false } = {}) {
    const reviewed = state;
    return Store.exclusive(navigator.locks, async () => {
      if ((reason || replace) && state !== reviewed) throw new Error('Progress changed. Review the replacement again.');
      refreshDay();
      const result = change(state.save, state.extra);
      const previous = state;
      const write = (checkpointId) => {
        if (recovering) cloud.requireResolution();
        return Store.write(storage, previous, result, { replace, checkpointId });
      };
      state = reason ? await HunterRecovery.protect(previous, reason, write,
        () => Store.assertCurrent(storage, previous.rawCore, previous.rawExtra)) : write(previous.checkpointId);
      if (state.rawCore !== previous.rawCore || state.rawExtra !== previous.rawExtra) cloud.localChanged();
      warn('');
      render();
      feedback(status, notice, false, announceOnly);
      return result;
    });
  }

  function preferences(updates) {
    return commit((save, extra) => ({ save, extra: System.withPreferences(extra, updates, today) }));
  }

  function hudClick() {
    if (state.save.soundEnabled) {
      audio.arm();
      void audio.play('click');
    }
  }

  async function toggleSound() {
    if (!state.save.soundEnabled) {
      audio.configure(true, state.extra.preferences.volume);
      audio.arm();
    }
    try {
      await commit((save, extra) => ({ save: { ...save, soundEnabled: !save.soundEnabled }, extra }));
    } finally {
      audio.configure(state.save.soundEnabled, state.extra.preferences.volume);
    }
    if (state.save.soundEnabled) void audio.play('click');
  }

  function openDialog(title, content, { trigger, focus, wide = false, reward, back } = {}) {
    byId('dialog-title').textContent = title;
    const kicker = byId('dialog-kicker');
    kicker.hidden = !reward;
    kicker.textContent = reward?.preview ? '[ FX PREVIEW ]' : '[ ! NOTIFICATION ]';
    dialog.classList.toggle('wide', wide);
    dialog.classList.toggle('reward', Boolean(reward));
    if (reward) dialog.dataset.effect = reward.effect;
    else delete dialog.dataset.effect;
    rewardBack = back;
    refreshRecords = undefined;
    clearCloudToken?.();
    clearCloudToken = refreshCloud = undefined;
    dialogBody.replaceChildren(content);
    feedback(dialogStatus);
    if (!dialog.open) {
      returnFocus = trigger ?? document.activeElement;
      dialog.showModal();
    }
    dialog.scrollTop = 0;
    (focus ?? byId('close-dialog')).focus({ preventScroll: true });
  }

  function dismiss() {
    if (rewardBack) {
      const back = rewardBack;
      rewardBack = undefined;
      back();
    } else {
      dialog.close();
    }
  }

  byId('close-dialog').addEventListener('click', dismiss);
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    rewardBack = undefined;
    refreshRecords = undefined;
    clearCloudToken?.();
    clearCloudToken = refreshCloud = undefined;
    if (returnFocus?.isConnected && !returnFocus.closest('[hidden]') && !returnFocus.disabled) {
      returnFocus.focus({ preventScroll: true });
    } else {
      (query.value && !search.hidden ? query : byId('add')).focus({ preventScroll: true });
    }
  });
  dialog.addEventListener('cancel', (event) => {
    if (!rewardBack || !event.cancelable) return;
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener('click', (event) => {
    if (dialog.open && dialog.classList.contains('reward') && dialog.contains(event.target)) dismiss();
  });
  dialog.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === 'Escape') && dialog.classList.contains('reward')) {
      event.preventDefault();
      dismiss();
    }
  });

  function showForm({ title, label, input, submitLabel, submit, trigger, extra }) {
    const form = byId('form-template').content.firstElementChild.cloneNode(true);
    form.querySelector('label').append(label, input);
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.textContent = submitLabel;
    form.querySelector('[data-cancel]').addEventListener('click', dismiss);
    if (extra) form.querySelector('.actions').prepend(extra);
    input.autofocus = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      submitButton.disabled = true;
      run(async () => {
        try { await submit(input.value); } finally { submitButton.disabled = false; }
      });
    });
    openDialog(title, form, { trigger, focus: input });
  }

  function confirmDialog(title, message, label, action, trigger, destructive = false) {
    const content = document.createDocumentFragment();
    const actions = el('div', 'actions');
    const cancel = button('Cancel', dismiss);
    const reviewed = state;
    const confirm = button(label, () => run(async () => {
      if (reviewed !== state) throw new Error('Progress changed. Close this dialog and review the action again.');
      confirm.disabled = true;
      try { await action(); } finally { confirm.disabled = false; }
    }), destructive ? 'danger' : 'primary');
    actions.append(cancel, confirm);
    content.append(el('p', '', message), actions);
    openDialog(title, content, { trigger, focus: cancel });
  }

  function newSkillId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function nameDialog(trigger, skill) {
    const input = el('input');
    input.value = skill?.name ?? '';
    input.required = true;
    const option = el('label', 'choice-row');
    const special = el('input');
    special.type = 'checkbox';
    option.append(special, 'Special skill (exclude from Overall Hunter)');
    showForm({
      extra: skill ? undefined : option,
      title: skill ? 'Rename skill' : 'Add skill', label: 'Skill name', input,
      submitLabel: skill ? 'Rename' : 'Add skill',
      submit: async (name) => {
        const id = skill?.id ?? newSkillId();
        await commit((save, extra) => ({
          save: skill ? Hunter.renameSkill(save, id, name) : Hunter.addSkill(save, id, name),
          extra: !skill && special.checked ? System.updateSkill(extra, id, { excluded: true }) : extra,
        }));
        dismiss();
      },
      trigger,
    });
    input.select();
  }

  function hunterNameDialog(trigger) {
    const input = el('input');
    input.value = state.extra.preferences.hunterName;
    input.maxLength = 120;
    input.required = true;
    showForm({
      title: 'Rename Hunter', label: 'Hunter name', input, submitLabel: 'Save name', trigger,
      submit: async (name) => {
        await preferences({ hunterName: name.trim() });
        dismiss();
      },
    });
    input.select();
  }

  function showReward(reward, skillName, trigger, back) {
    const content = HunterViews.rewardContent(reward, skillName);
    const actions = el('div', 'actions');
    const close = button(reward.preview ? 'Back to FX Preview' : 'Dismiss', dismiss, 'primary');
    actions.append(close);
    content.append(actions);
    openDialog('[ ! ' + HunterViews.rewardNames[reward.kind] + ' ]', content, { trigger, focus: close, reward, back });
    void audio.play(reward.effect, { interrupt: reward.preview }).then((result) => {
      if (reward.preview && result === 'silent' && content.isConnected) {
        const message = !audio.supported ? 'Web Audio is unavailable in this browser.'
          : !state.save.soundEnabled || !state.extra.preferences.volume ? 'Sound is muted.' : 'Audio playback is unavailable.';
        feedback(dialogStatus, message);
      }
    });
  }

  function logEffect(card, delta, trigger) {
    if (!card) return;
    const pop = card.querySelector('.xp-float');
    clearTimeout(xpNoticeTimers.get(pop));
    for (const animation of pop.getAnimations?.() ?? []) animation.cancel();
    pop.textContent = '+' + number.format(delta) + ' XP';
    pop.hidden = false;
    if (!pop.animate || reduceMotion.matches) {
      xpNoticeTimers.set(pop, setTimeout(() => {
        pop.hidden = true;
        xpNoticeTimers.delete(pop);
      }, 1200));
      return;
    }
    const animation = pop.animate([
      { opacity: .2, transform: 'translateY(1px)' },
      { opacity: 1, transform: 'translateY(0)', offset: .18 },
      { opacity: 1, transform: 'translateY(-2px)', offset: .65 },
      { opacity: 0, transform: 'translateY(-4px)' },
    ], { duration: 810, easing: 'ease-out' });
    animation.onfinish = () => {
      if (pop.getAnimations().every((active) => active === animation)) pop.hidden = true;
    };
    const meters = [card.querySelector('.xp .meter')];
    if (Hunter.included(state.extra, card.dataset.id)) meters.push(overall.querySelector('.xp .meter'));
    for (const node of meters) {
      for (const animation of node.getAnimations()) animation.cancel();
      node.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.8)', offset: .2 }, { filter: 'brightness(1)' }], 575);
    }
    trigger.animate([{ transform: 'translateY(1px)' }, { transform: 'translateY(0)' }], 180);
  }

  async function log(skill, input, trigger) {
    const fromCustom = !trigger.dataset.minutes;
    if (state.save.soundEnabled) audio.arm();
    const result = await commit((save, extra) => System.log(save, extra, skill.id, input, today));
    haptics.play(state.extra.preferences.haptics, result.reward);
    feedback(status, 'Logged ' + remaining(result.minutes) + ' for ' + skill.name + '. +' + number.format(result.xpDelta) + ' XP.', false, true);
    logEffect(cards.get(skill.id), result.xpDelta, trigger);
    if (result.reward) {
      showReward(result.reward, skill.name, trigger);
    } else {
      if (fromCustom && dialog.open && !dialog.classList.contains('reward')) dismiss();
      void audio.play('xp');
    }
  }

  function customLog(skill, trigger) {
    const input = el('input');
    input.inputMode = 'numeric';
    input.enterKeyHint = 'done';
    input.autocomplete = 'off';
    input.required = true;
    showForm({
      title: 'Log time', label: 'Whole minutes (1–120)', input, submitLabel: 'Log time',
      submit: (minutes) => log(skill, minutes, trigger), trigger,
    });
  }

  function manageSkill(skill, trigger) {
    const view = el('div');
    const note = el('p', 'view-detail manage-note');
    const controls = el('div', 'manage-actions');
    const pin = button('', () => run(async () => {
      await commit((save, extra) => ({ save, extra: System.togglePin(extra, skill.id) }));
      update();
      feedback(dialogStatus, state.extra.pins.includes(skill.id) ? 'Skill pinned.' : 'Skill unpinned.');
    }));
    const move = (direction, control) => run(async () => {
      await commit((save, extra) => ({ save, extra: System.moveSkill(save, extra, skill.id, direction) }));
      update();
      if (control.disabled) (direction < 0 ? later : earlier).focus();
      feedback(dialogStatus, direction < 0 ? 'Moved earlier.' : 'Moved later.');
    });
    const earlier = button('Move earlier', () => move(-1, earlier));
    const later = button('Move later', () => move(1, later));
    const rename = button('Rename', () => nameDialog(trigger, skill));
    const remove = button('Delete', () => confirmDialog('Delete skill?',
      'Permanently delete “' + skill.name + '” and its lifetime progress? Previously recorded calendar activity stays in your records.',
      'Delete skill', async () => {
        await commit((save, extra) => System.remove(save, extra, skill.id), { reason: 'Permanent skill deletion', notice: 'Skill deleted.' });
        dismiss();
      }, trigger, true), 'danger');

    const details = el('section', 'backup-block');
    const info = el('p', 'view-detail');
    const seals = HunterViews.seals(skill.totalMinutes);
    const count = el('p', 'view-detail');
    const changeMeta = (make) => commit((save, extra) => ({ save, extra: System.updateSkill(extra, skill.id, make(System.metadata(extra, skill.id))) }));
    const addBreak = button('+1 Breakthrough', () => run(async () => {
      await changeMeta((meta) => ({ breakthroughs: (meta.breakthroughs ?? 0) + 1 })); update();
    }));
    const undoBreak = button('Undo Breakthrough', () => run(async () => {
      await changeMeta((meta) => ({ breakthroughs: Math.max(0, (meta.breakthroughs ?? 0) - 1) })); update();
    }));
    const goal = button('Edit personal goal', () => {
      const input = el('input');
      input.type = 'number'; input.min = '1'; input.max = String(System.maxGoal); input.step = '1';
      input.value = System.metadata(state.extra, skill.id).goal ?? '';
      showForm({ title: 'Personal goal', label: 'Whole practice hours (clear to remove)', input, submitLabel: 'Save goal',
        submit: async (value) => {
          await changeMeta(() => ({ goal: value === '' ? null : Number(value) }));
          manageSkill(skill, trigger);
        } });
    });
    const include = button('Include in Overall Hunter', () => {
      const excluded = Hunter.included(state.extra, skill.id);
      const proposed = System.updateSkill(state.extra, skill.id, { excluded });
      const minutes = Hunter.overallMinutes(state.save, proposed);
      const progress = Hunter.progress(minutes, Hunter.OVERALL_XP_PER_LEVEL);
      confirmDialog(excluded ? 'Exclude from Overall Hunter?' : 'Include in Overall Hunter?',
        'Overall Hunter would have ' + number.format(minutes) + ' minutes · Level ' + number.format(progress.level)
          + ' · ' + progress.rank + ' · ' + progress.title + '. Past Daily Quest participation is preserved.',
        'Confirm change', async () => { await changeMeta(() => ({ excluded })); manageSkill(skill, trigger); }, trigger);
    });
    const archive = button('Archive Skill', () => run(async () => {
      await changeMeta(() => ({ archived: true })); dismiss();
    }));
    details.append(seals, info, goal, count, addBreak, undoBreak);
    function update() {
      const { save, extra } = state;
      const meta = System.metadata(extra, skill.id);
      include.setAttribute('aria-pressed', String(!meta.excluded));
      include.textContent = 'Include in Overall Hunter · ' + (meta.excluded ? 'Off' : 'On');
      const target = BigInt(meta.goal ?? 0) * 60n;
      const total = BigInt(skill.totalMinutes);
      info.textContent = target ? number.format(meta.goal) + ' h goal · ' + percent(System.percentTenths(total, target))
        + ' · ' + compactDuration(total < target ? target - total : 0n) + ' remaining' : 'No personal goal set';
      count.textContent = 'Breakthroughs · ' + number.format(meta.breakthroughs ?? 0);
      undoBreak.disabled = !meta.breakthroughs;
      const isPinned = extra.pins.includes(skill.id);
      const group = System.orderedSkills(save, extra).filter(({ id }) => extra.pins.includes(id) === isPinned);
      const index = group.findIndex(({ id }) => id === skill.id);
      pin.textContent = isPinned ? 'Unpin skill' : 'Pin skill';
      earlier.disabled = index <= 0;
      later.disabled = index < 0 || index >= group.length - 1;
      note.textContent = (isPinned ? 'Pinned skills' : 'Unpinned skills') + ' · Position ' + (index + 1) + ' of ' + group.length;
    }

    controls.append(pin, earlier, later, rename, include, archive, remove);
    view.append(note, controls, details);
    update();
    openDialog(skill.name, view, { trigger, focus: pin });
  }

  grid.addEventListener('click', (event) => {
    const trigger = event.target.closest('button');
    const card = trigger?.closest('.skill');
    if (!card) return;
    const skill = cardData.get(card);
    if (trigger.dataset.minutes) {
      run(() => log(skill, trigger.dataset.minutes, trigger));
      return;
    }
    hudClick();
    switch (trigger.dataset.action) {
      case 'custom':
        customLog(skill, trigger);
        break;
      case 'undo':
        run(async () => {
          await commit((save, extra) => System.undo(save, extra, skill.id), { notice: 'Last log undone.', announceOnly: true });
          card.querySelector('[data-minutes]').focus({ preventScroll: true });
        });
        break;
      case 'manage':
        manageSkill(skill, trigger);
        break;
    }
  });

  function archives(trigger) {
    const content = el('nav', 'archive-actions');
    content.setAttribute('aria-label', 'Hunter archives');
    for (const [title, getContent] of [
      ['Title Codex & Rank Roadmap', () => HunterViews.codex(state.save, state.extra)],
      ['Archived Skills', () => {
        const list = el('div', 'archive-actions');
        for (const skill of state.save.skills.filter(({ id }) => System.metadata(state.extra, id).archived)) {
          list.append(button('Restore ' + skill.name, () => run(async () => {
            await commit((save, extra) => ({ save, extra: System.updateSkill(extra, skill.id, { archived: false }) }));
            archives(trigger);
          })));
        }
        if (!list.childElementCount) list.append(el('p', 'view-detail', 'No archived skills.'));
        return list;
      }],
      ['Hunter Journey', () => HunterViews.journey(state.save, state.extra)],
      ['Hunter Records', openRecords],
      ['Mastery Breakdown', () => HunterViews.mastery(state.save, state.extra)],
    ]) {
      const entry = button(title, () => {
        hudClick();
        if (getContent === openRecords) openRecords();
        else openDialog(title, getContent(), { wide: true });
      });
      entry.append(icon('arrow'));
      content.append(entry);
    }
    openDialog('Hunter archives', content, { trigger, focus: content.firstElementChild });
  }

  function openRecords(trigger) {
    refreshDay();
    const content = el('div');
    function renderRecords() {
      const picker = content.querySelector('.calendar-picker select');
      const day = content.querySelector('.calendar-day[aria-pressed="true"]');
      const focus = content.contains(document.activeElement) ? document.activeElement : null;
      const calendar = HunterViews.calendar(state.save, state.extra, today, picker?.value, day?.dataset.date);
      content.replaceChildren(HunterViews.records(state.extra, today), calendar.node);
      calendar.reveal();
      if (focus === picker) calendar.select.focus({ preventScroll: true });
      else if (focus?.classList.contains('calendar-day')) calendar.selected().focus({ preventScroll: true });
    }
    openDialog('Hunter Records', content, { trigger, wide: true });
    renderRecords();
    refreshRecords = renderRecords;
  }

  function syncEmblem() {
    const blob = media.get('emblem')?.blob;
    if (blob === emblemBlob) return;
    emblemBlob = blob;
    const show = (url) => {
      if (emblemUrl) URL.revokeObjectURL(emblemUrl);
      emblemUrl = url;
      crestImage.hidden = !url;
      if (url) crestImage.src = url;
      else crestImage.removeAttribute('src');
      overall.querySelector('.emblem .crest').toggleAttribute('hidden', Boolean(url));
    };
    if (!blob) {
      show(undefined);
      return;
    }
    void HunterMedia.imageUrl(blob).then((url) => {
      if (emblemBlob === blob) show(url);
      else URL.revokeObjectURL(url);
    }).catch(() => {
      if (emblemBlob === blob) show(undefined);
    });
  }

  function mediaSettings() {
    const section = el('details', 'drawer settings-block');
    section.append(el('summary', '', 'Private media'),
      el('p', '', 'MP3/WAV up to 6 MB and 12 seconds. PNG/JPEG/WebP up to 3 MB and 2048 × 2048. Files stay in this browser.'));
    const list = el('div', 'media-list');
    const storageNotice = el('p', 'feedback');
    const refreshRows = [];
    storageNotice.setAttribute('role', 'status');
    for (const slot of HunterMedia.slots) {
      const row = el('div', 'media-row');
      const info = el('div', 'media-info');
      const name = el('small');
      name.dir = 'auto';
      info.append(el('strong', '', slot.label), name);
      const input = el('input');
      input.type = 'file';
      input.accept = slot.image ? '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp' : '.mp3,.wav,audio/mpeg,audio/wav';
      input.hidden = true;
      input.setAttribute('aria-label', slot.label + ' file');
      const note = el('p', 'feedback');
      note.setAttribute('role', 'status');
      const choose = button('Choose file', () => {
        if (!slot.image) audio.arm();
        input.click();
      });
      const remove = button('Remove', () => perform(async () => {
        await media.remove(slot.id);
        return 'Built-in asset restored.';
      }));
      remove.setAttribute('aria-label', 'Remove ' + slot.label);
      const preview = slot.image ? null : button('Preview', () => perform(async () => {
        audio.arm();
        const result = await audio.play(slot.id, { interrupt: true });
        if (result === 'custom') return 'Playing custom sound.';
        if (result === 'built-in') return 'The stored file could not be decoded. Playing the built-in effect.';
        return !state.save.soundEnabled || !state.extra.preferences.volume ? 'Sound is muted.' : 'Audio playback is unavailable.';
      }));
      if (preview) preview.setAttribute('aria-label', 'Preview ' + slot.label);
      const actions = el('div', 'choice-row');
      actions.append(choose, ...(preview ? [preview] : []), remove);
      row.append(info, actions, input, note);
      list.append(row);

      function update() {
        const asset = media.get(slot.id);
        name.textContent = asset ? asset.name + (asset.blob ? '' : ' · Unavailable') : 'Built-in';
        choose.textContent = asset ? 'Replace file' : 'Choose file';
        choose.setAttribute('aria-label', (asset ? 'Replace ' : 'Choose ') + slot.label + ' file');
        remove.disabled = !asset;
        if (preview) preview.disabled = !asset?.blob;
      }

      async function perform(action) {
        for (const control of actions.children) control.disabled = true;
        feedback(note);
        try {
          const message = await action();
          feedback(note, message);
          if (slot.image) syncEmblem();
        } catch (error) {
          feedback(note, error.message, true);
        } finally {
          choose.disabled = false;
          update();
        }
      }

      input.addEventListener('change', () => {
        const [file] = input.files;
        input.value = '';
        if (!file) return;
        if (!slot.image) audio.arm();
        void perform(async () => {
          await media.replace(slot.id, file, audio);
          return 'File saved on this device.';
        });
      });
      update();
      refreshRows.push(update);
    }
    void media.ready().then(() => refreshRows.forEach((update) => update()))
      .catch((error) => feedback(storageNotice, error.message, true));
    section.append(storageNotice, list);
    return section;
  }

  function openSettings(trigger, fxOpen = false, previewFocus) {
    const view = el('div');

    const theme = el('section', 'settings-block');
    const choices = el('div', 'choice-row');
    const themes = [['blue', 'System Blue'], ['shadow', 'Shadow Monarch']];
    for (const [key, label] of themes) {
      const choice = button(label, () => run(async () => {
        await preferences({ theme: key });
        updateThemes();
        hudClick();
      }));
      choice.dataset.themeChoice = key;
      choices.append(choice);
    }
    function updateThemes() {
      for (const choice of choices.children) {
        choice.setAttribute('aria-pressed', String(choice.dataset.themeChoice === state.extra.preferences.theme));
      }
    }
    updateThemes();
    theme.append(el('h3', '', 'Interface theme'), choices);

    const sound = el('section', 'settings-block');
    const volume = el('input');
    volume.type = 'range';
    volume.id = 'volume';
    volume.min = '0';
    volume.max = '100';
    volume.value = String(state.extra.preferences.volume);
    const volumeLine = el('div', 'volume-line');
    const volumeLabel = el('label', '', 'Volume');
    volumeLabel.htmlFor = volume.id;
    const volumeValue = el('output', '', volume.value + '%');
    volumeValue.htmlFor = volume.id;
    const soundToggle = button('', () => run(async () => {
      await toggleSound();
      updateSound();
    }));
    function updateSound() {
      const on = state.save.soundEnabled;
      soundToggle.textContent = on ? 'Sound On' : 'Sound Off';
      soundToggle.setAttribute('aria-pressed', String(on));
    }
    updateSound();
    volumeLine.append(volumeLabel, volumeValue);
    sound.append(el('h3', '', 'Audio'), volumeLine, volume, soundToggle);
    volume.addEventListener('input', () => {
      volumeValue.textContent = volume.value + '%';
      audio.configure(state.save.soundEnabled, Number(volume.value));
    });
    volume.addEventListener('change', () => run(async () => {
      try {
        await preferences({ volume: Number(volume.value) });
      } finally {
        volume.value = String(state.extra.preferences.volume);
        volumeValue.textContent = volume.value + '%';
        audio.configure(state.save.soundEnabled, state.extra.preferences.volume);
      }
    }));

    const daily = el('section', 'settings-block');
    const targetForm = el('form', 'target-form');
    const target = el('input');
    target.inputMode = 'numeric';
    target.maxLength = 4;
    target.required = true;
    target.value = String(state.extra.preferences.dailyTarget);
    const targetLabel = el('label', 'field', 'Daily target in minutes');
    const targetSubmit = el('button', '', 'Set target');
    targetSubmit.type = 'submit';
    targetLabel.append(target);
    targetForm.append(targetLabel, targetSubmit);
    targetForm.addEventListener('submit', (event) => {
      event.preventDefault();
      run(async () => {
        if (!/^\d+$/.test(target.value)) throw new Error('Enter a whole daily target from 1 to 1,440 minutes.');
        await preferences({ dailyTarget: Number(target.value) });
        target.value = String(state.extra.preferences.dailyTarget);
        feedback(dialogStatus, 'Daily target saved.');
      });
    });
    daily.append(el('h3', '', 'Daily Quest'), targetForm);

    const presetSection = el('details', 'settings-block drawer');
    const presetForm = el('form');
    const presetFields = el('div', 'preset-fields');
    const presetActions = el('div', 'choice-row');
    const presetInputs = System.defaultPresets.map((_, index) => {
      const label = el('label', 'field', 'Preset ' + (index + 1));
      const input = el('input');
      input.inputMode = 'numeric';
      input.value = state.extra.preferences.presets[index];
      label.append(input);
      presetFields.append(label);
      return input;
    });
    async function savePresets(values) {
      const presets = System.parsePresets(values);
      await preferences({ presets });
      presetInputs.forEach((input, index) => { input.value = presets[index]; });
      feedback(dialogStatus, 'Quick-log presets saved.');
    }
    presetForm.addEventListener('submit', (event) => {
      event.preventDefault();
      run(() => savePresets(presetInputs.map((input) => input.value)));
    });
    const presetSubmit = el('button', '', 'Save presets');
    presetSubmit.type = 'submit';
    presetActions.append(presetSubmit, button('Reset to Defaults', () => run(() => savePresets(System.defaultPresets))));
    presetForm.append(el('p', 'view-detail', 'Choose three different durations from 1 to 120 minutes.'), presetFields, presetActions);
    presetSection.append(el('summary', '', 'Quick-Log Presets'), presetForm);

    const modes = el('div', 'settings-block choice-row mode-settings');
    for (const [key, label, available] of [
      ['compact', 'Compact Cards', true], ['ultra', 'Ultra-Compact List', true], ['haptics', 'Haptic Feedback', haptics.supported],
    ]) {
      const stateLabel = el('span');
      stateLabel.setAttribute('aria-hidden', String(available));
      const toggle = button(label, () => run(async () => {
        if (key === 'ultra') toggleUltraCompact();
        else await preferences({ [key]: !state.extra.preferences[key] });
        update();
      }));
      function update() {
        const enabled = key === 'ultra' ? grid.hasAttribute('data-ultra') : available && state.extra.preferences[key];
        toggle.setAttribute('aria-pressed', String(enabled));
        stateLabel.textContent = available ? enabled ? 'On' : 'Off' : 'Unavailable';
      }
      toggle.disabled = !available;
      toggle.append(stateLabel);
      update();
      modes.append(toggle);
    }
    const listForm = el('form', 'target-form');
    const listLabel = el('label', 'field', 'Ultra-Compact button minutes');
    const listInput = el('input');
    listInput.inputMode = 'numeric';
    listInput.value = String(listMinutes);
    const listSubmit = el('button', '', 'Set duration');
    listSubmit.type = 'submit';
    listLabel.append(listInput);
    listForm.append(listLabel, listSubmit);
    listForm.addEventListener('submit', (event) => {
      event.preventDefault();
      run(() => {
        const minutes = Hunter.parseMinutes(listInput.value);
        storage.setItem(listMinutesKey, String(minutes));
        listMinutes = minutes;
        listInput.value = String(minutes);
        cards.forEach(renderListButton);
        feedback(dialogStatus, 'List button duration saved.');
      });
    });
    modes.append(listForm);

    const fx = el('details', 'settings-block drawer');
    fx.open = fxOpen;
    fx.append(el('summary', '', 'FX Preview'), el('p', '', 'Play sample effects without changing your save.'));
    const triggers = el('div', 'choice-row');
    let focus;
    for (const [kind, label] of [
      ['xp', 'XP Gain'], ['level', 'Level Up'], ['rank', 'Rank Up'], ['title', 'New Title'], ['daily', 'Daily Quest'], ['monarch', 'Monarch'],
    ]) {
      const item = button(label, async () => {
        if (state.save.soundEnabled) audio.arm();
        if (kind !== 'xp') {
          showReward(System.preview(kind), '', undefined, () => openSettings(trigger, true, kind));
          return;
        }
        const result = await audio.play(kind, { interrupt: true });
        if (item.isConnected) feedback(dialogStatus, {
          custom: 'Playing custom sound.', 'built-in': 'Playing built-in sound.',
        }[result] ?? (!state.save.soundEnabled || !state.extra.preferences.volume ? 'Sound is muted.' : 'Audio playback is unavailable.'));
      });
      if (kind === previewFocus) focus = item;
      triggers.append(item);
    }
    fx.append(triggers);

    view.append(theme, sound, daily, modes, presetSection, mediaSettings(), fx);
    openDialog('Settings', view, { trigger, focus });
  }

  function reviewImport(incoming) {
    const count = incoming.save.skills.length;
    const summary = 'Replace current progress with ' + count + (count === 1 ? ' skill' : ' skills')
      + ' and ' + hours(Hunter.overallMinutes(incoming.save, incoming.extra)) + ' of eligible Overall Hunter practice? ';
    const effect = incoming.extra
      ? 'This full backup also replaces your daily activity, records, skill ordering, and portable preferences.'
      : 'This v0.1 transfer clears daily activity, records, pins, and skill ordering. This device keeps its current preferences.';
    confirmDialog('Replace current save?', summary + effect + ' Private media stays on this device.',
      'Replace save', async () => {
        await commit((_save, extra) => ({ save: incoming.save, extra: incoming.extra ?? System.newExtra(extra.preferences) }),
          { replace: true, reason: 'Backup import', notice: 'Save restored.' });
        dismiss();
      });
  }

  function downloadJson(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const download = el('a');
    download.href = url;
    download.download = name;
    try { download.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  function cloudSection() {
    const section = el('section', 'backup-block cloud-sync');
    const heading = el('h3', '', 'Cloud Sync (GitHub Gist)');
    const liveStatus = el('p', 'cloud-status');
    liveStatus.setAttribute('role', 'status');
    const form = el('form', 'cloud-form');
    const tokenLabel = el('label', 'field', 'GitHub token');
    const token = el('input');
    token.type = 'password';
    token.required = true;
    token.autocomplete = 'off';
    token.spellcheck = false;
    tokenLabel.append(token);
    const gistLabel = el('label', 'field', 'Gist ID or URL (optional)');
    const gist = el('input');
    gist.autocomplete = 'off';
    gist.spellcheck = false;
    gist.setAttribute('autocapitalize', 'off');
    gistLabel.append(gist);
    const connect = el('button', 'primary', 'Create Private Gist & Connect');
    connect.type = 'submit';
    gist.addEventListener('input', () => {
      connect.textContent = gist.value.trim() ? 'Connect & Sync' : 'Create Private Gist & Connect';
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = token.value;
      token.value = '';
      void cloud.connect(value, gist.value).then(() => {
        if (dialog.open && form.isConnected && !form.hidden) token.value = value;
      });
    });
    form.append(el('p', 'view-detail', 'Use a token with Gists Read & Write. Leave the ID blank on your first device.'),
      tokenLabel, gistLabel, connect);

    const connected = el('div', 'cloud-connected');
    const idLabel = el('label', 'field', 'Connected Gist ID');
    const id = el('input');
    id.readOnly = true;
    idLabel.append(id);
    const autoLabel = el('label', 'cloud-auto', 'Auto-sync on changes');
    const auto = el('input');
    auto.type = 'checkbox';
    autoLabel.prepend(auto);
    auto.addEventListener('change', () => run(async () => {
      try { await cloud.setAuto(auto.checked); } finally { update(); }
    }));
    const actions = el('div', 'choice-row');
    const copy = button('Copy Gist ID', async () => {
      try {
        await navigator.clipboard.writeText(id.value);
        feedback(dialogStatus, 'Gist ID copied.');
      } catch {
        id.focus();
        id.select();
        feedback(dialogStatus, 'The Gist ID is selected. Copy it to connect another device.');
      }
    });
    const sync = button('Sync Now', () => cloud.sync());
    const disconnect = button('Disconnect', () => cloud.disconnect());
    actions.append(copy, sync, disconnect);
    connected.append(idLabel, autoLabel, actions);

    const conflict = el('div', 'cloud-conflict');
    const keep = button('Keep Cloud Data', () => cloud.sync('pull'));
    const overwrite = button('Overwrite Cloud with This Device', () => cloud.sync('push'), 'danger');
    const choices = el('div', 'choice-row');
    choices.append(keep, overwrite);
    conflict.append(el('p', '', 'Both copies contain changes. Export a full backup to preserve this device’s copy before replacing it.'), choices);
    section.append(heading, liveStatus, form, connected, conflict);

    function update() {
      const { busy, message, gistId, auto: enabled, conflict: needsChoice, pending, lastSyncedAt, verified } = cloud.status();
      const active = document.activeElement;
      form.hidden = Boolean(gistId);
      connected.hidden = !gistId;
      id.value = gistId ?? '';
      auto.checked = Boolean(enabled);
      conflict.hidden = !needsChoice;
      for (const control of [connect, sync, disconnect, keep, overwrite]) control.disabled = busy;
      const details = busy ? 'Syncing...' : needsChoice ? 'Conflict detected' + (message ? ' · ' + message : '')
        : message || (!gistId ? 'Not connected' : !navigator.onLine ? 'Offline · saved locally' : pending ? 'Local changes pending'
          : lastSyncedAt && verified ? 'Synced · ' + new Date(lastSyncedAt).toLocaleString() : 'Ready to sync');
      if (details !== liveStatus.textContent) feedback(liveStatus, details, !busy && Boolean(message || needsChoice));
      if (form.hidden && form.contains(active)) id.focus({ preventScroll: true });
      if (connected.hidden && connected.contains(active)) token.focus({ preventScroll: true });
      if (conflict.hidden && conflict.contains(active)) sync.focus({ preventScroll: true });
    }

    return { section, update, clear: () => { token.value = ''; } };
  }

  function recoverySection() {
    const section = el('section', 'backup-block');
    const status = el('p', 'view-detail');
    const request = button('Request persistent storage', () => run(async () => {
      request.disabled = true;
      status.textContent = await HunterRecovery.storageStatus(navigator.storage, true);
    }));
    request.hidden = true;
    void HunterRecovery.storageStatus(navigator.storage).then((label) => {
      status.textContent = label;
      request.hidden = label !== 'Standard browser storage' || !navigator.storage?.persist;
    });
    const restore = button('Restore Previous Save', () => run(async () => {
      const record = await HunterRecovery.previous(state.checkpointId);
      if (!record) throw new Error('No previous save is available on this device.');
      const incoming = System.readBackup(record.content, { fullVersion: 3 });
      confirmDialog('Restore Previous Save?', new Date(record.time).toLocaleString() + ' · ' + record.reason + ' · '
        + incoming.save.skills.length + ' skills · ' + hours(Hunter.overallMinutes(incoming.save, incoming.extra))
        + ' Overall Hunter. Connected devices will need explicit sync resolution.', 'Restore checkpoint', async () => {
        await cloud.withRecoveryLock(() => commit(() => {
          if (state.checkpointId !== record.id) throw new Error('The checkpoint changed. Review it again.');
          return incoming;
        }, { replace: true, reason: 'Checkpoint restoration', recovering: true, notice: 'Previous save restored.' }));
        dismiss();
      });
    }));
    restore.disabled = !state.checkpointId;
    section.append(el('h3', '', 'Device storage'), status, request,
      el('p', 'view-detail', 'Browser data can be cleared manually. Keep independent full backups.'), restore);
    return section;
  }

  function backup(trigger) {
    const view = el('div');
    const latest = el('p', 'view-detail backup-latest');
    function showLastBackup() {
      const timestamp = Store.lastBackup(storage);
      const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
      const relative = new Intl.RelativeTimeFormat('en');
      latest.textContent = !timestamp ? 'Never backed up' : 'Last backup: ' + (!minutes ? 'Just now'
        : minutes < 60 ? relative.format(-minutes, 'minute')
          : minutes < 1440 ? relative.format(-Math.floor(minutes / 60), 'hour')
            : relative.format(-Math.floor(minutes / 1440), 'day'));
      latest.title = timestamp ? new Date(timestamp).toLocaleString() : '';
    }
    async function exportJson(name, text) {
      await Store.backupAction(storage, () => downloadJson(name, text));
      if (latest.isConnected) {
        showLastBackup();
        feedback(dialogStatus, 'Download requested.');
      }
    }
    const compatible = el('section', 'backup-block');
    const legacyActions = el('div', 'choice-row');
    const copy = button('Copy Save Code', async () => {
      const code = Hunter.encodeSave(state.save);
      try {
        await Store.backupAction(storage, () => navigator.clipboard.writeText(code));
        if (copy.isConnected) {
          showLastBackup();
          feedback(dialogStatus, 'Save code copied.');
        }
      } catch {
        if (!copy.isConnected) return;
        const input = el('textarea');
        input.readOnly = true;
        input.value = code;
        const label = el('label', 'field', 'Select and copy the Save Code');
        label.append(input);
        openDialog('Copy Save Code', label, { focus: input });
        input.select();
      }
    });
    const paste = button('Paste Save Code', () => {
      const input = el('textarea');
      input.required = true;
      input.spellcheck = false;
      const clipboard = button('Paste from clipboard', async () => {
        try {
          input.value = await navigator.clipboard.readText();
          if (input.isConnected) {
            if (!input.value.trim()) feedback(dialogStatus, 'The clipboard has no text.');
            input.focus();
          }
        } catch {
          if (input.isConnected) {
            feedback(dialogStatus, 'Paste the code into the field.');
            input.focus();
          }
        }
      });
      showForm({
        title: 'Paste Save Code', label: 'Save Code', input, extra: clipboard, submitLabel: 'Review save',
        submit: (code) => reviewImport({ save: Hunter.decodeSave(code), extra: null }),
      });
    });
    const legacyExport = button('Export JSON', () => run(() => exportJson('hunter-system-save.json', Hunter.exportJson(state.save))));
    legacyActions.append(copy, paste, legacyExport);
    compatible.append(el('h3', '', 'Legacy core-only transfer'),
      el('p', 'view-detail', 'Transfers skill IDs, names, minutes, last undoable logs, and sound on/off. Full backups also carry eligibility, archive status, goals and history.'));
    compatible.append(legacyActions);

    const full = el('section', 'backup-block');
    const fullActions = el('div', 'choice-row');
    const fullExport = button('Export full backup', () => run(() => exportJson('hunter-system-v1.1-backup.json', System.exportBackup(state.save, state.extra))));
    const file = el('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.setAttribute('aria-label', 'Backup JSON file');
    const importJson = button('Import JSON', () => file.click());
    file.addEventListener('change', () => run(async () => {
      const [selected] = file.files;
      file.value = '';
      if (!selected) return;
      const incoming = System.readBackup(await selected.text());
      if (file.isConnected) reviewImport(incoming);
    }));
    fullActions.append(fullExport, importJson);
    full.append(el('h3', '', 'Full backup'),
      el('p', 'view-detail', 'Adds daily activity, records, and portable preferences. Import JSON accepts either format. All transfers exclude private media.'),
      fullActions, file);

    const reset = el('section', 'backup-block');
    reset.append(button('Reset practice', () => confirmDialog('Reset practice?',
      'Delete all skills, lifetime progress, daily activity, and records? Hunter preferences and private media stay on this device.',
      'Reset practice', async () => {
        await commit((save, extra) => ({
          save: { ...Hunter.emptySave(), soundEnabled: save.soundEnabled }, extra: System.newExtra(extra.preferences),
        }), { reason: 'Reset practice', notice: 'Practice reset.' });
        dismiss();
      }, undefined, true), 'danger'));
    for (const control of [copy, legacyExport, fullExport]) control.disabled = state.coreInvalid;
    fullExport.disabled ||= state.extraInvalid;
    reset.hidden = state.coreInvalid || state.extraInvalid;
    showLastBackup();
    const cloudView = cloudSection();
    view.append(latest, compatible, full, recoverySection(), cloudView.section, reset);
    openDialog('Sync / Backup', view, { trigger, focus: state.coreInvalid ? importJson : copy });
    refreshCloud = cloudView.update;
    clearCloudToken = cloudView.clear;
    refreshCloud();
    if (state.coreInvalid) feedback(dialogStatus, 'Restore a backup to replace the unreadable local save.', true);
  }

  function entry(id, action) {
    byId(id).addEventListener('click', (event) => {
      hudClick();
      action(event.currentTarget);
    });
  }

  entry('add', nameDialog);
  entry('empty-add', nameDialog);
  entry('edit-hunter', hunterNameDialog);
  entry('archives', archives);
  entry('calendar', openRecords);
  entry('settings', openSettings);
  entry('backup', backup);
  entry('toggle-ultra-compact', () => run(toggleUltraCompact));
  byId('sound').addEventListener('click', () => run(toggleSound));
  byId('toggle-status').addEventListener('click', () => run(() => preferences({ collapsed: !state.extra.preferences.collapsed })));
  byId('reload').addEventListener('click', () => window.location.reload());
  byId('starter').addEventListener('click', () => run(async () => {
    if (state.save.skills.length) return;
    hudClick();
    await commit((save, extra) => ({
      save: Hunter.starterSkills.reduce((next, name) => Hunter.addSkill(next, newSkillId(), name), save), extra,
    }));
    const firstLog = grid.hasAttribute('data-ultra') ? '[data-action="custom"]' : '[data-minutes]';
    (grid.querySelector('.skill-slot:not([hidden]) ' + firstLog) ?? query).focus({ preventScroll: true });
  }));

  window.addEventListener('storage', ({ key }) => {
    if ([null, HunterGist.key, Store.coreKey, Store.extraKey].includes(key)) void cloud.verifyLocal();
    if (![null, Store.coreKey, Store.extraKey].includes(key)) return;
    try {
      Store.assertCurrent(storage, state.rawCore, state.rawExtra);
      if (!state.warning) warn('');
    } catch {
      warn(Store.changed, true);
    }
  });
  function foreground() {
    refreshDay();
    if (!document.hidden) cloud.foreground();
  }
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('focus', foreground);
  window.addEventListener('pageshow', foreground);
  window.addEventListener('online', () => { updateCloud(); cloud.online(); });
  window.addEventListener('offline', updateCloud);
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted && emblemUrl) URL.revokeObjectURL(emblemUrl);
  });
  crestImage.addEventListener('error', () => {
    crestImage.hidden = true;
    overall.querySelector('.emblem .crest').removeAttribute('hidden');
    if (emblemUrl) URL.revokeObjectURL(emblemUrl);
    emblemUrl = undefined;
  });

  warn(state.warning, Boolean(state.warning));
  void cloud.verifyLocal();
  renderUltraToggle();
  render();
  foreground();
  void media.ready().then(syncEmblem).catch(() => {});
})();

if ('serviceWorker' in navigator && ['https:', 'http:'].includes(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
  });
}
