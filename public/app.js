const calendarState = {
  selectedDateKey: null,
  scheduleMap: new Map(),
  data: null,
  mode: 'week',
  filterType: 'all',
  monthFilter: { from: '', to: '' },
  personFilter: '',
  ageFilter: 'all'
};

function taiwanCurrentMonth() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}`;
}

function parseTaiwaneseDate(dateStr) {
  const parts = dateStr.split('/');
  const year = 1911 + parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  return new Date(year, month, day);
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatReadableDate(date) {
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

function getWeekRange(referenceDate) {
  const date = new Date(referenceDate);
  const day = date.getDay();
  const start = new Date(date);
  start.setDate(date.getDate() - day);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start, end };
}

function getWeekColumnInfos(visibleColumnInfos) {
  return visibleColumnInfos;
}

function renderWeekView(visibleColumnInfos, data) {
  const weekViewContainer = document.getElementById('week-view-container');
  weekViewContainer.innerHTML = '';
  const weekInfos = getWeekColumnInfos(visibleColumnInfos);

  const grid = document.createElement('div');
  grid.className = 'week-view-grid';

  const rows = Array.isArray(data.rows) ? data.rows : [];
  const preSchoolServants = findRow(rows, row => /學齡前.*服事者/.test(row.group));
  const schoolAgeServants = findRow(rows, row => /學齡(?!前).*服事者/.test(row.group));
  const preSchoolContent = findRow(rows, row => /學齡前.*課程/.test(row.group) || /學齡前.*詩歌/.test(row.group));
  const schoolAgeContent = findRow(rows, row => /^(?!.*前).*學齡.*課程/.test(row.group));

  weekInfos.forEach((info) => {
    const date = parseTaiwaneseDate(info.date);
    const key = formatDateKey(date);
    const eventMeta = getEventMetaForColumn(data, info.index);
    const card = document.createElement('article');
    card.className = 'week-day-card';

    const header = document.createElement('div');
    header.className = 'week-day-header';
    const dateInfo = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'week-day-title';
    title.textContent = formatReadableDate(date);
    const dayLabel = document.createElement('div');
    dayLabel.className = 'week-day-label';
    dayLabel.textContent = ['日','一','二','三','四','五','六'][date.getDay()];
    dateInfo.append(title, dayLabel);
    const eventTag = document.createElement('div');
    eventTag.className = `event-tag event-tag-${eventMeta.id}`;
    eventTag.textContent = eventMeta.name;
    styleEventTag(eventTag, eventMeta);
    header.append(dateInfo, eventTag);
    card.appendChild(header);

    const sections = [
      {
        title: '學齡前人位與教材',
        text: getCombinedAgeText(data, info.index, 'preschool', preSchoolServants, preSchoolContent)
      },
      {
        title: '學齡人位與教材',
        text: getCombinedAgeText(data, info.index, 'school', schoolAgeServants, schoolAgeContent)
      }
    ];

    sections.forEach(section => {
      const sectionEl = document.createElement('div');
      sectionEl.className = 'week-day-section';
      sectionEl.innerHTML = `<h3>${section.title}</h3><div class="week-day-text">${section.text || '尚無資料'}</div>`;
      card.appendChild(sectionEl);
    });

    grid.appendChild(card);
  });

  weekViewContainer.appendChild(grid);
}

function groupColumnInfosByMonth(visibleColumnInfos) {
  const groups = new Map();

  visibleColumnInfos.forEach(info => {
    const date = parseTaiwaneseDate(info.date);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (!groups.has(key)) {
      groups.set(key, { year, month, infos: [] });
    }
    groups.get(key).infos.push(info);
  });

  return Array.from(groups.values()).sort((a, b) => a.year - b.year || a.month - b.month);
}

function renderView(visibleColumnInfos, data) {
  const mode = calendarState.mode;
  const calendarContainer = document.getElementById('calendar-container');
  const weekViewContainer = document.getElementById('week-view-container');

  if (mode === 'week') {
    calendarContainer.classList.add('hidden');
    weekViewContainer.classList.remove('hidden');
    renderWeekView(visibleColumnInfos, data);
  } else {
    calendarContainer.classList.remove('hidden');
    weekViewContainer.classList.add('hidden');
    renderCalendar(visibleColumnInfos, data);
  }
}

function getCellText(row, index) {
  if (!row || !Array.isArray(row.cells) || row.cells.length === 0) {
    return '';
  }

  const cells = row.cells;
  const wrappedIndex = index % cells.length;
  const cell = cells[wrappedIndex];
  return cell && cell.text ? cell.text.trim().replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])).replace(/\n/g, '<br>') : '';
}

function getLessonMaterialText(data, index) {
  const legacyId = data.lessonAssignments?.[index];
  const material = data.materials?.find(item => item.id === legacyId);
  if (!material) return '';
  return [
    ['story', '故事', material.story],
    ['song', '詩歌', material.song],
    ['scripture', '經節', material.scripture]
  ].filter(([, , value]) => value).map(([kind, label, value]) =>
    `<div class="material-tag-row"><span class="material-tag material-tag-${kind}">${label}</span><span class="material-tag-text">${escapeScheduleText(value)}</span></div>`
  ).join('');
}

function getAgeLessonMaterialText(data, index, age) {
  const assignments = age === 'preschool' ? data.preschoolLessonAssignments : data.schoolLessonAssignments;
  let materialId = assignments?.[index];
  if (!materialId) {
    const legacyId = data.lessonAssignments?.[index];
    const legacy = data.materials?.find(item => item.id === legacyId);
    if (legacy && (legacy.age || 'preschool') === age) materialId = legacyId;
  }
  const material = data.materials?.find(item => item.id === materialId);
  if (!material) return '';
  return [
    ['story', '故事', material.story],
    ['song', '詩歌', material.song],
    ['scripture', '經節', material.scripture]
  ].filter(([, , value]) => value).map(([kind, label, value]) =>
    `<div class="material-tag-row"><span class="material-tag material-tag-${kind}">${label}</span><span class="material-tag-text">${escapeScheduleText(value)}</span></div>`
  ).join('');
}

function getCombinedAgeText(data, index, age, servants, content) {
  const personText = getCellText(servants, index);
  const materialText = getAgeLessonMaterialText(data, index, age);
  const fallbackText = materialText ? '' : getCellText(content, index);
  let html = '';
  if (personText) {
    html += `<div class="combined-age-person">${personText}</div>`;
  }
  if (materialText) {
    html += `${personText ? '<div class="combined-age-divider"></div>' : ''}<div class="combined-age-material">${materialText}</div>`;
  } else if (fallbackText) {
    html += `${personText ? '<div class="combined-age-divider"></div>' : ''}<div class="combined-age-fallback">${fallbackText}</div>`;
  }
  return html;
}

function findRow(rows, matcher) {
  return (Array.isArray(rows) ? rows.find(matcher) : undefined);
}

function renderCalendar(visibleColumnInfos, data) {
  calendarState.data = data;
  calendarState.scheduleMap.clear();
  const calendarContainer = document.getElementById('calendar-container');
  const detailPanel = document.getElementById('calendar-detail');
  detailPanel.classList.add('hidden');

  visibleColumnInfos.forEach((info) => {
    const date = parseTaiwaneseDate(info.date);
    const key = formatDateKey(date);
    calendarState.scheduleMap.set(key, {
      index: info.index,
      date,
      eventMeta: getEventMetaForColumn(data, info.index)
    });
  });

  calendarContainer.innerHTML = '';
  const monthGroups = groupColumnInfosByMonth(visibleColumnInfos);
  const weekdayLabels = ['日', '一', '二', '三', '四', '五', '六'];

  monthGroups.forEach((group) => {
    const monthBlock = document.createElement('section');
    monthBlock.className = 'month-block';

    const title = document.createElement('div');
    title.className = 'month-title';
    title.textContent = `${group.year} 年 ${group.month} 月`;
    monthBlock.appendChild(title);

    const weekdayRow = document.createElement('div');
    weekdayRow.className = 'calendar-weekdays';
    weekdayLabels.forEach((label) => {
      const weekdayCell = document.createElement('div');
      weekdayCell.className = 'weekday';
      weekdayCell.textContent = label;
      weekdayRow.appendChild(weekdayCell);
    });
    monthBlock.appendChild(weekdayRow);

    const monthGrid = document.createElement('div');
    monthGrid.className = 'month-grid';

    const firstDay = new Date(group.year, group.month - 1, 1);
    const daysInMonth = new Date(group.year, group.month, 0).getDate();

    for (let i = 0; i < firstDay.getDay(); i += 1) {
      const filler = document.createElement('div');
      filler.className = 'day-cell empty';
      monthGrid.appendChild(filler);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(group.year, group.month - 1, day);
      const key = formatDateKey(date);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell';
      cell.dataset.dateKey = key;
      cell.innerHTML = `<div class="date-number">${day}</div>`;

      if (calendarState.scheduleMap.has(key)) {
        const scheduleMeta = calendarState.scheduleMap.get(key);
        const eventTag = document.createElement('div');
        eventTag.className = `event-tag event-tag-${scheduleMeta.eventMeta.id}`;
        eventTag.textContent = scheduleMeta.eventMeta.name;
        styleEventTag(eventTag, scheduleMeta.eventMeta);
        cell.appendChild(eventTag);
        cell.classList.add('event', `event-${scheduleMeta.eventMeta.id}`);
        cell.style.backgroundColor = `${scheduleMeta.eventMeta.color}18`;
        cell.style.borderColor = `${scheduleMeta.eventMeta.color}80`;
        cell.addEventListener('click', () => showScheduleDetail(key));
        if (calendarState.selectedDateKey === key) {
          cell.classList.add('selected');
        }
      } else {
        cell.classList.add('no-event');
        cell.disabled = true;
      }

      monthGrid.appendChild(cell);
    }

    monthBlock.appendChild(monthGrid);
    calendarContainer.appendChild(monthBlock);
  });
}

function getEventMetaForColumn(data, index) {
  const tags = Array.isArray(data.tags) ? data.tags : [];
  const assignedId = data.eventTags?.[index];
  const assignedTag = tags.find(tag => tag.id === assignedId);
  if (assignedTag) return assignedTag;

  const rows = Array.isArray(data.rows) ? data.rows : [];
  const categories = [
    { id: 'science', patterns: ['科學體驗營', '科學營'] },
    { id: 'friends', patterns: ['朋友日'] },
    { id: 'character', patterns: ['兒童品格園', '品格園'] },
    { id: 'gathering', patterns: ['全召會集中主日聚會'] }
  ];

  for (const category of categories) {
    const found = rows.some(row => {
      const cell = row.cells && row.cells[index];
      return cell && cell.text && category.patterns.some(pattern => cell.text.includes(pattern));
    });
    if (found) {
      return tags.find(tag => tag.id === category.id) || {
        id: category.id,
        name: getEventLabel(category.id),
        color: '#3b82f6'
      };
    }
  }

  return tags.find(tag => tag.id === 'children') || { id: 'children', name: '主日兒童', color: '#3b82f6' };
}

function getEventTypeForColumn(data, index) {
  return getEventMetaForColumn(data, index).id;
}

function styleEventTag(element, meta) {
  element.style.backgroundColor = `${meta.color}2e`;
  element.style.color = meta.color;
}

function getEventLabel(type) {
  switch (type) {
    case 'science':
      return '科學營';
    case 'friends':
      return '朋友日';
    case 'gathering':
      return '集中主日';
    case 'character':
      return '品格園';
    default:
      return '兒童主日';
  }
}

function showScheduleDetail(dateKey) {
  const detailPanel = document.getElementById('calendar-detail');
  const scheduleEntry = calendarState.scheduleMap.get(dateKey);

  if (!scheduleEntry || !calendarState.data) {
    detailPanel.innerHTML = '<div class="detail-empty">請點選日曆中的活動查看詳情。</div>';
    document.getElementById('calendar-modal-overlay').classList.remove('hidden');
    document.getElementById('calendar-modal-close').focus();
    return;
  }

  calendarState.selectedDateKey = dateKey;
  document.querySelectorAll('.day-cell.event').forEach((cell) => {
    cell.classList.toggle('selected', cell.dataset.dateKey === dateKey);
  });

  const date = scheduleEntry.date;
  const index = scheduleEntry.index;
  const dateText = formatReadableDate(date);
  const eventLabel = scheduleEntry.eventMeta.name;
  const rows = Array.isArray(calendarState.data.rows) ? calendarState.data.rows : [];
  const preSchoolServants = findRow(rows, row => /學齡前.*服事者/.test(row.group));
  const schoolAgeServants = findRow(rows, row => /學齡(?!前).*服事者/.test(row.group));
  const preSchoolContent = findRow(rows, row => /學齡前.*課程/.test(row.group) || /學齡前.*詩歌/.test(row.group));
  const schoolAgeContent = findRow(rows, row => /^(?!.*前).*學齡.*課程/.test(row.group));

  const sections = [
    {
      title: '學齡前人位與教材',
      text: getCombinedAgeText(calendarState.data, index, 'preschool', preSchoolServants, preSchoolContent)
    },
    {
      title: '學齡人位與教材',
      text: getCombinedAgeText(calendarState.data, index, 'school', schoolAgeServants, schoolAgeContent)
    }
  ];

  detailPanel.innerHTML = `
    <div class="detail-header">${dateText} - ${escapeScheduleText(eventLabel)} 詳情</div>
    ${sections.map(section => `
      <section class="detail-section">
        <h3>${section.title}</h3>
        <div class="detail-item">${section.text || '尚無資料'}</div>
      </section>
    `).join('')}
  `;

  document.getElementById('calendar-modal-overlay').classList.remove('hidden');
  detailPanel.classList.remove('hidden');
  document.getElementById('calendar-modal-close').focus();
}

function escapeScheduleText(text) {
  return String(text).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

function getVisibleColumnInfos(data) {
  const allColumns = Array.isArray(data.columns) ? data.columns : [];

  return allColumns.map((date, index) => ({ date, index }));
}

function parseServingPeople(text) {
  return String(text || '').split(/\r?\n/).flatMap(line => {
    const trimmed = line.trim();
    if (!trimmed) return [];
    const slashIndex = trimmed.lastIndexOf('/');
    const names = (slashIndex === -1 ? trimmed : trimmed.slice(slashIndex + 1)).trim();
    return names.split(/[、,，]/).map(name => name.trim()).filter(Boolean);
  });
}

function getRosterPeople(data) {
  const groups = data.rosterGroups || {};
  const people = new Set();
  for (const role of ['preschool', 'school']) {
    for (const group of groups[role] || []) {
      parseServingPeople(typeof group === 'string' ? group : group.text).forEach(name => people.add(name));
    }
  }
  return Array.from(people).sort((left, right) => left.localeCompare(right, 'zh-TW'));
}

function getColumnServingPeople(data, index) {
  const rows = Array.isArray(data.rows) ? data.rows : [];
  return rows
    .filter(row => /(學齡前.*服事者|學齡(?!前).*服事者)/.test(row.group))
    .flatMap(row => parseServingPeople(row.cells?.[index]?.text));
}

function applyFilterToColumns(visibleColumnInfos, data, filterType, monthFilter, ageFilter, personFilter) {
  const monthFrom = monthFilter && typeof monthFilter === 'object' ? monthFilter.from : '';
  const monthTo = monthFilter && typeof monthFilter === 'object' ? monthFilter.to : '';
  const hasActiveFilter = filterType !== 'all' || Boolean(monthFrom) || Boolean(monthTo) || ageFilter !== 'all' || Boolean(personFilter);
  const allInfos = visibleColumnInfos.map(info => ({
    ...info,
    jsDate: parseTaiwaneseDate(info.date)
  }));

  let baseInfos = allInfos;
  if (!hasActiveFilter) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const upcomingInfos = allInfos.filter(info => info.jsDate >= today);
    if (upcomingInfos.length === 0) {
      baseInfos = allInfos;
    } else {
      const firstUpcomingDate = upcomingInfos[0].jsDate;
      const weekStart = new Date(firstUpcomingDate);
      const day = weekStart.getDay();
      weekStart.setDate(weekStart.getDate() - day);

      if (window.matchMedia('(max-width: 800px)').matches) {
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekEnd.getDate() + 14);
        baseInfos = upcomingInfos.filter(info => info.jsDate >= weekStart && info.jsDate < weekEnd);
      } else {
        baseInfos = upcomingInfos.filter(info => info.jsDate >= weekStart);
      }
    }
  }

  return baseInfos.filter(info => {
    // Event type filter
    if (filterType && filterType !== 'all') {
      if (getEventTypeForColumn(data, info.index) !== filterType) {
        return false;
      }
    }

    // Year-month range filter
    if (monthFrom || monthTo) {
      const date = parseTaiwaneseDate(info.date);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      if (monthFrom && monthKey < monthFrom) return false;
      if (monthTo && monthKey > monthTo) return false;
    }

    // Age filter
    if (ageFilter && ageFilter !== 'all') {
      const rows = Array.isArray(data.rows) ? data.rows : [];
      let hasContent = false;

      if (ageFilter === 'preschool') {
        hasContent = rows.some(row =>
          (/(學齡前.*服事者|學齡前.*(?:課程|詩歌))/).test(row.group) &&
          getCellText(row, info.index)
        );
      } else if (ageFilter === 'school') {
        hasContent = rows.some(row =>
          (/^(?!.*前).*學齡.*(?:服事者|課程|詩歌)/).test(row.group) &&
          getCellText(row, info.index)
        );
      }

      if (!hasContent) {
        return false;
      }
    }

    if (personFilter && !getColumnServingPeople(data, info.index).includes(personFilter)) {
      return false;
    }

    return true;
  }).map(info => ({ date: info.date, index: info.index }));
}

async function loadSchedule() {
  try {
    let response = await fetch('/api/schedule', { cache: 'no-store' });
    
    if (!response.ok) {
      throw new Error(`讀取失敗：${response.status}`);
    }

    const data = await response.json();
    calendarState.data = data;
    calendarState.selectedDateKey = null;
    calendarState.filterType = calendarState.filterType || 'all';
    calendarState.monthFilter = calendarState.monthFilter || { from: '', to: '' };
    calendarState.ageFilter = calendarState.ageFilter || 'all';
    const people = getRosterPeople(data);
    const personSelect = document.getElementById('person-select');
    personSelect.replaceChildren(new Option('服事者：全部', ''));
    for (const person of people) {
      personSelect.add(new Option(`服事者：${person}`, person));
    }
    calendarState.personFilter = people.includes(calendarState.personFilter) ? calendarState.personFilter : '';
    personSelect.value = calendarState.personFilter;
    const filterSelect = document.getElementById('filter-select');
    const selectedFilter = calendarState.filterType;
    filterSelect.replaceChildren(new Option('活動：全部', 'all'));
    for (const tag of data.tags || []) {
      filterSelect.add(new Option(tag.name, tag.id));
    }
    calendarState.filterType = (data.tags || []).some(tag => tag.id === selectedFilter) ? selectedFilter : 'all';
    filterSelect.value = calendarState.filterType;

    document.getElementById('page-title').textContent = data.title;

    const notesElement = document.getElementById('page-notes');
    notesElement.replaceChildren();
    for (const note of Array.isArray(data.notes) ? data.notes : []) {
      if (/<a\b/i.test(note)) continue;
      const line = document.createElement('div');
      line.textContent = note;
      notesElement.append(line);
    }
    const ageLabels = { preschool: '幼兒', school: '學齡' };
    for (const age of ['preschool', 'school']) {
      const ageLinks = (data.courseLinks || []).filter(link => link.age === age);
      if (!ageLinks.length) continue;
      const section = document.createElement('div');
      const heading = document.createElement('strong');
      heading.textContent = `${ageLabels[age]}：`;
      section.append(heading);
      ageLinks.forEach(link => {
        let url;
        try {
          url = new URL(link.url, window.location.href);
        } catch {
          return;
        }
        if (!['http:', 'https:'].includes(url.protocol)) return;
        const anchor = document.createElement('a');
        anchor.href = url.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = link.title;
        section.append(' ', anchor);
      });
      notesElement.append(section);
    }

    const versionElement = document.getElementById('version-info');
    if (data.version && data.lastUpdated) {
      versionElement.textContent = `版本: ${data.version} | 最後更新: ${new Date(data.lastUpdated).toLocaleString('zh-TW')}`;
    } else {
      versionElement.textContent = '';
    }

    const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(data), data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
    renderView(visibleColumnInfos, data);
  } catch (error) {
    console.error(error);
    document.getElementById('week-view-container').innerHTML = document.getElementById('calendar-container').innerHTML =
      `<div style="padding:16px;color:red;">資料載入失敗，請重新載入。</div>`;
  }
}

document.getElementById('reload-btn').addEventListener('click', loadSchedule);
document.getElementById('view-mode-select').addEventListener('change', (event) => {
  calendarState.mode = event.target.value;
  if (calendarState.data) {
    const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
    renderView(visibleColumnInfos, calendarState.data);
  }
});

document.getElementById('filter-select').addEventListener('change', (event) => {
  calendarState.filterType = event.target.value;
  if (calendarState.data) {
    const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
    renderView(visibleColumnInfos, calendarState.data);
  }
});

function updateMonthRangeFilter() {
  calendarState.monthFilter = {
    from: document.getElementById('month-from').value,
    to: document.getElementById('month-to').value
  };
  if (calendarState.data) {
    const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
    renderView(visibleColumnInfos, calendarState.data);
  }
}

document.getElementById('month-from').addEventListener('change', updateMonthRangeFilter);
document.getElementById('month-to').addEventListener('change', updateMonthRangeFilter);

document.getElementById('person-select').addEventListener('change', (event) => {
  calendarState.personFilter = event.target.value;
  if (calendarState.data) {
    const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
    renderView(visibleColumnInfos, calendarState.data);
  }
});

const mobileScheduleMedia = window.matchMedia('(max-width: 800px)');
const mobileViewLabel = document.querySelector('#view-mode-select option[value="week"]');
function updateMobileViewLabel() {
  if (mobileViewLabel) mobileViewLabel.textContent = mobileScheduleMedia.matches ? '近兩週列表' : '本週列表';
}
updateMobileViewLabel();
if (typeof mobileScheduleMedia.addEventListener === 'function') {
  mobileScheduleMedia.addEventListener('change', () => {
    updateMobileViewLabel();
    if (calendarState.data) {
      const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
      renderView(visibleColumnInfos, calendarState.data);
    }
  });
}

// document.getElementById('age-select').addEventListener('change', (event) => {
//   calendarState.ageFilter = event.target.value;
//   if (calendarState.data) {
//     const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter);
//     renderView(visibleColumnInfos, calendarState.data);
//   }
// });

function closeCalendarModal() {
  document.getElementById('calendar-modal-overlay').classList.add('hidden');
  const selectedCell = document.querySelector('.day-cell.selected');
  if (selectedCell) selectedCell.focus();
}

document.getElementById('calendar-modal-close').addEventListener('click', closeCalendarModal);

document.getElementById('calendar-modal-overlay').addEventListener('click', (event) => {
  if (event.target === event.currentTarget) {
    closeCalendarModal();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !document.getElementById('calendar-modal-overlay').classList.contains('hidden')) {
    closeCalendarModal();
  }
});

// Toggle filters container
document.getElementById('toggle-filters-btn').addEventListener('click', () => {
  const filtersContainer = document.getElementById('filters-container');
  const isExpanded = filtersContainer.classList.toggle('hidden') === false;
  document.getElementById('toggle-filters-btn').setAttribute('aria-expanded', String(isExpanded));
});

// Toggle notes
document.getElementById('toggle-notes-btn').addEventListener('click', () => {
  const notesElement = document.getElementById('page-notes');
  const isExpanded = notesElement.classList.toggle('hidden') === false;
  document.getElementById('toggle-notes-btn').setAttribute('aria-expanded', String(isExpanded));
});

// Export visible columns to Excel
function exportToExcel() {
  if (!calendarState.data) {
    alert('資料尚未載入，無法匯出。');
    return;
  }

  const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
  if (!visibleColumnInfos || visibleColumnInfos.length === 0) {
    alert('目前沒有可匯出的欄位（篩選後無結果）。');
    return;
  }

  const rows = Array.isArray(calendarState.data.rows) ? calendarState.data.rows : [];
  const preSchoolServants = findRow(rows, row => /學齡前.*服事者/.test(row.group));
  const schoolAgeServants = findRow(rows, row => /學齡(?!前).*服事者/.test(row.group));
  const preSchoolContent = findRow(rows, row => /學齡前.*課程/.test(row.group) || /學齡前.*詩歌/.test(row.group));
  const schoolAgeContent = findRow(rows, row => /^(?!.*前).*學齡.*課程/.test(row.group));

  const aoa = [];
  // 第一列：日期
  aoa.push(visibleColumnInfos.map(info => formatReadableDate(parseTaiwaneseDate(info.date))));
  // 服事者（放在上面）
  aoa.push(visibleColumnInfos.map(info => sanitize(getCellText(preSchoolServants, info.index))));
  aoa.push(visibleColumnInfos.map(info => sanitize(getCellText(schoolAgeServants, info.index))));
  // 課程 / 詩歌（放在下面）
  aoa.push(visibleColumnInfos.map(info => sanitize(getCellText(preSchoolContent, info.index))));
  aoa.push(visibleColumnInfos.map(info => sanitize(getCellText(schoolAgeContent, info.index))));

  function sanitize(html) {
    if (!html) return '';
    return html.replace(/<br\s*\/?/gi, '\n').replace(/<[^>]+>/g, '').trim();
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '課程表');
  const safeTitle = (calendarState.data.title || 'schedule').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
  const filename = `${safeTitle}_${new Date().toISOString().slice(0,10)}.xlsx`;
  XLSX.writeFile(wb, filename);
}

const exportBtn = document.getElementById('export-excel-btn');
if (exportBtn) exportBtn.addEventListener('click', exportToExcel);

// Generate A4 printable layout and export as PDF (or print)
function printA4() {
  if (!calendarState.data) {
    alert('資料尚未載入，無法列印。');
    return;
  }

  const visibleColumnInfos = applyFilterToColumns(getVisibleColumnInfos(calendarState.data), calendarState.data, calendarState.filterType, calendarState.monthFilter, calendarState.ageFilter, calendarState.personFilter);
  if (!visibleColumnInfos || visibleColumnInfos.length === 0) {
    alert('目前沒有可列印的欄位（篩選後無結果）。');
    return;
  }

  const rows = Array.isArray(calendarState.data.rows) ? calendarState.data.rows : [];
  const preSchoolServants = findRow(rows, row => /學齡前.*服事者/.test(row.group));
  const schoolAgeServants = findRow(rows, row => /學齡(?!前).*服事者/.test(row.group));
  const preSchoolContent = findRow(rows, row => /學齡前.*課程/.test(row.group) || /學齡前.*詩歌/.test(row.group));
  const schoolAgeContent = findRow(rows, row => /^(?!.*前).*學齡.*課程/.test(row.group));

  function escapeHtml(str) {
    if (!str) return '';
    const noBr = String(str).replace(/<br\s*\/?/gi, ' ');
    const collapsed = noBr.replace(/\s+/g, ' ').trim();
    return collapsed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function getPlainText(row, index) {
    if (!row || !Array.isArray(row.cells) || row.cells.length === 0) {
      return '';
    }
    const cell = row.cells[index % row.cells.length];
    return cell && cell.text ? String(cell.text).trim().replace(/\s+/g, ' ') : '';
  }

  function getPlainAgeMaterial(index, age) {
    const assignments = age === 'preschool'
      ? calendarState.data?.preschoolLessonAssignments
      : calendarState.data?.schoolLessonAssignments;
    let materialId = assignments?.[index];
    if (!materialId) {
      const legacyId = calendarState.data?.lessonAssignments?.[index];
      const legacy = calendarState.data?.materials?.find(item => item.id === legacyId);
      if (legacy && (legacy.age || 'preschool') === age) materialId = legacyId;
    }
    const material = calendarState.data?.materials?.find(item => item.id === materialId);
    if (!material) return '';
    return [
      material.story ? `故事：${material.story}` : '',
      material.song ? `詩歌：${material.song}` : '',
      material.scripture ? `經節：${material.scripture}` : ''
    ].filter(Boolean).join('　');
  }

  function isNoServiceDate(dateStr) {
    const start = parseTaiwaneseDate('115/07/12');
    const end = parseTaiwaneseDate('115/08/16');
    const current = parseTaiwaneseDate(dateStr);
    return current >= start && current <= end;
  }

  function buildPrintChunks(columnInfos) {
    const splitBeforeDates = Array.isArray(calendarState.data.splitAfterDates) ? calendarState.data.splitAfterDates : [];
    const chunks = [];
    let current = [];

    columnInfos.forEach(info => {
      if (splitBeforeDates.includes(info.date) && current.length) {
        chunks.push(current);
        current = [];
      }
      current.push(info);
      if (current.length === 7) {
        chunks.push(current);
        current = [];
      }
    });

    if (current.length) {
      chunks.push(current);
    }

    return chunks;
  }

  function buildPageGroups(chunks) {
    const groups = [];
    let currentGroup = [];
    chunks.forEach(chunk => {
      currentGroup.push(chunk);
      if (currentGroup.length === 4) {
        groups.push(currentGroup);
        currentGroup = [];
      }
    });
    if (currentGroup.length) {
      groups.push(currentGroup);
    }
    return groups;
  }

  const chunks = buildPrintChunks(visibleColumnInfos);
  const pageGroups = buildPageGroups(chunks);
  const container = document.createElement('div');
  container.id = 'printable-a4';
  const title = calendarState.data.title || '';
  let contentHtml = '';

  pageGroups.forEach((group, pageIndex) => {
    const pageHeader = `<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;"><div style="font-size:18px;font-weight:700;">${escapeHtml(title)}</div><div style="font-size:11px;color:#333;">第 ${pageIndex + 1} 頁 / 共 ${pageGroups.length} 頁</div></div>`;
    let groupHtml = pageHeader;
    group.forEach(chunk => {
        groupHtml += '<div style="margin-bottom:10px;">';
      groupHtml += '<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;width:100%;font-size:10px;table-layout:fixed;border-color:#bbb;">';
      groupHtml += '<thead><tr>' + chunk.map((info, idx) => `<th style="padding:6px 4px;text-align:center;font-size:10px;background:#333;color:#fff;border:1px solid #bbb;">${escapeHtml(formatReadableDate(parseTaiwaneseDate(info.date)))}</th>`).join('') + '</tr></thead>';
      groupHtml += '<tbody>';
      groupHtml += '<tr style="background:#f2f7fb;">' + chunk.map(info => {
        const servants = isNoServiceDate(info.date) ? '' : getPlainText(preSchoolServants, info.index);
        const material = getPlainAgeMaterial(info.index, 'preschool');
        const fallback = material ? '' : getPlainText(preSchoolContent, info.index);
        const text = [servants ? `<strong>學齡前人位</strong><br>${escapeHtml(servants)}` : '', (material || fallback) ? `<strong>教材／課程</strong><br>${escapeHtml(material || fallback)}` : ''].filter(Boolean).join('<div style="border-top:1px solid #dde5ef;margin:6px 0;"></div>');
        return `<td style="vertical-align:top;padding:5px 5px;min-height:62px;word-break:break-word;border:1px solid #ddd;">${text}</td>`;
      }).join('') + '</tr>';
      groupHtml += '<tr style="background:#fff6e6;">' + chunk.map(info => {
        const servants = isNoServiceDate(info.date) ? '' : getPlainText(schoolAgeServants, info.index);
        const material = getPlainAgeMaterial(info.index, 'school');
        const fallback = material ? '' : getPlainText(schoolAgeContent, info.index);
        const text = [servants ? `<strong>學齡人位</strong><br>${escapeHtml(servants)}` : '', (material || fallback) ? `<strong>教材／課程</strong><br>${escapeHtml(material || fallback)}` : ''].filter(Boolean).join('<div style="border-top:1px solid #e7dcc5;margin:6px 0;"></div>');
        return `<td style="vertical-align:top;padding:5px 5px;min-height:62px;word-break:break-word;border:1px solid #ddd;">${text}</td>`;
      }).join('') + '</tr>';
      groupHtml += '</tbody>';
      groupHtml += '</table>';
      groupHtml += '</div>';
    });
    contentHtml += `<div style="page-break-after:${pageIndex < pageGroups.length - 1 ? 'always' : 'auto'};">${groupHtml}</div>`;
  });

  container.innerHTML = contentHtml;
  container.style.padding = '8px';
  container.style.background = '#fff';
  document.body.appendChild(container);

  const filename = `${(calendarState.data.title || 'schedule').replace(/[^\w\u4e00-\u9fa5-]+/g,'_')}_A4.pdf`;

  // Use html2pdf to export as A4 landscape PDF
  const opt = {
    margin: [4, 4, 4, 4],
    filename,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' }
  };

  html2pdf().set(opt).from(container).save().then(() => {
    setTimeout(() => { if (container && container.parentNode) container.parentNode.removeChild(container); }, 500);
  }).catch((err) => {
    console.error(err);
    alert('匯出失敗：' + err.message);
    if (container && container.parentNode) container.parentNode.removeChild(container);
  });
}

const printBtn = document.getElementById('print-a4-btn');
if (printBtn) printBtn.addEventListener('click', printA4);

const monthFromInput = document.getElementById('month-from');
if (monthFromInput && !monthFromInput.value) {
  monthFromInput.value = taiwanCurrentMonth();
  calendarState.monthFilter.from = monthFromInput.value;
}

loadSchedule();
