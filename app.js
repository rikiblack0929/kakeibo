'use strict';
// 日付や予算の計算は logic.js にある。
// このファイルは公開されるので、カード名・返済名・金額など個人の情報は書かない

const KEY = 'kakeibo.v2';
const OLD_KEY = 'kakeibo.v1';
const MAX_DIGITS = 8;
const DEFAULT_CATS = [
  { id: 'food', name: '食費', icon: '🍙' },
  { id: 'daily', name: '日用品', icon: '🧴' },
  { id: 'fun', name: '趣味', icon: '⭐' },
  { id: 'social', name: '交際費', icon: '🍻' },
];
// 最初の版にだけあったカテゴリ。記録があるときだけ引き継ぐ
const OLD_CATS = {
  transport: { name: '交通費', icon: '🚃' }, clothes: { name: '衣服・美容', icon: '👕' },
  fixed: { name: '固定費', icon: '🏠' }, other: { name: 'その他', icon: '📦' },
};

const $ = (id) => document.getElementById(id);
const yen = (n) => (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
const today = () => toDateStr(new Date());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const shortDate = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8))}`;
const weekday = (s) => '日月火水木金土'[toDate(s).getDay()];
const monthName = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const line = (left, right, cls = '') =>
  el('div', { className: `line ${cls}` }, el('span', { textContent: left }), el('span', { textContent: right }));
const note = (text) => el('p', { className: 'note', textContent: text });

// 全角数字・カンマ・¥ を許容して整数にする。空欄は 0、不正なら null
function parseAmount(text) {
  const s = text.normalize('NFKC').replace(/[,\s¥円]/g, '');
  if (!s) return 0;
  return /^\d+$/.test(s) && s.length <= MAX_DIGITS ? Number(s) : null;
}
function parseDay(text) {
  const n = parseAmount(text);
  return n >= 1 && n <= 31 ? n : null;
}

/* ---------- データ ---------- */
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDateStr(toDate(s)) === s;
const isMonth = (s) => typeof s === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
const money = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const dayNum = (n, fallback) => (Number.isInteger(n) && n >= 1 && n <= 31 ? n : fallback);
const payId = (p) => (CARD_IDS.includes(p) ? p : 'cash');

function emptyData() {
  return normalize({ v: 2, entries: [] });
}
function normalizeCard(c, fallback) {
  return { name: String(c?.name || fallback.name), close: dayNum(c?.close, fallback.close), payDay: dayNum(c?.payDay, fallback.payDay) };
}
function normalizeFixed(f) {
  return {
    id: String(f.id || newId()), name: String(f.name || '固定費'), amount: money(f.amount), pay: payId(f.pay),
    day: dayNum(f.day, 0), start: isMonth(f.start) ? f.start : '', end: isMonth(f.end) ? f.end : '',
  };
}
// 読み込んだものを必ずこの形にそろえる。記録が壊れていれば例外にする
function normalize(raw) {
  if (!raw || !Array.isArray(raw.entries)) throw new Error('形式が違います');
  if (raw.v !== 2) raw = migrate(raw);
  const entries = raw.entries.map((e) => {
    if (!e || !Number.isSafeInteger(e.amount) || e.amount <= 0 || !isDate(e.date)) throw new Error('壊れた記録があります');
    return {
      id: String(e.id || newId()), amount: e.amount, category: String(e.category || ''), pay: payId(e.pay),
      date: e.date, memo: String(e.memo || ''), created: Number(e.created) || 0,
      ...(e.fixed ? { fixed: String(e.fixed), name: String(e.name || '固定費'), kept: !!e.kept } : {}),
    };
  });
  const categories = (Array.isArray(raw.categories) ? raw.categories : DEFAULT_CATS)
    .map((c) => ({ id: String(c.id), name: String(c.name), icon: String(c.icon || '🏷️'), hidden: !!c.hidden, color: c.color }));
  // 並べ替えや絞り込みで色が変わらないよう、空いている番号を割り当てて保存する
  const taken = new Set(categories.map((c) => c.color).filter(Number.isInteger));
  for (const c of categories) {
    if (Number.isInteger(c.color)) continue;
    c.color = 0;
    while (taken.has(c.color)) c.color += 1;
    taken.add(c.color);
  }
  const plans = {};
  for (const [k, p] of Object.entries(raw.plans || {})) {
    if (!isMonth(k)) continue;
    plans[k] = {
      salary: money(p.salary), mode: p.mode === 'each' ? 'each' : 'sum', cash: money(p.cash),
      card: money(p.card), card1: money(p.card1), card2: money(p.card2),
      cats: Object.fromEntries(Object.entries(p.cats || {}).map(([id, n]) => [id, money(n)])),
    };
  }
  return {
    v: 2, entries, categories, plans,
    fixed: (raw.fixed || []).map(normalizeFixed),
    recorded: { ...raw.recorded },
    moves: Object.fromEntries(Object.entries(raw.moves || {}).filter(([k, l]) => isMonth(k) && Array.isArray(l))
      .map(([k, l]) => [k, l.filter((m) => m && money(m.amount)).map((m) => ({ from: String(m.from), to: String(m.to), amount: m.amount }))])),
    payMoves: (Array.isArray(raw.payMoves) ? raw.payMoves : []).filter((m) => m && money(m.amount) && isMonth(m.from?.ym) && isMonth(m.to?.ym))
      .map((m) => ({ id: String(m.id || newId()), amount: m.amount, from: { pay: payId(m.from.pay), ym: m.from.ym }, to: { pay: payId(m.to.pay), ym: m.to.ym } })),
    bills: Object.fromEntries(Object.entries(raw.bills || {}).filter(([, n]) => Number.isSafeInteger(n) && n >= 0)),
    cards: {
      card1: normalizeCard(raw.cards?.card1, { name: 'カード1', close: 31, payDay: 27 }),
      card2: normalizeCard(raw.cards?.card2, { name: 'カード2', close: 31, payDay: 27 }),
    },
    payday: dayNum(raw.payday, 25),
    periodStart: dayNum(raw.periodStart, 28),
    lastPay: payId(raw.lastPay),
    since: isDate(raw.since) ? raw.since : today(),
    lastBackup: isDate(raw.lastBackup) ? raw.lastBackup : '',
  };
}
// 最初の版のデータ。支払い方法が無かったので現金として引き継ぐ
function migrate(old) {
  const entries = old.entries.map((e) => ({ ...e, pay: 'cash', category: e.category === 'eatout' ? 'food' : e.category }));
  const used = new Set(entries.map((e) => e.category));
  const kept = Object.entries(OLD_CATS).filter(([id]) => used.has(id)).map(([id, c]) => ({ id, ...c }));
  const dates = entries.filter((e) => e.created).map((e) => toDateStr(new Date(e.created))).sort();
  return { v: 2, entries, categories: [...DEFAULT_CATS, ...kept], since: dates[0], lastBackup: old.lastBackup };
}
function load() {
  const key = localStorage.getItem(KEY) ? KEY : OLD_KEY; // 旧データは消さずに残す
  const text = localStorage.getItem(key);
  if (!text) return emptyData();
  try {
    return normalize(JSON.parse(text));
  } catch {
    localStorage.setItem(`${key}.broken.${Date.now()}`, text);
    setTimeout(() => toast('保存データを読み込めませんでした。バックアップから復元してください'));
    return emptyData();
  }
}
let data = load();
setPeriodStart(data.periodStart);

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
  setPeriodStart(data.periodStart);
  render();
  return true;
}
function recordFixed() {
  const due = dueFixed(data, today());
  if (!due.length) return 0;
  const recorded = { ...data.recorded };
  const added = due.map(({ f, ym, date }) => {
    recorded[recordKey(f, ym)] = 1;
    return { id: newId(), amount: f.amount, category: '', pay: f.pay, date, memo: '', created: Date.now(), fixed: f.id, name: f.name };
  });
  return commit({ entries: [...data.entries, ...added], recorded }) ? added.length : 0;
}

const colorOf = (c) => (c.color < 8 ? `var(--c${c.color})` : 'var(--sub)');
const category = (id) => data.categories.find((c) => c.id === id) || { id, name: '未分類', icon: '🏷️', color: 99 };
const visibleCats = () => data.categories.filter((c) => !c.hidden);
const payName = (p) => (p === 'cash' ? '現金' : data.cards[p].name);
const payOptions = (cash = '現金') => [['cash', cash], ...CARD_IDS.map((id) => [id, data.cards[id].name])];

/* ---------- 部品 ---------- */
let toastTimer;
function toast(message, undo) {
  const box = $('toast');
  const button = box.querySelector('button');
  box.querySelector('span').textContent = message;
  button.hidden = !undo;
  button.onclick = () => { box.hidden = true; undo(); };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 5000 : 3500);
}
function segment(box, options, value, onPick) {
  box.replaceChildren(...options.map(([id, label]) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => onPick(id) });
    b.setAttribute('aria-pressed', String(id === value));
    return b;
  }));
}
function categoryButtons(box, list, value, onPick) {
  box.replaceChildren(...list.map((c) => {
    const b = el('button', { type: 'button', onclick: () => onPick(c) }, el('span', { textContent: c.icon }), c.name);
    if (value !== null) b.setAttribute('aria-pressed', String(c.id === value));
    return b;
  }));
}
function pager(box, title, detail, onStep, canNext = true) {
  const next = el('button', { textContent: '›', disabled: !canNext, onclick: () => onStep(1) });
  const prev = el('button', { textContent: '‹', onclick: () => onStep(-1) });
  prev.setAttribute('aria-label', '前へ');
  next.setAttribute('aria-label', '次へ');
  box.replaceChildren(prev, el('div', {}, el('strong', { textContent: title }), el('span', { className: 'label', textContent: detail })), next);
}
const periodName = (p) => monthName(periodMonth(periodRange(p)));
const periodText = (p) => periodRange(p).map(shortDate).join('〜');
function progress(used, budget, color) {
  const bar = el('div', { className: `bar${used > budget ? ' full' : ''}` }, el('i'));
  bar.firstChild.style.width = `${budget > 0 ? Math.min(100, (used / budget) * 100) : used > 0 ? 100 : 0}%`;
  if (color && used <= budget) bar.firstChild.style.background = color;
  return bar;
}
const restText = (rest) => (rest < 0 ? `${yen(-rest)} オーバー` : `残り ${yen(rest)}`);
// 金額欄をまとめて読む。1つでも不正なら null
function readMoney(ids) {
  const out = {};
  for (const id of ids) {
    out[id] = parseAmount($(id).value);
    if (out[id] === null) {
      $(id).focus();
      return null;
    }
  }
  return out;
}
const salaryName = (ym) => { const d = payday(data.payday, ym); return `${shortDate(d)}(${weekday(d)})の給料`; };
const rangeText = (range) => range.map(shortDate).join('〜');
const badMoney = () => alert(`金額は${MAX_DIGITS}桁以内の数字で入力してください`);
function onSubmit(id, handler) {
  $(id).querySelector('form').onsubmit = (event) => { event.preventDefault(); handler(); };
}

/* ---------- 入力 ---------- */
let digits = '';
let pending = null; // 確認待ちの記録

function press(key) {
  if (key === '⌫') digits = digits.slice(0, -1);
  else digits = (digits + key).replace(/^0+/, '').slice(0, MAX_DIGITS);
  renderAmount();
}
function askAdd(cat) {
  if (!digits) return toast('先に金額を入力してください');
  pending = {
    id: newId(), amount: Number(digits), category: cat.id, pay: data.lastPay,
    date: $('add-date').value || today(), memo: $('add-memo').value.trim(), created: Date.now(),
  };
  $('ask-text').textContent = `${pending.amount.toLocaleString('ja-JP')}円を「${cat.name}」で追加しますか?`;
  const b = payBudget(pending.pay, pending.date);
  $('ask-info').replaceChildren(
    line('支払い方法', payName(pending.pay)),
    line('日付', `${shortDate(pending.date)}(${weekday(pending.date)})${pending.date === today() ? ' 今日' : ''}`),
    ...(pending.memo ? [line('メモ', pending.memo)] : []),
    ...(b.budget === null ? [] : [line(`追加後の${b.label}`, yen(b.budget - b.used - pending.amount), 'rule')]));
  $('ask').showModal();
}
function confirmAdd() {
  const entry = pending;
  pending = null;
  $('ask').close();
  if (!entry || !commit({ entries: [...data.entries, entry] })) return;
  digits = '';
  $('add-memo').value = '';
  renderAmount();
  toast(`${category(entry.category).name} ${yen(entry.amount)} を追加しました`, () =>
    commit({ entries: data.entries.filter((e) => e.id !== entry.id) }));
}
function setDate(date) {
  $('add-date').value = date;
  $('to-today').hidden = date === today();
}
function renderAmount() {
  $('amount').textContent = yen(Number(digits));
  $('amount').classList.toggle('empty', !digits);
}
const hasPlan = (plan) => plan.cash + plan.card + plan.card1 + plan.card2 > 0;

// その日にその方法で払うときの予算と使った額。budget が null なら予算なし
function payBudget(pay, date) {
  return sideBudget(pay, salaryMonthFor(data, pay, date));
}
function sideBudget(pay, month) {
  const { ym, plan, budget, used, ranges } = salaryBudget(data, month, today());
  const base = { ym, range: ranges[pay], used: used[pay], budget: null, label: '残り' };
  if (!hasPlan(plan)) return base;
  if (budget[pay] === null) return { ...base, label: 'カード2枚の残り', budget: budget.card, used: used.card, own: used[pay] };
  return { ...base, label: `${payName(pay)}の残り`, budget: budget[pay] };
}
function renderAdd() {
  segment($('add-pay'), payOptions(), data.lastPay, (id) => commit({ lastPay: id }));
  categoryButtons($('add-cats'), visibleCats(), null, askAdd);

  const now = today();
  const b = payBudget(data.lastPay, now);
  const ready = b.budget !== null;
  const rest = b.budget - b.used;
  $('sum-label').textContent = `${ready ? b.label : `${payName(data.lastPay)}で使った額`}(${rangeText(b.range)})`;
  $('sum-value').textContent = yen(ready ? rest : b.used);
  $('sum-value').classList.toggle('over', ready && rest < 0);
  $('sum-bar').replaceWith(Object.assign(progress(b.used, b.budget), { id: 'sum-bar', hidden: !ready }));
  const part = (label, n) => el('span', {}, `${label} `, el('b', { textContent: yen(n) }));
  $('sum-split').replaceChildren(...(ready
    ? [part('予算', b.budget), part('使った', b.used), ...(b.own === undefined ? [] : [part(`うち${payName(data.lastPay)}`, b.own)]), rest < 0 ? el('button', { className: 'link', textContent: 'ほかの予算から補う', onclick: () => openPayMove(data.lastPay) })
      : part('1日あと', pace(rest, b.range[1], now).perDay),
      ...(data.lastPay === 'cash' ? [] : [`${salaryName(b.ym)}で払う分`])]
    : ['「予算管理」で予算を決めると、残りが表示されます']));
}

/* ---------- カレンダー ---------- */
let calMode = 'month';
let calPeriod = periodOf(today());
let calSalary = null; // カード・現金の表示で選んだ給料の月。null なら今の期間
let calDay = null; // 選んだ日。null なら期間すべて

// 今カードを使うと払うことになる給料(2枚で違うときは早いほう)
const currentSalary = () => CARD_IDS.map((id) => salaryMonthFor(data, id, today())).sort()[0];

const calMonth = () => calSalary || (calMode === 'cash' ? salaryMonthFor(data, 'cash', today()) : currentSalary());

// 表示する範囲・予算・記録をそろえる。現金とカードは期間が大きくずれるので分けて見せる。
// カードは2枚それぞれの期間から外れた分を含めない
function calendarData() {
  const now = today();
  if (calMode === 'month') {
    const m = monthBudget(data, calPeriod, now);
    return { range: m.range, ready: m.budget > 0, budget: m.budget, labels: ['変動費の予算', '使った', '残り'], detail: rangeText(m.range), has: (e) => within(e.date, m.range) };
  }
  const ym = calMonth();
  const b = salaryBudget(data, ym, now);
  const from = `${shortDate(payday(data.payday, ym))}の給料`;
  if (calMode === 'cash') {
    return {
      range: b.ranges.cash, ready: hasPlan(b.plan), budget: b.budget.cash, labels: ['現金の予算', '現金で使った', '現金の残り'],
      detail: `${from}で使う分 ${rangeText(b.ranges.cash)}`, has: (e) => e.pay === 'cash' && within(e.date, b.ranges.cash),
    };
  }
  const edges = CARD_IDS.flatMap((id) => b.ranges[id]).sort();
  const range = [edges[0], edges[3]];
  return {
    range, ready: hasPlan(b.plan), budget: b.budget.card, labels: ['カード2枚の予算', 'カードで使った', 'カードの残り'],
    detail: `${from}で払う分 ${rangeText(range)}`,
    has: (e) => e.pay !== 'cash' && within(e.date, b.ranges[e.pay]),
  };
}
function renderCalendar() {
  const now = today();
  segment($('cal-mode'), [['month', '全部(1か月)'], ['cash', '現金'], ['card', 'カード']], calMode, (id) => { calMode = id; calDay = calSalary = null; renderCalendar(); });
  const { range, ready, budget, labels, detail, has } = calendarData();
  pager($('cal-month'), monthName(periodMonth(range)), detail, (n) => {
    if (calMode === 'month') calPeriod = addMonths(calPeriod, n);
    else calSalary = addMonths(calMonth(), n);
    calDay = null;
    renderCalendar();
  });
  const entries = data.entries.filter(has).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  const planned = plannedFixed(data, range).filter(has);

  const cells = [...'日月火水木金土'].map((w, i) => el('div', { className: `week ${['sun', '', '', '', '', '', 'sat'][i]}`, textContent: w }));
  const last = addDays(range[1], 6 - toDate(range[1]).getDay());
  let rest = budget;
  for (let d = addDays(range[0], -toDate(range[0]).getDay()); d <= last; d = addDays(d, 1)) {
    const w = toDate(d).getDay();
    const red = w === 0 || holidays(Number(d.slice(0, 4))).has(d);
    const cell = el('button', { type: 'button' }, el('b', { textContent: Number(d.slice(8)) === 1 ? shortDate(d) : Number(d.slice(8)) }));
    cell.className = [red ? 'sun' : w === 6 ? 'sat' : '', within(d, range) ? '' : 'out', d === now ? 'now' : ''].join(' ');
    cells.push(cell);
    if (!within(d, range)) {
      cell.disabled = true;
      continue;
    }
    const spent = sum(entries.filter((e) => e.date === d && !e.fixed));
    rest -= spent;
    if (entries.some((e) => e.date === d && e.fixed) || planned.some((f) => f.date === d)) cell.firstChild.append(' ●');
    if (spent) cell.append(el('span', { className: 'spent', textContent: spent.toLocaleString('ja-JP') }));
    if (ready && d <= now) cell.append(el('span', { className: rest < 0 ? 'spent' : 'left', textContent: rest.toLocaleString('ja-JP') }));
    cell.setAttribute('aria-pressed', String(d === calDay));
    cell.onclick = () => { calDay = calDay === d ? null : d; renderCalendar(); };
  }
  $('cal-grid').replaceChildren(...cells);

  const total = (label, n, cls) => el('div', {}, label, el('b', { textContent: yen(n), className: cls }));
  const used = sum(entries.filter((e) => !e.fixed));
  $('cal-totals').replaceChildren(...(ready ? [total(labels[0], budget, '')] : []),
    total(labels[1], used, 'spent'), ...(ready ? [total(labels[2], budget - used, used > budget ? 'spent' : 'left')] : []));
  $('cal-fixed').textContent = `このほかに固定費 ${yen(sum(entries.filter((e) => e.fixed)))}(記録済み)`;
  renderCalendarList(entries, planned);
}
function renderCalendarList(entries, planned) {
  const nodes = [];
  if (calDay) {
    const date = calDay;
    entries = entries.filter((e) => e.date === date);
    nodes.push(el('div', { className: 'dayhead' }, el('strong', { textContent: `${shortDate(date)}(${weekday(date)})` }),
      el('span', {}, el('button', { textContent: 'この日に追加', onclick: () => { if (calMode === 'cash') commit({ lastPay: 'cash' }); show('add'); setDate(date); } }), ' ',
        el('button', { textContent: 'すべて表示', onclick: () => { calDay = null; renderCalendar(); } }))));
    nodes.push(...planned.filter((f) => f.date === date).map((f) => line(`📌 ${f.name}(${payName(f.pay)}・予定)`, yen(f.amount))));
  }
  const planCount = nodes.length;
  let day = calDay;
  for (const e of entries) {
    if (e.date !== day) {
      day = e.date;
      nodes.push(el('div', { className: 'day' },
        el('span', { textContent: `${shortDate(day)}(${weekday(day)})` }),
        el('span', { textContent: yen(sum(entries.filter((x) => x.date === e.date))) })));
    }
    const c = e.fixed ? { icon: '📌', name: e.name } : category(e.category);
    const detail = [payName(e.pay), e.fixed && '固定費', e.memo].filter(Boolean).join('・');
    nodes.push(el('button', { className: 'item', onclick: () => openEdit(e) },
      el('span', { textContent: c.icon }),
      el('span', { className: 'name' }, c.name, el('small', { textContent: detail })),
      el('strong', { textContent: yen(e.amount) })));
  }
  if (!entries.length && planCount < 2) nodes.push(el('p', { className: 'blank', textContent: '記録はありません' }));
  $('cal-list').replaceChildren(...nodes);
}

let editing = null;
function openEdit(entry) {
  editing = { ...entry };
  $('edit-title').textContent = entry.fixed ? `固定費: ${entry.name}` : '記録の編集';
  $('edit-amount').value = entry.amount;
  $('edit-date').value = entry.date;
  $('edit-memo').value = entry.memo;
  renderEditChoices();
  $('edit').showModal();
}
function renderEditChoices() {
  const list = data.categories.filter((c) => !c.hidden || c.id === editing.category);
  $('edit-cats').hidden = !!editing.fixed;
  categoryButtons($('edit-cats'), list, editing.category, (c) => { editing.category = c.id; renderEditChoices(); });
  segment($('edit-pay'), payOptions(), editing.pay, (id) => { editing.pay = id; renderEditChoices(); });
}
function saveEdit() {
  const amount = parseAmount($('edit-amount').value);
  if (!amount) return alert(`金額は1円以上、${MAX_DIGITS}桁以内の数字で入力してください`);
  const next = { ...editing, amount, date: $('edit-date').value, memo: $('edit-memo').value.trim() };
  if (next.fixed) next.kept = true; // 手で直した固定費は、設定にそろえる対象から外す
  if (commit({ entries: data.entries.map((e) => (e.id === next.id ? next : e)) })) toast('変更を保存しました');
  $('edit').close();
}
function deleteEdit() {
  const removed = data.entries.find((e) => e.id === editing.id);
  $('edit').close();
  if (removed && commit({ entries: data.entries.filter((e) => e.id !== removed.id) })) {
    toast('削除しました', () => commit({ entries: [...data.entries, removed] }));
  }
}

/* ---------- 予算 ---------- */
let planTab = 'salary';
let planSalary = null; // null なら currentSalary()
let planPeriod = periodOf(today());

let planPick = 'all';

// 使った額をカテゴリの色で、残りを灰色で示す輪
function donut(slices, whole, label, value, detail, over) {
  const NS = 'http://www.w3.org/2000/svg';
  const R = 50;
  const C = 2 * Math.PI * R;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${label} ${value}。${slices.map((s) => `${s.name} ${yen(s.amount)}`).join('、')}`);
  const ring = (color, from, length) => {
    const c = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: 60, cy: 60, r: R, fill: 'none', 'stroke-width': 15, 'stroke-dasharray': `${length} ${C - length}`, 'stroke-dashoffset': -from })) c.setAttribute(k, v);
    c.style.stroke = color;
    svg.append(c);
  };
  ring('var(--line)', 0, C);
  let at = 0;
  for (const s of slices) {
    const length = (s.amount / whole) * C;
    ring('var(--card)', at, length); // 区切りのすき間
    ring(s.color, at, slices.length > 1 || length < C ? Math.max(length - 1.2, Math.min(length, 0.6)) : length);
    at += length;
  }
  return el('div', { className: 'donut' }, svg, el('div', {}, label, el('b', { textContent: value, className: over ? 'over' : '' }), detail));
}
const swatch = (c) => {
  const dot = el('span', { className: 'dot' });
  dot.style.background = colorOf(c);
  return dot;
};
function renderPlan() {
  segment($('plan-tab'), [['salary', '給料ごと'], ['cats', 'カテゴリ'], ['bills', '引き落とし']], planTab, (id) => { planTab = id; renderPlan(); $('view-plan').scrollTop = 0; });
  for (const id of ['salary', 'cats', 'bills']) $(`plan-${id}`).hidden = planTab !== id;
  ({ salary: renderSalary, cats: renderCats, bills: renderBills })[planTab]();
}
const planButton = (plan, ym) => el('button', {
  className: 'btn primary', textContent: hasPlan(plan) ? '予算を変更' : '予算を決める', onclick: () => openPlan(ym),
});
const noPlan = (plan, ym) => [el('h2', { textContent: '予算はまだ決まっていません' }),
  note('先に「設定」で固定費を登録しておくと、使えるお金を正しく計算できます。'), planButton(plan, ym)];
