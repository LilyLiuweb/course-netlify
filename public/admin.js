const $ = id => document.getElementById(id);
let records = [];
let tags = [];
let rosterGroups = { preschool: [], school: [] };
let currentRotationGroups = { preschool: null, school: null };
let revision = null;
let editing = null;
let dirty = false;
let loaded = false;
let busy = false;
let currentRole = null;
let credential = '';

const msg = text => { $('notice').textContent = text; };
const taiwanToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};
const isPast = date => date < taiwanToday();
const weekdayNames = ['日', '一', '二', '三', '四', '五', '六'];
function weekdayForDate(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).getDay();
}
const isSunday = date => Boolean(date) && weekdayForDate(date) === 0;

function updateDateWarning(date) {
  const warning = $('date-warning');
  const alreadyExists = records.some(record => record.date === date && record.date !== editing);
  if (!date || editing || alreadyExists || isSunday(date)) {
    warning.textContent = '';
    warning.classList.add('hidden');
    return;
  }
  warning.textContent = `提醒：${date} 是星期${weekdayNames[weekdayForDate(date)]}，不是星期日；請確認日期正確。`;
  warning.classList.remove('hidden');
}

function markDirty() {
  dirty = true;
  status();
}

function status() {
  $('status').textContent = !loaded ? '尚未連線' : busy ? '儲存中' : dirty ? '有未儲存變更' : '已同步雲端';
  $('save').disabled = !loaded || !dirty || busy;
}

function inferTagId(cells) {
  const text = cells.map(cell => cell.text).join('\n');
  if (text.includes('科學體驗營') || text.includes('科學營')) return 'science';
  if (text.includes('朋友日')) return 'friends';
  if (text.includes('兒童品格園') || text.includes('品格園')) return 'character';
  if (text.includes('全召會集中主日聚會')) return 'gathering';
  return 'children';
}

function normalizeServingText(text) {
  return text.trim().split('\n').map(line => line.trim().replace(/\s*\/\s*/g, ' / ')).join('\n');
}

function findServingGroup(text, role) {
  const normalized = normalizeServingText(text || '');
  const index = rosterGroups[role].findIndex(group => normalizeServingText(group.text) === normalized);
  return index < 0 ? null : index + 1;
}

function rotationForRecord(record, role) {
  const saved = record.rotationGroups?.[role];
  if (Number.isInteger(saved) && saved >= 1 && saved <= 7) return saved;
  return findServingGroup(record.cells[role === 'preschool' ? 0 : 1].text, role);
}

function nextRotationGroup(role, date) {
  const previous = records.filter(record => record.date < date).sort((a, b) => b.date.localeCompare(a.date));
  for (const record of previous) {
    const current = rotationForRecord(record, role);
    if (current !== null) return current === 7 ? 1 : current + 1;
  }
  return 1;
}

function updateTagOptions(selectedId) {
  const select = $('tag-id');
  select.replaceChildren();
  for (const tag of tags) {
    const option = document.createElement('option');
    option.value = tag.id;
    option.textContent = tag.name;
    select.append(option);
  }
  if (tags.some(tag => tag.id === selectedId)) select.value = selectedId;
}

function updateRotationOptions(role, selectedGroup = null) {
  const select = $(role === 'preschool' ? 'preschool-rotation' : 'school-rotation');
  select.replaceChildren(new Option('自訂內容', ''));
  rosterGroups[role].forEach((group, index) => {
    select.add(new Option(`${group.name}（第${index + 1}組）`, String(index + 1)));
  });
  select.value = Number.isInteger(selectedGroup) ? String(selectedGroup) : '';
}

function setRotationGroup(role, groupNumber, fillText) {
  const value = Number.isInteger(groupNumber) && groupNumber >= 1 && groupNumber <= 7 ? groupNumber : null;
  currentRotationGroups[role] = value;
  updateRotationOptions(role, value);
  if (value !== null && fillText) {
    const group = rosterGroups[role][value - 1];
    $('c' + (role === 'preschool' ? 0 : 1)).value = group.text;
  }
}

