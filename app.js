'use strict';

// カテゴリを変えたいときはここを編集する(id は記録と紐づくので変更しない)
const CATEGORIES = [
  { id: 'food', name: '食費', icon: '🍙' },
  { id: 'eatout', name: '外食', icon: '🍜' },
  { id: 'daily', name: '日用品', icon: '🧴' },
  { id: 'transport', name: '交通費', icon: '🚃' },
  { id: 'fun', name: '娯楽', icon: '🎮' },
  { id: 'clothes', name: '衣服・美容', icon: '👕' },
  { id: 'fixed', name: '固定費', icon: '🏠' },
  { id: 'other', name: 'その他', icon: '📦' },
];
const KEY = 'kakeibo.v1';
const MAX_DIGITS = 8;

const $ = (id) => document.getElementById(id);
const yen = (n) => (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => toDateStr(new Date());
const thisMonth = () => today().slice(0, 7);
const category = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const sum = (list) => list.reduce((t, e) => t + e.amount, 0);
const inMonth = (m) => data.entries.filter((e) => e.date.startsWith(m));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// 全角数字・カンマ・¥ を許容して整数にする。不正なら null
function parseAmount(text) {
  const s = text.normalize('NFKC').replace(/[,\s¥円]/g, '');
  return /^\d+$/.test(s) && s.length <= MAX_DIGITS ? Number(s) : null;
}

/* ---------- 保存 ---------- */
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return toDateStr(new Date(y, m - 1, d)) === s;
}
function normalize(raw) {
  if (!raw || !Array.isArray(raw.entries)) throw new Error('形式が違います');
  const entries = raw.entries.map((e) => {
    if (!e || !Number.isSafeInteger(e.amount) || e.amount <= 0 || !isValidDate(e.date)) {
      throw new Error('壊れた記録があります');
    }
    return {
      id: String(e.id || newId()), amount: e.amount, category: category(e.category).id,
      date: e.date, memo: String(e.memo || ''), created: Number(e.created) || 0,
    };
  });
  return {
    budget: Number.isSafeInteger(raw.budget) && raw.budget > 0 ? raw.budget : 0,
    entries,
    lastBackup: isValidDate(raw.lastBackup) ? raw.lastBackup : '',
  };
}
function load() {
  const text = localStorage.getItem(KEY);
  if (!text) return { budget: 0, entries: [], lastBackup: '' };
  try {
    return normalize(JSON.parse(text));
  } catch {
    // 読めないデータは上書きせず退避しておく
    localStorage.setItem(`${KEY}.broken.${Date.now()}`, text);
    setTimeout(() => toast('保存データを読み込めませんでした。バックアップから復元してください'));
    return { budget: 0, entries: [], lastBackup: '' };
  }
}
let data = load();

// 書き込みに成功したときだけ画面側のデータを差し替える
function commit(changes) {
  const next = { ...data, ...changes };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    toast('保存できませんでした。iPhoneの空き容量を確認してください');
    return false;
  }
  data = next;
  render();
  return true;
}

/* ---------- 通知 ---------- */
let toastTimer;
function toast(message, undo) {
  const box = $('toast');
  const button = box.querySelector('button');
  box.querySelector('span').textContent = message;
  button.hidden = !undo;
  button.onclick = () => { box.hidden = true; undo(); };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 5000 : 3000);
}

/* ---------- 入力 ---------- */
let digits = '';

function press(key) {
  if (key === '⌫') digits = digits.slice(0, -1);
  else digits = (digits + key).replace(/^0+/, '').slice(0, MAX_DIGITS);
  renderAmount();
}
function add(cat) {
  if (!digits) return toast('先に金額を入力してください');
  const entry = {
    id: newId(), amount: Number(digits), category: cat.id,
    date: $('add-date').value || today(), memo: '', created: Date.now(),
  };
  if (!commit({ entries: [...data.entries, entry] })) return;
  digits = '';
  $('add-date').value = today();
  renderAmount();
  toast(`${cat.name} ${yen(entry.amount)} を記録しました`, () =>
    commit({ entries: data.entries.filter((e) => e.id !== entry.id) }));
}
function categoryButtons(onPick) {
  return CATEGORIES.map((c) => {
    const b = el('button', { type: 'button', onclick: () => onPick(c) }, el('span', { textContent: c.icon }), c.name);
    b.dataset.id = c.id;
    return b;
  });
}

