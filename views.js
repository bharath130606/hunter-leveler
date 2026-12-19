'use strict';

const HunterViews = (() => {
  const number = new Intl.NumberFormat('en-US');
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  const calendarDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' });
  const monthName = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const rewardNames = {
    level: 'LEVEL UP!',
    rank: 'RANK UP!',
    title: 'NEW TITLE UNLOCKED!',
    daily: 'DAILY QUEST COMPLETE!',
    milestone: 'MILESTONE REACHED!',
    seal: 'MASTERY SEAL UNLOCKED!',
    goal: 'PERSONAL GOAL COMPLETE!',
  };
  const rewardLabels = { level: 'Level', rank: 'Rank', title: 'Title', daily: 'Today', milestone: 'Practice', goal: 'Personal goal', seal: 'Mastery Seal' };

  function el(tag, className = '', text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, handler, className = '') {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function svg(tag, attributes) {
    const node = document.createElementNS(svgNamespace, tag);
    for (const [attribute, value] of Object.entries(attributes)) node.setAttribute(attribute, value);
    return node;
  }

  function icon(name) {
    const graphic = svg('svg', { class: 'icon', 'aria-hidden': 'true' });
    graphic.append(svg('use', { href: '#' + name + '-icon' }));
    return graphic;
  }

  function hours(total) {
    const minutes = BigInt(total);
    const rest = minutes % 60n;
    return number.format(minutes / 60n) + ' h' + (rest ? ' ' + rest + ' m' : '');
  }

  function remaining(total) {
    const minutes = BigInt(total);
    return minutes < 60n ? number.format(minutes) + ' m' : hours(minutes);
  }

  function compactDuration(total) {
    const minutes = BigInt(total);
    const rest = minutes % 60n;
    if (minutes < 60n) return minutes + 'm';
    return number.format(minutes / 60n) + 'h' + (rest ? ' ' + rest + 'm' : '');
  }

  function percent(tenths, fixed = false) {
    const decimal = tenths % 10n;
    return number.format(tenths / 10n) + (decimal || fixed ? '.' + decimal : '') + '%';
  }

  function dateText(date, withYear = false) {
    return (withYear ? fullDate : shortDate).format(new Date(date + 'T00:00:00Z'));
  }

  function dayLabel(date, minutes, partial = false) {
    const label = calendarDate.format(new Date(date + 'T00:00:00Z'));
    const duration = minutes ? compactDuration(minutes) + ' recorded' : partial ? 'Skill practice unknown' : 'No recorded practice';
    return label + ' · ' + duration + (partial ? ' · Some practice has no skill breakdown' : '');
  }

  function field(panel, key, value) {
    const node = panel.querySelector('[data-field="' + key + '"]');
    if (node.textContent !== String(value)) node.textContent = value;
  }

  function meter(node, value, max, description) {
    node.setAttribute('aria-valuemax', max);
    node.setAttribute('aria-valuenow', value);
    node.setAttribute('aria-valuetext', description);
    node.style.setProperty('--fill', Number(value) / Number(max));
  }

  function awakening(total) {
    const next = HunterSystem.nextAwakening(total);
    if (!next) return 'All listed awakenings reached';
    const label = next.rank ?? next.title ?? number.format(next.hours) + ' h milestone';
    return remaining(next.remaining) + ' to ' + label;
  }

  function renderProgress(panel, minutes, xpPerLevel = Hunter.XP_PER_LEVEL) {
    const progress = Hunter.progress(minutes, xpPerLevel);
    const index = Hunter.ranks.findIndex(([, name]) => name === progress.rank);
    const rankId = HunterSystem.rankIds[index];
    const xp = number.format(progress.xpIntoLevel) + ' / ' + number.format(xpPerLevel) + ' XP';
    const level = number.format(progress.level);
    panel.dataset.rank = rankId;
    panel.toggleAttribute('data-wide-level', level.length > 4);
    panel.querySelector('.crest-ref').setAttribute('href', './crests.svg#' + rankId);
    field(panel, 'rank', progress.rank);
    const compactRank = panel.querySelector('.compact-rank');
    if (compactRank) {
      compactRank.textContent = '[' + (rankId === 'monarch' ? 'Monarch' : rankId.toUpperCase()) + ']';
      compactRank.title = progress.rank;
    }
    field(panel, 'title', progress.title);
    field(panel, 'level', level);
    field(panel, 'hours', hours(minutes));
    field(panel, 'xp', xp);
    field(panel, 'next', awakening(minutes));
    meter(panel.querySelector('.xp .meter'), progress.xpIntoLevel, xpPerLevel, xp);
  }

  function codex(save, extra, initialId = '') {
    const view = el('div');
    const picker = el('label', 'field', 'View progression for');
    const select = el('select');
    const overall = el('option', '', 'Overall Hunter');
    overall.value = '';
    select.append(overall);
    for (const skill of save.skills) {
      const option = el('option', '', skill.name);
      option.value = skill.id;
      select.append(option);
    }
    select.value = initialId;
    picker.append(select);
    const content = el('div');
    view.append(picker, content);

    function render() {
      const skill = save.skills.find(({ id }) => id === select.value);
      const minutes = skill ? BigInt(skill.totalMinutes) : Hunter.overallMinutes(save, extra);
      const { titleIndex, rankIndex, nextTitle, nextRank } = HunterSystem.roadmap(minutes);
      const { title } = HunterSystem.titleAt(titleIndex);
      const [, rank] = Hunter.ranks[rankIndex];
      const summary = el('div', 'codex-overview');
      const titlesPanel = el('div');
      const ranksPanel = el('div');
      titlesPanel.append(
        el('h3', '', 'Current title'),
        el('p', '', title),
        el('p', 'view-detail', (titleIndex + 1) + ' / ' + HunterSystem.titleCount + ' unlocked'),
        el('p', 'view-detail', nextTitle
          ? 'Next: ' + nextTitle.title + ' · ' + remaining(nextTitle.minutes - minutes) + ' remaining'
          : 'All titles unlocked'),
      );
      ranksPanel.append(
        el('h3', '', 'Current rank'),
        el('p', '', rank),
        el('p', 'view-detail', nextRank
          ? 'Next: ' + nextRank.rank + ' · ' + remaining(nextRank.minutes - minutes) + ' remaining'
          : 'Highest rank reached'),
      );
      summary.append(titlesPanel, ranksPanel);

      const rankList = el('ol', 'rank-list');
      Hunter.ranks.forEach(([threshold, name], index) => {
        const row = el('li');
        row.dataset.rank = HunterSystem.rankIds[index];
        row.append(el('span', 'rank', name), el('small', '', hours(threshold) + (index === rankIndex ? ' · Current' : '')));
        if (index === rankIndex) row.setAttribute('aria-current', 'true');
        rankList.append(row);
      });
      const drawer = el('details', 'drawer');
      drawer.append(el('summary', '', 'Browse all titles'));
      const titleList = el('ol', 'codex-list');
      titleList.tabIndex = 0;
      titleList.setAttribute('aria-label', 'All Hunter titles');
      let activeRow;
      for (let index = 0; index < HunterSystem.titleCount; index++) {
        const entry = HunterSystem.titleAt(index);
        const row = el('li');
        const state = index === titleIndex ? 'Current' : index < titleIndex ? 'Unlocked' : 'Locked';
        const threshold = remaining(entry.minutes) + ' practice';
        row.append(el('span', '', (index + 1) + '. ' + entry.title), el('small', '', threshold + ' · ' + state));
        if (index === titleIndex) {
          row.setAttribute('aria-current', 'true');
          activeRow = row;
        }
        titleList.append(row);
      }
      drawer.append(titleList);
      drawer.addEventListener('toggle', () => {
        if (drawer.open) titleList.scrollTop += activeRow.getBoundingClientRect().top - titleList.getBoundingClientRect().top;
      });
      content.replaceChildren(summary, el('h3', '', 'Rank Roadmap'), rankList, drawer);
    }

    select.addEventListener('change', render);
    render();
    return view;
  }

  function records(extra, today) {
    const profile = HunterSystem.records(extra, today);
    const list = el('dl', 'record-list');
    const days = (count) => number.format(count) + (count === 1 ? ' day' : ' days');
    for (const [label, value, date] of [
      ['Current streak', days(profile.current)], ['Longest streak', days(profile.longest)],
      ['Active days', days(profile.active)], ['Best practice day', profile.best ? hours(profile.best.minutes) : 'No activity', profile.best?.date],
    ]) {
      const row = el('div');
      const detail = el('dd', '', value);
      if (date) {
        const time = el('time', '', dateText(date, true));
        time.dateTime = date;
        detail.append(time);
      }
      row.append(el('dt', '', label), detail);
      list.append(row);
    }
    const view = el('div');
    view.append(el('p', 'view-detail', 'Records use practice logged with daily tracking. Each day follows your local calendar.'), list);
    return view;
  }

  function battleReport(date, activity, names, eligible) {
    const { total, contributions, unattributed, target } = activity;
    const time = el('time', '', calendarDate.format(new Date(date + 'T00:00:00Z')));
    time.dateTime = date;
    const details = el('dl', 'battle-details');
    function row(label, value) {
      const name = el('dt', '', label);
      name.dir = 'auto';
      details.append(name, el('dd', '', value));
    }
    for (const [id, minutes] of contributions) row(names.get(id) ?? 'Deleted skill', compactDuration(minutes));
    if (unattributed) row('Unattributed practice', compactDuration(unattributed));
    if (eligible !== total) row('Daily Quest eligible', compactDuration(eligible));
    row('Daily target', target === null ? 'Unknown' : compactDuration(target));
    if (target !== null) {
      const completion = HunterSystem.dailyCompletion(eligible, BigInt(target));
      row('Completion', percent(completion.percent) + (completion.reached ? ' · Reached' : ' · Below target'));
    }
    return { time, total: el('strong', '', 'Total practice: ' + compactDuration(total)), details };
  }

  function calendar(save, extra, today, initialSkill = '', initialDate = today) {
    const node = el('section', 'hunter-calendar');
    const picker = el('label', 'field calendar-picker', 'Activity for');
    const select = el('select');
    const names = new Map(save.skills.map(({ id, name }) => [id, name]));
    for (const [id, name] of [['', 'Overall Hunter'], ...names]) {
      const option = el('option', '', name);
      option.value = id;
      select.append(option);
    }
    select.value = names.has(initialSkill) ? initialSkill : '';
    picker.append(select);
    const header = el('div', 'calendar-heading');
    header.append(el('h3', '', 'Hunter Calendar'), picker);

    const dates = HunterSystem.datesEnding(today, 365);
    const activity = dates.map((date) => HunterSystem.activity(extra, date));
    const offset = (HunterSystem.weekday(dates[0]) + 6) % 7;
    const weekCount = Math.ceil((dates.length + offset) / 7);
    const scroller = el('div', 'calendar-scroll');
    const grid = el('div', 'calendar-grid');
    grid.style.setProperty('--weeks', weekCount);
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Daily practice calendar. Use arrow keys to move between days.');
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((day, index) => {
      const label = el('span', 'calendar-weekday', day);
      label.style.gridRow = index + 2;
      label.setAttribute('aria-hidden', 'true');
      grid.append(label);
    });
    const cells = dates.map((date, index) => {
      const day = index + offset;
      const column = (day - day % 7) / 7 + 2;
      if (date.endsWith('-01') || (index === 0 && date.slice(0, 7) === dates[7].slice(0, 7))) {
        const month = el('span', 'calendar-month', monthName.format(new Date(date + 'T00:00:00Z')));
        month.style.gridColumn = Math.min(column, weekCount) + ' / span 2';
        month.setAttribute('aria-hidden', 'true');
        grid.append(month);
      }
      const cell = button('', () => selectDay(index), 'activity-cell calendar-day');
      cell.dataset.date = date;
      cell.style.gridColumn = column;
      cell.style.gridRow = day % 7 + 2;
      cell.tabIndex = -1;
      cell.setAttribute('aria-pressed', 'false');
      if (date === today) cell.setAttribute('aria-current', 'date');
      grid.append(cell);
      return cell;
    });
    scroller.append(grid);

    const legend = el('div', 'calendar-legend');
    const legendScale = el('div', 'legend-scale', 'Less');
    for (let level = 0; level <= 4; level++) {
      const sample = el('span', 'activity-cell');
      sample.dataset.intensity = level;
      sample.setAttribute('aria-hidden', 'true');
      legendScale.append(sample);
    }
    legendScale.append('More');
    const unavailable = el('span', 'legacy-legend', 'Partial or missing skill history');
    legend.append(legendScale, unavailable);
    const report = el('section', 'battle-report');
    const reportBody = el('div');
    const selectedSummary = el('div', 'battle-summary');
    selectedSummary.setAttribute('aria-live', 'polite');
    selectedSummary.setAttribute('aria-atomic', 'true');
    report.append(el('h3', 'panel-label', '[ DAILY BATTLE REPORT ]'), selectedSummary, reportBody);
    node.append(header, scroller, legend,
      el('p', 'view-detail', 'Intensity follows the recorded daily target, with a 120m scale for dates without a target.'), report);

    let selected = dates.length - 1;
    function selectDay(index) {
      cells[selected].tabIndex = -1;
      cells[selected].setAttribute('aria-pressed', 'false');
      selected = index;
      cells[index].tabIndex = 0;
      cells[index].setAttribute('aria-pressed', 'true');
      const { time, total, details } = battleReport(dates[index], activity[index], names, HunterSystem.questMinutes(extra, dates[index]));
      selectedSummary.replaceChildren(time, total);
      reportBody.replaceChildren(details);
    }
    function renderFilter() {
      const filter = select.value;
      unavailable.hidden = !filter;
      cells.forEach((cell, index) => {
        const { total, target, unattributed } = activity[index];
        const minutes = filter ? HunterSystem.skillDayMinutes(extra, dates[index], filter) : total;
        const partial = Boolean(filter && unattributed);
        const label = dayLabel(dates[index], minutes, partial);
        cell.title = label;
        cell.setAttribute('aria-label', label);
        cell.dataset.intensity = HunterSystem.intensity(minutes, target);
        cell.toggleAttribute('data-partial', partial);
      });
    }
    grid.addEventListener('keydown', (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
      if (step === undefined && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? dates.length - 1
        : Math.min(dates.length - 1, Math.max(0, selected + step));
      selectDay(index);
      cells[index].focus();
    });
    select.addEventListener('change', renderFilter);
    const initialIndex = dates.indexOf(initialDate);
    selectDay(initialIndex === -1 ? selected : initialIndex);
    renderFilter();
    return {
      node, select, selected: () => cells[selected],
      reveal() { scroller.scrollLeft = cells[selected].offsetLeft - scroller.clientWidth + 40; },
    };
  }

  function radar(top) {
    const graph = svg('svg', {
      viewBox: '0 0 280 250', class: 'mastery-plot', role: 'img',
      'aria-label': 'Radar chart for the ' + top.length + ' most practiced skills, scaled to the largest total',
    });
    const point = (index, radius) => {
      const angle = index * Math.PI * 2 / top.length - Math.PI / 2;
      return [140 + radius * Math.cos(angle), 125 + radius * Math.sin(angle)];
    };
    const polygon = (radius) => top.map((_, index) => point(index, radius).join(',')).join(' ');
    for (const radius of [22, 44, 66, 88]) {
      graph.append(svg('polygon', { points: polygon(radius), fill: 'none', stroke: 'var(--strong-line)', 'stroke-opacity': '.66' }));
    }
    top.forEach((_, index) => {
      const [x, y] = point(index, 88);
      graph.append(svg('line', { x1: '140', y1: '125', x2: x, y2: y, stroke: 'var(--line)' }));
    });
    const values = top.map((skill, index) => point(index, 88 * skill.totalMinutes / top[0].totalMinutes));
    graph.append(svg('polygon', {
      points: values.map((value) => value.join(',')).join(' '), fill: 'currentColor',
      'fill-opacity': '.27', stroke: 'currentColor', 'stroke-width': '1.4',
    }));
    values.forEach(([x, y], index) => {
      const [labelX, labelY] = point(index, 109);
      const label = svg('text', { x: labelX, y: labelY, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      label.textContent = index + 1;
      graph.append(svg('circle', { cx: x, cy: y, r: '3', fill: 'currentColor' }), label);
    });
    return graph;
  }

  function mastery(save, extra) {
    const view = el('div');
    const total = Hunter.overallMinutes(save, extra);
    const skills = save.skills.filter(({ id }) => Hunter.included(extra, id)).sort((a, b) => b.totalMinutes - a.totalMinutes);
    const practiced = skills.filter(({ totalMinutes }) => totalMinutes > 0);
    const top = practiced.slice(0, 6);
    view.append(el('h3', '', 'Hunter Power Distribution'), el('p', 'view-detail', 'Share of eligible lifetime practice, including archived skills.'));
    if (top.length >= 3) {
      view.append(radar(top), el('p', 'view-detail mastery-legend', 'The chart shows up to six skills. The outer ring matches the highest practice total.'));
    }
    if (!total) view.append(el('p', 'view-detail mastery-legend', 'Log practice to build your breakdown.'));
    const list = el('ol', 'mastery-list');
    skills.forEach((skill, index) => {
      const minutes = BigInt(skill.totalMinutes);
      const tenths = HunterSystem.percentTenths(minutes, total);
      const share = tenths === 0n && minutes > 0n ? '<0.1%' : percent(tenths, true);
      const row = el('li');
      const name = el('bdi', '', skill.name);
      const label = el('span', 'mastery-name');
      if (top.length >= 3 && index < top.length) label.append(el('small', '', (index + 1) + '. '));
      label.append(name);
      const value = el('span', 'mastery-value');
      value.append(el('span', '', hours(minutes)), el('strong', '', share));
      const rail = el('span', 'meter');
      rail.setAttribute('aria-hidden', 'true');
      rail.style.setProperty('--fill', total ? Number(minutes) / Number(total) : 0);
      rail.append(el('span', 'meter-fill'));
      row.append(label, value, rail);
      list.append(row);
    });
    view.append(seals(total), list);
    return view;
  }

  function seals(total) {
    const count = HunterSystem.sealCount(total);
    const group = el('div', 'seals');
    group.append(el('p', 'view-detail', 'Mastery Seals · ' + count + ' / 10'));
    for (let index = 1; index <= count; index++) {
      const mark = svg('svg', { viewBox: '0 0 36 36', role: 'img', 'aria-label': 'Mastery Seal ' + index + ', ' + index + ',000 hours' });
      const sides = 3 + (index - 1) % 5;
      const points = Array.from({ length: sides }, (_, n) => {
        const angle = Math.PI * 2 * n / sides - Math.PI / 2;
        return (18 + 14 * Math.cos(angle)) + ',' + (18 + 14 * Math.sin(angle));
      }).join(' ');
      mark.append(svg('polygon', { points }), svg('path', { d: 'M18 9l5 10-5 6-5-6zM18 9v16' }));
      if (index > 5) mark.append(svg('circle', { cx: 18, cy: 18, r: 16 }));
      group.append(mark);
    }
    return group;
  }

  function journey(save, extra) {
    const list = el('ol', 'journey');
    const names = new Map(save.skills.map(({ id, name }) => [id, name]));
    for (const [key, date] of Object.entries(extra.journey ?? {}).sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))) {
      const index = Number(key.slice(1));
      const label = key.startsWith('g:') ? 'First personal goal · ' + (names.get(key.slice(2)) ?? 'Deleted skill')
        : key[0] === 'r' ? Hunter.ranks[index][1] : key[0] === 't' ? HunterSystem.titleAt(index).title : 'Mastery Seal ' + index;
      list.append(el('li', '', dateText(date, true) + ' · ' + label));
    }
    return list.childElementCount ? list : el('p', 'view-detail', 'New rank, title, seal and first goal dates will appear here.');
  }

  function rewardContent(reward, skillName) {
    const content = el('div', 'rewards');
    const targets = { skill: skillName, overall: 'Overall Hunter', daily: 'Daily Quest' };
    for (const [target, name] of Object.entries(targets)) {
      const events = reward.events.filter((event) => event.target === target);
      if (!events.length) continue;
      const section = el('section', 'reward-target');
      const heading = el('h3', '', name);
      heading.dir = 'auto';
      section.append(heading);
      for (const event of events) {
        const { kind, from, to } = event;
        const line = el('p');
        const format = ['daily', 'milestone', 'goal'].includes(kind) ? hours : kind === 'level' ? number.format : String;
        line.append(el('strong', '', rewardLabels[kind]), format(from) + ' → ' + format(to));
        if (kind === 'daily') line.append(' · ' + hours(event.goal) + ' target');
        if (kind === 'milestone') line.append(' · ' + number.format(event.hours) + ' h milestone');
        section.append(line);
      }
      content.append(section);
    }
    return content;
  }

  return {
    el, button, icon, number, hours, remaining, compactDuration, percent, dayLabel, dateText,
    field, meter, renderProgress, codex, records, calendar, mastery, seals, journey, rewardNames, rewardContent,
  };
})();