const facts = (list) => el('div', { className: 'totals' }, ...list.map(([k, n]) => el('div', {}, k, el('b', { textContent: yen(n) }))));
// 記録をカテゴリごとに合計する
function byCategory(list, budgets = {}) {
  return [...new Set([...data.categories.map((c) => c.id), ...list.map((e) => e.category)])]
    .map((id) => ({ c: category(id), amount: sum(list.filter((e) => e.category === id)), budget: budgets[id] || 0 }));
}
function budgetDonut(cats, used, budget) {
  const slices = cats.filter((x) => x.amount).sort((a, b) => a.c.color - b.c.color)
    .map((x) => ({ name: x.c.name, amount: x.amount, color: colorOf(x.c) }));
  if (budget === null) return donut(slices, used || 1, '使った', yen(used), '');
  return donut(slices, Math.max(budget, used, 1), used > budget ? 'オーバー' : '残り', yen(Math.abs(budget - used)),
    budget > 0 ? `${Math.round((used / budget) * 100)}% 使用` : '', used > budget);
}

function renderSalary() {
  const now = today();
  const ym = planSalary || currentSalary();
  const b = salaryBudget(data, ym, now);
  const ready = hasPlan(b.plan);
  pager($('salary-month'), salaryName(ym), '支払い方法ごとの残り', (n) => { planSalary = addMonths(ym, n); renderSalary(); });
  $('plan-pick').hidden = $('salary-rows').hidden = $('plan-detail').hidden = !ready;
  if (!ready) return $('salary-chart').replaceChildren(...noPlan(b.plan, ym));

  segment($('plan-pick'), [['all', '全体'], ['cash', '現金'], ['card', 'カード計'], ...CARD_IDS.map((id) => [id, payName(id)])], planPick,
    (id) => { planPick = id; renderSalary(); });
  const used = b.used[planPick];
  const budget = b.budget[planPick]; // 合算で決めたときのカード別は null
  const cats = byCategory(b.list.filter((e) => planPick === 'all' || e.pay === planPick || (planPick === 'card' && e.pay !== 'cash')));
  const range = b.ranges[planPick];
  $('salary-chart').replaceChildren(
    ...(range ? [el('div', { className: 'label', style: 'text-align:center', textContent: `${rangeText(range)}・${rangeState(range, now)}` })] : []),
    budgetDonut(cats, used, budget),
    budget === null ? note('カードは2枚合算の予算なので、ここでは使った額だけを表示しています。')
      : facts([['予算', budget], ['使った', used], ...(range && within(now, range) ? [['1日あと', pace(budget - used, range[1], now).perDay]] : [])]));

  const payRow = (pay) => {
    const limit = b.budget[pay];
    const n = b.used[pay];
    return el('div', { className: 'budget' },
      el('div', { className: 'row' }, el('span', { textContent: payName(pay) }),
        el('b', { textContent: limit === null ? `使った ${yen(n)}` : restText(limit - n), className: limit !== null && n > limit ? 'over' : '' })),
      ...(limit === null ? [] : [progress(n, limit)]),
      el('div', { className: 'row detail' }, el('span', { textContent: `${rangeText(b.ranges[pay])}・${rangeState(b.ranges[pay], now)}` }),
        el('span', { textContent: limit === null ? '' : `${yen(n)} / ${yen(limit)}` })));
  };
  const rows = planPick === 'all' || planPick === 'card'
    ? (planPick === 'all' ? PAY_IDS : CARD_IDS).map(payRow)
    : cats.filter((x) => x.amount).sort((x, y) => y.amount - x.amount).map(({ c, amount }) =>
      el('div', { className: 'line' }, el('span', {}, swatch(c), `${c.icon} ${c.name}`), el('span', { textContent: `${yen(amount)}(${Math.round((amount / used) * 100)}%)` })));
  $('salary-rows').replaceChildren(el('h2', { textContent: range ? '何に使ったか' : '支払い方法ごと' }),
    ...(rows.length ? rows : [note('まだ記録がありません')]),
    ...data.payMoves.filter((m) => m.from.ym === ym || m.to.ym === ym).map((m) => el('div', { className: 'line' },
      el('span', {}, `移動: ${payName(m.from.pay)} → ${payName(m.to.pay)} ${yen(m.amount)}`,
        el('small', { className: 'label', style: 'display:block', textContent: `${sideText(m.from)} → ${sideText(m.to)}` })),
      el('button', { className: 'link', textContent: '取り消す', onclick: () => undoPayMove(m.id) }))),
    el('button', { className: 'btn', textContent: '足りない予算を補う', onclick: () => openPayMove() }), planButton(b.plan, ym));
  $('plan-calc').replaceChildren(...stepOne(b.plan, b.fixed, b.calc), ...stepTwo(b.plan, b.fixed, b.calc), ...stepThree(b.calc));
}
const rangeState = (range, now) => (now < range[0] ? 'これから' : now > range[1] ? '終了' : '今ここ');