function renderAmount() {
  $('amount').textContent = yen(Number(digits));
  $('amount').classList.toggle('empty', !digits);
}
function renderSummary() {
  const spent = sum(inMonth(thisMonth()));
  const { budget } = data;
  const value = $('sum-value');
  $('sum-bar').hidden = !budget;
  value.classList.toggle('over', budget > 0 && spent > budget);
  if (!budget) {
    $('sum-label').textContent = '今月の支出';
    value.textContent = yen(spent);
    $('sum-detail').textContent = '「設定」で予算を決めると、残りが表示されます';
    return;
  }
  const rest = budget - spent;
  const now = new Date();
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  $('sum-label').textContent = rest < 0 ? '今月の予算オーバー' : '今月の残り';
  value.textContent = yen(Math.abs(rest));
  $('sum-bar').classList.toggle('full', rest < 0);
  $('sum-bar').firstElementChild.style.width = `${Math.min(100, (spent / budget) * 100)}%`;
  $('sum-detail').textContent = `支出 ${yen(spent)} / 予算 ${yen(budget)}`
    + (rest > 0 ? `・1日 ${yen(Math.floor(rest / daysLeft))}` : '');
}

/* ---------- 履歴 ---------- */
let month = thisMonth();

function shiftMonth(step) {
  const [y, m] = month.split('-').map(Number);
  month = toDateStr(new Date(y, m - 1 + step, 1)).slice(0, 7);
  renderList();
}
function lastMonth() {
  return data.entries.reduce((m, e) => (e.date.slice(0, 7) > m ? e.date.slice(0, 7) : m), thisMonth());
}
const line = (left, right, cls = '') =>
  el('div', { className: `line ${cls}` }, el('span', { textContent: left }), el('span', { textContent: right }));

function renderList() {
  const [y, m] = month.split('-').map(Number);
  $('month-name').textContent = `${y}年${m}月`;
  $('next').disabled = month >= lastMonth();

  const entries = inMonth(month).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  const totals = CATEGORIES
    .map((c) => ({ c, total: sum(entries.filter((e) => e.category === c.id)) }))
    .filter((t) => t.total > 0)
    .sort((a, b) => b.total - a.total);
  $('breakdown').replaceChildren(
    line('支出合計', yen(sum(entries)), 'total'),
    ...totals.map(({ c, total }) => line(`${c.icon} ${c.name}`, yen(total))),
  );

  const nodes = [];
  let day = '';
  for (const e of entries) {
    if (e.date !== day) {
      day = e.date;
      const [yy, mm, dd] = day.split('-').map(Number);
      const week = '日月火水木金土'[new Date(yy, mm - 1, dd).getDay()];
      nodes.push(el('div', { className: 'day' },
        el('span', { textContent: `${mm}月${dd}日(${week})` }),
        el('span', { textContent: yen(sum(entries.filter((x) => x.date === e.date))) })));
    }
    const c = category(e.category);
    const name = el('span', { className: 'name' }, c.name);
    if (e.memo) name.append(el('small', { textContent: e.memo }));
    nodes.push(el('button', { className: 'item', onclick: () => openEdit(e) },
      el('span', { textContent: c.icon }), name, el('strong', { textContent: yen(e.amount) })));
  }
  $('items').replaceChildren(...(nodes.length ? nodes : [el('p', { className: 'blank', textContent: 'この月の記録はありません' })]));
}

/* ---------- 編集 ---------- */
let editing = null;
let editCat = '';

