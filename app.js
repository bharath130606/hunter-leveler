'use strict';

const storageKey = 'hunter-system-v0.1';
const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
const dialog = byId('dialog');
const dialogBody = byId('dialog-body');
const dialogStatus = byId('dialog-status');
const status = byId('status');
const grid = byId('skill-grid');
const cards = new Map();

let save = Hunter.emptySave();
let storedJson;
let unreadableSave = false;
let returnFocus;
let audio;

function feedback(node, message = '', error = false) {
  node.textContent = message;
  node.toggleAttribute('data-error', error);
}

try {
  storedJson = localStorage.getItem(storageKey);
  if (storedJson !== null) save = Hunter.importJson(storedJson);
} catch {
  unreadableSave = true;
  feedback(status, 'The local save could not be read. Reload or restore a backup.', true);
}

function hours(totalMinutes) {
  const minutes = BigInt(totalMinutes);
  const wholeHours = number.format(minutes / 60n);
  const remainder = minutes % 60n;
  return remainder ? wholeHours + ' h ' + remainder + ' m' : wholeHours + ' h';
}

function setField(panel, field, text) {
  panel.querySelector('[data-field="' + field + '"]').textContent = text;
}

function renderProgress(panel, minutes) {
  const progress = Hunter.progress(minutes);
  setField(panel, 'rank', progress.rank);
  setField(panel, 'title', progress.title);
  setField(panel, 'level', number.format(progress.level));
  setField(panel, 'hours', hours(minutes));
  setField(panel, 'xp', number.format(progress.xpIntoLevel) + ' / ' + number.format(Hunter.XP_PER_LEVEL) + ' XP');
  panel.querySelector('progress').value = progress.xpIntoLevel;
}

function render() {
  renderProgress(byId('overall'), Hunter.overallMinutes(save));
  byId('sound').textContent = save.soundEnabled ? 'Sound On' : 'Sound Off';
  byId('sound').setAttribute('aria-pressed', String(save.soundEnabled));
  byId('empty').hidden = save.skills.length > 0;

  const ids = new Set(save.skills.map((skill) => skill.id));
  for (const [id, card] of cards) {
    if (!ids.has(id)) {
      card.remove();
      cards.delete(id);
    }
  }

  save.skills.forEach((skill, index) => {
    let card = cards.get(skill.id);
    if (!card) {
      card = byId('skill-template').content.firstElementChild.cloneNode(true);
      card.dataset.id = skill.id;
      cards.set(skill.id, card);
    }
    if (card !== grid.children[index]) grid.insertBefore(card, grid.children[index] ?? null);
    setField(card, 'name', skill.name);
    card.setAttribute('aria-label', skill.name);
    renderProgress(card, skill.totalMinutes);
    card.querySelector('[data-action="undo"]').disabled = skill.lastLogMinutes === null;
  });
}

function commit(next, notice = '', replace = false) {
  if (unreadableSave && !replace) throw new Error('Reload or restore a backup before changing this save.');

  const json = Hunter.exportJson(next);
  let currentJson;
  try {
    currentJson = localStorage.getItem(storageKey);
  } catch {
    throw new Error('Local storage is unavailable.');
  }
  if (currentJson !== storedJson) throw new Error('The local save changed. Reload before making changes.');

  try {
    localStorage.setItem(storageKey, json);
  } catch {
    throw new Error('Saving failed. The previous save is still active.');
  }

  storedJson = json;
  unreadableSave = false;
  save = next;
  render();
  feedback(status, notice);
}

function run(action) {
  try {
    action();
  } catch (error) {
    feedback(dialog.open ? dialogStatus : status, error.message, true);
  }
}

function newSkillId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function button(text, handler, className = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.className = className;
  element.addEventListener('click', handler);
  return element;
}

function openDialog(title, content, { trigger, focus, reward = false } = {}) {
  byId('dialog-title').textContent = title;
  dialog.classList.toggle('reward', reward);
  dialogBody.replaceChildren(content);
  feedback(dialogStatus);
  if (!dialog.open) {
    returnFocus = trigger ?? document.activeElement;
    dialog.showModal();
  }
  (focus ?? byId('close-dialog')).focus();
}

byId('close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  if (returnFocus?.isConnected && !returnFocus.closest('[hidden]') && !returnFocus.disabled) {
    returnFocus.focus();
  } else {
    byId('add').focus();
  }
});

