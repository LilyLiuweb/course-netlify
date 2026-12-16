const $ = id => document.getElementById(id);
let records = [];
let tags = [];
let courseLinks = [];
let materials = [];
let rosterGroups = { preschool: [], school: [] };
let serviceAreas = [];
let serviceAreasInitialized = false;
let currentRotationGroups = { preschool: null, school: null };
let revision = null;
let draftRevision = null;
let publishedRevision = null;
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
const taiwanCurrentMonth = () => taiwanToday().slice(0, 7);
const isPast = date => date < taiwanToday();
const initializeMonthFilter = () => {
  if (!$('month-from').value) $('month-from').value = taiwanCurrentMonth();
};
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
  const testMode = currentRole === 'test';
  $('status').textContent = !loaded ? '尚未連線' : busy ? '儲存中' : dirty ? '有未儲存變更' : testMode ? '已同步測試區' : '已同步雲端';
  $('save-draft').disabled = !loaded || !dirty || busy;
  $('publish').disabled = !loaded || busy || testMode;
  $('save-area-help').textContent = testMode
    ? '測試資料與正式區完全隔離；此權限只會讀寫測試區，不能發布或修改正式課表。'
    : dirty
      ? '目前有未儲存草稿變更。儲存草稿後前台仍不會更新。'
      : '草稿未變更；發布後前台重新載入即可同步正式區。';
}