function renderRosterGroups() {
  for (const role of ['preschool', 'school']) {
    const list = $(role === 'preschool' ? 'preschool-groups' : 'school-groups');
    list.replaceChildren();
    rosterGroups[role].forEach((group, index) => {
      const card = document.createElement('div');
      card.className = 'roster-group-card';
      const heading = document.createElement('div');
      heading.className = 'roster-group-heading';
      const number = document.createElement('span');
      number.className = 'roster-group-number';
      number.textContent = `第${index + 1}組`;
      const nameLabel = document.createElement('label');
      nameLabel.textContent = '組別名稱';
      const nameInput = document.createElement('input');
      nameInput.value = group.name;
      nameInput.maxLength = 40;
      nameInput.oninput = () => {
        group.name = nameInput.value;
        updateRotationOptions(role, currentRotationGroups[role]);
        markDirty();
      };
      nameLabel.append(nameInput);
      heading.append(number, nameLabel);
      const contentLabel = document.createElement('label');
      contentLabel.textContent = '服事者內容';
      const content = document.createElement('textarea');
      content.value = group.text;
      content.maxLength = 2000;
      content.oninput = () => {
        group.text = content.value;
        updateRotationOptions(role, currentRotationGroups[role]);
        markDirty();
      };
      contentLabel.append(content);
      card.append(heading, contentLabel);
      list.append(card);
    });
    updateRotationOptions(role, currentRotationGroups[role]);
  }
}

function renderTagList() {
  const list = $('tag-list');
  list.replaceChildren();
  for (const tag of tags) {
    const row = document.createElement('div');
    row.className = 'tag-row';
    const name = document.createElement('input');
    name.value = tag.name;
    name.maxLength = 40;
    name.setAttribute('aria-label', `標籤名稱：${tag.name}`);
    name.onchange = () => {
      const value = name.value.trim();
      if (!value) {
        name.value = tag.name;
        msg('標籤名稱不可空白');
        return;
      }
      if (value !== tag.name) {
        tag.name = value;
        preview.textContent = value;
        updateTagOptions($('tag-id').value);
        markDirty();
        render();
      }
    };
    const color = document.createElement('input');
    color.type = 'color';
    color.value = tag.color;
    color.setAttribute('aria-label', `標籤顏色：${tag.name}`);
    color.oninput = () => {
      tag.color = color.value;
      preview.style.backgroundColor = `${tag.color}2e`;
      preview.style.color = tag.color;
      markDirty();
      render();
    };
    const preview = document.createElement('span');
    preview.className = 'tag-preview';
    preview.textContent = tag.name;
    preview.style.backgroundColor = `${tag.color}2e`;
    preview.style.color = tag.color;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button small danger';
    remove.textContent = '刪除';
    remove.disabled = tags.length === 1 || records.some(record => record.tagId === tag.id);
    remove.title = tags.length === 1 ? '至少需要保留一個標籤' : remove.disabled ? '仍有課程使用此標籤' : '';
    remove.onclick = () => {
      tags = tags.filter(item => item.id !== tag.id);
      updateTagOptions($('tag-id').value);
      renderTagList();
      markDirty();
      render();
    };
    row.append(name, color, preview, remove);
    list.append(row);
  }
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  const month = $('month').value;
  const body = $('rows');
  body.replaceChildren();

  const visible = records.filter(record =>
    (!month || record.date.startsWith(month)) &&
    [record.date, tags.find(tag => tag.id === record.tagId)?.name || '', ...record.cells.map(cell => cell.text)]
      .join(' ').toLowerCase().includes(query)
  );
  for (const record of visible) {
    const row = document.createElement('tr');
    const tag = tags.find(item => item.id === record.tagId);
    const values = [record.date, tag?.name || '', ...record.cells.map(cell => cell.text)];
    for (const [index, value] of values.entries()) {
      const cell = document.createElement('td');
      cell.textContent = value;
      if (index === 1 && tag) {
        cell.style.color = tag.color;
        cell.style.fontWeight = '700';
      }
      row.append(cell);
    }

    const actions = document.createElement('td');
    if (isPast(record.date)) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = '複製新增';
      copy.className = 'button small secondary';
      copy.disabled = busy;
      copy.onclick = () => {
        editing = null;
        $('editor').reset();
        $('date').value = '';
        $('date').min = taiwanToday();
        updateDateWarning('');
        $('tag-id').value = record.tagId;
        currentRotationGroups = { preschool: null, school: null };
        updateRotationOptions('preschool');
        updateRotationOptions('school');
        record.cells.forEach((cell, index) => { $('c' + index).value = cell.text; });
        showEditor();
        msg('已複製內容，請選擇新的日期後套用');
      };
      actions.append(copy);
    } else {
      for (const [label, action] of [
        ['編輯', () => {
          editing = record.date;
          $('date').value = record.date;
          updateDateWarning(record.date);
          $('tag-id').value = record.tagId;
          currentRotationGroups = { ...record.rotationGroups };
          updateRotationOptions('preschool', currentRotationGroups.preschool);
          updateRotationOptions('school', currentRotationGroups.school);
          record.cells.forEach((cell, index) => { $('c' + index).value = cell.text; });
          showEditor();
        }],
        ['刪除', () => {
          if (confirm(`確定刪除 ${record.date}？`)) {
            records = records.filter(item => item.date !== record.date);
            markDirty();
            reset();
            render();
          }
        }]
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.className = `button small ${label === '刪除' ? 'danger' : 'secondary'}`;
        button.disabled = busy;
        button.onclick = action;
        actions.append(button);
      }
    }
    row.append(actions);
    body.append(row);
  }
  if (visible.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.className = 'empty-row';
    cell.textContent = '沒有符合條件的課程';
    row.append(cell);
    body.append(row);
  }
  status();
}