function showForm({ title, label, input, submitLabel, submit, trigger, extra }) {
  const form = byId('form-template').content.firstElementChild.cloneNode(true);
  const field = form.querySelector('label');
  field.append(label, input);
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.textContent = submitLabel;
  form.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  if (extra) form.querySelector('.actions').prepend(extra);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(() => submit(input.value));
  });
  openDialog(title, form, { trigger, focus: input });
}

function nameDialog(trigger, skill) {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = skill?.name ?? '';
  input.required = true;
  showForm({
    title: skill ? 'Rename skill' : 'Add skill',
    label: 'Skill name',
    input,
    submitLabel: skill ? 'Rename' : 'Add skill',
    submit: (name) => {
      const next = skill
        ? Hunter.renameSkill(save, skill.id, name)
        : Hunter.addSkill(save, newSkillId(), name);
      commit(next);
      dialog.close();
    },
    trigger,
  });
  input.select();
}

function confirmDialog(title, message, label, action, trigger) {
  const content = document.createDocumentFragment();
  const detail = document.createElement('p');
  detail.textContent = message;
  const actions = document.createElement('div');
  actions.className = 'actions';
  const cancel = button('Cancel', () => dialog.close());
  actions.append(cancel, button(label, () => run(action), label === 'Delete' ? 'danger' : 'primary'));
  content.append(detail, actions);
  openDialog(title, content, { trigger, focus: cancel });
}

function prepareAudio() {
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return null;
    audio ??= new Audio();
    return audio.state === 'running' ? Promise.resolve() : audio.resume();
  } catch {
    return null;
  }
}

function playChime() {
  prepareAudio()?.then(() => {
    const start = audio.currentTime;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const at = start + index * .065;
      const tone = audio.createOscillator();
      const envelope = audio.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(.001, at);
      envelope.gain.exponentialRampToValueAtTime(.14, at + .018);
      envelope.gain.exponentialRampToValueAtTime(.001, at + .14);
      tone.connect(envelope).connect(audio.destination);
      tone.start(at);
      tone.stop(at + .15);
    });
  }).catch(() => {});
}

const rewardLabels = {
  level: '[SYSTEM: LEVEL UP!]',
  rank: '[SYSTEM: RANK UP!]',
  title: '[NEW TITLE UNLOCKED!]',
};

function showReward(upgrades, skill, trigger) {
  const content = document.createDocumentFragment();
  for (const [kind, label] of Object.entries(rewardLabels)) {
    const changes = upgrades.filter((upgrade) => upgrade.kind === kind);
    if (!changes.length) continue;
    const group = document.createElement('section');
    group.className = 'reward-group';
    const heading = document.createElement('h3');
    heading.textContent = label;
    group.append(heading);
    for (const { target, from, to } of changes) {
      const line = document.createElement('p');
      const name = target === 'overall' ? 'Overall Hunter' : skill.name;
      const change = kind === 'level' ? number.format(from) + ' → ' + number.format(to)
        : kind === 'rank' ? from + ' → ' + to : to;
      line.textContent = name + ' · ' + change;
      group.append(line);
    }
    content.append(group);
  }
  const actions = document.createElement('div');
  actions.className = 'actions';
  const dismiss = button('Dismiss', () => dialog.close(), 'primary');
  actions.append(dismiss);
  content.append(actions);
  openDialog('System Upgrade', content, { trigger, focus: dismiss, reward: true });
  if (save.soundEnabled) playChime();
}

dialog.addEventListener('click', (event) => {
  // The click that opened a replacement view still bubbles through the same dialog.
  if (dialog.open && dialog.classList.contains('reward') && dialog.contains(event.target)) dialog.close();
});

dialog.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && dialog.classList.contains('reward')) {
    event.preventDefault();
    dialog.close();
  }
});

function log(skill, minutes, trigger) {
  const result = Hunter.logMinutes(save, skill.id, minutes);
  commit(result.save);
  if (result.upgrades.length) {
    showReward(result.upgrades, skill, trigger);
  } else if (dialog.open) {
    dialog.close();
  }
}