/* 支払い方法の予算を、その期間だけ移す */
const sideText = (side) => rangeText(rangeFor(data, side.pay, side.ym));
const sideRest = (side) => { const b = sideBudget(side.pay, side.ym); return { ...b, rest: b.budget - b.used }; };
let payMove = null; // { pay: 足りないもの, index: 減らすものの番号 }

function openPayMove(pay) {
  // 指定が無ければ、いちばん足りていないものを最初に選ぶ
  const short = pay || PAY_IDS.map((p) => [p, sideRest(moveSources(data, p, today()).to).rest]).sort((a, b) => a[1] - b[1])[0][0];
  payMove = { pay: short, index: 0 };
  $('v-amount').value = '';
  startPayMove(short);
  $('paymove').showModal();
  $('paymove').scrollTop = 0;
}
function startPayMove(pay) {
  payMove = { pay, index: 0 };
  const { to } = moveSources(data, pay, today());
  $('v-amount').value = Math.max(0, -sideRest(to).rest) || '';
  renderPayMove();
}
function renderPayMove() {
  const { to, from } = moveSources(data, payMove.pay, today());
  const target = sideRest(to);
  const amount = parseAmount($('v-amount').value) || 0;
  segment($('v-pay'), PAY_IDS.map((p) => [p, payName(p)]), payMove.pay, startPayMove);
  $('v-to').textContent = `今の期間 ${sideText(to)}・${restText(target.rest)}`;
  $('v-from').replaceChildren(...from.map((side, i) => {
    const s = sideRest(side);
    const label = side.pay === 'cash' ? `${shortDate(payday(data.payday, side.ym))}からの現金` : `今の${payName(side.pay)}`;
    const b = el('button', { type: 'button', className: 'item', onclick: () => { payMove.index = i; renderPayMove(); } },
      el('span', { className: 'name' }, label, el('small', { textContent: `${sideText(side)}・${shortDate(payday(data.payday, side.ym))}の給料で取り戻せる` })),
      el('strong', { textContent: restText(s.rest), className: s.rest < 0 ? 'over' : '' }));
    b.setAttribute('aria-pressed', String(i === payMove.index));
    return b;
  }));
  const source = from[payMove.index];
  const row = (side, name, diff) => {
    const { rest } = sideRest(side);
    return Object.assign(line(name, `${restText(rest)} → ${restText(rest + diff)}`), { className: `line${rest + diff < 0 ? ' over' : ''}` });
  };
  $('v-preview').replaceChildren(row(to, payName(to.pay), amount),
    row(source, source.pay === to.pay ? '次の給料の現金' : payName(source.pay), -amount), ...accountCheck(to, target, amount));
}
// 現金を増やすときは、今回の給料から払う引き落としに足りるかの目安を出す
function accountCheck(to, target, amount) {
  const c = salaryCycle(data, to.ym, today());
  if (to.pay !== 'cash' || !c.salary) return [];
  const left = c.rest - Math.max(target.budget + amount, target.used);
  const partial = c.bills.some((b) => b.partial); // 請求額が欠けていると、足りるとは言い切れない
  return [
    Object.assign(line('口座からの引き落とし', left < 0 ? `${yen(-left)} 足りない見込み` : partial ? 'まだ分かりません' : '足りる見込み'), { className: `line rule${left < 0 ? ' over' : ''}` }),
    el('p', { className: 'note', textContent: `給料 ${yen(c.salary)} から、カード代・固定費・現金の予算を引いた目安です。${partial ? '「引き落とし」でカードの請求額を入れると、正しく判定できます。' : ''}` })];
}
function savePayMove() {
  const { to, from } = moveSources(data, payMove.pay, today());
  const source = from[payMove.index];
  const amount = parseAmount($('v-amount').value);
  const { rest } = sideRest(source);
  if (!amount) return alert('移す金額を数字で入力してください');
  if (amount > rest) return alert(`減らせるのは残りの ${yen(Math.max(0, rest))} までです。足りない分は、もう一度別の予算から移してください`);
  const move = { id: newId(), from: source, to, amount };
  if (commit({ payMoves: [...data.payMoves, move] })) toast(`${payName(to.pay)}に ${yen(amount)} 移しました`, () => undoPayMove(move.id));
  $('paymove').close();
}
function undoPayMove(id) {
  if (commit({ payMoves: data.payMoves.filter((m) => m.id !== id) })) toast('予算の移動を取り消しました');
}

