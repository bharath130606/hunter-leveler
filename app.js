'use strict';

(() => {
  const System = HunterSystem;
  const Store = HunterStorage;
  const { el, button, icon, number, hours, remaining, dateText, field, meter, renderProgress } = HunterViews;
  const byId = (id) => document.getElementById(id);
  const storage = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
  const root = document.documentElement;
  const dialog = byId('dialog');
  const dialogBody = byId('dialog-body');
  const dialogStatus = byId('dialog-status');
  const status = byId('status');
  const grid = byId('skill-grid');
  const overall = byId('overall');
  const crestImage = byId('custom-emblem');
  const cards = new Map();
  const cardData = new WeakMap();
  const ambient = HunterMana.attach(byId('mana'));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const media = HunterMedia.create();
  const audio = HunterAudio.create((kind) => media.get(kind)?.blob);

  let state = Store.read(storage);
  let today = System.dateKey();
  let dateCheck;
  let returnFocus;
  let rewardBack;
  let emblemBlob;
  let emblemUrl;
  let lastOverall;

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
    }
    clearTimeout(dateCheck);
    if (!document.hidden) {
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      // The short upper bound also detects a local timezone change in a foreground tab.
      dateCheck = setTimeout(refreshDay, Math.max(200, Math.min(60_000, midnight - now + 80)));
    }
  }

  function renderDaily() {
    const minutes = System.dayMinutes(state.extra, today);
    const target = BigInt(state.extra.preferences.dailyTarget);
    const date = byId('today-date');
    date.dateTime = today;
    date.textContent = dateText(today);
    byId('today-time').textContent = '+' + hours(minutes);
    byId('target-time').textContent = hours(target) + ' target';
    byId('target-left').textContent = minutes >= target ? 'Target reached' : remaining(target - minutes) + ' to go';
    meter(overall.querySelector('.quest-meter'), minutes >= target ? target : minutes, target, hours(minutes) + ' of ' + hours(target));
  }

  function render() {
    const { save, extra, coreInvalid } = state;
    const { theme, hunterName, volume } = extra.preferences;
    if (root.dataset.theme !== theme) {
      root.dataset.theme = theme;
      document.querySelector('[name="theme-color"]').content = theme === 'blue' ? '#030b18' : '#090411';
      ambient.refresh();
    }
    byId('hunter-name').textContent = hunterName;
    const minutes = Hunter.overallMinutes(save);
    if (minutes !== lastOverall) {
      renderProgress(overall, minutes);
      lastOverall = minutes;
    }
    renderDaily();
    audio.configure(save.soundEnabled, volume);
    byId('sound').querySelector('span').textContent = save.soundEnabled ? 'Sound On' : 'Sound Off';
    byId('sound').querySelector('use').setAttribute('href', save.soundEnabled ? '#sound-icon' : '#mute-icon');
    byId('sound').setAttribute('aria-pressed', String(save.soundEnabled));
    byId('empty').hidden = coreInvalid || save.skills.length > 0;
    byId('add').disabled = coreInvalid;
    byId('edit-hunter').disabled = coreInvalid;

    const ids = new Set(save.skills.map(({ id }) => id));
    for (const [id, card] of cards) {
      if (!ids.has(id)) {
        card.remove();
        cards.delete(id);
      }
    }

    const pinned = new Set(extra.pins);
    System.orderedSkills(save, extra).forEach((skill, index) => {
      const { id, name, totalMinutes, lastLogMinutes } = skill;
      let card = cards.get(id);
      if (!card) {
        card = byId('skill-template').content.firstElementChild.cloneNode(true);
        card.dataset.id = id;
        cards.set(id, card);
      }
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] ?? null);
      if (cardData.get(card) !== skill) {
        field(card, 'name', name);
        card.setAttribute('aria-label', name);
        card.querySelector('[data-action="manage"]').setAttribute('aria-label', 'Manage ' + name);
        renderProgress(card, totalMinutes);
        card.querySelector('[data-action="undo"]').disabled = lastLogMinutes === null;
        cardData.set(card, skill);
      }
      card.querySelector('.pin-indicator').toggleAttribute('hidden', !pinned.has(id));
      card.querySelector('.pin-indicator').parentElement.title = pinned.has(id) ? 'Pinned skill' : '';
    });
  }

  function commit(change, { replace = false, notice = '', announceOnly = false } = {}) {
    return Store.exclusive(navigator.locks, () => {
      const result = change(state.save, state.extra);
      state = Store.write(storage, state, result, { replace });
      warn('');
      render();
      feedback(status, notice, false, announceOnly);
      return result;
    });
  }

  function preferences(updates) {
    return commit((save, extra) => ({ save, extra: System.withPreferences(extra, updates) }));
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
    const target = returnFocus?.isConnected && !returnFocus.closest('[hidden]') && !returnFocus.disabled ? returnFocus : byId('add');
    target.focus({ preventScroll: true });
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
    const confirm = button(label, () => run(async () => {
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
    showForm({
      title: skill ? 'Rename skill' : 'Add skill', label: 'Skill name', input,
      submitLabel: skill ? 'Rename' : 'Add skill',
      submit: async (name) => {
        await commit((save, extra) => ({
          save: skill ? Hunter.renameSkill(save, skill.id, name) : Hunter.addSkill(save, newSkillId(), name),
          extra,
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
    if (!card || !card.animate || reduceMotion.matches) return;
    const pop = card.querySelector('.xp-float');
    for (const animation of pop.getAnimations()) animation.cancel();
    pop.textContent = '+' + number.format(delta) + ' XP';
    pop.hidden = false;
    pop.animate([
      { opacity: .2, transform: 'translateY(4px)' },
      { opacity: 1, transform: 'translateY(-10px)', offset: .18 },
      { opacity: 1, transform: 'translateY(-17px)', offset: .65 },
      { opacity: 0, transform: 'translateY(-25px)' },
    ], { duration: 810, easing: 'ease-out' }).onfinish = () => { pop.hidden = true; };
    for (const node of [card.querySelector('.xp .meter'), overall.querySelector('.xp .meter')]) {
      for (const animation of node.getAnimations()) animation.cancel();
      node.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.8)', offset: .2 }, { filter: 'brightness(1)' }], 575);
    }
    trigger.animate([{ transform: 'translateY(1px)' }, { transform: 'translateY(0)' }], 180);
  }

  async function log(skill, input, trigger) {
    if (state.save.soundEnabled) audio.arm();
    const result = await commit((save, extra) => System.log(save, extra, skill.id, input, System.dateKey()));
    refreshDay();
    feedback(status, 'Logged ' + remaining(result.minutes) + ' for ' + skill.name + '. +' + number.format(result.xpDelta) + ' XP.', false, true);
    logEffect(cards.get(skill.id), result.xpDelta, trigger);
    if (result.reward) {
      showReward(result.reward, skill.name, trigger);
    } else {
      if (dialog.open) dismiss();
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
      'Delete “' + skill.name + '” and remove ' + hours(skill.totalMinutes)
        + ' from Overall Hunter? Previously logged practice stays in your daily records.',
      'Delete skill', async () => {
        await commit((save, extra) => System.remove(save, extra, skill.id), { notice: 'Skill deleted.' });
        dismiss();
      }, trigger, true), 'danger');

    function update() {
      const { save, extra } = state;
      const isPinned = extra.pins.includes(skill.id);
      const group = System.orderedSkills(save, extra).filter(({ id }) => extra.pins.includes(id) === isPinned);
      const index = group.findIndex(({ id }) => id === skill.id);
      pin.textContent = isPinned ? 'Unpin skill' : 'Pin skill';
      earlier.disabled = index <= 0;
      later.disabled = index < 0 || index >= group.length - 1;
      note.textContent = (isPinned ? 'Pinned skills' : 'Unpinned skills') + ' · Position ' + (index + 1) + ' of ' + group.length;
    }

    controls.append(pin, earlier, later, rename, remove);
    view.append(note, controls);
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
      ['Title Codex & Rank Roadmap', () => HunterViews.codex(state.save)],
      ['Hunter Records', () => HunterViews.records(state.extra, System.dateKey())],
      ['Mastery Breakdown', () => HunterViews.mastery(state.save)],
    ]) {
      const entry = button(title, () => {
        hudClick();
        openDialog(title, getContent(), { wide: true });
      });
      entry.append(icon('arrow'));
      content.append(entry);
    }
    openDialog('Hunter archives', content, { trigger, focus: content.firstElementChild });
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

    const fx = el('details', 'settings-block drawer');
    fx.open = fxOpen;
    fx.append(el('summary', '', 'FX Preview'), el('p', '', 'Play sample effects without changing your save.'));
    const triggers = el('div', 'choice-row');
    let focus;
    for (const [kind, label] of [
      ['level', 'Level Up'], ['rank', 'Rank Up'], ['title', 'New Title'], ['daily', 'Daily Quest'], ['monarch', 'Monarch'],
    ]) {
      const item = button(label, () => {
        if (state.save.soundEnabled) audio.arm();
        showReward(System.preview(kind), '', undefined, () => openSettings(trigger, true, kind));
      });
      if (kind === previewFocus) focus = item;
      triggers.append(item);
    }
    fx.append(triggers);

    view.append(theme, sound, daily, mediaSettings(), fx);
    openDialog('Settings', view, { trigger, focus });
  }

  function reviewImport(incoming) {
    const count = incoming.save.skills.length;
    const summary = 'Replace current progress with ' + count + (count === 1 ? ' skill' : ' skills')
      + ' and ' + hours(Hunter.overallMinutes(incoming.save)) + ' of practice? ';
    const effect = incoming.extra
      ? 'This full backup also replaces your daily activity, records, Hunter name, theme, volume, target, and skill ordering.'
      : 'This v0.1 transfer clears daily activity, records, and skill ordering. Your Hunter name, theme, volume, and daily target stay on this device.';
    confirmDialog('Replace current save?', summary + effect + ' Private media stays on this device.',
      'Replace save', async () => {
        await commit((_save, extra) => ({ save: incoming.save, extra: incoming.extra ?? System.newExtra(extra.preferences) }),
          { replace: true, notice: 'Save restored.' });
        dismiss();
      });
  }

  function downloadJson(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const download = el('a');
    download.href = url;
    download.download = name;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function backup(trigger) {
    const view = el('div');
    const compatible = el('section', 'backup-block');
    const legacyActions = el('div', 'choice-row');
    const copy = button('Copy Save Code', async () => {
      const code = Hunter.encodeSave(state.save);
      try {
        await navigator.clipboard.writeText(code);
        if (copy.isConnected) feedback(dialogStatus, 'Save code copied.');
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
    const legacyExport = button('Export JSON', () => downloadJson('hunter-system-save.json', Hunter.exportJson(state.save)));
    legacyActions.append(copy, paste, legacyExport);
    compatible.append(el('h3', '', 'v0.1-compatible transfer'),
      el('p', 'view-detail', 'Transfers skill IDs, names, minutes, last undoable logs, and sound on/off.'));
    compatible.append(legacyActions);

    const full = el('section', 'backup-block');
    const fullActions = el('div', 'choice-row');
    const fullExport = button('Export full backup', () => downloadJson('hunter-system-v1-backup.json', System.exportBackup(state.save, state.extra)));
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
    full.append(el('h3', '', 'Full v1 backup'),
      el('p', 'view-detail', 'Adds daily activity, records, and portable preferences. Import JSON accepts either format. All transfers exclude private media.'),
      fullActions, file);

    const reset = el('section', 'backup-block');
    reset.append(button('Reset practice', () => confirmDialog('Reset practice?',
      'Delete all skills, lifetime progress, daily activity, and records? Hunter preferences and private media stay on this device.',
      'Reset practice', async () => {
        await commit((save, extra) => ({
          save: { ...Hunter.emptySave(), soundEnabled: save.soundEnabled }, extra: System.newExtra(extra.preferences),
        }), { notice: 'Practice reset.' });
        dismiss();
      }, undefined, true), 'danger'));
    for (const control of [copy, legacyExport, fullExport]) control.disabled = state.coreInvalid;
    reset.hidden = state.coreInvalid;
    view.append(compatible, full, reset);
    openDialog('Sync / Backup', view, { trigger, focus: state.coreInvalid ? importJson : copy });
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
  entry('settings', openSettings);
  entry('backup', backup);
  byId('sound').addEventListener('click', () => run(toggleSound));
  byId('reload').addEventListener('click', () => window.location.reload());
  byId('starter').addEventListener('click', () => run(async () => {
    if (state.save.skills.length) return;
    hudClick();
    await commit((save, extra) => ({
      save: Hunter.starterSkills.reduce((next, name) => Hunter.addSkill(next, newSkillId(), name), save), extra,
    }));
    grid.querySelector('[data-minutes]').focus({ preventScroll: true });
  }));

  window.addEventListener('storage', ({ key }) => {
    if (![null, Store.coreKey, Store.extraKey].includes(key)) return;
    try {
      Store.assertCurrent(storage, state.rawCore, state.rawExtra);
      if (!state.warning) warn('');
    } catch {
      warn(Store.changed, true);
    }
  });
  document.addEventListener('visibilitychange', refreshDay);
  window.addEventListener('focus', refreshDay);
  window.addEventListener('pageshow', refreshDay);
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
  render();
  refreshDay();
  void media.ready().then(syncEmblem).catch(() => {});
})();