const skillActions = {
  custom(skill, trigger) {
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.required = true;
    showForm({
      title: 'Log time',
      label: 'Whole minutes (1–120)',
      input,
      submitLabel: 'Log time',
      submit: (minutes) => log(skill, minutes, trigger),
      trigger,
    });
  },
  undo(skill, trigger) {
    commit(Hunter.undoLog(save, skill.id), 'Last log undone.');
    trigger.closest('.skill').querySelector('[data-minutes]').focus();
  },
  rename(skill, trigger) {
    nameDialog(trigger, skill);
  },
  delete(skill, trigger) {
    confirmDialog('Delete skill?',
      'Delete “' + skill.name + '” and remove ' + hours(skill.totalMinutes) + ' from Overall Hunter?',
      'Delete', () => {
        commit(Hunter.deleteSkill(save, skill.id));
        dialog.close();
      }, trigger);
  },
};

grid.addEventListener('click', (event) => {
  const trigger = event.target.closest('button');
  if (!trigger) return;
  const id = trigger.closest('.skill').dataset.id;
  const skill = save.skills.find((item) => item.id === id);
  run(() => {
    if (trigger.dataset.minutes) log(skill, trigger.dataset.minutes, trigger);
    else skillActions[trigger.dataset.action](skill, trigger);
  });
});

function reviewImport(next) {
  const count = next.skills.length;
  confirmDialog('Replace current save?',
    'Replace the current save with ' + count + (count === 1 ? ' skill' : ' skills')
      + ' and ' + hours(Hunter.overallMinutes(next)) + ' of total time?',
    'Replace save', () => {
      commit(next, 'Save restored.', true);
      dialog.close();
    });
}

function openBackup(trigger) {
  const content = byId('backup-template').content.cloneNode(true);
  const file = content.querySelector('#save-file');
  const copy = content.querySelector('#copy-code');
  const exportButton = content.querySelector('#export-json');
  copy.disabled = unreadableSave;
  exportButton.disabled = unreadableSave;
  copy.addEventListener('click', async () => {
    const code = Hunter.encodeSave(save);
    try {
      await navigator.clipboard.writeText(code);
      if (copy.isConnected) feedback(dialogStatus, 'Save code copied.');
    } catch {
      if (!copy.isConnected) return;
      const input = document.createElement('textarea');
      input.readOnly = true;
      input.value = code;
      const label = document.createElement('label');
      label.className = 'field';
      label.append('Save code · select and copy manually', input);
      openDialog('Copy Save Code', label, { focus: input });
      input.select();
    }
  });

  content.querySelector('#paste-code').addEventListener('click', () => {
    const input = document.createElement('textarea');
    input.spellcheck = false;
    input.required = true;
    const paste = button('Paste from clipboard', async () => {
      try {
        const code = await navigator.clipboard.readText();
        if (!input.isConnected) return;
        if (!code.trim()) {
          feedback(dialogStatus, 'The clipboard has no text. Paste a save code into the field.');
          return;
        }
        input.value = code;
        input.focus();
        feedback(dialogStatus);
      } catch {
        if (!input.isConnected) return;
        feedback(dialogStatus, 'Clipboard access is unavailable. Paste the code into the field.');
        input.focus();
      }
    });
    showForm({
      title: 'Paste Save Code',
      label: 'Save code',
      input,
      extra: paste,
      submitLabel: 'Review save',
      submit: (code) => reviewImport(Hunter.decodeSave(code)),
    });
  });

  exportButton.addEventListener('click', () => run(() => {
    const blob = new Blob([Hunter.exportJson(save)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = url;
    download.download = 'hunter-system-save.json';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }));

  content.querySelector('#import-json').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const [selected] = file.files;
    file.value = '';
    if (!selected) return;
    try {
      const text = await selected.text();
      if (file.isConnected) reviewImport(Hunter.importJson(text));
    } catch (error) {
      if (file.isConnected) feedback(dialogStatus, error.message, true);
    }
  });
  openDialog('Sync / Backup', content, { trigger, focus: copy });
  if (unreadableSave) feedback(dialogStatus, 'Restore a backup to replace the unreadable local save.', true);
}

for (const id of ['add', 'empty-add']) {
  byId(id).addEventListener('click', (event) => nameDialog(event.currentTarget));
}
byId('starter').addEventListener('click', () => run(() => {
  if (save.skills.length) return;
  const next = Hunter.starterSkills.reduce((state, name) => Hunter.addSkill(state, newSkillId(), name), save);
  commit(next);
  cards.values().next().value.querySelector('button').focus();
}));
byId('sound').addEventListener('click', () => run(() => {
  commit({ ...save, soundEnabled: !save.soundEnabled });
  if (save.soundEnabled) prepareAudio()?.catch(() => {});
}));
byId('backup').addEventListener('click', (event) => openBackup(event.currentTarget));

render();