function pickEditCat(id) {
  editCat = id;
  for (const b of $('edit-cats').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
}
function openEdit(entry) {
  editing = entry.id;
  $('edit-amount').value = entry.amount;
  $('edit-date').value = entry.date;
  $('edit-memo').value = entry.memo;
  pickEditCat(entry.category);
  $('edit').showModal();
}
function saveEdit(event) {
  event.preventDefault();
  const amount = parseAmount($('edit-amount').value);
  if (!amount) return alert(`金額は1円以上、${MAX_DIGITS}桁以内の数字で入力してください`);
  const patch = { amount, category: editCat, date: $('edit-date').value, memo: $('edit-memo').value.trim() };
  const saved = commit({ entries: data.entries.map((e) => (e.id === editing ? { ...e, ...patch } : e)) });
  $('edit').close();
  if (saved) toast('変更を保存しました');
}
function deleteEdit() {
  const removed = data.entries.find((e) => e.id === editing);
  $('edit').close();
  if (removed && commit({ entries: data.entries.filter((e) => e.id !== editing) })) {
    toast('削除しました', () => commit({ entries: [...data.entries, removed] }));
  }
}

/* ---------- 設定 ---------- */
function renderSettings() {
  $('budget').value = data.budget || '';
  $('last-backup').textContent = `前回の書き出し: ${data.lastBackup ? data.lastBackup.replaceAll('-', '/') : 'まだありません'}`;
}
function saveBudget(event) {
  event.preventDefault();
  const text = $('budget').value.trim();
  const budget = text ? parseAmount(text) : 0;
  if (budget === null) return toast(`${MAX_DIGITS}桁以内の数字で入力してください`);
  document.activeElement.blur();
  if (commit({ budget })) toast(budget ? '予算を保存しました' : '予算を解除しました');
}
async function exportData() {
  const { budget, entries } = data;
  const file = new File([JSON.stringify({ app: 'kakeibo', budget, entries }, null, 1)],
    `kakeibo-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name !== 'AbortError') toast('書き出せませんでした');
      return;
    }
  } else {
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  commit({ lastBackup: today() });
}
async function importData(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let next;
  try {
    next = normalize(JSON.parse(await file.text()));
  } catch {
    return toast('このファイルは家計簿のバックアップとして読み込めません');
  }
  if (!confirm(`今の記録 ${data.entries.length}件 を、バックアップの ${next.entries.length}件 に置き換えます。よろしいですか?`)) return;
  if (commit({ budget: next.budget, entries: next.entries })) toast('復元しました');
}

/* ---------- 画面 ---------- */
let view = 'add';
function show(name) {
  view = name;
  for (const v of ['add', 'list', 'set']) $(`view-${v}`).hidden = v !== name;
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'list') month = thisMonth();
  render();
}
function render() {
  renderSummary();
  renderList();
  renderSettings();
}

$('toast').onclick = () => { $('toast').hidden = true; };
$('keys').append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((k) => {
  const b = el('button', { type: 'button', textContent: k, onclick: () => press(k) });
  if (k === '⌫') b.setAttribute('aria-label', '1文字消す');
  return b;
}));
$('add-cats').append(...categoryButtons(add));
$('edit-cats').append(...categoryButtons((c) => pickEditCat(c.id)));
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => show(b.dataset.view); });
$('prev').onclick = () => shiftMonth(-1);
$('next').onclick = () => shiftMonth(1);
$('edit-form').onsubmit = saveEdit;
$('edit-cancel').onclick = () => $('edit').close();
$('edit-delete').onclick = deleteEdit;
$('budget-form').onsubmit = saveBudget;
$('export').onclick = exportData;
$('import').onclick = () => $('file').click();
$('file').onchange = importData;
document.addEventListener('keydown', (e) => {
  if (view !== 'add' || e.target.matches('input') || e.metaKey || e.ctrlKey) return;
  if (/^\d$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') press('⌫');
});

// 日をまたいで開き直したときに、日付と残り予算を今日のものにする
let shownDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || shownDay === today()) return;
  shownDay = today();
  $('add-date').value = shownDay;
  render();
});

$('add-date').value = today();
renderAmount();
show('add');

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