function renderCats() {
  const now = today();
  const m = monthBudget(data, planPeriod, now);
  const current = within(now, m.range);
  pager($('plan-month'), periodName(planPeriod), periodText(planPeriod), (n) => { planPeriod = addMonths(planPeriod, n); renderCats(); });
  $('cats-rows').hidden = !hasPlan(m.plan);
  if (!hasPlan(m.plan)) return $('cats-chart').replaceChildren(...noPlan(m.plan, m.ym));
  const cats = byCategory(m.list, m.cats);
  $('cats-chart').replaceChildren(budgetDonut(cats, m.used, m.budget),
    facts([['予算', m.budget], ['使った', m.used], ...(current ? [['1日あと', pace(m.budget - m.used, m.range[1], now).perDay]] : [])]));
  const rows = cats.filter((x) => x.budget || x.amount).map(({ c, amount, budget }) => {
    const p = pace(budget - amount, m.range[1], now);
    const left = current && budget > amount;
    return el('div', { className: 'budget' },
      el('div', { className: 'row' }, el('span', {}, swatch(c), `${c.icon} ${c.name}`),
        el('b', { textContent: budget ? restText(budget - amount) : `${yen(amount)}(予算なし)`, className: budget && amount > budget ? 'over' : '' })),
      progress(amount, budget, colorOf(c)),
      el('div', { className: 'row detail' }, el('span', { textContent: `${yen(amount)} / ${yen(budget)}` }), el('span', { textContent: left ? `1日 ${yen(p.perDay)}` : '' })),
      ...(left && p.week < budget - amount ? [el('div', { className: 'detail', textContent: `今週あと ${yen(p.week)}` })] : []));
  });
  $('cats-rows').replaceChildren(el('h2', { textContent: 'カテゴリごとの残り' }), ...(rows.length ? rows : [note('まだ記録がありません')]),
    ...m.moves.map((v, i) => el('div', { className: 'line' },
      el('span', { textContent: `この月だけ: ${category(v.from).name} → ${category(v.to).name} ${yen(v.amount)}` }),
      el('button', { className: 'link', textContent: '取り消す', onclick: () => undoMove(i) }))),
    ...(Object.keys(m.plan.cats).length ? [el('button', { className: 'btn', textContent: 'この月だけ予算を移す', onclick: openMove })] : []),
    planButton(m.plan, m.ym));
}
const setMoves = (list) => commit({ moves: { ...data.moves, [planPeriod]: list } });
function undoMove(index) {
  const before = data.moves[planPeriod];
  if (setMoves(before.filter((_, i) => i !== index))) toast('予算の移動を取り消しました');
}
// 残りが一番多いカテゴリから、一番少ないカテゴリへ移す形を最初に出す
function openMove() {
  const m = monthBudget(data, planPeriod, today());
  const cats = byCategory(m.list, m.cats).filter((x) => !x.c.hidden || x.budget || x.amount);
  const order = [...cats].sort((a, b) => (b.budget - b.amount) - (a.budget - a.amount));
  const options = () => cats.map((x) => el('option', { value: x.c.id, textContent: `${x.c.icon} ${x.c.name}(残り ${yen(x.budget - x.amount)})` }));
  $('move-title').textContent = `${periodName(planPeriod)}だけ予算を移す`;
  $('m-from').replaceChildren(...options());
  $('m-to').replaceChildren(...options());
  $('m-from').value = order[0].c.id;
  $('m-to').value = (order.filter((x) => x.budget || x.amount).pop() || order[0]).c.id;
  $('m-amount').value = '';
  previewMove();
  $('move').showModal();
}
function previewMove() {
  const m = monthBudget(data, planPeriod, today());
  const amount = parseAmount($('m-amount').value) || 0;
  const row = (id, diff) => {
    const budget = m.cats[id] || 0;
    const rest = budget + diff - sum(m.list.filter((e) => e.category === id));
    return [line(category(id).name, `予算 ${yen(budget)} → ${yen(budget + diff)}`),
      Object.assign(line('移した後', restText(rest)), { className: `line sub${rest < 0 ? ' over' : ''}` })];
  };
  $('m-preview').replaceChildren(...row($('m-from').value, -amount), ...row($('m-to').value, amount));
}
function saveMove() {
  const m = monthBudget(data, planPeriod, today());
  const v = { from: $('m-from').value, to: $('m-to').value, amount: parseAmount($('m-amount').value) };
  if (!v.amount) return alert('移す金額を数字で入力してください');
  if (v.from === v.to) return alert('違うカテゴリを選んでください');
  if (v.amount > (m.cats[v.from] || 0)) return alert(`${category(v.from).name}の予算 ${yen(m.cats[v.from] || 0)} より多くは移せません`);
  if (setMoves([...m.moves, v])) toast(`${category(v.from).name}から${category(v.to).name}へ ${yen(v.amount)} 移しました`);
  $('move').close();
}
const balance = (n, over, left) => (n < 0
  ? Object.assign(line(over, yen(-n)), { className: 'line over' })
  : line(n ? left : '過不足なし', n ? yen(n) : '✓'));