function confirmDelete(subject, detail = '') {
  const warning = detail ? `\n${detail}` : '';
  const effect = currentRole === 'test'
    ? '變更只會儲存至測試區，不會影響正式課表。'
    : '刪除操作會等到儲存草稿並發布後，才會正式套用。';
  return window.confirm(`確定刪除「${subject}」嗎？${warning}\n${effect}`);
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

function materialLabel(material) {
  return [
    material.story ? `故事：${material.story}` : '',
    material.song ? `詩歌：${material.song}` : '',
    material.scripture ? `經節：${material.scripture}` : ''
  ].filter(Boolean).join('\n') || '未命名教材';
}

function updateMaterialOptions(age, selectedId) {
  const selectId = age === 'preschool' ? 'preschool-material-id' : 'school-material-id';
  const select = $(selectId);
  select.replaceChildren(new Option('不指定教材', ''));
  for (const material of materials.filter(item => (item.age || 'preschool') === age)) {
    select.append(new Option(materialLabel(material), material.id));
  }
  select.value = materials.some(material => material.id === selectedId && (material.age || 'preschool') === age) ? selectedId : '';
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

function ensureDefaultServiceAreas() {
  if (serviceAreasInitialized) return;
  if (serviceAreas.length) {
    serviceAreas.sort((left, right) => left.name.localeCompare(right.name, 'zh-TW', { sensitivity: 'base' }));
    serviceAreasInitialized = true;
    return;
  }
  const names = new Set();
  for (const role of ['preschool', 'school']) {
    for (const group of rosterGroups[role] || []) {
      for (const line of group.text.split(/\r?\n/)) {
        const divider = line.lastIndexOf('/');
        if (divider >= 0) {
          const name = line.slice(0, divider).trim();
          if (name) names.add(name);
        }
      }
    }
  }
  const defaults = ['親職一', '市府區', '泰山二區', '親職二區', '青少年區', '泰山一區'];
  for (const name of defaults) names.add(name);
  serviceAreas = Array.from(names)
    .sort((left, right) => left.localeCompare(right, 'zh-TW', { sensitivity: 'base' }))
    .map((name, index) => ({ id: `area-${index + 1}`, name }));
  serviceAreasInitialized = true;
}

function renderServiceAreas() {
  ensureDefaultServiceAreas();
  serviceAreas.sort((left, right) => left.name.localeCompare(right.name, 'zh-TW', { sensitivity: 'base' }));
  const list = $('service-area-list');
  list.replaceChildren();
  for (const area of serviceAreas) {
    const row = document.createElement('div');
    row.className = 'service-area-row';
    const input = document.createElement('input');
    input.value = area.name;
    input.maxLength = 40;
    input.setAttribute('aria-label', '分區名稱');
    input.onchange = () => {
      const value = input.value.trim();
      if (!value) {
        input.value = area.name;
        msg('分區名稱不可空白');
        return;
      }
      const oldName = area.name;
      if (value !== oldName) {
        for (const role of ['preschool', 'school']) {
          for (const group of rosterGroups[role] || []) {
            group.text = group.text.split(/\r?\n/).map(line => {
              const divider = line.lastIndexOf('/');
              if (divider >= 0 && line.slice(0, divider).trim() === oldName) {
                const person = line.slice(divider + 1).trim();
                return person ? `${value} / ${person}` : '';
              }
              return line;
            }).filter(Boolean).join('\n');
          }
        }
      }
      area.name = value;
      markDirty();
      renderServiceAreas();
      renderRosterGroups();
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button small danger';
    remove.textContent = '刪除';
    remove.onclick = () => {
      if (!confirmDelete(area.name, '此分區可能已被輪替名單中的服事者使用；刪除後這些服事者會失去分區名稱。')) return;
      for (const role of ['preschool', 'school']) {
        for (const group of rosterGroups[role] || []) {
          group.text = group.text.split(/\r?\n/).map(line => {
            const divider = line.lastIndexOf('/');
            if (divider >= 0 && line.slice(0, divider).trim() === area.name) {
              return line.slice(divider + 1).trim();
            }
            return line;
          }).filter(Boolean).join('\n');
        }
      }
      serviceAreas = serviceAreas.filter(item => item.id !== area.id);
      markDirty();
      renderServiceAreas();
      renderRosterGroups();
    };
    row.append(input, remove);
    list.append(row);
  }
}

function createServiceAreaSelect(selectedName, label) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  select.add(new Option('未指定分區', ''));
  for (const area of [...serviceAreas].sort((left, right) => left.name.localeCompare(right.name, 'zh-TW', { sensitivity: 'base' }))) {
    select.add(new Option(area.name, area.name));
  }
  select.value = serviceAreas.some(area => area.name === selectedName) ? selectedName : '';
  return select;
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
      const people = document.createElement('div');
      people.className = 'roster-people';
      for (const line of group.text.split(/\r?\n/).filter(value => value.trim())) {
        const divider = line.lastIndexOf('/');
        const person = document.createElement('div');
        person.className = 'roster-person';
        const area = createServiceAreaSelect(divider < 0 ? '' : line.slice(0, divider).trim(), `第${index + 1}組分區`);
        area.setAttribute('aria-label', `第${index + 1}組分區`);
        const name = document.createElement('input');
        name.value = (divider < 0 ? line : line.slice(divider + 1)).trim();
        name.maxLength = 100;
        name.placeholder = '人名';
        name.setAttribute('aria-label', `第${index + 1}組人名`);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button small danger';
        remove.textContent = '移除';
        remove.onclick = () => {
          const personName = name.value.trim() || '未命名人員';
          if (!confirmDelete(personName, '此人員可能也出現在輪替名單或未來新增課程的預設內容中。')) return;
          person.remove();
          saveRosterPeople(group, people, role);
        };
        person.append(area, name, remove);
        people.append(person);
      }
      people.addEventListener('input', () => saveRosterPeople(group, people, role));
      const addPerson = document.createElement('button');
      addPerson.type = 'button';
      addPerson.className = 'button small secondary';
      addPerson.textContent = '新增人員';
      addPerson.onclick = () => {
        const person = document.createElement('div');
        person.className = 'roster-person';
        const area = createServiceAreaSelect('', `第${index + 1}組分區`);
        const name = document.createElement('input');
        name.placeholder = '人名';
        name.setAttribute('aria-label', `第${index + 1}組人名`);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button small danger';
        remove.textContent = '移除';
        remove.onclick = () => {
          const personName = name.value.trim() || '未命名人員';
          if (!confirmDelete(personName, '此人員可能已設定在目前輪替組中。')) return;
          person.remove();
          saveRosterPeople(group, people, role);
        };
        person.append(area, name, remove);
        people.append(person);
        name.focus();
        markDirty();
      };
      card.append(heading, people, addPerson);
      list.append(card);
    });
    updateRotationOptions(role, currentRotationGroups[role]);
  }
}

