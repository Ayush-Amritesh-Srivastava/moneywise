/* =========================================================
   MoneyWise — actions.js
   Add/edit entries, goal & budget forms, filters, delete/undo.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;
  const App = window.App;
  const esc = App.esc;
  const $ = App.$;
  const $$ = App.$$;
  const ic = App.ic;
  const money = MW.money;

  /* ---------------------------------------------------------
     Form helpers
     --------------------------------------------------------- */
  function clearErrors(form) {
    $$('.field.invalid', form).forEach(function (f) { f.classList.remove('invalid'); });
    $$('[data-error]', form).forEach(function (el) { el.textContent = ''; });
  }

  function showErrors(form, errors) {
    clearErrors(form);
    let firstField = null;
    Object.keys(errors).forEach(function (key) {
      const field = form.querySelector('[data-field="' + key + '"]');
      const msg = form.querySelector('[data-error="' + key + '"]');
      if (field) field.classList.add('invalid');
      if (msg) msg.textContent = errors[key];
      if (field && !firstField) firstField = field;
    });
    if (firstField) {
      const input = firstField.querySelector('input, select, textarea');
      if (input) input.focus({ preventScroll: false });
    }
    const modal = form.closest('.modal');
    if (modal) {
      modal.classList.add('shake');
      window.setTimeout(function () { modal.classList.remove('shake'); }, 360);
    }
  }

  function amountError(raw, allowEmpty) {
    if (!raw) return allowEmpty ? '' : 'Enter an amount.';
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw)) return 'Use digits only, with up to 2 decimal places.';
    const value = Number(raw);
    if (!(value > 0)) return 'Amount must be more than ₹0.';
    if (value > MW.MAX_AMOUNT) return 'That amount is too large. Keep it under ₹1 crore.';
    return '';
  }

  /* ---------------------------------------------------------
     Entry modal
     --------------------------------------------------------- */
  function catChips(type, selected) {
    return MW.CATEGORIES[type].map(function (c) {
      return '<button type="button" class="cat-chip' + (selected === c.key ? ' active' : '') + '"' +
        ' data-cat="' + c.key + '" title="' + esc(c.label) + '" aria-pressed="' + (selected === c.key) + '">' +
        '<em>' + c.emoji + '</em><span>' + esc(c.short) + '</span></button>';
    }).join('');
  }

  App.openEntryModal = function (entry) {
    const isEdit = !!entry;
    const type = entry ? entry.type : 'out';
    App.entryModal = {
      id: entry ? entry.id : null,
      type: type,
      category: entry ? entry.category : null
    };

    const html =
      '<div class="modal-head">' +
        '<div>' +
          '<p class="eyebrow">' + (isEdit ? 'Edit record' : 'New entry') + '</p>' +
          '<h2 id="modal-title">' + (isEdit ? 'Update this entry' : 'Money in or out?') + '</h2>' +
        '</div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +
      '<form data-form="entry" novalidate>' +
        '<div class="type-toggle" role="group" aria-label="Money direction">' +
          '<button type="button" data-entry-type="out" class="' + (type === 'out' ? 'active' : '') + '">' + ic('arrow-up') + 'Money out</button>' +
          '<button type="button" data-entry-type="in" class="' + (type === 'in' ? 'active' : '') + '">' + ic('arrow-down') + 'Money in</button>' +
        '</div>' +
        '<label class="field" data-field="amount">' +
          '<span>Amount</span>' +
          '<div class="amount-input"><span class="rupee">₹</span>' +
            '<input id="f-amount" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="' +
              (entry ? entry.amount : '') + '"></div>' +
          '<em class="hint" data-error="amount"></em>' +
        '</label>' +
        '<fieldset class="field" data-field="category">' +
          '<legend>Category</legend>' +
          '<div class="cat-grid" id="cat-grid">' + catChips(type, entry ? entry.category : null) + '</div>' +
          '<em class="hint" data-error="category"></em>' +
        '</fieldset>' +
        '<div class="field-row">' +
          '<label class="field" data-field="date">' +
            '<span>Date</span>' +
            '<input name="date" type="date" value="' + (entry ? entry.date : MW.todayISO()) + '" max="' + MW.todayISO() + '">' +
            '<em class="hint" data-error="date"></em>' +
          '</label>' +
          '<label class="field">' +
            '<span>Note <small>optional</small></span>' +
            '<input name="note" maxlength="80" autocomplete="off" placeholder="e.g. Canteen lunch" value="' +
              (entry ? esc(entry.note) : '') + '">' +
          '</label>' +
        '</div>' +
        '<div class="modal-actions">' +
          (isEdit
            ? '<button type="button" class="btn danger-ghost" data-action="delete-entry" data-id="' + entry.id + '">' + ic('trash') + 'Delete</button>'
            : '') +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn primary">' + (isEdit ? 'Save changes' : 'Add entry') + '</button>' +
        '</div>' +
      '</form>';

    App.openModal(html, { size: 'md' });
  };

  App.setEntryType = function (type) {
    if (!App.entryModal) return;
    App.entryModal.type = type;
    App.entryModal.category = null;
    $$('[data-entry-type]').forEach(function (btn) {
      const on = btn.getAttribute('data-entry-type') === type;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on);
    });
    const grid = $('#cat-grid');
    if (grid) grid.innerHTML = catChips(type, null);
    const form = $('#modal-root form[data-form="entry"]');
    if (form) {
      const field = form.querySelector('[data-field="category"]');
      if (field) field.classList.remove('invalid');
      const err = form.querySelector('[data-error="category"]');
      if (err) err.textContent = '';
    }
  };

  App.pickCategory = function (key) {
    if (!App.entryModal) return;
    App.entryModal.category = key;
    $$('.cat-chip').forEach(function (chip) {
      const on = chip.getAttribute('data-cat') === key;
      chip.classList.toggle('active', on);
      chip.setAttribute('aria-pressed', on);
    });
    const form = $('#modal-root form[data-form="entry"]');
    if (form) {
      const field = form.querySelector('[data-field="category"]');
      if (field) field.classList.remove('invalid');
      const err = form.querySelector('[data-error="category"]');
      if (err) err.textContent = '';
    }
  };

  App.submitEntry = function (form) {
    const em = App.entryModal;
    if (!em) return;
    const editingId = em.id;
    const amountRaw = String(form.elements.amount.value || '').trim();
    const date = form.elements.date.value;
    const note = String(form.elements.note.value || '').trim().slice(0, 80);

    const errors = {};
    const aErr = amountError(amountRaw, false);
    if (aErr) errors.amount = aErr;
    if (!em.category) errors.category = 'Choose a category.';
    if (!date) errors.date = 'Pick a date.';
    else if (!MW.isValidISODate(date)) errors.date = 'That date does not exist.';
    else if (date > MW.todayISO()) errors.date = 'Future dates are not allowed.';
    else if (date < '2000-01-01') errors.date = 'Choose a date after 1 Jan 2000.';

    if (Object.keys(errors).length) {
      showErrors(form, errors);
      return;
    }

    const p = App.active();
    const beforeComplete = !!((MW.goalProgress(p) || {}).complete);
    const amount = MW.round2(Number(amountRaw));

    if (editingId) {
      const entry = p.entries.find(function (e) { return e.id === editingId; });
      if (!entry) {
        App.closeModal();
        App.toast('That entry no longer exists.', 'error');
        return;
      }
      entry.type = em.type;
      entry.category = em.category;
      entry.amount = amount;
      entry.date = date;
      entry.note = note;
    } else {
      p.entries.push({
        id: MW.uid('e'),
        type: em.type,
        category: em.category,
        amount: amount,
        date: date,
        note: note,
        createdAt: Date.now()
      });
    }

    const afterComplete = !!((MW.goalProgress(p) || {}).complete);
    const justCompleted = !beforeComplete && afterComplete;

    App.closeModal();
    App.commit(editingId ? 'Entry updated' : 'Entry added');
    if (justCompleted && p.goal) {
      App.toast('Goal complete! ' + p.goal.name + ' is fully funded. 🎉', 'success');
      App.celebrate();
    }
  };

  /* ---------------------------------------------------------
     Entry delete + undo
     --------------------------------------------------------- */
  App.openDeleteEntry = function (id) {
    const p = App.active();
    const entry = p.entries.find(function (e) { return e.id === id; });
    if (!entry) {
      App.toast('That entry no longer exists.', 'error');
      return;
    }
    const info = MW.catInfo(entry.type, entry.category);
    const preview =
      '<span>' + info.emoji + ' ' + esc(info.label) + '<br><small style="color:var(--muted)">' + MW.fmtDate(entry.date) + '</small></span>' +
      '<strong style="color:' + (entry.type === 'in' ? 'var(--brand-strong)' : 'var(--out)') + '">' +
        (entry.type === 'in' ? '+' : '−') + money(entry.amount) + '</strong>';

    App.openConfirm({
      title: 'Delete this entry?',
      text: 'It will disappear from your totals, chart and goal progress immediately.',
      preview: preview,
      confirmLabel: 'Delete entry',
      onConfirm: function () {
        const idx = p.entries.findIndex(function (e) { return e.id === id; });
        if (idx >= 0) {
          App.lastDeleted = { entry: p.entries[idx], index: idx };
          p.entries.splice(idx, 1);
        }
        App.closeModal();
        App.commit('');
        App.toast('Entry deleted', 'success', { label: 'Undo', action: 'undo-delete' });
      }
    });
  };

  App.restoreDeleted = function () {
    if (!App.lastDeleted) return;
    const p = App.active();
    const d = App.lastDeleted;
    App.lastDeleted = null;
    const at = Math.min(d.index, p.entries.length);
    p.entries.splice(at, 0, d.entry);
    App.commit('Entry restored');
  };

  App.removeGoal = function () {
    const p = App.active();
    if (!p.goal) return;
    App.openConfirm({
      title: 'Remove this goal?',
      text: 'Your entries and balance stay exactly as they are. You can create a new goal whenever you like.',
      preview: '<span>' + esc(p.goal.name) + '</span><strong>' + money(p.goal.target) + '</strong>',
      confirmLabel: 'Remove goal',
      onConfirm: function () {
        p.goal = null;
        App.closeModal();
        App.commit('Goal removed');
      }
    });
  };

  /* ---------------------------------------------------------
     Goal modal + goal form (modal and inline)
     --------------------------------------------------------- */
  App.openGoalModal = function () {
    const p = App.active();
    const g = p.goal;
    const minDate = g && g.date < MW.todayISO() ? g.date : MW.todayISO();
    const html =
      '<div class="modal-head">' +
        '<div><p class="eyebrow">Savings goal</p><h2 id="modal-title">' + (g ? 'Adjust your goal' : 'Set a savings goal') + '</h2></div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +
      '<form data-form="goal" novalidate>' +
        '<label class="field" data-field="name">' +
          '<span>What are you saving for? <small>optional</small></span>' +
          '<input name="name" maxlength="40" autocomplete="off" placeholder="e.g. Wireless headphones" value="' + (g ? esc(g.name) : '') + '">' +
        '</label>' +
        '<div class="field-row">' +
          '<label class="field" data-field="target">' +
            '<span>Target amount</span>' +
            '<input name="target" inputmode="decimal" autocomplete="off" placeholder="2000" value="' + (g ? g.target : '') + '">' +
            '<em class="hint" data-error="target"></em>' +
          '</label>' +
          '<label class="field" data-field="date">' +
            '<span>Target date</span>' +
            '<input name="date" type="date" min="' + minDate + '" value="' + (g ? g.date : MW.addDays(MW.todayISO(), 30)) + '">' +
            '<em class="hint" data-error="date"></em>' +
          '</label>' +
        '</div>' +
        '<p class="modal-note">Progress uses your current balance — money in minus money out. We will calculate the amount to save each day.</p>' +
        '<div class="modal-actions">' +
          (g ? '<button type="button" class="btn danger-ghost" data-action="remove-goal">' + ic('trash') + 'Remove</button>' : '') +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn primary">' + (g ? 'Save goal' : 'Create goal') + '</button>' +
        '</div>' +
      '</form>';
    App.openModal(html, { size: 'md' });
  };

  App.submitGoal = function (form, opts) {
    const o = opts || {};
    const p = App.active();
    const existing = p.goal;
    const nameRaw = String(form.elements.name.value || '').trim();
    const targetRaw = String(form.elements.target.value || '').trim();
    const date = form.elements.date.value;
    const errors = {};

    const tErr = amountError(targetRaw, false);
    if (tErr) errors.target = tErr;

    if (!date) errors.date = 'Pick a target date.';
    else if (!MW.isValidISODate(date)) errors.date = 'That date does not exist.';
    else if (date < MW.todayISO() && !(existing && existing.date === date)) {
      errors.date = 'Choose today or a later date.';
    }

    if (Object.keys(errors).length) {
      showErrors(form, errors);
      return;
    }

    p.goal = {
      name: (nameRaw || 'My goal').slice(0, 40),
      target: MW.round2(Number(targetRaw)),
      date: date,
      createdAt: existing ? existing.createdAt : Date.now()
    };

    if (o.inline) {
      App.commit(existing ? 'Goal updated' : 'Goal created — nice!');
    } else {
      App.closeModal();
      App.commit(existing ? 'Goal updated' : 'Goal created — nice!');
      App.navigate('goal');
    }
  };

  /* ---------------------------------------------------------
     Budget modal
     --------------------------------------------------------- */
  App.openBudgetModal = function () {
    const p = App.active();
    const html =
      '<div class="modal-head">' +
        '<div><p class="eyebrow">Monthly budget</p><h2 id="modal-title">' + (p.budget ? 'Adjust your budget' : 'Set a monthly budget') + '</h2></div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +
      '<form data-form="budget" novalidate>' +
        '<label class="field" data-field="budget">' +
          '<span>Spending limit for this month</span>' +
          '<div class="amount-input" style="height:56px"><span class="rupee">₹</span>' +
            '<input name="budget" inputmode="decimal" autocomplete="off" placeholder="3000" value="' + (p.budget || '') + '"></div>' +
          '<em class="hint" data-error="budget"></em>' +
        '</label>' +
        '<p class="modal-note">A soft cap for everything you spend this calendar month. Leave it blank and save to remove the budget. Your entries are never affected.</p>' +
        '<div class="modal-actions">' +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn primary">Save budget</button>' +
        '</div>' +
      '</form>';
    App.openModal(html, { size: 'sm' });
  };

  App.submitBudget = function (form) {
    const p = App.active();
    const raw = String(form.elements.budget.value || '').trim();
    if (!raw) {
      p.budget = null;
      App.closeModal();
      App.commit('Monthly budget removed');
      return;
    }
    const err = amountError(raw, true);
    if (err) {
      showErrors(form, { budget: err });
      return;
    }
    p.budget = MW.round2(Number(raw));
    App.closeModal();
    App.commit('Monthly budget saved');
  };

  /* ---------------------------------------------------------
     Filters
     --------------------------------------------------------- */
  App.populateCategoryFilter = function () {
    const sel = $('#filter-cat');
    if (!sel) return;
    function options(type) {
      return MW.CATEGORIES[type].map(function (c) {
        return '<option value="' + c.key + '">' + c.emoji + ' ' + esc(c.label) + '</option>';
      }).join('');
    }
    sel.innerHTML =
      '<option value="all">All categories</option>' +
      '<optgroup label="Money in">' + options('in') + '</optgroup>' +
      '<optgroup label="Money out">' + options('out') + '</optgroup>';
  };

  App.syncFilterUI = function () {
    const f = App.filters;
    const search = $('#search-input');
    const cat = $('#filter-cat');
    const from = $('#filter-from');
    const to = $('#filter-to');
    if (search) search.value = f.q;
    if (cat) cat.value = f.cat;
    if (from) from.value = f.from;
    if (to) to.value = f.to;
    $$('#filter-type button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-type') === f.type);
    });
    $$('#quick-ranges button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-range') === f.range);
    });
  };

  function setQuickRange(range) {
    const today = MW.todayISO();
    let from = '';
    let to = '';
    if (range === 'week') { from = MW.addDays(today, -6); to = today; }
    else if (range === 'month') { from = today.slice(0, 8) + '01'; to = today; }
    else if (range === '30') { from = MW.addDays(today, -29); to = today; }
    App.filters.range = range;
    App.filters.from = from;
    App.filters.to = to;
    App.syncFilterUI();
    App.renderTransactions();
  }

  App.bindFilterEvents = function () {
    const search = $('#search-input');
    if (search) {
      search.addEventListener('input', function (e) {
        const value = e.target.value;
        window.clearTimeout(App.searchTimer);
        App.searchTimer = window.setTimeout(function () {
          App.filters.q = value.trim();
          App.renderTransactions();
        }, 140);
      });
    }

    const cat = $('#filter-cat');
    if (cat) {
      cat.addEventListener('change', function (e) {
        App.filters.cat = e.target.value;
        App.renderTransactions();
      });
    }

    ['from', 'to'].forEach(function (key) {
      const el = $('#filter-' + key);
      if (!el) return;
      el.addEventListener('change', function (e) {
        App.filters[key] = e.target.value;
        App.filters.range = 'custom';
        $$('#quick-ranges button').forEach(function (b) { b.classList.remove('active'); });
        if (App.filters.from && App.filters.to && App.filters.from > App.filters.to) {
          App.toast('The "from" date is after the "to" date — swap them for results.', 'info');
        }
        App.renderTransactions();
      });
    });

    const typeRow = $('#filter-type');
    if (typeRow) {
      typeRow.addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-type]');
        if (!btn) return;
        App.filters.type = btn.getAttribute('data-type');
        $$('#filter-type button').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        App.renderTransactions();
      });
    }

    const ranges = $('#quick-ranges');
    if (ranges) {
      ranges.addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-range]');
        if (!btn) return;
        setQuickRange(btn.getAttribute('data-range'));
      });
    }
  };

  App.clearFilters = function () {
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.syncFilterUI();
    App.renderTransactions();
  };
})();