const stepOne = (plan, fixed, calc) => [
  line('給料', yen(plan.salary)),
  line('現金・口座払いの固定費', `- ${yen(fixed.cash)}`),
  line('配れるお金', yen(calc.distributable), 'total rule'),
];
function stepTwo(plan, fixed, calc) {
  const cards = plan.mode === 'each'
    ? CARD_IDS.flatMap((id) => [
      line(payName(id), yen(plan[id])),
      line(`うち固定費 ${yen(fixed[id])}`, `変動費 ${yen(calc.variable[id])}`, 'sub'),
    ])
    : [line('カード合計', yen(calc.card)), line(`うち固定費 ${yen(calc.cardFixed)}`, `変動費 ${yen(calc.variable.card)}`, 'sub')];
  return [line('現金', yen(plan.cash)), ...cards, balance(calc.undistributed, '配りすぎ', '配り残し'),
    line('変動費に使える額', yen(calc.variable.all), 'total rule')];
}
const stepThree = (calc) => [line('カテゴリ予算の合計', yen(calc.catTotal)), balance(calc.unassigned, '分けすぎ', '分け残し')];

let planMode = 'sum';
let planEdit = ''; // 編集中の給料の月
const MONEY_FIELDS = ['salary', 'cash', 'card', 'card1', 'card2'];
function openPlan(ym) {
  planEdit = ym;
  const plan = planFor(data, ym);
  planMode = plan.mode;
  $('plan-title').textContent = `${salaryName(ym)}からの予算`;
  for (const k of MONEY_FIELDS) $(`p-${k}`).value = plan[k] || '';
  for (const id of CARD_IDS) $(`p-${id}-name`).textContent = payName(id);
  const cats = data.categories.filter((c) => !c.hidden || plan.cats[c.id]);
  $('p-cats').replaceChildren(...cats.map((c) => el('label', { className: 'field' }, `${c.icon} ${c.name}`,
    Object.assign(el('input', { id: `p-cat-${c.id}`, type: 'text', inputMode: 'numeric', autocomplete: 'off', value: plan.cats[c.id] || '' })))));
  renderPlanForm();
  $('plan').showModal();
  $('plan').scrollTop = 0;
}
const catInputs = () => [...$('p-cats').querySelectorAll('input')].map((i) => i.id);
function readPlan(strict) {
  const ids = [...MONEY_FIELDS.map((k) => `p-${k}`), ...catInputs()];
  if (strict && !readMoney(ids)) return null;
  const val = (id) => parseAmount($(id).value) || 0;
  const plan = { mode: planMode, cats: Object.fromEntries(catInputs().map((id) => [id.slice(6), val(id)]).filter(([, n]) => n)) };
  for (const k of MONEY_FIELDS) plan[k] = val(`p-${k}`);
  return plan;
}
function setPlanMode(mode) {
  const plan = readPlan(false);
  if (mode === planMode) return;
  if (mode === 'sum') $('p-card').value = plan.card1 + plan.card2 || '';
  else if (plan.card1 + plan.card2 !== plan.card) { // 合計が変わっていれば1枚目に寄せ、合計を保つ
    $('p-card1').value = plan.card || '';
    $('p-card2').value = '';
  }
  planMode = mode;
  renderPlanForm();
}
function renderPlanForm() {
  const plan = readPlan(false);
  const fixed = salaryFixed(data, planEdit, today());
  const calc = computePlan(plan, fixed);
  segment($('p-mode'), [['sum', '2枚合算で決める'], ['each', 'カードごとに決める']], planMode, setPlanMode);
  $('p-card-field').hidden = planMode === 'each';
  $('p-each').hidden = planMode !== 'each';
  $('p-step1').replaceChildren(...stepOne(plan, fixed, calc));
  $('p-step2').replaceChildren(...stepTwo(plan, fixed, calc));
  $('p-step3').replaceChildren(...stepThree(calc));
}
function savePlan() {
  const plan = readPlan(true);
  if (!plan) return badMoney();
  if (commit({ plans: { ...data.plans, [planEdit]: plan } })) toast('予算を保存しました');
  $('plan').close();
}

