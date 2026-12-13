/* =========================================================
   MoneyWise — data.js
   Event wiring, keyboard shortcuts, startup.
   ========================================================= */
(function () {
  'use strict';

  const App = window.App;
  const $ = App.$;
  const $$ = App.$$;

  const ACTIONS = {
    'open-entry': function () { App.openEntryModal(); },
    'edit-entry': function (el) {
      const entry = App.active().entries.find(function (e) { return e.id === el.getAttribute('data-id'); });
      if (entry) App.openEntryModal(entry);
      else App.toast('That entry no longer exists.', 'error');
    },
    'delete-entry': function (el) { App.openDeleteEntry(el.getAttribute('data-id')); },
    'open-bill-modal': function () { App.openBillModal(); },
    'scan-bill': function () { App.openBillScan(); },
    'edit-bill': function (el) { App.editBill(el.getAttribute('data-id')); },
    'pay-bill': function (el) { App.openPayBill(el.getAttribute('data-id')); },
    'undo-bill': function (el) { App.undoBill(el.getAttribute('data-id')); },
    'delete-bill': function (el) { App.deleteBill(el.getAttribute('data-id')); },
    'undo-delete': function () { App.restoreDeleted(); },
    'toggle-theme': function () { App.toggleTheme(); },
    profiles: function () { App.openProfilesModal(); },
    'open-settings': function () { App.openSettings(); },
    'set-theme': function (el) { App.setTheme(el.getAttribute('data-theme'), el); },
    'close-modal': function () { App.closeModal(); },
    'confirm-yes': function () {
      const fn = App.confirmAction;
      App.confirmAction = null;
      if (typeof fn === 'function') fn();
    },
    'confirm-reset': function () { App.confirmReset(); },
    'jump-category': function (el) {
      const cat = el.getAttribute('data-cat');
      App.filters = { q: '', type: 'all', cat: cat || 'all', from: '', to: '', range: 'all' };
      App.syncFilterUI();
      App.navigate('transactions');
      App.renderTransactions();
    },
    'clear-filters': function () { App.clearFilters(); },
    'export-json': function () { App.exportJSON(); },
    'export-csv': function () { App.exportCSV(); },
    'import-json': function () { App.importBackup(); },
    'reset-data': function () { App.resetAll(); },
    'load-sample': function () { App.loadSample(); },
    'use-sample': function () { App.useSampleWelcome(); },
    'open-goal-modal': function () { App.openGoalModal(); },
    'open-budget-modal': function () { App.openBudgetModal(); },
    'remove-goal': function () { App.removeGoal(); },
    'switch-profile': function (el) { App.switchProfile(el.getAttribute('data-id')); },
    'rename-profile': function (el) { App.openRenameProfile(el.getAttribute('data-id')); },
    'delete-profile': function (el) { App.deleteProfile(el.getAttribute('data-id')); },
    'pick-emoji': function (el) { App.pickEmoji(el); },
    'toggle-chat': function () { if (App.Chat) App.Chat.toggle(); },
    'close-chat': function () { if (App.Chat) App.Chat.close(); },
    'clear-chat': function () { if (App.Chat) App.Chat.clear(); },
    'save-ai': function () { if (App.ChatCore) App.ChatCore.saveFromSettings(); },
    'test-ai': function () { if (App.ChatCore) App.ChatCore.testFromSettings(); },
    'clear-ai': function () { if (App.ChatCore) App.ChatCore.removeKeys(); }
  };

  /* ---------------------------------------------------------
     Clicks
     --------------------------------------------------------- */
  function onClick(e) {
    const typeBtn = e.target.closest('[data-entry-type]');
    if (typeBtn && $('#modal-root .modal')) {
      App.setEntryType(typeBtn.getAttribute('data-entry-type'));
      return;
    }

    const chip = e.target.closest('.cat-chip[data-cat]');
    if (chip) {
      App.pickCategory(chip.getAttribute('data-cat'));
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const fn = ACTIONS[actionEl.getAttribute('data-action')];
      if (fn) {
        e.preventDefault();
        fn(actionEl);
      }
      return;
    }

    const pageEl = e.target.closest('[data-page]');
    if (pageEl) {
      e.preventDefault();
      App.navigate(pageEl.getAttribute('data-page'));
    }
  }

  /* ---------------------------------------------------------
     Form submissions
     --------------------------------------------------------- */
  function onSubmit(e) {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.getAttribute('data-form');
    if (kind === 'entry') App.submitEntry(form);
    else if (kind === 'bill') App.submitBill(form);
    else if (kind === 'goal') App.submitGoal(form, { inline: false });
    else if (kind === 'goal-inline') App.submitGoal(form, { inline: true });
    else if (kind === 'budget') App.submitBudget(form);
    else if (kind === 'profile') App.submitNewProfile(form);
    else if (kind === 'rename') App.submitRename(form);
    else if (kind === 'welcome') App.startFreshFromWelcome(form);
    else if (kind === 'chat' && App.Chat) App.Chat.send(form.elements.message.value);
  }

  /* ---------------------------------------------------------
     Inputs
     --------------------------------------------------------- */
  function sanitizeAmount(input) {
    let value = input.value.replace(/[^\d.]/g, '');
    if (value.charAt(0) === '.') value = '0' + value;
    const parts = value.split('.');
    if (parts.length > 2) value = parts[0] + '.' + parts.slice(1).join('');
    if (parts.length === 2 && parts[1].length > 2) value = parts[0] + '.' + parts[1].slice(0, 2);
    if (value.length > 12) value = value.slice(0, 12);
    if (value !== input.value) input.value = value;
  }

  function onInput(e) {
    if (e.target.id === 'f-amount' || e.target.id === 'f-bill-amount') sanitizeAmount(e.target);

    const field = e.target.closest('.field');
    if (field) {
      field.classList.remove('invalid');
      const err = field.querySelector('[data-error]');
      if (err) err.textContent = '';
    }
  }

  function onChange(e) {
    if (e.target.id !== 'bill-scan-input') return;
    const file = e.target.files && e.target.files[0];
    if (file && App.handleBillScan) App.handleBillScan(file);
    e.target.value = '';
  }

  /* ---------------------------------------------------------
     Keyboard
     --------------------------------------------------------- */
  function trapFocus(e) {
    const modal = $('#modal-root .modal');
    if (!modal) return;
    const focusables = $$(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      modal
    ).filter(function (el) { return el.offsetParent !== null; });
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function onKeydown(e) {
    const modalOpen = !!$('#modal-root .modal');

    if (e.key === 'Escape') {
      if (modalOpen) {
        e.preventDefault();
        App.closeModal();
      }
      return;
    }
    if (modalOpen) {
      if (e.key === 'Tab') trapFocus(e);
      return;
    }

    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      App.openEntryModal();
    } else if (e.key === '/') {
      e.preventDefault();
      App.navigate('transactions');
      const search = $('#search-input');
      if (search) search.focus();
    } else if (e.key === 'g' || e.key === 'G') {
      App.navigate('goal');
    } else if (e.key === 't' || e.key === 'T') {
      App.toggleTheme();
    } else if (e.key === 'c' || e.key === 'C') {
      if (App.Chat) App.Chat.toggle();
    }
  }

  /* ---------------------------------------------------------
     Boot
     --------------------------------------------------------- */
  function init() {
    if (App.loaded.fresh && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      App.state.theme = 'dark';
    }
    App.applyTheme();
    App.populateCategoryFilter();
    App.bindFilterEvents();
    App.syncFilterUI();
    App.syncBadgesSilently();
    App.renderAll();

    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeydown);

    App.afterNavigate = function (target) {
      if (target === 'transactions') App.renderTransactions();
    };

    App.navigate((location.hash || '#overview').slice(1), { silentHash: true });

    if (App.loaded.fresh) {
      window.setTimeout(function () { App.openWelcome(!!App.loaded.blocked); }, 180);
    } else if (App.loaded.corrupt) {
      window.setTimeout(function () {
        App.toast('Saved data could not be read, so the app started fresh. Import a backup if you have one.', 'error');
      }, 600);
    }

    // Offline support / installable app. Optional: silently skip if unsupported.
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js?v=16').catch(function () { /* ignore */ });
      });
    }
  }

  init();
})();
