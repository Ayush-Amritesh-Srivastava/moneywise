/* =========================================================
   MoneyWise — store.js
   Local-first data layer: persistence, calculations, alerts.
   No dependencies. No server. No account.
   ========================================================= */
(function () {
  'use strict';

  const KEY = 'moneywise.state.v1';
  const SCHEMA_VERSION = 1;

  /* ---------------------------------------------------------
     Categories (shared by the form, charts, history, alerts)
     --------------------------------------------------------- */
  const CATEGORIES = {
    in: [
      { key: 'pocket',      label: 'Pocket money',      short: 'Pocket',      emoji: '💰', color: '#0a9d6c', plural: false },
      { key: 'gift',        label: 'Gift',              short: 'Gift',        emoji: '🎁', color: '#7c5cff', plural: false },
      { key: 'scholarship', label: 'Scholarship',       short: 'Scholarship', emoji: '🎓', color: '#0ea5e9', plural: false },
      { key: 'work',        label: 'Job / tuition',     short: 'Job',         emoji: '💼', color: '#e79a1c', plural: false },
      { key: 'refund',      label: 'Refund',            short: 'Refund',      emoji: '↩️', color: '#14b8a6', plural: false },
      { key: 'other-in',    label: 'Other income',      short: 'Other',       emoji: '✨', color: '#64748b', plural: false }
    ],
    out: [
      { key: 'food',      label: 'Food & snacks',       short: 'Snacks',      emoji: '🍔', color: '#f97316', plural: true },
      { key: 'travel',    label: 'Travel',              short: 'Travel',      emoji: '🚌', color: '#0ea5e9', plural: false },
      { key: 'books',     label: 'Books & stationery',  short: 'Books',       emoji: '📚', color: '#8b5cf6', plural: true },
      { key: 'fun',       label: 'Entertainment',       short: 'Fun',         emoji: '🎮', color: '#ec4899', plural: false },
      { key: 'mobile',    label: 'Mobile & internet',   short: 'Mobile',      emoji: '📱', color: '#14b8a6', plural: false },
      { key: 'clothes',   label: 'Clothes',             short: 'Clothes',     emoji: '👕', color: '#eab308', plural: true },
      { key: 'health',    label: 'Health',              short: 'Health',      emoji: '💊', color: '#ef4444', plural: false },
      { key: 'gift-out',  label: 'Gifts given',         short: 'Gifts',       emoji: '🧧', color: '#f43f5e', plural: true },
      { key: 'other-out', label: 'Other',               short: 'Other',       emoji: '📦', color: '#64748b', plural: false }
    ]
  };

  /* ---------------------------------------------------------
     Small utilities
     --------------------------------------------------------- */
  const pad2 = (n) => String(n).padStart(2, '0');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const numberFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  const MAX_AMOUNT = 10000000;

  function uid(prefix) {
    return (prefix || 'x') + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  /** Format a Date as a local YYYY-MM-DD string (never UTC-shifted). */
  function toISO(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function todayISO() {
    return toISO(new Date());
  }

  function isValidISODate(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const [y, m, d] = iso.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  }

  function parseISO(iso) {
    if (!isValidISODate(iso)) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  /** Add n days to an ISO date, returning an ISO date. */
  function addDays(iso, n) {
    const date = parseISO(iso) || new Date();
    date.setDate(date.getDate() + n);
    return toISO(date);
  }

  /** Whole days from a to b (b − a). Uses UTC to dodge DST issues. */
  function dayDiff(aISO, bISO) {
    const a = parseISO(aISO), b = parseISO(bISO);
    if (!a || !b) return 0;
    const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((ub - ua) / 86400000);
  }

  /** Monday-starting week start for an ISO date. */
  function weekStart(iso) {
    const date = parseISO(iso) || new Date();
    const offset = (date.getDay() + 6) % 7;
    return addDays(toISO(date), -offset);
  }

  function fmtDate(iso, opts) {
    const date = parseISO(iso);
    if (!date) return '—';
    const o = opts || {};
    const d = date.getDate();
    const mon = MONTHS[date.getMonth()];
    if (o.year === false) return d + ' ' + mon;
    if (o.weekday) return DAYS[date.getDay()].slice(0, 3) + ', ' + d + ' ' + mon;
    const now = new Date();
    if (date.getFullYear() !== now.getFullYear()) return d + ' ' + mon + ' ' + date.getFullYear();
    return d + ' ' + mon;
  }

  function fmtDateLong(iso) {
    const date = parseISO(iso);
    if (!date) return '—';
    return DAYS[date.getDay()] + ', ' + date.getDate() + ' ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear();
  }

  function fmtDayLabel(iso) {
    const diff = dayDiff(iso, todayISO());
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return fmtDate(iso, { weekday: true });
  }

  function money(n, opts) {
    const value = Number(n) || 0;
    const sign = value < 0 ? '−' : '';
    const abs = Math.abs(value);
    const decimals = opts && opts.decimals !== undefined
      ? opts.decimals
      : (abs % 1 === 0 ? 0 : 2);
    return sign + '₹' + new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(abs);
  }

  function moneyCompact(n) {
    const abs = Math.abs(Number(n) || 0);
    if (abs >= 10000000) return '₹' + round1(abs / 10000000) + 'Cr';
    if (abs >= 100000) return '₹' + round1(abs / 100000) + 'L';
    if (abs >= 1000) return '₹' + round1(abs / 1000) + 'k';
    return '₹' + Math.round(abs);
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function escapeHTML(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function catInfo(type, key) {
    const list = CATEGORIES[type] || [];
    return list.find((c) => c.key === key) || {
      key: key || 'other', label: 'Other', short: 'Other', emoji: '📦', color: '#64748b', plural: false
    };
  }

  /* ---------------------------------------------------------
     State creation & persistence
     --------------------------------------------------------- */
  function newProfile(name, emoji) {
    return {
      id: uid('p'),
      name: (name || 'My money').trim().slice(0, 28),
      emoji: emoji || '😊',
      createdAt: Date.now(),
      entries: [],
      bills: [],
      goal: null,
      budget: null,
      unlocked: []
    };
  }

  function emptyState() {
    const profile = newProfile('My money', '😊');
    return {
      version: SCHEMA_VERSION,
      theme: 'light',
      active: profile.id,
      profiles: [profile],
      createdAt: Date.now(),
      lastBackupAt: null
    };
  }

  function normalizeEntry(raw) {
    if (!raw || (raw.type !== 'in' && raw.type !== 'out')) return null;
    if (!isValidISODate(raw.date)) return null;
    const amount = round2(Number(raw.amount));
    if (!isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) return null;
    const keys = CATEGORIES[raw.type].map((c) => c.key);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : uid('e'),
      type: raw.type,
      category: keys.indexOf(raw.category) >= 0 ? raw.category : keys[keys.length - 1],
      amount: amount,
      date: raw.date,
      note: String(raw.note == null ? '' : raw.note).slice(0, 80),
      createdAt: Number(raw.createdAt) || Date.now()
    };
  }

  function normalizeBill(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const brief = String(raw.brief == null ? '' : raw.brief).trim().slice(0, 60);
    if (!brief) return null;
    const amount = round2(Number(raw.amount));
    if (!isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) return null;
    if (!isValidISODate(raw.dueDate)) return null;
    const keys = CATEGORIES.out.map((c) => c.key);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : uid('b'),
      brief: brief,
      amount: amount,
      category: keys.indexOf(raw.category) >= 0 ? raw.category : keys[keys.length - 1],
      dueDate: raw.dueDate,
      createdAt: Number(raw.createdAt) || Date.now(),
      paidEntryId: typeof raw.paidEntryId === 'string' && raw.paidEntryId ? raw.paidEntryId.slice(0, 60) : null,
      paidAt: Number(raw.paidAt) || null
    };
  }

  function normalizeGoal(raw) {
    if (!raw || !isFinite(Number(raw.target)) || Number(raw.target) <= 0) return null;
    if (!isValidISODate(raw.date)) return null;
    return {
      name: String(raw.name || 'My goal').slice(0, 40),
      target: round2(Number(raw.target)),
      date: raw.date,
      createdAt: Number(raw.createdAt) || Date.now()
    };
  }

  function normalizeProfile(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const p = newProfile(
      String(raw.name || 'My money').slice(0, 28),
      String(raw.emoji || '😊').slice(0, 8)
    );
    p.id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : p.id;
    p.createdAt = Number(raw.createdAt) || Date.now();
    p.entries = Array.isArray(raw.entries) ? raw.entries.map(normalizeEntry).filter(Boolean) : [];
    p.bills = Array.isArray(raw.bills) ? raw.bills.map(normalizeBill).filter(Boolean) : [];
    p.goal = normalizeGoal(raw.goal);
    p.budget = isFinite(Number(raw.budget)) && Number(raw.budget) > 0 ? round2(Number(raw.budget)) : null;
    p.unlocked = Array.isArray(raw.unlocked) ? raw.unlocked.filter((x) => typeof x === 'string') : [];
    return p;
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const profiles = Array.isArray(raw.profiles)
      ? raw.profiles.map(normalizeProfile).filter(Boolean)
      : [];
    if (!profiles.length) return null;
    const active = profiles.some((p) => p.id === raw.active) ? raw.active : profiles[0].id;
    return {
      version: SCHEMA_VERSION,
      theme: raw.theme === 'dark' ? 'dark' : 'light',
      active: active,
      profiles: profiles.slice(0, 8),
      createdAt: Number(raw.createdAt) || Date.now(),
      lastBackupAt: Number(raw.lastBackupAt) || null
    };
  }

  function load() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch (err) {
      return { state: null, fresh: true, blocked: true };
    }
    if (!raw) return { state: null, fresh: true };
    try {
      const parsed = JSON.parse(raw);
      const state = normalizeState(parsed);
      if (!state) return { state: null, fresh: true, corrupt: true };
      return { state: state, fresh: false };
    } catch (err) {
      return { state: null, fresh: true, corrupt: true };
    }
  }

  function save(state) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      return false;
    }
  }

  function clearStorage() {
    try { window.localStorage.removeItem(KEY); } catch (err) { /* ignore */ }
  }

  /* ---------------------------------------------------------
     Selectors
     --------------------------------------------------------- */
  function activeProfile(state) {
    return state.profiles.find((p) => p.id === state.active) || state.profiles[0];
  }

  /** Newest first: by date, then by creation time. */
  function sortedEntries(entries) {
    return entries.slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  /** Open bills first (soonest due), then paid bills (most recently paid). */
  function sortedBills(bills) {
    return bills.slice().sort((a, b) => {
      const aPaid = a.paidEntryId ? 1 : 0;
      const bPaid = b.paidEntryId ? 1 : 0;
      if (aPaid !== bPaid) return aPaid - bPaid;
      if (aPaid) return (b.paidAt || 0) - (a.paidAt || 0);
      if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  function totals(entries) {
    let income = 0, expense = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].type === 'in') income += entries[i].amount;
      else expense += entries[i].amount;
    }
    income = round2(income);
    expense = round2(expense);
    return {
      income: income,
      expense: expense,
      balance: round2(income - expense),
      count: entries.length
    };
  }

  function entriesInRange(entries, fromISO, toISOStr) {
    return entries.filter((e) => {
      if (fromISO && e.date < fromISO) return false;
      if (toISOStr && e.date > toISOStr) return false;
      return true;
    });
  }

  function sumRange(entries, fromISO, toISOStr, type) {
    let total = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.date < fromISO || e.date > toISOStr) continue;
      if (type && e.type !== type) continue;
      total += e.amount;
    }
    return round2(total);
  }

  function byCategory(entries, type) {
    const map = {};
    let total = 0;
    entries.forEach((e) => {
      if (e.type !== type) return;
      total += e.amount;
      if (!map[e.category]) map[e.category] = { total: 0, count: 0 };
      map[e.category].total += e.amount;
      map[e.category].count += 1;
    });
    return Object.keys(map)
      .map((key) => {
        const info = catInfo(type, key);
        return {
          key: key,
          label: info.label,
          short: info.short,
          emoji: info.emoji,
          color: info.color,
          plural: info.plural,
          total: round2(map[key].total),
          count: map[key].count,
          pct: total > 0 ? (map[key].total / total) * 100 : 0
        };
      })
      .sort((a, b) => b.total - a.total);
  }

  function weeksSeries(entries, count) {
    const n = count || 8;
    const thisWeek = weekStart(todayISO());
    const weeks = [];
    for (let i = n - 1; i >= 0; i--) {
      const start = addDays(thisWeek, -7 * i);
      const end = addDays(start, 6);
      weeks.push({
        start: start,
        end: end,
        label: fmtDate(start, { year: false }),
        full: fmtDate(start) + ' – ' + fmtDate(end),
        income: sumRange(entries, start, end, 'in'),
        expense: sumRange(entries, start, end, 'out'),
        current: i === 0
      });
    }
    return weeks;
  }

  function duration(entries) {
    if (!entries.length) return 0;
    let min = entries[0].date, max = entries[0].date;
    entries.forEach((e) => {
      if (e.date < min) min = e.date;
      if (e.date > max) max = e.date;
    });
    return dayDiff(min, todayISO()) + 1;
  }

  /** No-spend streak (days without recorded expenses). */
  function streaks(entries) {
    const spendDays = new Set();
    entries.forEach((e) => { if (e.type === 'out') spendDays.add(e.date); });
    let current = 0;
    let cursor = todayISO();
    // If today already has spending, the current streak is broken.
    if (!spendDays.has(cursor)) {
      while (current < 3660 && !spendDays.has(cursor)) {
        current++;
        cursor = addDays(cursor, -1);
      }
    }
    // Cap the "since first entry" effect and ignore empty lead-in days.
    const first = entries.reduce((min, e) => (e.date < min ? e.date : min), todayISO());
    current = Math.min(current, Math.max(0, dayDiff(first, todayISO()) + 1));

    let best = 0, run = 0;
    if (entries.length) {
      let day = first;
      const end = todayISO();
      let guard = 0;
      while (day <= end && guard < 4000) {
        if (spendDays.has(day)) run = 0;
        else { run++; best = Math.max(best, run); }
        day = addDays(day, 1);
        guard++;
      }
    }
    return { current: current, best: best };
  }

  function monthSpent(entries, monthPrefix) {
    const prefix = monthPrefix || todayISO().slice(0, 7);
    return round2(entries.reduce((sum, e) => (
      e.type === 'out' && e.date.slice(0, 7) === prefix ? sum + e.amount : sum
    ), 0));
  }

  function daysInMonth() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  }

  function goalProgress(profile) {
    const goal = profile.goal;
    if (!goal) return null;
    const sum = totals(profile.entries);
    const saved = Math.max(0, sum.balance);
    const pct = clamp((saved / goal.target) * 100, 0, 100);
    const remaining = Math.max(0, round2(goal.target - saved));
    const daysLeft = dayDiff(todayISO(), goal.date);
    const daily = daysLeft > 0 ? Math.ceil(remaining / daysLeft) : remaining;
    return {
      goal: goal,
      saved: saved,
      pct: pct,
      remaining: remaining,
      daysLeft: daysLeft,
      daily: daily,
      weekly: round2(daily * 7),
      complete: remaining <= 0
    };
  }

  function sparkline(entries, days) {
    const n = days || 14;
    const points = [];
    for (let i = n - 1; i >= 0; i--) {
      const date = addDays(todayISO(), -i);
      const t = totals(entriesInRange(entries, '0000-01-01', date));
      points.push({ date: date, value: t.balance });
    }
    return points;
  }

  /* ---------------------------------------------------------
     Smart alerts (derived live from the data)
     --------------------------------------------------------- */
  function buildInsights(profile) {
    const entries = profile.entries;
    const sum = totals(entries);
    const list = [];

    if (!entries.length) {
      return [{
        id: 'start',
        tone: 'info',
        icon: 'sparkles',
        title: 'Your insights will appear here',
        text: 'Add your first money-in or money-out entry. MoneyWise will then pace your goal, flag big categories and spot your no-spend days.',
        action: { label: 'Add your first entry', type: 'action', value: 'open-entry' }
      }];
    }

    const spend = byCategory(entries, 'out');

    /* 1. Goal pacing — always date-based. */
    const gp = goalProgress(profile);
    if (gp) {
      if (gp.complete) {
        list.push({
          id: 'goal-complete',
          tone: 'good',
          icon: 'trophy',
          title: 'Goal reached — ' + money(gp.goal.target),
          text: 'You have saved enough for ' + gp.goal.name + '. Set a fresh target or keep the momentum going.',
          action: { label: 'Set a new goal', type: 'page', value: 'goal' }
        });
      } else if (gp.daysLeft < 0) {
        list.push({
          id: 'goal-late',
          tone: 'danger',
          icon: 'alert',
          title: 'Your goal date has passed',
          text: 'You are ' + money(gp.remaining) + ' away from ' + money(gp.goal.target) + '. Pick a new date or lower the target to get back on track.',
          action: { label: 'Adjust goal', type: 'modal', value: 'goal' }
        });
      } else if (gp.daysLeft === 0) {
        list.push({
          id: 'goal-today',
          tone: 'warn',
          icon: 'target',
          title: 'Goal is due today',
          text: 'Save ' + money(gp.remaining) + ' today to reach ' + gp.goal.name + ' on time.',
          action: { label: 'View goal', type: 'page', value: 'goal' }
        });
      } else {
        list.push({
          id: 'goal-daily',
          tone: 'goal',
          icon: 'target',
          title: 'Save ' + money(gp.daily) + ' a day',
          text: 'to reach your ' + money(gp.goal.target) + ' goal in ' + gp.daysLeft + ' day' + (gp.daysLeft === 1 ? '' : 's') +
                ' (by ' + fmtDate(gp.goal.date) + ').',
          action: { label: 'View goal', type: 'page', value: 'goal' }
        });

        // Feasibility check: is the daily target realistic alongside income?
        const last30 = entriesInRange(entries, addDays(todayISO(), -29), todayISO());
        const income30 = totals(last30.filter((e) => e.type === 'in')).income;
        const avgIncome = income30 / 30;
        if (income30 > 0 && gp.daily > avgIncome * 1.25) {
          list.push({
            id: 'goal-feasibility',
            tone: 'warn',
            icon: 'info',
            title: 'This target is tight for your income',
            text: 'You need about ' + money(gp.daily) + ' a day, but your income has averaged ' +
                  money(Math.round(avgIncome)) + ' a day lately. A later date or a smaller target may fit better.',
            action: { label: 'Adjust goal', type: 'modal', value: 'goal' }
          });
        }
      }
    } else {
      list.push({
        id: 'no-goal',
        tone: 'info',
        icon: 'target',
        title: 'Give your savings a destination',
        text: 'Set a target and a date. MoneyWise works out exactly how much to put aside each day, and tracks your pace automatically.',
        action: { label: 'Set a goal', type: 'page', value: 'goal' }
      });
    }

    /* 2. Category share — derived from recorded expenses. */
    if (spend.length && sum.expense > 0) {
      const top = spend[0];
      const pct = Math.round((top.total / sum.expense) * 100);
      list.push({
        id: 'category-share',
        tone: pct >= 40 ? 'warn' : 'info',
        icon: 'list',
        title: top.label + ' ' + (top.plural ? 'are' : 'is') + ' ' + pct + '% of your spending',
        text: money(top.total) + ' of ' + money(sum.expense) + ' spent so far. ' +
              (pct >= 40 ? 'Trimming this one category will move your savings the most.' : 'That is a fairly balanced share of your spending.'),
        action: { label: 'See ' + top.label.toLowerCase(), type: 'category', value: top.key }
      });
    }

    /* 3. Monthly budget — date-aware. */
    if (profile.budget) {
      const spent = monthSpent(entries);
      const pct = Math.round((spent / profile.budget) * 100);
      const left = round2(profile.budget - spent);
      const dayOfMonth = new Date().getDate();
      const leftDays = daysInMonth() - dayOfMonth + 1;
      if (spent > profile.budget) {
        list.push({
          id: 'budget-over',
          tone: 'danger',
          icon: 'alert',
          title: "You're over this month's budget",
          text: 'Spent ' + money(spent) + ' of ' + money(profile.budget) + ' — that is ' + money(Math.abs(left)) +
                ' over. Pause non-essentials for the rest of the month.',
          action: { label: 'Review spending', type: 'page', value: 'transactions' }
        });
      } else if (pct >= 80) {
        list.push({
          id: 'budget-near',
          tone: 'warn',
          icon: 'alert',
          title: 'Only ' + money(left) + ' left in your budget',
          text: 'You have used ' + pct + '% of this month\'s ' + money(profile.budget) + ' budget with ' +
                leftDays + ' day' + (leftDays === 1 ? '' : 's') + ' to go.',
          action: { label: 'View details', type: 'page', value: 'goal' }
        });
      } else {
        list.push({
          id: 'budget-ok',
          tone: 'good',
          icon: 'check',
          title: pct + '% of your monthly budget used',
          text: money(left) + ' still available for the remaining ' + leftDays + ' day' + (leftDays === 1 ? '' : 's') +
                ' — about ' + money(Math.round(left / Math.max(1, leftDays))) + ' a day.',
          action: { label: 'View budget', type: 'page', value: 'goal' }
        });
      }
    } else {
      list.push({
        id: 'no-budget',
        tone: 'info',
        icon: 'wallet',
        title: 'Add a monthly spending budget',
        text: 'A soft cap makes overspending visible early — and gives you a daily allowance to work with.',
        action: { label: 'Set a budget', type: 'modal', value: 'budget' }
      });
    }

    /* 4. Week-over-week comparison — date-based. */
    const weekFrom = addDays(todayISO(), -6);
    const prevFrom = addDays(todayISO(), -13);
    const prevTo = addDays(todayISO(), -7);
    const weekSpend = sumRange(entries, weekFrom, todayISO(), 'out');
    const prevSpend = sumRange(entries, prevFrom, prevTo, 'out');
    if (weekSpend > 0 && prevSpend > 0) {
      const change = Math.round(((weekSpend - prevSpend) / prevSpend) * 100);
      if (Math.abs(change) >= 10) {
        list.push({
          id: 'week-compare',
          tone: change > 0 ? 'warn' : 'good',
          icon: 'trend',
          title: change > 0
            ? 'Spending is up ' + change + '% this week'
            : 'Spending is down ' + Math.abs(change) + '% this week',
          text: 'You spent ' + money(weekSpend) + ' in the last 7 days, compared with ' + money(prevSpend) +
                ' the week before.',
          action: { label: 'See this week', type: 'page', value: 'transactions' }
        });
      }
    } else if (weekSpend > 0 && prevSpend === 0) {
      list.push({
        id: 'week-first',
        tone: 'info',
        icon: 'trend',
        title: 'First spending recorded this week',
        text: money(weekSpend) + ' spent in the last 7 days. Keep an eye on the essentials and let the rest build your balance.',
        action: { label: 'See records', type: 'page', value: 'transactions' }
      });
    }

    /* 5. No-spend streak — date-based. */
    const streak = streaks(entries);
    if (streak.current >= 2) {
      list.push({
        id: 'streak',
        tone: 'good',
        icon: 'flame',
        title: streak.current + '-day no-spend streak',
        text: 'No expenses logged since ' + fmtDate(addDays(todayISO(), -streak.current + 1)) +
              '. Your best run so far is ' + Math.max(streak.best, streak.current) + ' days.',
        action: { label: 'See achievements', type: 'page', value: 'achievements' }
      });
    }

    /* 6. Inactive period — date-based. */
    const latest = entries.reduce((max, e) => (e.date > max ? e.date : max), '0000-01-01');
    const since = dayDiff(latest, todayISO());
    if (since >= 4) {
      list.push({
        id: 'inactive',
        tone: 'warn',
        icon: 'calendar',
        title: 'No entries for ' + since + ' days',
        text: 'Your last record was on ' + fmtDate(latest) + '. Add anything you remember so your balance stays honest.',
        action: { label: 'Add an entry', type: 'action', value: 'open-entry' }
      });
    }

    /* 7. Balance warning. */
    if (sum.balance < 0) {
      list.push({
        id: 'negative',
        tone: 'danger',
        icon: 'alert',
        title: 'Spending is ahead of income',
        text: 'You have spent ' + money(Math.abs(sum.balance)) + ' more than you received. Log missing income, or slow down on non-essentials.',
        action: { label: 'Review records', type: 'page', value: 'transactions' }
      });
    }

    /* 8. Small win for logging consistency. */
    if (entries.length >= 5 && since < 4) {
      list.push({
        id: 'consistent',
        tone: 'good',
        icon: 'check',
        title: 'Your records are up to date',
        text: entries.length + ' entries logged, last one on ' + fmtDate(latest) + '. Consistency is what makes a budget work.',
        action: { label: 'View history', type: 'page', value: 'transactions' }
      });
    }

    return list;
  }

  /* ---------------------------------------------------------
     Coach suggestions (rule-based, on-device)
     --------------------------------------------------------- */
  function buildCoach(profile) {
    const entries = profile.entries;
    const sum = totals(entries);
    const spend = byCategory(entries, 'out');
    const tips = [];
    const gp = goalProgress(profile);
    const streak = streaks(entries);
    const goalName = gp ? escapeHTML(gp.goal.name) : '';

    if (!entries.length) {
      return [
        'Start with your <b>monthly pocket money</b> as money in, then log snacks and travel as they happen. Two entries are enough to see patterns.',
        'Set a <b>goal with a date</b> — even a small one. A deadline makes saving concrete.',
        'Everything stays in this browser. No account, no cloud, no sharing.'
      ];
    }

    if (spend.length) {
      const food = spend.find((c) => c.key === 'food');
      const top = spend[0];
      if (food && food.pct >= 30) {
        const weekly = Math.max(20, Math.round((food.total / Math.max(1, duration(entries))) * 7 / 10) * 10);
        tips.push('Snacks are your biggest lever. Swapping <b>two canteen treats a week</b> for something from home could keep roughly <b>' +
          money(weekly) + ' a week</b> in your pocket.');
      }
      if (top && top.key !== 'food' && top.pct >= 35) {
        tips.push('<b>' + top.label + '</b> take ' + Math.round(top.pct) + '% of your spending. Try a weekly cap of ' +
          money(Math.round(top.total / Math.max(1, duration(entries) / 7) * 0.8)) + ' and review it every Sunday.');
      }
    }

    if (gp && !gp.complete && gp.daysLeft > 0) {
      const last30 = entriesInRange(entries, addDays(todayISO(), -29), todayISO());
      const income30 = totals(last30.filter((e) => e.type === 'in')).income;
      const avgIncome = income30 / 30;
      if (income30 > 0 && gp.daily > avgIncome) {
        tips.push('Your goal needs <b>' + money(gp.daily) + ' a day</b>, more than your recent income of about <b>' +
          money(Math.round(avgIncome)) + ' a day</b>. Consider a later date or a target around <b>' +
          money(Math.max(0, Math.floor((gp.saved + avgIncome * gp.daysLeft) / 100) * 100)) + '</b>.');
      } else if (gp.pct < 50 && gp.daysLeft <= 14) {
        tips.push('You are <b>' + Math.round(gp.pct) + '%</b> of the way to ' + goalName + ' with ' +
          gp.daysLeft + ' days left. Move <b>' + money(gp.daily) + '</b> aside before you spend anything else today.');
      } else {
        tips.push('You are on pace for <b>' + goalName + '</b>: about <b>' + money(gp.daily) +
          ' a day</b> for the next ' + gp.daysLeft + ' days closes the gap.');
      }
    }

    if (profile.budget) {
      const spent = monthSpent(entries);
      if (spent > profile.budget) {
        tips.push('This month is <b>' + money(spent - profile.budget) + ' over budget</b>. Pick one category to pause — entertainment or snacks are usually the easiest.');
      } else if (spent > profile.budget * 0.8) {
        tips.push('You have <b>' + money(profile.budget - spent) + '</b> of budget left this month. Give yourself a daily cap of <b>' +
          money(Math.max(1, Math.round((profile.budget - spent) / Math.max(1, daysInMonth() - new Date().getDate() + 1)))) + '</b> to finish safely.');
      }
    } else {
      tips.push('Set a <b>monthly budget</b> in the Goal tab. Even a loose cap stops small spends from quietly adding up.');
    }

    if (streak.current >= 3) {
      tips.push('<b>' + streak.current + ' no-spend days</b> in a row — nice. Bank the money you would have spent and your goal gets closer automatically.');
    }

    if (sum.balance > 0 && gp && !gp.complete) {
      tips.push('Your balance is <b>' + money(sum.balance) + '</b>. Keeping it untouched is the simplest way to protect your progress.');
    }

    if (!tips.length) {
      tips.push('Your spending looks balanced. Keep logging for another week and MoneyWise will find a more specific saving opportunity.');
    }

    return tips.slice(0, 4);
  }

  /* ---------------------------------------------------------
     Badges
     --------------------------------------------------------- */
  const BADGES = [
    {
      id: 'first', emoji: '🌱', name: 'First step',
      desc: 'Log your very first entry',
      test: (s) => s.entries >= 1,
      progress: (s) => Math.min(s.entries, 1) + '/1 entry'
    },
    {
      id: 'ten', emoji: '📒', name: 'Getting consistent',
      desc: 'Log 10 entries',
      test: (s) => s.entries >= 10,
      progress: (s) => Math.min(s.entries, 10) + '/10 entries'
    },
    {
      id: 'twentyfive', emoji: '🗂️', name: 'Record keeper',
      desc: 'Log 25 entries',
      test: (s) => s.entries >= 25,
      progress: (s) => Math.min(s.entries, 25) + '/25 entries'
    },
    {
      id: 'saver', emoji: '🪙', name: 'First ₹1,000',
      desc: 'Hold a balance of ₹1,000 or more',
      test: (s) => s.balance >= 1000,
      progress: (s) => money(Math.max(0, s.balance)) + ' / ₹1,000'
    },
    {
      id: 'goal-set', emoji: '🎯', name: 'Goal setter',
      desc: 'Create a savings goal with a date',
      test: (s) => s.goalSet,
      progress: (s) => s.goalSet ? 'Goal created' : 'No goal yet'
    },
    {
      id: 'goal-25', emoji: '🌿', name: 'Quarter way',
      desc: 'Reach 25% of your goal',
      test: (s) => s.goalPct >= 25,
      progress: (s) => Math.round(s.goalPct) + '% / 25%'
    },
    {
      id: 'goal-50', emoji: '⛰️', name: 'Halfway hero',
      desc: 'Reach 50% of your goal',
      test: (s) => s.goalPct >= 50,
      progress: (s) => Math.round(s.goalPct) + '% / 50%'
    },
    {
      id: 'goal-75', emoji: '🚀', name: 'Almost there',
      desc: 'Reach 75% of your goal',
      test: (s) => s.goalPct >= 75,
      progress: (s) => Math.round(s.goalPct) + '% / 75%'
    },
    {
      id: 'goal-done', emoji: '🏆', name: 'Goal crusher',
      desc: 'Fully fund a savings goal',
      test: (s) => s.goalPct >= 100,
      progress: (s) => Math.round(s.goalPct) + '% / 100%'
    },
    {
      id: 'streak-3', emoji: '🔥', name: 'No-spend starter',
      desc: 'Go 3 days without spending',
      test: (s) => s.bestStreak >= 3,
      progress: (s) => Math.min(s.bestStreak, 3) + '/3 days'
    },
    {
      id: 'streak-7', emoji: '🧘', name: 'Zen saver',
      desc: 'Go 7 days without spending',
      test: (s) => s.bestStreak >= 7,
      progress: (s) => Math.min(s.bestStreak, 7) + '/7 days'
    },
    {
      id: 'budget', emoji: '🛡️', name: 'Budget boss',
      desc: 'Stay within a monthly budget (5+ entries)',
      test: (s) => s.budget > 0 && s.monthSpent > 0 && s.monthSpent <= s.budget && s.entries >= 5,
      progress: (s) => s.budget > 0 ? money(s.monthSpent) + ' / ' + money(s.budget) : 'Set a budget'
    }
  ];

  function badgeStats(profile) {
    const sum = totals(profile.entries);
    const gp = goalProgress(profile);
    const st = streaks(profile.entries);
    return {
      entries: profile.entries.length,
      balance: sum.balance,
      goalSet: !!profile.goal,
      goalPct: gp ? gp.pct : 0,
      bestStreak: Math.max(st.best, st.current),
      currentStreak: st.current,
      budget: profile.budget || 0,
      monthSpent: monthSpent(profile.entries)
    };
  }

  /** Returns all badges with live state; marks newly earned ones in profile.unlocked. */
  function syncBadges(profile) {
    const stats = badgeStats(profile);
    if (!Array.isArray(profile.unlocked)) profile.unlocked = [];
    const newly = [];
    const list = BADGES.map((badge) => {
      const earned = badge.test(stats);
      if (earned && profile.unlocked.indexOf(badge.id) === -1) {
        profile.unlocked.push(badge.id);
        newly.push(badge);
      }
      return {
        id: badge.id,
        emoji: badge.emoji,
        name: badge.name,
        desc: badge.desc,
        done: profile.unlocked.indexOf(badge.id) >= 0,
        progress: badge.progress(stats)
      };
    });
    return { list: list, newly: newly };
  }

  /* ---------------------------------------------------------
     Sample data (fictional, matches the brief's example)
     --------------------------------------------------------- */
  function sampleProfile() {
    const p = newProfile('Kabir', '🎒');
    const d = (offset) => addDays(todayISO(), offset);
    const rows = [
      [-35, 'in',  'pocket',  2000, 'Monthly allowance from mum'],
      [-32, 'out', 'food',      55, 'Canteen samosa'],
      [-30, 'out', 'travel',    30, 'Bus to school'],
      [-28, 'out', 'food',      60, 'Lunch with friends'],
      [-26, 'out', 'books',    320, 'Notebooks and pens'],
      [-24, 'out', 'food',      70, 'Snacks after class'],
      [-22, 'out', 'travel',    30, 'Auto fare'],
      [-20, 'out', 'food',      75, 'Canteen lunch'],
      [-18, 'out', 'fun',      180, 'Movie ticket'],
      [-16, 'out', 'food',      70, 'Samosa and juice'],
      [-14, 'out', 'travel',    30, 'Bus to school'],
      [-12, 'in',  'gift',     200, 'Birthday gift from aunt'],
      [-10, 'out', 'food',      75, 'Lunch with friends'],
      [-8,  'out', 'mobile',    95, 'Data top-up'],
      [-6,  'out', 'food',      80, 'Snacks and cold drink'],
      [-4,  'out', 'travel',    30, 'Bus fare'],
      [-2,  'out', 'food',     100, 'Treat after the test']
    ];

    p.entries = rows.map((r) => normalizeEntry({
      type: r[1], category: r[2], amount: r[3], date: d(r[0]), note: r[4],
      createdAt: Date.now() - (Math.abs(r[0]) * 86400000)
    })).filter(Boolean);

    p.goal = {
      name: 'Wireless headphones',
      target: 2000,
      date: d(20),
      createdAt: Date.now()
    };
    p.bills = [
      normalizeBill({
        brief: 'Mobile recharge',
        amount: 199,
        category: 'mobile',
        dueDate: d(3),
        createdAt: Date.now()
      }),
      normalizeBill({
        brief: 'Notebook set',
        amount: 240,
        category: 'books',
        dueDate: d(-2),
        createdAt: Date.now()
      })
    ].filter(Boolean);
    p.budget = 3000;
    p.unlocked = [];
    return p;
  }

  /* ---------------------------------------------------------
     Public API
     --------------------------------------------------------- */
  window.MW = {
    KEY: KEY,
    MAX_AMOUNT: MAX_AMOUNT,
    CATEGORIES: CATEGORIES,
    BADGES: BADGES,

    // persistence
    load: load,
    save: save,
    clearStorage: clearStorage,
    emptyState: emptyState,
    normalizeState: normalizeState,
    normalizeEntry: normalizeEntry,
    normalizeBill: normalizeBill,
    newProfile: newProfile,
    sampleProfile: sampleProfile,

    // selectors
    activeProfile: activeProfile,
    sortedEntries: sortedEntries,
    sortedBills: sortedBills,
    totals: totals,
    entriesInRange: entriesInRange,
    sumRange: sumRange,
    byCategory: byCategory,
    weeksSeries: weeksSeries,
    duration: duration,
    streaks: streaks,
    monthSpent: monthSpent,
    goalProgress: goalProgress,
    sparkline: sparkline,
    buildInsights: buildInsights,
    buildCoach: buildCoach,
    syncBadges: syncBadges,
    badgeStats: badgeStats,

    // helpers
    uid: uid,
    round2: round2,
    clamp: clamp,
    toISO: toISO,
    todayISO: todayISO,
    isValidISODate: isValidISODate,
    parseISO: parseISO,
    addDays: addDays,
    dayDiff: dayDiff,
    weekStart: weekStart,
    fmtDate: fmtDate,
    fmtDateLong: fmtDateLong,
    fmtDayLabel: fmtDayLabel,
    money: money,
    moneyCompact: moneyCompact,
    escapeHTML: escapeHTML,
    catInfo: catInfo
  };
})();