/* ---------- 引き落とし ---------- */
let cycleMonth = null; // null なら次の引き落としを払う給料

const billState = (b) => (b.manual ? '請求額を入力済み' : b.closed ? '締め済み' : 'まだ増えます');
function billButton(b) {
  const detail = `${rangeText(b.range)}の利用分・${billState(b)}`;
  const name = el('span', { className: 'name' }, `${payName(b.cardId)} ${shortDate(b.payDate)}(${weekday(b.payDate)})払い`, el('small', { textContent: detail }));
  if (b.partial) name.append(el('small', { className: 'over', textContent: '使い始める前の利用分は未入力です' }));
  return el('button', { className: 'item', onclick: () => openBill(b) }, name, el('strong', { textContent: yen(b.amount) }));
}
function renderBills() {
  const now = today();
  const ym = cycleMonth || nextCycleMonth(data, now);
  const c = salaryCycle(data, ym, now);
  pager($('cycle-month'), salaryName(ym), `次の給料日の前日 ${shortDate(c.range[1])} まで`,
    (n) => { cycleMonth = addMonths(ym, n); renderBills(); });
  const result = c.salary
    ? [line('給料', yen(c.salary)), line('カードの引き落とし', `- ${yen(sum(c.bills))}`), line('現金・口座払いの固定費', `- ${yen(sum(c.fixed))}`),
      Object.assign(line(c.rest < 0 ? '足りない額' : '手元に残るお金', yen(Math.abs(c.rest))), { className: `line total rule${c.rest < 0 ? ' over' : ''}` }),
      ...(c.cashBudget ? [line(`現金の予算 ${yen(c.cashBudget)} を取ると`, c.rest < c.cashBudget ? `${yen(c.cashBudget - c.rest)} 不足` : `余り ${yen(c.rest - c.cashBudget)}`, 'sub')] : [])]
    : [note('「予算」で給料を入れると、この給料で足りるかを計算します。')];
  $('cycle').replaceChildren(el('h2', { textContent: 'この給料から払うもの' }), ...c.bills.map(billButton),
    ...c.fixed.map((f) => line(`${shortDate(f.date)} ${f.name}`, yen(f.amount), 'sub')), ...result);

  const nodes = CARD_IDS.map((id) => {
    const open = bill(data, id, closingMonth(data.cards[id], now), now);
    return [open, line(`${payName(id)}(${open.range.map(shortDate).join('〜')})`, yen(open.amount)),
      line(`${shortDate(open.payDate)}(${weekday(open.payDate)}) 引き落とし・あと${daysBetween(now, open.payDate)}日`, '', 'sub')];
  });
  $('upcoming').replaceChildren(el('h2', { textContent: '今使うと入る請求(固定費の予定を含む)' }), ...nodes.flatMap(([, ...n]) => n),
    line('2枚の合計', yen(nodes.reduce((t, [b]) => t + b.amount, 0)), 'total rule'));
}
let billOpen = null;
function openBill(b) {
  billOpen = b;
  $('bill-title').textContent = `${payName(b.cardId)} ${shortDate(b.payDate)} 引き落とし`;
  $('bill-info').replaceChildren(line('利用期間', b.range.map(shortDate).join('〜')), line('アプリの記録から', yen(b.recorded)));
  $('b-amount').value = b.manual ? b.amount : '';
  $('bill').showModal();
}
function saveBill() {
  const text = $('b-amount').value.trim();
  const n = parseAmount(text);
  if (n === null) return badMoney();
  const bills = { ...data.bills };
  if (text) bills[billOpen.key] = n; else delete bills[billOpen.key];
  if (commit({ bills })) toast('保存しました');
  $('bill').close();
}

/* ---------- 設定 ---------- */
const lastPayday = () => salaryMonthFor(data, 'cash', today());

