/* =========================================================
   MoneyWise — profiles.js
   No-login onboarding, local profiles, backups, data tools.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;
  const App = window.App;
  const esc = App.esc;
  const $ = App.$;
  const ic = App.ic;
  const money = MW.money;

  const AVATARS = ['😊', '🎒', '🌟', '🐼', '🦊', '💰', '🎧', '🌈'];

  /* ---------------------------------------------------------
     Welcome / first run
     --------------------------------------------------------- */
  App.openWelcome = function (blocked) {
    if (blocked) {
      App.openModal(
        '<div class="confirm-box">' +
          '<div class="confirm-ico">' + ic('alert') + '</div>' +
          '<h2 id="modal-title">Local storage is blocked</h2>' +
          '<p>This browser is not letting MoneyWise save data. You can still explore, but entries will vanish when you close the tab. Private windows and strict privacy settings often cause this.</p>' +
          '<div class="confirm-actions">' +
            '<button type="button" class="btn primary" data-action="close-modal" style="flex:1">Continue anyway</button>' +
          '</div>' +
        '</div>',
        { size: 'sm' }
      );
      return;
    }

    App.openModal(
      '<div class="welcome">' +
        '<div class="welcome-logo">' + ic('wallet') + '</div>' +
        '<h2 id="modal-title">Money, minus the mystery</h2>' +
        '<p class="welcome-sub">A pocket money and savings tracker for students. No account, no password — just your numbers.</p>' +
        '<div class="welcome-points">' +
          '<div class="welcome-point">' + ic('lock') +
            '<span><b>Saved in this browser.</b> Refresh or reopen and your records are still here. Nothing is uploaded.</span></div>' +
          '<div class="welcome-point">' + ic('user') +
            '<span><b>Sharing a phone?</b> Create a local profile for each person — entries, goals and budgets stay separate.</span></div>' +
          '<div class="welcome-point">' + ic('download') +
            '<span><b>Moving devices?</b> Export a JSON backup and import it on the other browser.</span></div>' +
        '</div>' +
        '<form data-form="welcome" novalidate>' +
          '<label class="field welcome-name" data-field="name">' +
            '<span>What should we call you? <small>optional</small></span>' +
            '<input name="name" maxlength="28" autocomplete="off" placeholder="e.g. Kabir">' +
          '</label>' +
          '<div class="welcome-actions">' +
            '<button type="submit" class="btn primary block">Start tracking</button>' +
            '<button type="button" class="btn ghost block" data-action="use-sample">' + ic('sparkles') + 'Explore with sample data</button>' +
          '</div>' +
        '</form>' +
        '<button type="button" class="welcome-alt" data-action="close-modal">I\'ll look around first</button>' +
        '<p class="modal-note" style="margin-top:8px">Sample data is fictional. Remove it any time in Achievements → Your data.</p>' +
      '</div>',
      { size: 'sm' }
    );
  };

  App.startFreshFromWelcome = function (form) {
    const raw = form && form.elements.name ? form.elements.name.value : '';
    const name = String(raw || '').trim().slice(0, 28) || 'My money';
    const wasTheme = App.state.theme;
    const next = MW.emptyState();
    next.profiles[0].name = name;
    next.profiles[0].emoji = '😊';
    next.theme = wasTheme;

    App.state = next;
    App.save();
    App.syncBadgesSilently();
    App.closeModal();
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.syncFilterUI();
    App.renderAll();
    App.navigate('overview');
    App.toast('Welcome, ' + name + '. Add your first entry to begin.', 'success');
  };

  App.useSampleWelcome = function () {
    const wasTheme = App.state.theme;
    const next = MW.emptyState();
    const sample = MW.sampleProfile();
    next.profiles = [sample];
    next.active = sample.id;
    next.theme = wasTheme;

    App.state = next;
    App.save();
    App.syncBadgesSilently();
    App.closeModal();
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.syncFilterUI();
    App.renderAll();
    App.navigate('overview');
    App.toast('Sample profile ready. Explore freely — it is all fictional.', 'success');
  };

  /* ---------------------------------------------------------
     Profile manager
     --------------------------------------------------------- */
  App.openProfilesModal = function () {
    App.newProfileEmoji = '😊';
    const list = App.state.profiles.map(function (p) {
      const t = MW.totals(p.entries);
      const isActive = p.id === App.state.active;
      return (
        '<div class="profile-item' + (isActive ? ' active' : '') + '">' +
          '<span class="avatar">' + esc(p.emoji || '😊') + '</span>' +
          '<button type="button" class="profile-item-main" data-action="switch-profile" data-id="' + p.id + '"' +
            (isActive ? ' aria-current="true"' : '') + '>' +
            '<strong>' + esc(p.name) + (isActive ? ' · active' : '') + '</strong>' +
            '<small>' + p.entries.length + ' entr' + (p.entries.length === 1 ? 'y' : 'ies') + ' · ' + money(t.balance) + ' balance</small>' +
          '</button>' +
          '<div class="profile-item-actions">' +
            '<button type="button" class="mini-btn" data-action="rename-profile" data-id="' + p.id + '" aria-label="Rename profile">' + ic('edit') + '</button>' +
            '<button type="button" class="mini-btn del" data-action="delete-profile" data-id="' + p.id + '" aria-label="Delete profile">' + ic('trash') + '</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    const emojiButtons = AVATARS.map(function (e) {
      return '<button type="button" class="' + (e === App.newProfileEmoji ? 'active' : '') + '"' +
        ' data-action="pick-emoji" data-emoji="' + e + '" aria-label="Choose avatar ' + e + '">' + e + '</button>';
    }).join('');

    App.openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">Local profiles</p><h2 id="modal-title">Who is saving?</h2></div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +
      '<p class="modal-note" style="margin-bottom:12px">No sign-in. Each profile keeps its own entries, goal and budget right here in this browser. Anyone using this device can switch between them.</p>' +
      '<div class="profile-list">' + list + '</div>' +
      '<form class="new-profile" data-form="profile" novalidate>' +
        '<div class="emoji-picker">' + emojiButtons + '</div>' +
        '<div class="new-profile-row">' +
          '<input name="name" maxlength="28" autocomplete="off" placeholder="New profile name" aria-label="New profile name">' +
          '<button type="submit" class="btn primary sm">' + ic('plus') + 'Add</button>' +
        '</div>' +
      '</form>' +
      '<p class="modal-note" style="margin-top:10px">Up to 8 profiles per browser. Need to move one to another device? Use <b>Backup (JSON)</b> in Achievements.</p>',
      { size: 'md' }
    );
  };

  App.pickEmoji = function (el) {
    const emoji = el.getAttribute('data-emoji') || '😊';
    App.newProfileEmoji = emoji;
    App.$$('.emoji-picker button').forEach(function (btn) {
      btn.classList.toggle('active', btn === el);
    });
  };

  App.submitNewProfile = function (form) {
    const name = String(form.elements.name.value || '').trim().slice(0, 28);
    if (!name) {
      App.toast('Give the new profile a name first.', 'error');
      form.elements.name.focus();
      return;
    }
    if (App.state.profiles.length >= 8) {
      App.toast('This browser supports up to 8 local profiles.', 'error');
      return;
    }
    const p = MW.newProfile(name, App.newProfileEmoji);
    App.state.profiles.push(p);
    App.state.active = p.id;
    App.newProfileEmoji = '😊';
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.save();
    App.syncBadgesSilently();
    App.closeModal();
    App.syncFilterUI();
    App.renderAll();
    App.navigate('overview');
    App.toast('Profile "' + name + '" added. Fresh start.', 'success');
  };

  App.switchProfile = function (id) {
    const p = App.state.profiles.find(function (x) { return x.id === id; });
    if (!p || p.id === App.state.active) {
      App.closeModal();
      return;
    }
    App.state.active = p.id;
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.save();
    App.closeModal();
    App.syncFilterUI();
    App.renderAll();
    App.toast('Switched to ' + p.name, 'info');
  };

  App.openRenameProfile = function (id) {
    const p = App.state.profiles.find(function (x) { return x.id === id; });
    if (!p) return;
    App.renameProfileId = id;
    App.openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">Local profile</p><h2 id="modal-title">Rename profile</h2></div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +
      '<form data-form="rename" novalidate>' +
        '<label class="field" data-field="name">' +
          '<span>Profile name</span>' +
          '<input name="name" maxlength="28" autocomplete="off" value="' + esc(p.name) + '">' +
          '<em class="hint" data-error="name"></em>' +
        '</label>' +
        '<div class="modal-actions">' +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn primary">Save name</button>' +
        '</div>' +
      '</form>',
      { size: 'sm' }
    );
  };

  App.submitRename = function (form) {
    const p = App.state.profiles.find(function (x) { return x.id === App.renameProfileId; });
    const name = String(form.elements.name.value || '').trim().slice(0, 28);
    if (!name) {
      const err = form.querySelector('[data-error="name"]');
      if (err) err.textContent = 'A profile needs a name.';
      form.elements.name.focus();
      return;
    }
    if (!p) {
      App.closeModal();
      return;
    }
    p.name = name;
    App.renameProfileId = null;
    App.save();
    App.closeModal();
    App.renderAll();
    App.toast('Profile renamed', 'success');
  };

  App.deleteProfile = function (id) {
    if (App.state.profiles.length <= 1) {
      App.toast('Keep at least one profile — this one holds your current data.', 'error');
      return;
    }
    const p = App.state.profiles.find(function (x) { return x.id === id; });
    if (!p) return;
    App.openConfirm({
      title: 'Delete this profile?',
      text: 'Its entries, goal and budget will be removed from this browser permanently. Other profiles are not affected.',
      preview: '<span>' + esc(p.emoji || '😊') + ' ' + esc(p.name) + '</span><strong>' + p.entries.length + ' entries</strong>',
      confirmLabel: 'Delete profile',
      onConfirm: function () {
        App.state.profiles = App.state.profiles.filter(function (x) { return x.id !== id; });
        if (App.state.active === id) App.state.active = App.state.profiles[0].id;
        App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
        App.save();
        App.closeModal();
        App.syncFilterUI();
        App.renderAll();
        App.navigate('overview');
        App.toast('Profile deleted', 'success');
      }
    });
  };

  /* ---------------------------------------------------------
     Sample profile (from Achievements → data tools)
     --------------------------------------------------------- */
  App.loadSample = function () {
    if (App.state.profiles.length >= 8) {
      App.toast('This browser supports up to 8 profiles. Remove one first.', 'error');
      return;
    }
    const sample = MW.sampleProfile();
    sample.name = 'Kabir (sample)';
    App.state.profiles.push(sample);
    App.state.active = sample.id;
    App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
    App.save();
    App.syncBadgesSilently();
    App.syncFilterUI();
    App.renderAll();
    App.navigate('overview');
    App.toast('Sample profile added. All numbers are fictional.', 'success');
  };

  /* ---------------------------------------------------------
     Export / import / reset
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     Settings
     --------------------------------------------------------- */
  function backupStatus() {
    const entries = App.state.profiles.reduce(function (sum, p) { return sum + p.entries.length; }, 0);
    const profiles = App.state.profiles.length;
    const stamp = App.state.lastBackupAt;
    const meta = profiles + ' profile' + (profiles === 1 ? '' : 's') + ' · ' + entries + ' entr' + (entries === 1 ? 'y' : 'ies') + ' in this browser';

    if (!entries) {
      return { tone: 'neutral', label: 'Nothing to back up yet', when: 'Add your first entry to get started.', meta: meta, entries: entries };
    }
    if (!stamp) {
      return { tone: 'warn', label: 'No backup yet', when: 'You have never downloaded a copy of this data.', meta: meta, entries: entries };
    }
    const days = Math.max(0, Math.floor((Date.now() - stamp) / 86400000));
    const when = 'Last backup ' + new Date(stamp).toLocaleString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    return {
      tone: days > 7 ? 'warn' : 'good',
      label: days === 0 ? 'Backed up today' : days === 1 ? 'Backed up yesterday' : 'Last backup ' + days + ' days ago',
      when: when,
      meta: meta,
      entries: entries,
      days: days
    };
  }

  App.backupStatus = backupStatus;

  function themeButtons() {
    const dark = App.state.theme === 'dark';
    return (
      '<div class="theme-seg" id="settings-theme" role="group" aria-label="Color theme">' +
        '<button type="button" data-action="set-theme" data-theme="light" class="' + (!dark ? 'active' : '') + '">' + ic('sun') + 'Light</button>' +
        '<button type="button" data-action="set-theme" data-theme="dark" class="' + (dark ? 'active' : '') + '">' + ic('moon') + 'Dark</button>' +
      '</div>'
    );
  }

  App.openSettings = function () {
    const status = backupStatus();
    App.openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">Settings</p><h2 id="modal-title">Your app, your data</h2></div>' +
        '<button type="button" class="modal-close" data-action="close-modal" aria-label="Close">' + ic('x') + '</button>' +
      '</div>' +

      '<section class="settings-block">' +
        '<h3>Appearance</h3>' +
        '<div class="setting-row">' +
          '<div class="setting-copy"><strong>Color theme</strong><small>Light for daytime, dark for late-night budgeting.</small></div>' +
          themeButtons() +
        '</div>' +
      '</section>' +

      (App.ChatCore ? App.ChatCore.settingsHTML() : '') +

      '<section class="settings-block">' +
        '<h3>Backup &amp; restore <span class="backup-state ' + status.tone + '" id="backup-state">' + esc(status.label) + '</span></h3>' +
        '<div class="backup-warning">' +
          '<span class="backup-warning-ico">' + ic('alert') + '</span>' +
          '<div>' +
            '<strong>Before you clear browser data, download a backup file.</strong>' +
            '<p>MoneyWise has no account and no cloud copy. If you clear this browser&rsquo;s site data, uninstall it, or switch devices, every profile, entry, goal and budget is gone permanently. A JSON backup is the only way back.</p>' +
          '</div>' +
        '</div>' +
        '<div class="settings-actions">' +
          '<button class="btn primary sm" data-action="export-json">' + ic('download') + 'Download backup (JSON)</button>' +
          '<button class="btn ghost sm" data-action="import-json">' + ic('upload') + 'Upload backup file</button>' +
          '<button class="btn ghost sm" data-action="export-csv">' + ic('download') + 'Export records (CSV)</button>' +
        '</div>' +
        '<p class="settings-meta"><span id="backup-when">' + esc(status.when) + '</span><br>' + esc(status.meta) + '</p>' +
        '<p class="settings-hint">' + ic('info') + 'Upload replaces the data currently in this browser. Use it to move a backup from another device or restore after clearing.</p>' +
      '</section>' +

      '<section class="settings-block">' +
        '<h3>Profiles</h3>' +
        '<div class="setting-row">' +
          '<div class="setting-copy"><strong>Who is saving?</strong><small>Add, rename or switch local profiles. Each keeps its own money separate.</small></div>' +
          '<button class="btn ghost sm" data-action="profiles">' + ic('user') + 'Manage</button>' +
        '</div>' +
      '</section>' +

      '<section class="settings-block danger-zone">' +
        '<h3>Danger zone</h3>' +
        '<div class="setting-row">' +
          '<div class="setting-copy"><strong>Clear all data</strong><small>Deletes every profile and all records from this browser. Download a backup first.</small></div>' +
          '<button class="btn danger-ghost sm" data-action="reset-data">' + ic('trash') + 'Reset</button>' +
        '</div>' +
      '</section>' +

      '<p class="settings-foot">' + ic('lock') + 'Everything stays on this device. No account, no tracking, no uploads.</p>',
      { size: 'md' }
    );
  };

  App.setTheme = function (theme, el) {
    App.state.theme = theme === 'dark' ? 'dark' : 'light';
    App.applyTheme();
    App.save();
    App.$$('#settings-theme button').forEach(function (btn) {
      btn.classList.toggle('active', btn === el);
    });
  };

  App.exportJSON = function () {
    const payload = {
      app: 'MoneyWise',
      version: 1,
      exportedAt: new Date().toISOString(),
      state: App.state
    };
    App.download(
      'moneywise-backup-' + MW.todayISO() + '.json',
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    App.state.lastBackupAt = Date.now();
    App.save();

    const status = backupStatus();
    const stateEl = App.$('#backup-state');
    if (stateEl) {
      stateEl.textContent = status.label;
      stateEl.className = 'backup-state ' + status.tone;
    }
    const whenEl = App.$('#backup-when');
    if (whenEl) whenEl.textContent = status.when;

    App.renderAll();
    App.toast('Backup downloaded. Keep it somewhere safe — it is your only copy.', 'success');
  };

  function csvCell(value) {
    let text = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(text)) text = "'" + text; // avoid spreadsheet formula injection
    return '"' + text.replace(/"/g, '""') + '"';
  }

  App.exportCSV = function () {
    const p = App.active();
    if (!p.entries.length) {
      App.toast('There are no entries to export yet.', 'error');
      return;
    }
    const rows = [['Date', 'Direction', 'Category', 'Amount (INR)', 'Note']];
    MW.sortedEntries(p.entries).slice().reverse().forEach(function (e) {
      rows.push([
        e.date,
        e.type === 'in' ? 'Money in' : 'Money out',
        MW.catInfo(e.type, e.category).label,
        e.amount.toFixed(2),
        e.note
      ]);
    });
    const csv = '\uFEFF' + rows.map(function (row) {
      return row.map(csvCell).join(',');
    }).join('\r\n');
    App.download('moneywise-records-' + MW.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
    App.toast('CSV exported with ' + p.entries.length + ' entries.', 'success');
  };

  App.importBackup = function () {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.addEventListener('change', function () {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        App.toast('That file is larger than 5 MB — is it a MoneyWise backup?', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        let parsed;
        try {
          parsed = JSON.parse(String(reader.result));
        } catch (err) {
          App.toast('That file is not valid JSON.', 'error');
          return;
        }
        const raw = parsed && parsed.state ? parsed.state : parsed;
        const next = MW.normalizeState(raw);
        if (!next) {
          App.toast('This does not look like a MoneyWise backup file.', 'error');
          return;
        }
        const count = next.profiles.reduce(function (sum, prof) { return sum + prof.entries.length; }, 0);
        App.openConfirm({
          icon: 'upload',
          danger: false,
          title: 'Import this backup?',
          text: 'This replaces every profile and entry currently stored in this browser. Export a backup first if you are unsure.',
          preview: '<span>' + next.profiles.length + ' profile' + (next.profiles.length === 1 ? '' : 's') + '</span>' +
                   '<strong>' + count + ' entr' + (count === 1 ? 'y' : 'ies') + '</strong>',
          confirmLabel: 'Import and replace',
          onConfirm: function () {
            const theme = App.state.theme;
            App.state = next;
            if (!App.state.theme) App.state.theme = theme;
            App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
            App.save();
            App.syncBadgesSilently();
            App.applyTheme();
            App.closeModal();
            App.syncFilterUI();
            App.renderAll();
            App.navigate('overview');
            App.toast('Backup imported successfully.', 'success');
          }
        });
      };
      reader.onerror = function () {
        App.toast('Could not read that file.', 'error');
      };
      reader.readAsText(file);
    });
    input.click();
  };

  App.resetAll = function () {
    const total = App.state.profiles.reduce(function (sum, p) { return sum + p.entries.length; }, 0);
    App.openModal(
      '<div class="confirm-box">' +
        '<div class="confirm-ico">' + ic('alert') + '</div>' +
        '<h2 id="modal-title">Clear all data?</h2>' +
        '<p>Every profile, entry, goal and budget stored in this browser will be deleted. This cannot be undone.</p>' +
        '<div class="confirm-warning">' +
          '<span>' + ic('download') + '</span>' +
          '<div><strong>Download a backup first.</strong> There is no account or cloud copy. A JSON file is the only way to bring this data back.</div>' +
        '</div>' +
        '<div class="confirm-actions reset-actions">' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="button" class="btn primary" data-action="export-json">' + ic('download') + 'Download backup</button>' +
          '<button type="button" class="btn danger" data-action="confirm-reset">' + ic('trash') + 'Delete ' + total + ' entr' + (total === 1 ? 'y' : 'ies') + '</button>' +
        '</div>' +
      '</div>',
      { size: 'sm' }
    );
  };

  App.confirmReset = function () {
    MW.clearStorage();
    window.location.reload();
  };
})();
