'use strict';
// 画面に依存しない計算だけを置く。日付は 'YYYY-MM-DD'、月は 'YYYY-MM' の文字列で扱う

let periodStart = 28; // 予算の月が始まる日。保存用のキーは始まる日の月(画面での呼び名は periodMonth)
const setPeriodStart = (day) => { periodStart = day; };
const CARD_IDS = ['card1', 'card2'];
const PAY_IDS = ['cash', ...CARD_IDS];

const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return toDateStr(d); };
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
const monthOf = (s) => s.slice(0, 7);
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return monthOf(toDateStr(new Date(y, m - 1 + n, 1)));
}
function monthsBetween(a, b) {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + m2 - m1;
}
// 31日などが無い月は月末にする
function dayIn(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(Math.min(day, new Date(y, m, 0).getDate()))}`;
}
const sum = (list) => list.reduce((t, e) => t + e.amount, 0);
const within = (date, [from, to]) => date >= from && date <= to;

/* ---------- 祝日・営業日 ---------- */
const holidayCache = {};
function holidays(year) {
  if (holidayCache[year]) return holidayCache[year];
  const set = new Set();
  const add = (m, d) => set.add(`${year}-${pad(m)}-${pad(d)}`);
  const monday = (m, n) => add(m, 1 + ((8 - new Date(year, m - 1, 1).getDay()) % 7) + (n - 1) * 7);
  const equinox = (base) => Math.floor(base + 0.242194 * (year - 1980)) - Math.floor((year - 1980) / 4);
  [[1, 1], [2, 11], [2, 23], [4, 29], [5, 3], [5, 4], [5, 5], [8, 11], [11, 3], [11, 23]].forEach(([m, d]) => add(m, d));
  monday(1, 2); monday(7, 3); monday(9, 3); monday(10, 2);
  add(3, equinox(20.8431)); add(9, equinox(23.2488));
  const base = [...set];
  // 祝日に挟まれた平日
  for (const h of base) {
    const mid = addDays(h, 1);
    if (!set.has(mid) && base.includes(addDays(h, 2)) && toDate(mid).getDay() !== 0) set.add(mid);
  }
  // 日曜と重なった祝日の振替
  for (const h of base) {
    if (toDate(h).getDay() !== 0) continue;
    let d = addDays(h, 1);
    while (set.has(d)) d = addDays(d, 1);
    set.add(d);
  }
  return (holidayCache[year] = set);
}
function isBusinessDay(s) {
  const w = toDate(s).getDay();
  const md = s.slice(5);
  return w !== 0 && w !== 6 && !holidays(Number(s.slice(0, 4))).has(s) && md !== '12-31' && md !== '01-02' && md !== '01-03';
}
function toBusinessDay(s, step) {
  while (!isBusinessDay(s)) s = addDays(s, step);
  return s;
}

/* ---------- 期間 ---------- */
const periodOf = (date) => (date >= dayIn(monthOf(date), periodStart) ? monthOf(date) : addMonths(monthOf(date), -1));
const periodRange = (p) => [dayIn(p, periodStart), addDays(dayIn(addMonths(p, 1), periodStart), -1)];
// 画面での呼び名: 期間の中で日数が一番多い月(同じなら早いほう)
function periodMonth([from, to]) {
  let best = '';
  let most = 0;
  for (let ym = monthOf(from); ym <= monthOf(to); ym = addMonths(ym, 1)) {
    const first = from > `${ym}-01` ? from : `${ym}-01`;
    const end = to < dayIn(ym, 31) ? to : dayIn(ym, 31);
    const days = daysBetween(first, end) + 1;
    if (days > most) [best, most] = [ym, days];
  }
  return best;
}

// 締め月 ym の請求。引き落としは翌月、休日なら後の平日
function billInfo(card, ym) {
  return {
    range: [addDays(dayIn(addMonths(ym, -1), card.close), 1), dayIn(ym, card.close)],
    payDate: toBusinessDay(dayIn(addMonths(ym, 1), card.payDay), 1),
  };
}
const closingMonth = (card, date) => (date <= dayIn(monthOf(date), card.close) ? monthOf(date) : addMonths(monthOf(date), 1));

// ym の給料日(休日なら前の平日)から、次の給料日の前日まで
const payday = (day, ym) => toBusinessDay(dayIn(ym, day), -1);
const salaryRange = (day, ym) => [payday(day, ym), addDays(payday(day, addMonths(ym, 1)), -1)];

/* ---------- 給料と支払い方法の対応 ----------
   現金は次の給料日の前日まで、カードは「その給料から引き落とされる請求」の利用期間を、その給料の分とする */
const paidSameMonth = (data, id) => data.cards[id].payDay >= data.payday; // 給料日と同じ月に引き落とされるか
const closingFor = (data, id, ym) => addMonths(ym, paidSameMonth(data, id) ? -1 : 0);
function rangeFor(data, pay, ym) {
  return pay === 'cash' ? salaryRange(data.payday, ym) : billInfo(data.cards[pay], closingFor(data, pay, ym)).range;
}
// その日にその方法で払うと、どの月の給料の分になるか
function salaryMonthFor(data, pay, date) {
  if (pay !== 'cash') return addMonths(closingMonth(data.cards[pay], date), paidSameMonth(data, pay) ? 1 : 0);
  let ym = addMonths(monthOf(date), 1);
  while (payday(data.payday, ym) > date) ym = addMonths(ym, -1);
  return ym;
}

/* ---------- 固定費 ---------- */
const recordKey = (f, ym) => `${f.id}:${ym}`;
const isActive = (f, ym) => f.amount > 0 && f.day > 0 && f.start && ym >= f.start && (!f.end || ym <= f.end);

// 支払日が来た固定費の記録を作る(削除したものは recorded に残るので復活しない)
function dueFixed(data, now) {
  const due = [];
  for (const f of data.fixed) {
    if (!f.start) continue;
    for (let ym = f.start; ym <= monthOf(now); ym = addMonths(ym, 1)) {
      const date = dayIn(ym, f.day);
      if (isActive(f, ym) && date <= now && !data.recorded[recordKey(f, ym)]) due.push({ f, ym, date });
    }
  }
  return due;
}
// 記録済みの固定費のうち、今の設定と違うもの。next はそろえた後の記録(null は設定に無いので消す)
// kept は、利用者がわざと違う内容にした記録
function fixedMismatch(data) {
  const list = [];
  for (const e of data.entries) {
    if (!e.fixed || e.kept) continue;
    const f = data.fixed.find((x) => x.id === e.fixed);
    const ym = monthOf(e.date);
    if (!f || !isActive(f, ym)) {
      list.push({ entry: e, next: null });
      continue;
    }
    const next = { ...e, name: f.name, amount: f.amount, pay: f.pay, date: dayIn(ym, f.day) };
    if (['name', 'amount', 'pay', 'date'].some((k) => next[k] !== e[k])) list.push({ entry: e, next });
  }
  return list;
}
// 期間内でまだ記録になっていない固定費
function plannedFixed(data, range) {
  const list = [];
  for (const f of data.fixed) {
    for (let ym = monthOf(range[0]); ym <= monthOf(range[1]); ym = addMonths(ym, 1)) {
      const date = dayIn(ym, f.day || 1);
      if (isActive(f, ym) && within(date, range) && !data.recorded[recordKey(f, ym)]) {
        list.push({ fixed: f.id, name: f.name, amount: f.amount, pay: f.pay, date });
      }
    }
  }
  return list;
}
// その給料の分になる固定費。今の期間だけは、登録前に払った分も1か月分として数える
function salaryFixed(data, ym, now) {
  const total = {};
  for (const pay of PAY_IDS) {
    const range = rangeFor(data, pay, ym);
    const list = [...data.entries.filter((e) => e.fixed && within(e.date, range)), ...plannedFixed(data, range)];
    if (within(now, range)) {
      for (const f of data.fixed) {
        const m = [monthOf(range[0]), monthOf(range[1])].find((x) => within(dayIn(x, f.day || 1), range));
        if (m && m < f.start && f.start <= monthOf(now) && isActive(f, f.start)) list.push(f);
      }
    }
    total[pay] = sum(list.filter((e) => e.pay === pay));
  }
  return total;
}

/* ---------- 予算 ---------- */
const EMPTY_PLAN = { salary: 0, mode: 'sum', cash: 0, card: 0, card1: 0, card2: 0, cats: {} };
// ym の給料に有効な予算 = その月以前で最後に決めたもの。最初に決めた予算は、それより前にも使う
function planFor(data, ym) {
  const keys = Object.keys(data.plans).sort();
  const key = keys.filter((k) => k <= ym).pop() || keys[0];
  return key ? data.plans[key] : EMPTY_PLAN;
}
function computePlan(plan, fixed) {
  const card = plan.mode === 'each' ? plan.card1 + plan.card2 : plan.card;
  const cardFixed = fixed.card1 + fixed.card2;
  const each = plan.mode === 'each';
  const catTotal = Object.values(plan.cats).reduce((a, b) => a + b, 0);
  const variable = {
    cash: plan.cash,
    card: card - cardFixed,
    card1: each ? plan.card1 - fixed.card1 : null, // 合算で決めたときカード別の予算は無い
    card2: each ? plan.card2 - fixed.card2 : null,
  };
  variable.all = variable.cash + variable.card;
  return {
    distributable: plan.salary - fixed.cash,
    undistributed: plan.salary - fixed.cash - plan.cash - card,
    card, cardFixed, variable, catTotal,
    unassigned: variable.all - catTotal,
  };
}
// 給料ごとの予算と使った額
function salaryBudget(data, ym, now) {
  const plan = planFor(data, ym);
  const fixed = salaryFixed(data, ym, now);
  const ranges = Object.fromEntries(PAY_IDS.map((p) => [p, rangeFor(data, p, ym)]));
  const list = data.entries.filter((e) => !e.fixed && within(e.date, ranges[e.pay]));
  const used = Object.fromEntries(PAY_IDS.map((p) => [p, sum(list.filter((e) => e.pay === p))]));
  used.card = used.card1 + used.card2;
  used.all = used.cash + used.card;
  const calc = computePlan(plan, fixed);
  // budget は、その期間だけの移動を反映した変動費の予算(calc は決めたままの配分)
  const budget = { ...calc.variable };
  for (const p of PAY_IDS) {
    const n = movedInto(data, p, ym);
    if (budget[p] !== null) budget[p] += n;
    if (p !== 'cash') budget.card += n;
    budget.all += n;
  }
  return { ym, plan, fixed, ranges, list, used, calc, budget };
}
// 支払い方法 pay の、ym の給料の分に移ってきた額(出ていった分はマイナス)
function movedInto(data, pay, ym) {
  const is = (side) => side.pay === pay && side.ym === ym;
  return data.payMoves.reduce((t, m) => t + (is(m.to) ? m.amount : 0) - (is(m.from) ? m.amount : 0), 0);
}
// 今の期間の pay が足りないとき、代わりに減らせる予算。今の現金をカードに回すことはしない(急な出費に備える)
function moveSources(data, pay, now) {
  const current = (p) => ({ pay: p, ym: salaryMonthFor(data, p, now) });
  const to = current(pay);
  const cards = CARD_IDS.filter((id) => id !== pay).map(current);
  if (pay === 'cash') return { to, from: [...cards, { pay: 'cash', ym: addMonths(to.ym, 1) }] };
  const each = planFor(data, to.ym).mode === 'each'; // 合算の予算ならカード同士で移す意味がない
  return { to, from: [...(each ? cards : []), { pay: 'cash', ym: to.ym }] };
}
// ふだんの1か月の予算。カテゴリ予算の合計を全体とし、決めていなければ変動費に使える額にする
function monthBudget(data, period, now) {
  const range = periodRange(period);
  const ym = salaryMonthFor(data, 'cash', range[0]);
  const plan = planFor(data, ym);
  const calc = computePlan(plan, salaryFixed(data, ym, now));
  const list = data.entries.filter((e) => !e.fixed && within(e.date, range));
  // この月だけの移動。合計は変わらない
  const cats = { ...plan.cats };
  const moves = data.moves[period] || [];
  for (const m of moves) {
    cats[m.from] = (cats[m.from] || 0) - m.amount;
    cats[m.to] = (cats[m.to] || 0) + m.amount;
  }
  return { ym, plan, range, list, cats, moves, used: sum(list), budget: calc.catTotal || calc.variable.all };
}
// 残りを日割りにし、今週(日曜まで)に使える額を出す
function pace(rest, end, now) {
  const daysLeft = daysBetween(now, end) + 1;
  const weekDays = Math.min(daysLeft, ((7 - toDate(now).getDay()) % 7) + 1);
  const perDay = Math.floor(Math.max(0, rest) / daysLeft);
  return { daysLeft, perDay, week: weekDays === daysLeft ? Math.max(0, rest) : perDay * weekDays };
}

/* ---------- 引き落とし ---------- */
function bill(data, cardId, ym, now) {
  const info = billInfo(data.cards[cardId], ym);
  const items = [
    ...data.entries.filter((e) => e.pay === cardId && within(e.date, info.range)),
    ...plannedFixed(data, info.range).filter((e) => e.pay === cardId),
  ];
  const key = `${cardId}:${ym}`;
  const manual = data.bills[key];
  return {
    ...info, key, cardId, ym, recorded: sum(items),
    manual: manual !== undefined,
    amount: manual !== undefined ? manual : sum(items),
    closed: info.range[1] < now,
    partial: manual === undefined && info.range[0] < data.since,
  };
}
function salaryCycle(data, ym, now) {
  const range = salaryRange(data.payday, ym);
  const bills = CARD_IDS.map((id) => bill(data, id, closingFor(data, id, ym), now)).sort((a, b) => a.payDate.localeCompare(b.payDate));
  const fixed = [
    ...data.entries.filter((e) => e.fixed && e.pay === 'cash' && within(e.date, range)),
    ...plannedFixed(data, range).filter((e) => e.pay === 'cash'),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const plan = planFor(data, ym);
  return { range, bills, fixed, salary: plan.salary, cashBudget: plan.cash + movedInto(data, 'cash', ym), rest: plan.salary - sum(bills) - sum(fixed) };
}
// 次に来るカードの引き落としを払う給料の月
function nextCycleMonth(data, now) {
  let ym = addMonths(monthOf(now), -2);
  while (salaryCycle(data, ym, now).bills.every((b) => b.payDate < now)) ym = addMonths(ym, 1);
  return ym;
}

if (typeof module !== 'undefined') {
  module.exports = {
    periodMonth, setPeriodStart, addDays, addMonths, monthsBetween, dayIn, holidays, toBusinessDay, periodOf, periodRange, billInfo, closingMonth,
    payday, salaryRange, rangeFor, salaryMonthFor, dueFixed, plannedFixed, salaryFixed, computePlan, planFor, salaryBudget,
    monthBudget, moveSources, fixedMismatch, pace, bill, salaryCycle, nextCycleMonth,
  };
}