function saveRosterPeople(group, people, role) {
  group.text = Array.from(people.querySelectorAll('.roster-person')).map(person => {
    const area = person.querySelector('select');
    const name = person.querySelector('input');
    const areaText = area?.value.trim() || '';
    const nameText = name?.value.trim() || '';
    return nameText ? (areaText ? `${areaText} / ${nameText}` : nameText) : '';
  }).filter(Boolean).join('\n');
  updateRotationOptions(role, currentRotationGroups[role]);
  markDirty();
}

function renderCourseLinks() {
  const list = $('course-link-list');
  list.replaceChildren();
  courseLinks.forEach((link, index) => {
    const row = document.createElement('div');
    row.className = 'course-link-row';
    const age = document.createElement('select');
    age.setAttribute('aria-label', '教材適用分區');
    age.add(new Option('幼兒', 'preschool'));
    age.add(new Option('學齡', 'school'));
    age.value = link.age;
    age.onchange = () => { link.age = age.value; markDirty(); };
    const title = document.createElement('input');
    title.value = link.title;
    title.maxLength = 80;
    title.setAttribute('aria-label', '課程連結名稱');
    title.onchange = () => { link.title = title.value.trim(); markDirty(); };
    const url = document.createElement('input');
    url.type = 'url';
    url.value = link.url;
    url.maxLength = 2000;
    url.setAttribute('aria-label', '課程連結網址');
    url.onchange = () => { link.url = url.value.trim(); markDirty(); };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button small danger';
    remove.textContent = '刪除';
    remove.onclick = () => {
      if (!confirmDelete(link.title || '未命名課程連結', '刪除後，前台教材區將不再顯示此連結。')) return;
      courseLinks.splice(index, 1);
      renderCourseLinks();
      markDirty();
    };
    row.append(age, title, url, remove);
    list.append(row);
  });
}

