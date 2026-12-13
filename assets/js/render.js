/* =========================================================
   MoneyWise — render.js
   All page rendering. Pure-ish functions: state in, HTML out.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;
  const App = window.App;
  const esc = App.esc;
  const $ = App.$;
  const ic = App.ic;

  function setText(sel, text) {
    const el = $(sel);
    if (el) el.textContent = text;
  }

  function emptyState(opts) {
    const o = opts || {};
    return (
      '<div class="empty">' +
        '<div class="empty-ico">' + ic(o.icon || 'wallet') + '</div>' +
        '<h3>' + esc(o.title || 'Nothing here yet') + '</h3>' +
        '<p>' + esc(o.text || '') + '</p>' +
        (o.button
          ? '<button class="btn primary sm" data-action="' + o.button.action + '"' +
            (o.button.page ? ' data-page="' + o.button.page + '"' : '') + '>' +
            (o.button.icon ? ic(o.button.icon) : '') + esc(o.button.label) + '</button>'
          : '') +
      '</div>'
    );
  }

  /* ---------------------------------------------------------
     Transactions
     --------------------------------------------------------- */
  function txRow(e, opts) {
    const o = opts || {};
    const info = MW.catInfo(e.type, e.category);
    const sign = e.type === 'in' ? '+' : '−';
    const sub = e.note ? esc(e.note) : (e.type === 'in' ? 'Money in' : 'Money out');
    return (
      '<div class="tx-row">' +
        '<span class="tx-ico" style="background:' + info.color + '1f">' + info.emoji + '</span>' +
        '<div class="tx-main">' +
          '<p class="tx-cat">' + esc(info.label) + '</p>' +
          '<p class="tx-note">' + sub + '</p>' +
        '</div>' +
        '<div class="tx-right">' +
          '<p class="tx-amt ' + e.type + '">' + sign + MW.money(e.amount) + '</p>' +
          (o.showDate ? '<p class="tx-date">' + MW.fmtDate(e.date, { weekday: true }) + '</p>' : '') +
        '</div>' +
        '<div class="tx-actions">' +
          '<button class="tx-act" type="button" data-action="edit-entry" data-id="' + e.id + '" aria-label="Edit entry">' + ic('edit') + '</button>' +
          '<button class="tx-act del" type="button" data-action="delete-entry" data-id="' + e.id + '" aria-label="Delete entry">' + ic('trash') + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function filterActive() {
    const f = App.filters;
    return !!(f.q || f.type !== 'all' || f.cat !== 'all' || f.from || f.to);
  }

  function getFiltered() {
    const f = App.filters;
    const q = f.q.toLowerCase();
    return MW.sortedEntries(App.active().entries).filter(function (e) {
      if (f.type !== 'all' && e.type !== f.type) return false;
      if (f.cat !== 'all' && e.category !== f.cat) return false;
      if (f.from && e.date < f.from) return false;
      if (f.to && e.date > f.to) return false;
      if (q) {
        const info = MW.catInfo(e.type, e.category);
        const hay = (e.note + ' ' + info.label + ' ' + e.amount + ' ' + e.date + ' ' +
          (e.type === 'in' ? 'money in received income' : 'money out spent expense')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  App.getFilteredEntries = getFiltered;
  App.filterActive = filterActive;

  function renderTxList() {
    const all = MW.sortedEntries(App.active().entries);
    const list = getFiltered();
    const totals = MW.totals(list);
    const summaryEl = $('#tx-summary');
    const listEl = $('#tx-list');
    if (!summaryEl || !listEl) return;

    if (filterActive()) {
      summaryEl.innerHTML =
        '<span class="sum-label">Showing <b>' + list.length + '</b> of ' + all.length + ' records</span>' +
        '<span class="sum-chip in">In <b>' + MW.money(totals.income) + '</b></span>' +
        '<span class="sum-chip out">Out <b>' + MW.money(totals.expense) + '</b></span>' +
        '<span class="sum-chip">Net <b>' + MW.money(totals.balance) + '</b></span>';
    } else {
      summaryEl.innerHTML =
        '<span class="sum-label">' + all.length + ' record' + (all.length === 1 ? '' : 's') + ' · newest first</span>' +
        '<span class="sum-chip in">In <b>' + MW.money(totals.income) + '</b></span>' +
        '<span class="sum-chip out">Out <b>' + MW.money(totals.expense) + '</b></span>' +
        '<span class="sum-chip">Net <b>' + MW.money(totals.balance) + '</b></span>';
    }

    if (!all.length) {
      listEl.innerHTML = '<div class="card">' + emptyState({
        icon: 'wallet',
        title: 'No transactions yet',
        text: 'Add pocket money, a gift, a snack run or a bus fare. Everything you log shows up here, newest first.',
        button: { label: 'Add your first entry', action: 'open-entry', icon: 'plus' }
      }) + '</div>';
      return;
    }

    if (!list.length) {
      listEl.innerHTML = '<div class="card">' + emptyState({
        icon: 'search',
        title: 'No matching records',
        text: 'Try a different category, a wider date range, or clear the search.',
        button: { label: 'Clear filters', action: 'clear-filters', icon: 'refresh' }
      }) + '</div>';
      return;
    }

    const groups = [];
    list.forEach(function (e) {
      const last = groups[groups.length - 1];
      if (!last || last.date !== e.date) groups.push({ date: e.date, entries: [e] });
      else last.entries.push(e);
    });

    listEl.innerHTML = groups.map(function (group) {
      const t = MW.totals(group.entries);
      const net = t.balance;
      const netHTML = net === 0 ? '₹0' : (net > 0 ? '+' : '−') + MW.money(Math.abs(net));
      return (
        '<div class="tx-day">' +
          '<span>' + MW.fmtDayLabel(group.date) + '</span>' +
          '<span>' + netHTML + ' net</span>' +
        '</div>' +
        group.entries.map(function (e) { return txRow(e); }).join('')
      );
    }).join('');
  }

  App.renderTransactions = renderTxList;

  /* ---------------------------------------------------------
     Bills
     --------------------------------------------------------- */
  function billStatus(b) {
    if (b.paidEntryId) return { key: 'paid', label: 'Paid' };
    const days = MW.dayDiff(MW.todayISO(), b.dueDate);
    if (days < 0) return { key: 'overdue', label: 'Overdue ' + Math.abs(days) + 'd' };
    if (days === 0) return { key: 'today', label: 'Due today' };
    if (days === 1) return { key: 'soon', label: 'Due tomorrow' };
    if (days <= 7) return { key: 'soon', label: 'In ' + days + ' days' };
    return { key: 'upcoming', label: 'Upcoming' };
  }

  function billRow(b) {
    const info = MW.catInfo('out', b.category);
    const st = billStatus(b);
    const paid = !!b.paidEntryId;
    const main =
      '<span class="bill-ico" style="background:' + info.color + '1f">' + info.emoji + '</span>' +
      '<span class="bill-info">' +
        '<strong>' + esc(b.brief) + '</strong>' +
        '<span>' + esc(info.short) + ' · due ' + MW.fmtDate(b.dueDate) + '</span>' +
      '</span>' +
      '<span class="bill-side">' +
        '<strong>' + MW.money(b.amount) + '</strong>' +
        '<span class="bill-state ' + st.key + '">' + esc(st.label) + '</span>' +
      '</span>';

    return (
      '<div class="bill-row' + (paid ? ' is-paid' : '') + '">' +
        (paid
          ? '<div class="bill-main" aria-label="' + esc(b.brief) + ' is paid">' + main + '</div>'
          : '<button type="button" class="bill-main" data-action="pay-bill" data-id="' + b.id + '" ' +
            'aria-label="Log ' + esc(b.brief) + ' as ' + MW.money(b.amount) + ' money out">' + main + '</button>') +
        '<span class="bill-actions">' +
          '<button type="button" class="tx-act" data-action="' + (paid ? 'undo-bill' : 'edit-bill') + '" data-id="' + b.id + '" ' +
            'aria-label="' + (paid ? 'Undo payment' : 'Edit bill') + '" title="' + (paid ? 'Undo payment' : 'Edit bill') + '">' +
            ic(paid ? 'refresh' : 'edit') + '</button>' +
          '<button type="button" class="tx-act del" data-action="delete-bill" data-id="' + b.id + '" ' +
            'aria-label="Delete bill" title="Delete bill">' + ic('trash') + '</button>' +
        '</span>' +
      '</div>'
    );
  }

  function renderBillsPage(p) {
    const body = $('#bills-page-body');
    if (!body) return;

    const bills = Array.isArray(p.bills) ? p.bills : [];
    if (!bills.length) {
      body.innerHTML = '<div class="card">' + emptyState({
        icon: 'receipt',
        title: 'No bills yet',
        text: 'Add a bill with an amount, a short brief and a due date, or scan a photo with the Scan bill button above. Click it later to log the payment as money out.',
        button: { label: 'Add your first bill', action: 'open-bill-modal', icon: 'plus' }
      }) + '</div>';
      return;
    }

    const today = MW.todayISO();
    const unpaid = bills.filter(function (b) { return !b.paidEntryId; });
    const paid = bills.filter(function (b) { return !!b.paidEntryId; });
    const overdue = unpaid.filter(function (b) { return b.dueDate < today; });
    const dueTotal = MW.round2(unpaid.reduce(function (s, b) { return s + b.amount; }, 0));
    const paidTotal = MW.round2(paid.reduce(function (s, b) { return s + b.amount; }, 0));
    const sortedUnpaid = MW.sortedBills(unpaid);
    const sortedPaid = MW.sortedBills(paid);

    const unpaidCard =
      '<article class="card span-7">' +
        '<header class="card-head"><div><h2>Bills to pay</h2><p>Click a bill to add the amount as money out</p></div>' +
          '<span class="mini-pill">' + unpaid.length + ' open</span></header>' +
        (unpaid.length
          ? '<div class="bill-list">' + sortedUnpaid.map(billRow).join('') + '</div>'
          : '<div class="bill-mini-empty">' + ic('check') + '<span><strong>All bills paid.</strong> Add another whenever something is due.</span></div>') +
        '<p class="bill-help">' + ic('info') +
          '<span>Logging a bill creates a normal money-out entry. It shows up in Transactions and counts toward your monthly budget.</span></p>' +
      '</article>';

    const paidCard =
      '<article class="card">' +
        '<header class="card-head"><div><h2>Paid bills</h2><p>Undo a payment any time</p></div>' +
          '<span class="mini-pill">' + paid.length + '</span></header>' +
        (paid.length
          ? '<div class="bill-list">' + sortedPaid.map(billRow).join('') + '</div>'
          : '<div class="bill-mini-empty">' + ic('receipt') + '<span>Nothing paid yet. Your logged bills will collect here.</span></div>') +
      '</article>';

    const howCard =
      '<article class="card">' +
        '<header class="card-head"><div><h2>How bills work</h2><p>Three quick steps</p></div></header>' +
        '<div class="coach-list">' +
          '<div class="coach-tip"><span class="coach-num">1</span><span><b>Add the details.</b> A short brief, the amount and the due date are all required — or scan a photo to fill them in.</span></div>' +
          '<div class="coach-tip"><span class="coach-num">2</span><span><b>Click to pay.</b> Tapping a bill logs it as a money-out entry on the due date (or today, if it is early).</span></div>' +
          '<div class="coach-tip"><span class="coach-num">3</span><span><b>Changed your mind?</b> Use Undo to remove the logged expense and reopen the bill.</span></div>' +
        '</div>' +
      '</article>';

    body.innerHTML =
      '<div class="stats-strip bills-stats">' +
        '<div class="mini-stat"><small>Open bills</small><strong>' + unpaid.length + '</strong></div>' +
        '<div class="mini-stat"><small>Total unpaid</small><strong>' + MW.money(dueTotal) + '</strong></div>' +
        '<div class="mini-stat' + (overdue.length ? ' bill-stat-alert' : '') + '"><small>Overdue now</small><strong>' + overdue.length + '</strong></div>' +
        '<div class="mini-stat"><small>Paid so far</small><strong>' + MW.money(paidTotal) + '</strong></div>' +
      '</div>' +
      '<div class="grid">' +
        unpaidCard +
        '<div class="span-5 stack">' + paidCard + howCard + '</div>' +
      '</div>';
  }

  App.renderBillsPage = renderBillsPage;

  /* ---------------------------------------------------------
     Overview
     --------------------------------------------------------- */
  function compactSpend(spend, max) {
    if (spend.length <= max) return spend;
    const top = spend.slice(0, max);
    const rest = spend.slice(max);
    const total = MW.round2(rest.reduce(function (s, c) { return s + c.total; }, 0));
    const overall = spend.reduce(function (s, c) { return s + c.total; }, 0);
    top.push({
      key: '__other',
      label: 'Other categories',
      emoji: '📦',
      color: '#94a3b8',
      total: total,
      pct: overall > 0 ? (total / overall) * 100 : 0,
      otherCount: rest.length
    });
    return top;
  }

  function legendHTML(spend) {
    if (!spend.length) {
      return '<p class="legend-more">No expenses logged yet. Your category split will appear here.</p>';
    }
    return spend.map(function (d) {
      const clickable = d.key !== '__other';
      return (
        '<button type="button" class="legend-row"' +
          (clickable ? ' data-action="jump-category" data-cat="' + d.key + '"' : ' disabled') +
          ' title="' + esc(d.label) + ' — ' + MW.money(d.total) + '">' +
          '<span class="legend-dot" style="background:' + d.color + '"></span>' +
          '<span class="legend-label">' + esc(d.label) + (d.otherCount ? ' (×' + d.otherCount + ')' : '') + '</span>' +
          '<span class="legend-pct">' + Math.round(d.pct) + '%</span>' +
          '<span class="legend-amt">' + MW.money(d.total) + '</span>' +
        '</button>'
      );
    }).join('');
  }

  function miniGoalHTML(p) {
    const gp = MW.goalProgress(p);
    const head =
      '<header class="card-head">' +
        '<div><h2>Savings goal</h2><p>' + (gp ? 'Your progress so far' : 'Nothing set yet') + '</p></div>' +
        '<button class="link" type="button" data-page="goal">' + (gp ? 'Details' : 'Set up') + ' ' + ic('chevron') + '</button>' +
      '</header>';

    if (!gp) {
      return head +
        '<div class="goal-empty">' +
          '<span class="big-emoji">🎯</span>' +
          '<h3>Save for something real</h3>' +
          '<p>Headphones, a trip, a course — set a target and a date and we\'ll turn it into a simple daily amount.</p>' +
          '<button class="btn primary sm" type="button" data-page="goal">' + ic('target') + 'Create a goal</button>' +
        '</div>';
    }

    const pct = Math.min(100, Math.round(gp.pct));
    const complete = gp.complete;
    return head +
      '<div class="goal-title-row">' +
        '<span class="goal-amount">' + MW.money(gp.goal.target) + '</span>' +
        '<span class="goal-of">' + esc(gp.goal.name) + '</span>' +
      '</div>' +
      '<div class="progress" style="margin-top:10px"><span style="width:' + gp.pct.toFixed(1) + '%"></span></div>' +
      '<div class="progress-row">' +
        '<span><strong>' + pct + '%</strong> saved</span>' +
        '<span>' + (complete ? 'Goal complete 🎉' : MW.money(gp.remaining) + ' to go') + '</span>' +
      '</div>' +
      '<div class="goal-meta">' +
        '<span>' + ic('calendar') + MW.fmtDate(gp.goal.date) + '</span>' +
        '<span>' + (gp.daysLeft > 0 ? gp.daysLeft + ' days left' : gp.daysLeft === 0 ? 'Due today' : 'Date passed') + '</span>' +
      '</div>' +
      '<div class="goal-callout">' +
        (complete
          ? '<span class="pill">' + ic('trophy') + 'Fully funded</span>'
          : '<span class="pill">' + ic('target') + 'Save ' + MW.money(gp.daily) + ' a day</span>') +
      '</div>';
  }

  function insightActionAttrs(a) {
    if (!a) return '';
    switch (a.type) {
      case 'page': return ' data-page="' + esc(a.value) + '"';
      case 'category': return ' data-action="jump-category" data-cat="' + esc(a.value) + '"';
      case 'modal': return ' data-action="open-' + esc(a.value) + '-modal"';
      case 'action': return ' data-action="' + esc(a.value) + '"';
      default: return '';
    }
  }

  function insightCard(ins, mini) {
    const attrs = insightActionAttrs(ins.action);
    return (
      '<article class="insight tone-' + ins.tone + '">' +
        '<span class="insight-icon">' + ic(ins.icon) + '</span>' +
        '<div class="insight-body">' +
          '<h3>' + esc(ins.title) + '</h3>' +
          '<p>' + esc(ins.text) + '</p>' +
          (ins.action
            ? '<button type="button" class="insight-link"' + attrs + '>' + esc(ins.action.label) + ' ' + ic('chevron') + '</button>'
            : '') +
        '</div>' +
      '</article>'
    );
  }

  App.insightCard = insightCard;

  function renderOverview(p) {
    const today = MW.todayISO();
    const total = MW.totals(p.entries);

    setText('#ov-name', p.name);
    setText('#ov-date', MW.fmtDateLong(today) + ' · here is where your money stands.');

    setText('#ov-balance', MW.money(total.balance));
    setText('#ov-in', MW.money(total.income));
    setText('#ov-out', MW.money(total.expense));
    setText('#ov-balance-sub', total.balance > 0
      ? 'You are in the green — keep it going.'
      : total.balance < 0
        ? 'Spending is ahead of income right now.'
        : 'Money received minus money spent.');

    const spark = MW.sparkline(p.entries, 14);
    MW.charts.spark($('#ov-sparkline'), spark, { stroke: '#a6ffdf', fill: '#8df5cd' });

    setText('#stat-received', MW.money(total.income));
    const inCount = p.entries.filter(function (e) { return e.type === 'in'; }).length;
    setText('#stat-received-note', inCount + ' money-in entr' + (inCount === 1 ? 'y' : 'ies') + ' · all time');
    setText('#stat-spent', MW.money(total.expense));
    const spentPct = total.income > 0 ? Math.round((total.expense / total.income) * 100) : 0;
    setText('#stat-spent-note', total.income > 0 ? spentPct + '% of everything received' : 'All time');

    const weekFrom = MW.addDays(today, -6);
    const weekSpend = MW.sumRange(p.entries, weekFrom, today, 'out');
    const prevFrom = MW.addDays(today, -13);
    const prevTo = MW.addDays(today, -7);
    const prevSpend = MW.sumRange(p.entries, prevFrom, prevTo, 'out');
    setText('#stat-week', MW.money(weekSpend));
    const weekNote = $('#stat-week-note');
    if (weekNote) {
      weekNote.classList.remove('up', 'down');
      if (prevSpend > 0) {
        const change = Math.round(((weekSpend - prevSpend) / prevSpend) * 100);
        if (change === 0) weekNote.textContent = 'Same as last week';
        else {
          weekNote.textContent = (change > 0 ? '↑ ' : '↓ ') + Math.abs(change) + '% vs last week';
          weekNote.classList.add(change > 0 ? 'up' : 'down');
        }
      } else {
        weekNote.textContent = 'Spent in the last 7 days';
      }
    }

    $('#mini-goal').innerHTML = miniGoalHTML(p);

    const spend = MW.byCategory(p.entries, 'out');
    const donutData = compactSpend(spend, 6);
    MW.charts.donut($('#donut-chart'), donutData, { centerValue: MW.moneyCompact(total.expense), size: 168 });
    $('#donut-legend').innerHTML = legendHTML(donutData);

    const series = MW.weeksSeries(p.entries, 8);
    MW.charts.bars($('#trend-chart'), series);
    const seriesIn = MW.round2(series.reduce(function (s, w) { return s + w.income; }, 0));
    const seriesOut = MW.round2(series.reduce(function (s, w) { return s + w.expense; }, 0));
    const weekAvg = MW.round2(seriesOut / 8);
    const tf = $('#trend-foot');
    if (tf) {
      tf.innerHTML =
        '<div class="trend-foot-item"><span>Received</span><strong class="in">' + MW.money(seriesIn) + '</strong></div>' +
        '<div class="trend-foot-item"><span>Spent</span><strong class="out">' + MW.money(seriesOut) + '</strong></div>' +
        '<div class="trend-foot-item"><span>Average week</span><strong>' + MW.money(weekAvg) + '</strong></div>';
    }

    const recent = MW.sortedEntries(p.entries).slice(0, 5);
    $('#recent-list').innerHTML = recent.length
      ? recent.map(function (e) { return txRow(e, { showDate: true }); }).join('')
      : '<div class="empty" style="padding:20px 10px">' +
          '<div class="empty-ico">' + ic('list') + '</div>' +
          '<h3>Your history starts here</h3>' +
          '<p>Log your pocket money and your first few spends to see them here.</p>' +
          '<button class="btn primary sm" data-action="open-entry">' + ic('plus') + 'Add entry</button>' +
        '</div>';

    const insights = MW.buildInsights(p);
    $('#mini-insights').innerHTML = insights.slice(0, 2).map(function (ins) {
      return insightCard(ins, true);
    }).join('');
  }

  App.renderOverview = renderOverview;

  /* ---------------------------------------------------------
     Goal page
     --------------------------------------------------------- */
  function goalSetupHTML() {
    return (
      '<div class="card">' +
        '<div class="goal-setup">' +
          '<div class="goal-setup-art">' +
            '<div>' +
              '<span class="big">🎯</span>' +
              '<blockquote>A goal is a dream with a deadline.</blockquote>' +
              '<p>Pick the thing you want, set the amount and choose a date. We\'ll do the daily maths for you.</p>' +
            '</div>' +
            '<p style="font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;opacity:.6">No account needed</p>' +
          '</div>' +
          '<form class="goal-setup-form" data-form="goal-inline" novalidate>' +
            '<h2>Set your savings goal</h2>' +
            '<p>Anything worth saving for — headphones, a trip, a course.</p>' +
            '<label class="field" data-field="name">' +
              '<span>What are you saving for? <small>optional</small></span>' +
              '<input name="name" maxlength="40" autocomplete="off" placeholder="e.g. Wireless headphones">' +
            '</label>' +
            '<div class="field-row">' +
              '<label class="field" data-field="target">' +
                '<span>Target amount</span>' +
                '<input name="target" inputmode="decimal" autocomplete="off" placeholder="2000">' +
                '<em class="hint" data-error="target"></em>' +
              '</label>' +
              '<label class="field" data-field="date">' +
                '<span>Target date</span>' +
                '<input name="date" type="date" min="' + MW.todayISO() + '" value="' + MW.addDays(MW.todayISO(), 30) + '">' +
                '<em class="hint" data-error="date"></em>' +
              '</label>' +
            '</div>' +
            '<button class="btn primary block" type="submit">' + ic('target') + 'Create my goal</button>' +
          '</form>' +
        '</div>' +
      '</div>'
    );
  }

  function renderGoalPage(p) {
    const gp = MW.goalProgress(p);
    const head = $('#goal-head-actions');
    if (head) {
      head.innerHTML = gp
        ? '<button class="btn ghost" data-action="open-goal-modal">' + ic('edit') + '<span>Edit goal</span></button>'
        : '';
    }

    const body = $('#goal-page-body');
    if (!body) return;

    if (!gp) {
      body.innerHTML = goalSetupHTML();
      return;
    }

    const goal = gp.goal;
    const today = MW.todayISO();
    const startISO = MW.isValidISODate(MW.toISO(new Date(goal.createdAt || Date.now())))
      ? MW.toISO(new Date(goal.createdAt || Date.now()))
      : today;
    const elapsed = Math.max(0, MW.dayDiff(startISO, today));
    const span = Math.max(1, MW.dayDiff(startISO, goal.date));
    const expected = Math.min(100, (elapsed / span) * 100);

    let status = 'track';
    let statusLabel = 'In progress';
    if (gp.complete) { status = 'done'; statusLabel = 'Complete'; }
    else if (gp.daysLeft < 0) { status = 'late'; statusLabel = 'Date passed'; }
    else if (expected >= 10 && gp.pct + 5 < expected) { status = 'behind'; statusLabel = 'Behind pace'; }
    else if (expected >= 10) { status = 'track'; statusLabel = 'On track'; }

    let projection = '';
    if (gp.remaining > 0) {
      const from14 = MW.addDays(today, -13);
      const last14 = MW.entriesInRange(p.entries, from14, today);
      const net14 = MW.totals(last14).balance;
      const perDay = net14 / 14;
      if (last14.length && perDay > 0) {
        const daysNeeded = Math.max(1, Math.ceil(gp.remaining / perDay));
        const projected = MW.addDays(today, daysNeeded);
        projection =
          '<div class="goal-projection">' + ic('trend') +
            '<span>At your recent pace (' + MW.money(Math.round(perDay)) + ' a day), you would reach this around <strong>' +
            MW.fmtDate(projected) + '</strong>.</span></div>';
      } else if (last14.length) {
        projection =
          '<div class="goal-projection warn">' + ic('info') +
            '<span>Your balance has not grown in the last 14 days. The daily target above is the quickest way back on track.</span></div>';
      } else {
        projection =
          '<div class="goal-projection">' + ic('info') +
            '<span>Add a few entries and we will project a finish date from your saving pace.</span></div>';
      }
    }

    const fractions = [0.25, 0.5, 0.75, 1];
    const labels = ['First quarter', 'Halfway there', 'Almost there', 'Goal complete'];
    const doneFlags = fractions.map(function (f) {
      return gp.saved >= Math.round(goal.target * f);
    });
    const doneCount = doneFlags.filter(Boolean).length;

    // Celebrate milestones that just reached their checkpoint.
    const msKey = String(p.id || '') + '|' + goal.target + '|' + goal.date;
    const prevMs = App._msState;
    let justDone = [];
    if (prevMs && prevMs.key === msKey) {
      doneFlags.forEach(function (flag, i) {
        if (flag && !prevMs.flags[i]) justDone.push(i);
      });
    }
    if (App._msPending && App._msPending.key === msKey) {
      App._msPending.flags.forEach(function (i) {
        if (justDone.indexOf(i) === -1) justDone.push(i);
      });
    }
    App._msState = { key: msKey, flags: doneFlags };
    if (App.page === 'goal') {
      App._msPending = null;
    } else if (justDone.length) {
      App._msPending = { key: msKey, flags: justDone.slice() };
    }

    const milestones = fractions.map(function (f, i) {
      const amount = Math.round(goal.target * f);
      const done = doneFlags[i];
      return (
        '<div class="milestone' + (done ? ' done' : '') +
          (justDone.indexOf(i) !== -1 ? ' just-done' : '') + '">' +
          '<span class="ms-check">' + ic('check') + '</span>' +
          '<div class="milestone-main"><strong>' + labels[i] + '</strong>' +
            '<span>' + (i < 3 ? Math.round(f * 100) + '% of the target' : 'Full target reached') + '</span></div>' +
          '<span class="milestone-amt">' + MW.money(amount) + '</span>' +
        '</div>'
      );
    }).join('');

    const monthSpent = MW.monthSpent(p.entries);
    const dayNum = new Date().getDate();
    const daysLeftInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate() - dayNum + 1;
    let budgetCard;
    if (p.budget) {
      const budgetPct = Math.min(100, (monthSpent / p.budget) * 100);
      const budgetLeft = MW.round2(p.budget - monthSpent);
      budgetCard =
        '<article class="card">' +
          '<header class="card-head"><div><h2>Monthly budget</h2><p>This calendar month</p></div>' +
            '<button class="link" type="button" data-action="open-budget-modal">Edit ' + ic('chevron') + '</button></header>' +
          '<div class="budget-line"><strong>' + MW.money(monthSpent) + '</strong><span>of ' + MW.money(p.budget) + '</span></div>' +
          '<div class="progress ' + (budgetPct >= 100 ? 'danger' : budgetPct >= 80 ? 'warn' : '') + '" style="margin-top:10px">' +
            '<span style="width:' + budgetPct.toFixed(1) + '%"></span></div>' +
          '<div class="progress-row"><span>' +
            (budgetLeft >= 0 ? MW.money(budgetLeft) + ' left' : MW.money(Math.abs(budgetLeft)) + ' over') +
            '</span><span>' + daysLeftInMonth + ' day' + (daysLeftInMonth === 1 ? '' : 's') + ' left</span></div>' +
          '<p class="stat-note" style="margin-top:8px">' +
            (budgetLeft > 0
              ? 'About ' + MW.money(Math.round(budgetLeft / Math.max(1, daysLeftInMonth))) + ' a day for the rest of the month.'
              : 'Non-essentials can wait until next month.') +
          '</p>' +
        '</article>';
    } else {
      budgetCard =
        '<article class="card">' +
          '<header class="card-head"><div><h2>Monthly budget</h2><p>Optional, but useful</p></div></header>' +
          '<p class="stat-note" style="margin-bottom:12px">Set a soft cap for the month. We will show how much is left and warn you before it runs out.</p>' +
          '<button class="btn ghost sm" type="button" data-action="open-budget-modal">' + ic('plus') + 'Add a monthly budget</button>' +
        '</article>';
    }

    body.innerHTML =
      '<div class="grid">' +
        '<article class="card span-7 goal-hero">' +
          MW.charts.gauge(gp.pct) +
          '<div class="goal-hero-main">' +
            '<div class="goal-hero-top">' +
              '<div>' +
                '<p class="eyebrow">Saving for</p>' +
                '<h2 class="goal-hero-title">' + esc(goal.name) + '</h2>' +
                '<p class="goal-hero-sub">' + MW.money(gp.saved) + ' saved of ' + MW.money(goal.target) +
                  ' · by ' + MW.fmtDate(goal.date) + '</p>' +
              '</div>' +
              '<span class="status-chip status-' + status + '">' + esc(statusLabel) + '</span>' +
            '</div>' +
            '<div class="progress lg" style="margin-top:16px"><span style="width:' + gp.pct.toFixed(1) + '%"></span></div>' +
            '<div class="progress-row">' +
              '<span><strong>' + Math.round(gp.pct) + '%</strong> complete</span>' +
              '<span>' + (gp.complete ? 'Goal complete 🎉' : MW.money(gp.remaining) + ' to go') + '</span>' +
            '</div>' +
            '<div class="goal-numbers">' +
              '<div class="goal-num"><small>Saved so far</small><strong>' + MW.money(gp.saved) + '</strong></div>' +
              '<div class="goal-num accent"><small>Save each day</small><strong>' + (gp.complete ? '—' : MW.money(gp.daily)) + '</strong></div>' +
              '<div class="goal-num"><small>Days left</small><strong>' + (gp.daysLeft > 0 ? gp.daysLeft : gp.complete ? '0' : '0') + '</strong></div>' +
            '</div>' +
            projection +
          '</div>' +
        '</article>' +
        '<div class="span-5 stack">' +
          '<article class="card">' +
            '<header class="card-head"><div><h2>Milestones</h2><p>Four checkpoints to celebrate</p></div>' +
              '<span class="mini-pill">' + doneCount + ' / 4</span></header>' +
            '<div class="milestones">' + milestones + '</div>' +
          '</article>' +
          budgetCard +
        '</div>' +
      '</div>';
  }

  App.renderGoalPage = renderGoalPage;

  /* ---------------------------------------------------------
     Insights page
     --------------------------------------------------------- */
  function renderInsightsPage(p) {
    const body = $('#insights-page-body');
    if (!body) return;

    const insights = MW.buildInsights(p);
    const tips = MW.buildCoach(p);
    const today = MW.todayISO();
    const spend = MW.byCategory(p.entries, 'out');
    const totalSpend = MW.totals(p.entries).expense;

    const coach =
      '<article class="card coach-card">' +
        '<div class="coach-head">' +
          '<span class="coach-avatar">' + ic('sparkles') + '</span>' +
          '<div><h2>Money coach</h2><p>Practical next steps from your own data</p></div>' +
        '</div>' +
        '<div class="coach-list">' +
          tips.map(function (tip, i) {
            return '<div class="coach-tip"><span class="coach-num">' + (i + 1) + '</span><span>' + tip + '</span></div>';
          }).join('') +
        '</div>' +
        '<p class="coach-foot">' + ic('lock') + 'On-device suggestions · no data leaves this browser</p>' +
      '</article>';

    const thisWeek = MW.sumRange(p.entries, MW.addDays(today, -6), today, 'out');
    const prevWeek = MW.sumRange(p.entries, MW.addDays(today, -13), MW.addDays(today, -7), 'out');
    const compareMax = Math.max(thisWeek, prevWeek, 1);
    let compareNote;
    if (prevWeek === 0 && thisWeek === 0) {
      compareNote = 'No spending recorded in either week.';
    } else if (prevWeek === 0) {
      compareNote = 'This is the first week with spending in the last fortnight.';
    } else {
      const change = Math.round(((thisWeek - prevWeek) / prevWeek) * 100);
      compareNote = change === 0
        ? 'Spending is exactly the same as the week before.'
        : (change > 0 ? 'Up ' : 'Down ') + Math.abs(change) + '% compared with the week before.';
    }
    const compareCard =
      '<article class="card">' +
        '<header class="card-head"><div><h2>This week vs last week</h2><p>Spending, last 7 days</p></div></header>' +
        '<div class="compare">' +
          '<div class="compare-row"><span class="compare-label">This week</span>' +
            '<span class="compare-track"><span style="width:' + ((thisWeek / compareMax) * 100).toFixed(1) + '%;background:var(--brand)"></span></span>' +
            '<span class="compare-amt">' + MW.money(thisWeek) + '</span></div>' +
          '<div class="compare-row"><span class="compare-label">Last week</span>' +
            '<span class="compare-track"><span style="width:' + ((prevWeek / compareMax) * 100).toFixed(1) + '%;background:var(--muted)"></span></span>' +
            '<span class="compare-amt">' + MW.money(prevWeek) + '</span></div>' +
          '<div class="compare-note">' + ic('info') + '<span>' + esc(compareNote) + '</span></div>' +
        '</div>' +
      '</article>';

    const catCard =
      '<article class="card span-7">' +
        '<header class="card-head"><div><h2>Spending by category</h2><p>All time · ' + MW.money(totalSpend) + ' spent</p></div></header>' +
        (spend.length
          ? '<div class="cat-rows">' + spend.slice(0, 7).map(function (c) {
              return '<button type="button" class="cat-row" data-action="jump-category" data-cat="' + c.key + '">' +
                '<span class="cat-emoji">' + c.emoji + '</span>' +
                '<span class="cat-mid">' +
                  '<span class="cat-name-row"><span>' + esc(c.label) + '</span><em>' + Math.round(c.pct) + '%</em></span>' +
                  '<span class="cat-track"><span style="width:' + c.pct.toFixed(1) + '%;background:' + c.color + '"></span></span>' +
                '</span>' +
                '<span class="cat-amt">' + MW.money(c.total) + '<small>' + c.count + ' entr' + (c.count === 1 ? 'y' : 'ies') + '</small></span>' +
              '</button>';
            }).join('') + '</div>'
          : '<p class="stat-note">No expenses recorded yet — your category split will appear here.</p>') +
      '</article>';

    const streak = MW.streaks(p.entries);
    const streakCard =
      '<article class="card span-5">' +
        '<header class="card-head"><div><h2>No-spend days</h2><p>Last 4 weeks</p></div>' +
          '<span class="mini-pill">Best ' + streak.best + ' days</span></header>' +
        '<div class="streak-box">' +
          '<span class="streak-flame">' + ic('flame') + '</span>' +
          '<div><strong>' + streak.current + ' day' + (streak.current === 1 ? '' : 's') + '</strong>' +
            '<p>' + (streak.current > 0 ? 'Current no-spend streak' : 'Spend-free run starts tomorrow') + '</p></div>' +
        '</div>' +
        MW.charts.heat(p.entries) +
        '<div class="heat-foot"><span class="heat-legend">' +
          '<span>Less</span>' +
          [0, 1, 2, 3, 4].map(function (l) { return '<i data-level="' + l + '"></i>'; }).join('') +
          '<span>More</span></span>' +
          '<span>Darker = more spent</span></div>' +
      '</article>';

    body.innerHTML =
      '<div class="grid">' +
        '<article class="card span-7">' +
          '<header class="card-head"><div><h2>Alerts, right now</h2><p>Recalculated from your records</p></div>' +
            '<span class="live-pill"><i></i>Live</span></header>' +
          '<div class="insight-stack">' + insights.map(function (ins) { return insightCard(ins); }).join('') + '</div>' +
        '</article>' +
        '<div class="span-5 stack">' + coach + compareCard + '</div>' +
        catCard +
        streakCard +
      '</div>';
  }

  App.renderInsightsPage = renderInsightsPage;

  /* ---------------------------------------------------------
     Achievements
     --------------------------------------------------------- */
  function renderAchievementsPage(p, badges) {
    const body = $('#achievements-page-body');
    if (!body) return;

    const stats = MW.badgeStats(p);
    const unlockedCount = badges.filter(function (b) { return b.done; }).length;

    const pill = $('#badge-count-pill');
    if (pill) pill.textContent = unlockedCount + ' / ' + badges.length + ' earned';

    const badgeGrid = badges.map(function (b) {
      return (
        '<div class="badge ' + (b.done ? 'unlocked' : 'locked') + '">' +
          (b.done ? '' : '<span class="badge-lock">' + ic('lock') + '</span>') +
          '<span class="badge-emoji">' + b.emoji + '</span>' +
          '<h3>' + esc(b.name) + '</h3>' +
          '<p>' + esc(b.desc) + '</p>' +
          '<span class="badge-state">' + (b.done ? ic('check') + 'Earned' : esc(b.progress)) + '</span>' +
        '</div>'
      );
    }).join('');

    const status = App.backupStatus();
    const dataCard =
      '<article class="card span-7">' +
        '<header class="card-head"><div><h3>Your data</h3><p>Back it up, move it, or start again</p></div>' +
          '<button class="link" type="button" data-action="open-settings">Settings ' + ic('chevron') + '</button></header>' +
        '<div class="backup-warning">' +
          '<span class="backup-warning-ico">' + ic('alert') + '</span>' +
          '<div><strong>Download a backup before clearing browser data.</strong>' +
            '<p>' + esc(status.when) + ' · ' + esc(status.meta) + '. Without a JSON file there is nothing to restore.</p></div>' +
        '</div>' +
        '<div class="data-actions">' +
          '<button class="btn primary sm" data-action="export-json">' + ic('download') + 'Backup (JSON)</button>' +
          '<button class="btn ghost sm" data-action="import-json">' + ic('upload') + 'Upload backup</button>' +
          '<button class="btn ghost sm" data-action="export-csv">' + ic('download') + 'Records (CSV)</button>' +
          '<button class="btn ghost sm" data-action="load-sample">' + ic('sparkles') + 'Add sample profile</button>' +
          '<button class="btn danger-ghost sm" data-action="reset-data">' + ic('trash') + 'Reset everything</button>' +
        '</div>' +
        '<div class="privacy-note" style="margin-top:14px">' + ic('lock') +
          '<span><strong>Nothing is uploaded.</strong> Entries, goals and budgets live in this browser&rsquo;s local storage. Export a JSON backup before clearing browser data or switching devices.</span>' +
        '</div>' +
      '</article>';

    const howCard =
      '<article class="card span-5">' +
        '<header class="card-head"><div><h3>No login, by design</h3><p>How one device handles several people</p></div></header>' +
        '<div class="coach-list">' +
          '<div class="coach-tip"><span class="coach-num">1</span><span><b>One browser, one wallet.</b> Open the app and your records are already there — no account, password or email.</span></div>' +
          '<div class="coach-tip"><span class="coach-num">2</span><span><b>Shared phone?</b> Use local profiles. Each name gets its own entries, goal and budget, kept apart on this device.</span></div>' +
          '<div class="coach-tip"><span class="coach-num">3</span><span><b>New device?</b> Export a JSON backup and import it on the other browser. Same data, still no account.</span></div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px">' +
          '<span class="stat-note">Currently using <strong>' + esc(p.name) + '</strong></span>' +
          '<button class="btn ghost sm" data-action="profiles">Manage profiles</button>' +
        '</div>' +
      '</article>';

    body.innerHTML =
      '<div class="stats-strip" style="margin-bottom:18px">' +
        '<div class="mini-stat"><small>Entries logged</small><strong>' + stats.entries + '</strong></div>' +
        '<div class="mini-stat"><small>Days tracked</small><strong>' + MW.duration(p.entries) + '</strong></div>' +
        '<div class="mini-stat"><small>Best no-spend run</small><strong>' + stats.bestStreak + ' d</strong></div>' +
        '<div class="mini-stat"><small>Current balance</small><strong>' + MW.money(stats.balance) + '</strong></div>' +
      '</div>' +
      '<div class="grid">' +
        '<article class="card span-12">' +
          '<header class="card-head"><div><h2>Badge collection</h2><p>Earned automatically as you log and save</p></div>' +
            '<span class="mini-pill">' + unlockedCount + ' / ' + badges.length + '</span></header>' +
          '<div class="badge-grid">' + badgeGrid + '</div>' +
        '</article>' +
        dataCard +
        howCard +
      '</div>';
  }

  App.renderAchievementsPage = renderAchievementsPage;

  /* ---------------------------------------------------------
     Render everything
     --------------------------------------------------------- */
  App.renderAll = function () {
    const p = App.active();
    const badgeRes = MW.syncBadges(p);
    if (badgeRes.newly.length) App.save();

    $('#side-avatar').textContent = p.emoji || '😊';
    $('#top-avatar').textContent = p.emoji || '😊';
    setText('#side-profile-name', p.name);
    setText('#nav-tx-count', String(p.entries.length));
    const openBills = (p.bills || []).filter(function (b) { return !b.paidEntryId; }).length;
    setText('#nav-bill-count', String(openBills));
    setText('#today-pill', MW.fmtDate(MW.todayISO()));

    renderOverview(p);
    renderTxList();
    renderBillsPage(p);
    renderGoalPage(p);
    renderInsightsPage(p);
    renderAchievementsPage(p, badgeRes.list);

    const dot = $('#nav-insight-dot');
    if (dot) {
      const insights = MW.buildInsights(p);
      dot.hidden = !insights.some(function (i) { return i.tone === 'warn' || i.tone === 'danger'; });
    }
  };
})();