function renderMoneySettings() {
  const now = lastPayday();
  const next = addMonths(now, 1);
  const salary = [now, next].map((ym) => planFor(data, ym).salary);
  const row = (name, detail, value, onclick) => el('button', { className: 'item', onclick },
    el('span', { className: 'name' }, name, el('small', { textContent: detail })), el('strong', { textContent: value }));
  $('set-money').replaceChildren(
    row('給料(手取り)', salary[0] === salary[1] ? '' : `${salaryName(now)}は ${yen(salary[0])}、${salaryName(next)}から変更`,
      salary[1] ? yen(salary[1]) : '未入力', openSalary),
    row('1か月の区間', 'カレンダーの「全部」とカテゴリ予算で使います', periodText(periodOf(today())), openPeriod));
}
let salaryFrom = '';
function openSalary() {
  pickSalaryFrom(addMonths(lastPayday(), 1));
  $('salary').showModal();
}
function pickSalaryFrom(ym) {
  salaryFrom = ym;
  const now = lastPayday();
  segment($('s-from'), [now, addMonths(now, 1)].map((m) => [m, `${salaryName(m)}から`]), ym, pickSalaryFrom);
  $('s-amount').value = planFor(data, ym).salary || '';
}
function saveSalary() {
  const salary = parseAmount($('s-amount').value);
  if (salary === null) return badMoney();
  if (commit({ plans: { ...data.plans, [salaryFrom]: { ...planFor(data, salaryFrom), salary } } })) toast('給料を保存しました');
  $('salary').close();
}
// 始まりと終わりは連動する(すき間や重なりができると、記録が抜けたり二重になったりするため)
const dayBefore = (n) => (n === 1 ? 31 : n - 1);
const dayAfter = (n) => (n === 31 ? 1 : n + 1);
function openPeriod() {
  $('r-start').value = data.periodStart;
  linkPeriod('r-start');
  $('period').showModal();
}
function linkPeriod(changed) {
  const day = parseDay($(changed).value);
  if (!day) return $('r-preview').replaceChildren(line('1〜31で入力してください', ''));
  if (changed === 'r-start') $('r-end').value = dayBefore(day);
  else $('r-start').value = dayAfter(day);
  setPeriodStart(parseDay($('r-start').value)); // 表示用に一時的に切り替える
  const now = periodOf(today());
  $('r-preview').replaceChildren(...[now, addMonths(now, 1)].map((p, i) => line(`${i ? '次' : '今'}の区間(${periodName(p)})`, periodText(p))));
  setPeriodStart(data.periodStart);
}
function savePeriod() {
  const day = parseDay($('r-start').value);
  if (!day || !parseDay($('r-end').value)) return alert('始まりと終わりを1〜31で入力してください');
  if (commit({ periodStart: day })) toast('予算の区間を変更しました');
  $('period').close();
}

function renderSettings() {
  renderMoneySettings();
  renderMismatch();
  const total = sum(data.fixed.filter((f) => !f.end || f.end >= monthOf(today())));
  $('set-fixed').replaceChildren(...data.fixed.map((f) => {
    const detail = f.amount && f.day
      ? [`毎月${f.day === 31 ? '末' : f.day}日`, f.pay === 'cash' ? '現金・口座' : payName(f.pay),
        f.end && `${monthName(f.end)}で終了 → 翌月から +${yen(f.amount)}`].filter(Boolean).join('・')
      : '金額・支払日が未入力です';
    return el('button', { className: 'item', onclick: () => openFixed(f) },
      el('span', { className: 'name' }, f.name, el('small', { textContent: detail, className: f.amount && f.day ? '' : 'over' })), el('strong', { textContent: yen(f.amount) }));
  }), line('毎月の合計', yen(total), 'total'));
  $('set-cats').replaceChildren(...data.categories.map((c) => el('button', { className: 'item', onclick: () => openCat(c) },
    el('span', { textContent: c.icon }), el('span', { className: 'name' }, c.name, ...(c.hidden ? [el('small', { textContent: '非表示' })] : [])), '›')));
  const day = (n) => (n === 31 ? '末' : `${n}`);
  $('set-cards').replaceChildren(el('button', { className: 'item', onclick: openCards }, el('span', { className: 'name' },
    ...CARD_IDS.map((id) => el('div', {}, payName(id), el('small', { textContent: `${day(data.cards[id].close)}日締め・翌月${day(data.cards[id].payDay)}日払い` }))),
    el('div', {}, '給料日', el('small', { textContent: `毎月${day(data.payday)}日` }))), '›'));
  $('last-backup').textContent = `前回の書き出し: ${data.lastBackup ? data.lastBackup.replaceAll('-', '/') : 'まだありません'}`;
}

// 記録済みの固定費を今の設定にそろえる(sync = false なら、そのまま残すと印を付ける)
function resolveFixed(list, sync) {
  const before = data.entries;
  const map = new Map(list.map((m) => [m.entry.id, sync ? m.next : { ...m.entry, kept: true }]));
  const entries = before.map((e) => (map.has(e.id) ? map.get(e.id) : e)).filter(Boolean);
  if (commit({ entries }) && sync) toast(`記録済みの${list.length}件をそろえました`, () => commit({ entries: before }));
}
const recordText = (e) => `${shortDate(e.date)} ${e.name} ${yen(e.amount)}(${payName(e.pay)})`;
function askResolve(id) {
  const list = fixedMismatch(data).filter((m) => m.entry.fixed === id);
  if (!list.length) return;
  const all = list.every((m) => !m.next);
  resolveFixed(list, confirm(`すでに記録された${list.length}件も${all ? '消しますか' : '新しい内容に直しますか'}?\n${list.map((m) => recordText(m.entry)).join('\n')}\n\n「キャンセル」なら、これからの分だけに反映します。`));
}
function renderMismatch() {
  const list = fixedMismatch(data);
  $('set-mismatch').hidden = !list.length;
  $('set-mismatch').replaceChildren(el('h2', { textContent: '記録済みの固定費が今の設定と違います' }),
    ...list.map((m) => el('div', { className: 'budget' }, el('div', { textContent: recordText(m.entry) }),
      el('div', { className: 'detail', textContent: m.next ? `→ ${recordText(m.next)}` : '→ 今の設定に無いので消します' }))),
    el('div', { className: 'pair' },
      el('button', { className: 'btn', textContent: 'このまま残す', onclick: () => resolveFixed(list, false) }),
      el('button', { className: 'btn primary', textContent: '設定にそろえる', onclick: () => resolveFixed(list, true) })));
}

let fixedEdit = null;
const KINDS = [['none', '終わりなし'], ['count', '残り回数'], ['balance', '残高']];
// 次に支払う月(今日までの分は支払い済みとみなす)。残り回数はここから数える
function nextFixedMonth(f) {
  let ym = f.start;
  while (dayIn(ym, f.day) <= today()) ym = addMonths(ym, 1);
  return ym;
}
function openFixed(f) {
  fixedEdit = f ? { ...f } : { id: newId(), pay: 'cash', isNew: true };
  fixedEdit.kind = f?.end ? 'count' : 'none';
  $('fixed-title').textContent = f ? '固定費の編集' : '固定費を追加';
  $('f-name').value = f?.name || '';
  $('f-amount').value = f?.amount || '';
  $('f-day').value = f?.day || '';
  $('f-start').value = f?.start || monthOf(today());
  $('f-left').value = f?.end ? Math.max(0, monthsBetween(nextFixedMonth(f), f.end) + 1) : '';
  $('f-delete').hidden = !f;
  renderFixedForm();
  $('fixed').showModal();
}
function renderFixedForm() {
  segment($('f-pay'), payOptions('現金・口座'), fixedEdit.pay, (id) => { fixedEdit.pay = id; renderFixedForm(); });
  segment($('f-kind'), KINDS, fixedEdit.kind, (id) => {
    if (id !== fixedEdit.kind) $('f-left').value = '';
    fixedEdit.kind = id;
    renderFixedForm();
  });
  $('f-left-field').hidden = fixedEdit.kind === 'none';
  $('f-left-label').textContent = fixedEdit.kind === 'balance' ? '今の残高(利息は含まないので終わる月は目安)' : 'これから払う残り回数';
}
function saveFixed() {
  const amount = parseAmount($('f-amount').value);
  const day = parseDay($('f-day').value);
  const start = $('f-start').value;
  const left = parseAmount($('f-left').value);
  if (!amount) return alert('毎月の金額を数字で入力してください');
  if (!day) return alert('支払日を1〜31で入力してください');
  if (!isMonth(start)) return alert('記録を始める月を選んでください');
  const next = { id: fixedEdit.id, name: $('f-name').value.trim() || '固定費', amount, pay: fixedEdit.pay, day, start, end: '' };
  if (fixedEdit.kind !== 'none') {
    const count = fixedEdit.kind === 'balance' ? Math.ceil((left || 0) / amount) : left;
    if (left === null || count > 600 || (count < 1 && !fixedEdit.end)) return alert('残りを正しい数字で入力してください');
    next.end = addMonths(nextFixedMonth(next), count - 1);
  }
  const fixed = fixedEdit.isNew ? [...data.fixed, next] : data.fixed.map((f) => (f.id === next.id ? next : f));
  if (commit({ fixed })) {
    const n = recordFixed();
    toast(n ? `保存しました。支払日を過ぎた${n}件を記録しました` : '保存しました');
  }
  $('fixed').close();
  askResolve(next.id);
}
function deleteFixed() {
  const before = data.fixed;
  $('fixed').close();
  if (commit({ fixed: before.filter((f) => f.id !== fixedEdit.id) })) {
    toast('削除しました', () => commit({ fixed: before }));
    askResolve(fixedEdit.id);
  }
}