function renderMaterials() {
  const list = $('material-list');
  list.replaceChildren();
  materials.forEach((material, index) => {
    const card = document.createElement('div');
    card.className = 'material-card';
    const ageWrapper = document.createElement('label');
    ageWrapper.textContent = '適用年齡';
    const age = document.createElement('select');
    age.add(new Option('學齡前', 'preschool'));
    age.add(new Option('學齡', 'school'));
    age.value = material.age || 'preschool';
    age.onchange = () => {
      material.age = age.value;
      updateMaterialOptions('preschool', $('preschool-material-id').value);
      updateMaterialOptions('school', $('school-material-id').value);
      markDirty();
    };
    ageWrapper.append(age);
    card.append(ageWrapper);
    for (const [field, label] of [['story', '故事'], ['song', '詩歌'], ['scripture', '經節']]) {
      const wrapper = document.createElement('label');
      wrapper.textContent = label;
      const input = document.createElement('input');
      input.value = material[field];
      input.maxLength = 200;
      input.onchange = () => {
        material[field] = input.value.trim();
        updateMaterialOptions('preschool', $('preschool-material-id').value);
        updateMaterialOptions('school', $('school-material-id').value);
        markDirty();
      };
      wrapper.append(input);
      card.append(wrapper);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button small danger';
    remove.textContent = '刪除教材';
    remove.disabled = records.some(record =>
      record.preschoolMaterialId === material.id ||
      record.schoolMaterialId === material.id ||
      record.materialId === material.id
    );
    remove.title = remove.disabled ? '仍有課程使用此教材' : '';
    remove.onclick = () => {
      if (!confirmDelete(materialLabel(material), '刪除後，可確認教材不再出現在課程編輯選項中。')) return;
      materials.splice(index, 1);
      renderMaterials();
      markDirty();
    };
    card.append(remove);
    list.append(card);
  });
  updateMaterialOptions('preschool', $('preschool-material-id').value);
  updateMaterialOptions('school', $('school-material-id').value);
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
      if (!confirmDelete(tag.name, '刪除後，此標籤將不再出現在課程編輯選項中。')) return;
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
  const monthFrom = $('month-from').value;
  const monthTo = $('month-to').value;
  const body = $('rows');
  body.replaceChildren();

  const visible = records.filter(record =>
    (!monthFrom || record.date.slice(0, 7) >= monthFrom) &&
    (!monthTo || record.date.slice(0, 7) <= monthTo) &&
    [
      record.date,
      tags.find(tag => tag.id === record.tagId)?.name || '',
      (materials.find(item => item.id === record.preschoolMaterialId)
        ? materialLabel(materials.find(item => item.id === record.preschoolMaterialId))
        : ''),
      (materials.find(item => item.id === record.schoolMaterialId)
        ? materialLabel(materials.find(item => item.id === record.schoolMaterialId))
        : ''),
      ...record.cells.map(cell => cell.text)
    ]
      .join(' ').toLowerCase().includes(query)
  );
  for (const record of visible) {
    const row = document.createElement('tr');
    const tag = tags.find(item => item.id === record.tagId);
    const preschoolMaterial = materials.find(item => item.id === record.preschoolMaterialId);
    const schoolMaterial = materials.find(item => item.id === record.schoolMaterialId);
    const values = [record.date, tag?.name || '', preschoolMaterial ? materialLabel(preschoolMaterial) : '', schoolMaterial ? materialLabel(schoolMaterial) : '', ...record.cells.map(cell => cell.text)];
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
        initializeMonthFilter();
        if (!$('month-from').value) $('month-from').value = taiwanCurrentMonth();
        updateDateWarning('');
        $('tag-id').value = record.tagId;
        updateMaterialOptions('preschool', record.preschoolMaterialId);
        updateMaterialOptions('school', record.schoolMaterialId);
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
          updateMaterialOptions('preschool', record.preschoolMaterialId);
          updateMaterialOptions('school', record.schoolMaterialId);
          currentRotationGroups = { ...record.rotationGroups };
          updateRotationOptions('preschool', currentRotationGroups.preschool);
          updateRotationOptions('school', currentRotationGroups.school);
          record.cells.forEach((cell, index) => { $('c' + index).value = cell.text; });
          showEditor();
        }],
        ['刪除', () => {
          if (confirmDelete(`${record.date} 的課程`, '刪除後，此日期的課程會從正式課程清單移除，可能影響目前排表。')) {
            records = records.filter(item => item.date !== record.date);
            markDirty();
            renderMaterials();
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
      const postpone = document.createElement('button');
      postpone.type = 'button';
      postpone.textContent = '順延一週';
      postpone.className = 'button small secondary';
      postpone.disabled = busy;
      postpone.title = '將此日期起的所有課程往後移七天，空出日期可新增活動';
      postpone.onclick = () => postponeFrom(record.date);
      actions.append(postpone);
      const moveUp = document.createElement('button');
      moveUp.type = 'button';
      moveUp.textContent = '往上移一週';
      moveUp.className = 'button small secondary';
      moveUp.disabled = busy;
      moveUp.title = '將此日期起的所有課程往前移七天';
      moveUp.onclick = () => moveFrom(record.date, -7);
      actions.append(moveUp);
    }
    row.append(actions);
    body.append(row);
  }
  if (visible.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 8;
    cell.className = 'empty-row';
    cell.textContent = '沒有符合條件的課程';
    row.append(cell);
    body.append(row);
  }
  status();
}

function postponeFrom(date) {
  moveFrom(date, 7);
}

function moveFrom(date, weekOffset) {
  if (!loaded || busy) return;
  if (!$('editor-panel').classList.contains('hidden')) {
    msg('請先套用或取消目前的課程編輯，再進行課程移動');
    return;
  }
  const movingForward = weekOffset > 0;
  const actionName = movingForward ? '順延一週' : '往上移一週';
  const confirmText = movingForward
    ? `將 ${date} 起的所有課程各往後順延一週？空出的日期可再新增活動。`
    : `將 ${date} 起的所有課程各往前移一週？請確認移動後沒有課程日期衝突。`;
  if (!confirm(confirmText)) return;
  const shifted = records.map(record => {
    if (record.date < date) return record;
    const nextDate = new Date(`${record.date}T12:00:00Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + weekOffset);
    return { ...record, date: nextDate.toISOString().slice(0, 10) };
  });
  if (shifted.some(record => Number(record.date.slice(0, 4)) < 2000 ||
                            Number(record.date.slice(0, 4)) > 2200) ||
      new Set(shifted.map(record => record.date)).size !== shifted.length) {
    msg(`${actionName}後日期超出可用範圍或與其他課程衝突，未進行變更`);
    return;
  }
  records = shifted.sort((left, right) => left.date.localeCompare(right.date));
  markDirty();
  render();
  msg(movingForward
    ? `已將 ${date} 起的課程順延一週；請新增課程填入空出的日期`
    : `已將 ${date} 起的課程往上移一週`);
}

function applyRole(role) {
  currentRole = role;
  const canManage = role === 'admin' || role === 'test';
  const isTestMode = role === 'test';
  $('role-badge').textContent = isTestMode ? '測試權限' : role === 'admin' ? '管理者' : '服事者';
  $('save-draft').textContent = isTestMode ? '儲存測試資料' : '儲存草稿';
  $('publish').classList.toggle('hidden', isTestMode);
  $('reload').textContent = isTestMode ? '重新載入測試資料' : '重新載入雲端資料';
  document.querySelectorAll('[data-page="tags-page"], [data-page="roster-page"], [data-page="links-page"], [data-page="materials-page"]').forEach(button => {
    button.classList.toggle('hidden', !canManage);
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
  updateMaterialOptions('preschool', null);
  updateMaterialOptions('school', null);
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
  if (dirty && !confirm(currentRole === 'test' ? '捨棄未儲存測試資料？' : '捨棄未儲存草稿？')) return;
  try {
    const response = await fetch('/api/schedule', {
      cache: 'no-store',
      headers: credential ? { 'x-admin-password': credential } : {}
    });
    if (!response.ok) throw Error('無法讀取雲端資料');
    const data = await response.json();
    tags = data.tags;
    courseLinks = Array.isArray(data.courseLinks) ? data.courseLinks : [];
    materials = Array.isArray(data.materials) ? data.materials : [];
    rosterGroups = data.rosterGroups;
    serviceAreas = Array.isArray(data.serviceAreas) ? data.serviceAreas : [];
    serviceAreasInitialized = false;
    records = data.columns.map((date, index) => {
      const [year, month, day] = date.split('/');
      const cells = data.rows.map(row => row.cells[index] || { text: '', className: '' });
      const rotationGroups = data.servingRotations?.[index] || {
        preschool: findServingGroup(cells[0].text, 'preschool'),
        school: findServingGroup(cells[1].text, 'school')
      };
      const legacyMaterialId = data.lessonAssignments?.[index] || null;
      const legacyMaterial = materials.find(item => item.id === legacyMaterialId);
      return {
        date: `${Number(year) + 1911}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
        cells,
        tagId: data.eventTags?.[index] || inferTagId(cells),
        rotationGroups,
        preschoolMaterialId: data.preschoolLessonAssignments?.[index] ?? ((legacyMaterial?.age || 'preschool') === 'preschool' ? legacyMaterialId : null),
        schoolMaterialId: data.schoolLessonAssignments?.[index] ?? (legacyMaterial?.age === 'school' ? legacyMaterialId : null),
        materialId: legacyMaterialId
      };
    });
    revision = data.revision;
    draftRevision = data.draftRevision ?? null;
    publishedRevision = data.publishedRevision || null;
    loaded = true;
    dirty = false;
    ensureDefaultServiceAreas();
    renderServiceAreas();
    renderRosterGroups();
    updateTagOptions(tags[0]?.id);
    renderCourseLinks();
    renderMaterials();
    renderTagList();
    reset();
    initializeMonthFilter();
    render();
    msg(currentRole === 'test' ? `已載入 ${records.length} 筆測試資料` : `已載入 ${records.length} 筆資料`);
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
    preschoolMaterialId: $('preschool-material-id').value || null,
    schoolMaterialId: $('school-material-id').value || null,
    rotationGroups: { ...currentRotationGroups }
  });
  records.sort((left, right) => left.date.localeCompare(right.date));
  markDirty();
  renderMaterials();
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