function applyRole(role) {
  currentRole = role;
  const isAdmin = role === 'admin';
  $('role-badge').textContent = isAdmin ? '管理者' : '服事者';
  document.querySelectorAll('[data-page="tags-page"], [data-page="roster-page"]').forEach(button => {
    button.classList.toggle('hidden', !isAdmin);
  });
  document.querySelectorAll('.sidebar-link').forEach(link => {
    const active = link.dataset.page === 'schedule-page';
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelectorAll('.admin-page').forEach(page => {
    page.classList.toggle('hidden', page.id !== 'schedule-page');
  });
}

function reset() {
  editing = null;
  currentRotationGroups = { preschool: null, school: null };
  $('editor').reset();
  $('date').min = taiwanToday();
  updateDateWarning('');
  updateTagOptions(tags[0]?.id);
  updateRotationOptions('preschool');
  updateRotationOptions('school');
  $('editor-panel').classList.add('hidden');
}

function showEditor() {
  $('editor-panel').classList.remove('hidden');
  $('editor-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function load() {
  if (busy) return;
  if (dirty && !confirm('捨棄未儲存草稿？')) return;
  try {
    const response = await fetch('/api/schedule', { cache: 'no-store' });
    if (!response.ok) throw Error('無法讀取雲端資料');
    const data = await response.json();
    tags = data.tags;
    rosterGroups = data.rosterGroups;
    records = data.columns.map((date, index) => {
      const [year, month, day] = date.split('/');
      const cells = data.rows.map(row => row.cells[index] || { text: '', className: '' });
      const rotationGroups = data.servingRotations?.[index] || {
        preschool: findServingGroup(cells[0].text, 'preschool'),
        school: findServingGroup(cells[1].text, 'school')
      };
      return {
        date: `${Number(year) + 1911}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
        cells,
        tagId: data.eventTags?.[index] || inferTagId(cells),
        rotationGroups
      };
    });
    revision = data.revision;
    loaded = true;
    dirty = false;
    renderRosterGroups();
    updateTagOptions(tags[0]?.id);
    renderTagList();
    reset();
    render();
    msg(`已載入 ${records.length} 筆資料`);
  } catch (error) {
    msg(error.message);
    status();
  }
}

$('editor').onsubmit = event => {
  event.preventDefault();
  if (!loaded || busy) return;
  const date = $('date').value;
  if (date < taiwanToday()) {
    msg('不能新增或修改過去日期；請複製成新的未來日期');
    return;
  }
  if (records.some(record => record.date === date && record.date !== editing)) {
    msg('日期已存在，請使用編輯');
    return;
  }
  if (!editing && !isSunday(date) && !confirm(`${date} 是星期${weekdayNames[weekdayForDate(date)]}，不是星期日；仍要新增課程嗎？`)) return;
  const old = records.find(record => record.date === editing);
  const cells = Array.from({ length: 4 }, (_, index) => ({
    text: $('c' + index).value,
    className: old?.cells[index].className || ''
  }));
  records = records.filter(record => record.date !== editing);
  records.push({
    date,
    cells,
    tagId: $('tag-id').value || 'children',
    rotationGroups: { ...currentRotationGroups }
  });
  records.sort((left, right) => left.date.localeCompare(right.date));
  markDirty();
  reset();
  render();
  msg('已套用，請按儲存整張課程表');
};

$('date').addEventListener('change', () => {
  const date = $('date').value;
  updateDateWarning(date);
  if (!date || editing || records.some(record => record.date === date)) return;
  setRotationGroup('preschool', nextRotationGroup('preschool', date), true);
  setRotationGroup('school', nextRotationGroup('school', date), true);
});

for (const [role, selectorId, fieldId] of [
  ['preschool', 'preschool-rotation', 'c0'],
  ['school', 'school-rotation', 'c1']
]) {
  $(selectorId).addEventListener('change', event => {
    const groupNumber = Number(event.target.value);
    if (Number.isInteger(groupNumber) && groupNumber >= 1 && groupNumber <= 7) {
      setRotationGroup(role, groupNumber, true);
    } else {
      currentRotationGroups[role] = null;
    }
  });
  $(fieldId).addEventListener('input', () => {
    if (currentRotationGroups[role] !== null) {
      currentRotationGroups[role] = null;
      updateRotationOptions(role);
    }
  });
}

$('new-tag').onsubmit = event => {
  event.preventDefault();
  const name = $('new-tag-name').value.trim();
  if (!name) return;
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tag';
  let id = base;
  let suffix = 2;
  while (tags.some(tag => tag.id === id)) id = `${base}-${suffix++}`;
  tags.push({ id, name, color: $('new-tag-color').value });
  $('new-tag').reset();
  $('new-tag-color').value = '#3b82f6';
  updateTagOptions(id);
  renderTagList();
  markDirty();
  render();
};

$('create-course').onclick = () => {
  reset();
  showEditor();
  $('date').focus();
};
$('cancel').onclick = reset;
$('search').oninput = render;
$('month').oninput = render;
$('clear').onclick = () => { $('search').value = $('month').value = ''; render(); };
$('reload').onclick = load;
$('sidebar-nav').addEventListener('click', event => {
  const button = event.target.closest('.sidebar-link');
  if (!button) return;
  const pageId = button.dataset.page;
  document.querySelectorAll('.sidebar-link').forEach(link => {
    const active = link === button;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelectorAll('.admin-page').forEach(page => {
    page.classList.toggle('hidden', page.id !== pageId);
  });
});
$('backup').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ records, tags, rosterGroups, revision }, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schedule-backup.json';
  link.click();
  URL.revokeObjectURL(url);
};

$('save').onclick = async () => {
  if (busy || !dirty) return;
  if (!credential || !currentRole) {
    msg('請重新登入後再儲存');
    return;
  }
  busy = true;
  status();
  render();
  try {
    const response = await fetch('/api/schedule', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': credential,
        'x-user-role': currentRole
      },
      body: JSON.stringify({ records, tags, rosterGroups, revision })
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    revision = data.revision;
    dirty = false;
    msg('儲存成功，前台重新載入即可同步');
  } catch (error) {
    msg(`${error.message}；草稿仍保留。`);
  } finally {
    busy = false;
    renderTagList();
    render();
  }
};

$('login-form').onsubmit = async event => {
  event.preventDefault();
  const password = $('login-password').value;
  $('login-error').textContent = '';
  try {
    const response = await fetch('/api/schedule', {
      method: 'POST',
      headers: { 'x-admin-password': password }
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '登入失敗');
    credential = password;
    $('login-panel').classList.add('hidden');
    $('admin-app').classList.remove('hidden');
    applyRole(data.role);
    await load();
  } catch (error) {
    $('login-error').textContent = error.message;
  }
};

$('logout').onclick = () => {
  if (dirty && !confirm('登出並捨棄未儲存草稿？')) return;
  credential = '';
  currentRole = null;
  dirty = false;
  loaded = false;
  $('login-password').value = '';
  $('admin-app').classList.add('hidden');
  $('login-panel').classList.remove('hidden');
  $('login-password').focus();
  status();
};

window.addEventListener('beforeunload', event => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});

$('date').min = taiwanToday();
$('month').value = taiwanToday().slice(0, 7);