let catEdit = null;
function openCat(c) {
  catEdit = c || null;
  $('cat-title').textContent = c ? 'カテゴリの編集' : 'カテゴリを追加';
  $('c-name').value = c?.name || '';
  $('c-icon').value = c?.icon || '';
  $('c-up').hidden = $('c-hide').hidden = !c;
  $('c-hide').textContent = c?.hidden ? '表示する' : '非表示';
  $('cat').showModal();
}
function saveCat(changes = {}) {
  const color = Math.max(-1, ...data.categories.map((x) => x.color)) + 1;
  const c = { id: newId(), hidden: false, color, ...catEdit, name: $('c-name').value.trim() || '名称なし', icon: $('c-icon').value.trim() || '🏷️', ...changes };
  commit({ categories: catEdit ? data.categories.map((x) => (x.id === c.id ? c : x)) : [...data.categories, c] });
  $('cat').close();
}
function moveCatUp() {
  const list = [...data.categories];
  const i = list.findIndex((c) => c.id === catEdit.id);
  if (i < 1) return;
  [list[i - 1], list[i]] = [list[i], list[i - 1]];
  commit({ categories: list });
  toast('1つ前へ移動しました');
}

function openCards() {
  const input = (id, label, value, numeric) => el('label', { className: 'field' }, label,
    el('input', { id, type: 'text', value, inputMode: numeric ? 'numeric' : 'text', maxLength: numeric ? 2 : 10, autocomplete: 'off' }));
  $('cards-fields').replaceChildren(...CARD_IDS.flatMap((id, i) => [
    input(`k-${id}-name`, `カード${i + 1}の名前`, data.cards[id].name, false),
    el('div', { className: 'two' }, input(`k-${id}-close`, '締め日', data.cards[id].close, true), input(`k-${id}-pay`, '翌月の引き落とし日', data.cards[id].payDay, true)),
  ]));
  $('k-payday').value = data.payday;
  $('cards').showModal();
}
function saveCards() {
  const cards = {};
  for (const [i, id] of CARD_IDS.entries()) {
    cards[id] = { name: $(`k-${id}-name`).value.trim() || `カード${i + 1}`, close: parseDay($(`k-${id}-close`).value), payDay: parseDay($(`k-${id}-pay`).value) };
  }
  const day = parseDay($('k-payday').value);
  if (!day || CARD_IDS.some((id) => !cards[id].close || !cards[id].payDay)) return alert('日にちは1〜31で入力してください');
  if (commit({ cards, payday: day })) toast('保存しました');
  $('cards').close();
}

/* ---------- 書き出し・読み込み ---------- */
async function exportData() {
  const file = new File([JSON.stringify({ app: 'kakeibo', ...data }, null, 1)], `kakeibo-${today()}.json`, { type: 'application/json' });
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
// 初期設定ファイル: 記録と予算はそのまま、カード・カテゴリ・固定費の項目だけ取り込む
function applySettings(raw) {
  const cats = raw.categories || [];
  const names = new Set(data.fixed.map((f) => f.name));
  const ids = new Set(cats.map((c) => c.id));
  const next = normalize({
    ...data,
    cards: raw.cards || data.cards,
    payday: raw.payday || data.payday,
    periodStart: raw.periodStart || data.periodStart,
    categories: [...cats.map((c) => ({ ...data.categories.find((x) => x.id === c.id), ...c })), ...data.categories.filter((c) => !ids.has(c.id))],
    fixed: [...data.fixed, ...(raw.fixed || []).filter((f) => !names.has(f.name))],
  });
  if (commit(next)) toast('初期設定を取り込みました');
}
async function importData(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    if (raw?.type === 'kakeibo-settings') return applySettings(raw);
    const next = normalize(raw);
    if (!confirm(`今の記録 ${data.entries.length}件 と予算・設定を、バックアップの内容(${next.entries.length}件)に置き換えます。よろしいですか?`)) return;
    if (commit(next)) toast('復元しました');
  } catch {
    return toast('このファイルは家計簿のデータとして読み込めません');
  }
  recordFixed();
}

/* ---------- 画面 ---------- */
const VIEWS = { add: renderAdd, cal: renderCalendar, plan: renderPlan, set: renderSettings };
let view = 'add';
function render() {
  VIEWS[view]();
}
function show(name) {
  view = name;
  for (const v of Object.keys(VIEWS)) $(`view-${v}`).hidden = v !== name;
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  calPeriod = planPeriod = periodOf(today());
  calDay = null;
  cycleMonth = calSalary = planSalary = null;
  render();
  $(`view-${name}`).scrollTop = 0;
}

$('toast').onclick = () => { $('toast').hidden = true; };
$('keys').append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((k) => {
  const b = el('button', { type: 'button', textContent: k, onclick: () => press(k) });
  if (k === '⌫') b.setAttribute('aria-label', '1文字消す');
  return b;
}));
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => show(b.dataset.view); });
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('add-date').onchange = () => setDate($('add-date').value || today());
$('to-today').onclick = () => setDate(today());
onSubmit('ask', confirmAdd);
$('add-memo').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); };
onSubmit('edit', saveEdit);
onSubmit('plan', savePlan);
onSubmit('fixed', saveFixed);
onSubmit('cat', () => saveCat());
onSubmit('cards', saveCards);
onSubmit('bill', saveBill);
onSubmit('salary', saveSalary);
onSubmit('move', saveMove);
$('move').oninput = previewMove;
onSubmit('paymove', savePayMove);
$('v-amount').oninput = renderPayMove;
onSubmit('period', savePeriod);
for (const id of ['r-start', 'r-end']) $(id).oninput = () => linkPeriod(id);
$('plan').oninput = renderPlanForm;
$('edit-delete').onclick = deleteEdit;
$('f-delete').onclick = deleteFixed;
$('c-hide').onclick = () => saveCat({ hidden: !catEdit.hidden });
$('c-up').onclick = moveCatUp;
$('add-fixed').onclick = () => openFixed(null);
$('add-cat').onclick = () => openCat(null);
$('export').onclick = exportData;
$('import').onclick = () => $('file').click();
$('file').onchange = importData;
document.addEventListener('keydown', (e) => {
  if (view !== 'add' || $('ask').open || e.target.matches('input') || e.metaKey || e.ctrlKey) return;
  if (/^\d$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') press('⌫');
});

// 日をまたいで開き直したときに、日付・残り・固定費を今日のものにする
let shownDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || shownDay === today()) return;
  shownDay = today();
  setDate(shownDay);
  recordFixed();
  if (!document.querySelector('dialog[open]')) show(view);
});

setDate(today());
renderAmount();
show('add');
commit({});
recordFixed();

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