$('new-course-link').onsubmit = event => {
  event.preventDefault();
  const title = $('new-link-title').value.trim();
  const url = $('new-link-url').value.trim();
  if (!title || !/^https?:\/\//i.test(url)) {
    msg('請輸入連結名稱及 http:// 或 https:// 網址');
    return;
  }
  courseLinks.push({ age: $('new-link-age').value, title, url });
  $('new-course-link').reset();
  renderCourseLinks();
  markDirty();
};

$('new-material').onsubmit = event => {
  event.preventDefault();
  const material = {
    age: $('new-material-age').value,
    story: $('new-material-story').value.trim(),
    song: $('new-material-song').value.trim(),
    scripture: $('new-material-scripture').value.trim()
  };
  if (!material.story && !material.song && !material.scripture) {
    msg('故事、詩歌或經節至少要填寫一項');
    return;
  }
  const baseId = `material-${Date.now().toString(36)}`;
  let id = baseId;
  let suffix = 2;
  while (materials.some(item => item.id === id)) id = `${baseId}-${suffix++}`;
  materials.push({ id, ...material });
  $('new-material').reset();
  renderMaterials();
  markDirty();
};

$('create-course').onclick = () => {
  reset();
  showEditor();
  $('date').focus();
};
$('cancel').onclick = reset;
$('search').oninput = render;
$('month-from').oninput = render;
$('month-to').oninput = render;
$('clear').onclick = () => { $('search').value = $('month-from').value = $('month-to').value = ''; render(); };
$('add-service-area').onclick = () => {
  ensureDefaultServiceAreas();
  let number = serviceAreas.length + 1;
  let name = `新分區${number}`;
  while (serviceAreas.some(area => area.name === name)) {
    number += 1;
    name = `新分區${number}`;
  }
  serviceAreas.push({ id: `area-${Date.now()}`, name });
  serviceAreas.sort((left, right) => left.name.localeCompare(right.name, 'zh-TW', { sensitivity: 'base' }));
  markDirty();
  renderServiceAreas();
  renderRosterGroups();
};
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
  const url = URL.createObjectURL(new Blob([JSON.stringify({ records, tags, courseLinks, materials, rosterGroups, serviceAreas, revision }, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schedule-backup.json';
  link.click();
  URL.revokeObjectURL(url);
};

$('save-draft').onclick = async () => saveCourse('draft');
$('publish').onclick = async () => saveCourse('publish');

async function saveCourse(action) {
  if (busy || (action === 'draft' && !dirty)) return;
  if (!credential || !currentRole) {
    msg('請重新登入後再儲存');
    return;
  }
  busy = true;
  status();
  render();
  try {
    const saveAction = currentRole === 'test' ? 'test' : action;
    const response = await fetch('/api/schedule', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': credential,
        'x-user-role': currentRole
      },
      body: JSON.stringify({
        action: saveAction,
        records,
        tags,
        courseLinks,
        materials,
        rosterGroups,
        serviceAreas,
        revision: draftRevision,
        publishedRevision
      })
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    revision = data.revision;
    draftRevision = data.draftRevision || data.revision;
    publishedRevision = data.publishedRevision || publishedRevision;
    dirty = false;
    msg(saveAction === 'test'
      ? '測試資料已儲存至隔離的測試區，正式區未受影響'
      : action === 'publish'
        ? '已發布至正式區，前台重新載入即可同步'
        : '草稿儲存成功，正式區尚未更新');
  } catch (error) {
    msg(`${error.message}；目前內容仍保留在${currentRole === 'test' ? '測試' : '草稿'}區。`);
  } finally {
    busy = false;
    renderTagList();
    render();
  }
}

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
    initializeMonthFilter();
    await load();
  } catch (error) {
    $('login-error').textContent = error.message;
  }
};

$('logout').onclick = () => {
  if (dirty && !confirm(currentRole === 'test' ? '登出並捨棄未儲存測試資料？' : '登出並捨棄未儲存草稿？')) return;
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
