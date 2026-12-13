/* =========================================================
   MoneyWise — ui.js
   Shared state, theme, routing, toasts, modals, helpers.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;
  const App = window.App = {};
  const PAGES = ['overview', 'transactions', 'bills', 'goal', 'insights', 'achievements'];

  const loaded = MW.load();

  App.$ = function (sel, root) { return (root || document).querySelector(sel); };
  App.$$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };
  App.esc = MW.escapeHTML;
  App.ic = function (name, cls) {
    return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  };

  App.state = loaded.state || MW.emptyState();
  App.loaded = loaded;
  App.page = 'overview';
  App.filters = { q: '', type: 'all', cat: 'all', from: '', to: '', range: 'all' };
  App.entryModal = null;
  App.billEditing = null;
  App.confirmAction = null;
  App.renameProfileId = null;
  App.newProfileEmoji = '😊';
  App.lastDeleted = null;
  App.lastFocused = null;
  App.searchTimer = null;
  App.undoTimer = null;

  App.active = function () {
    return MW.activeProfile(App.state);
  };

  App.save = function () {
    return MW.save(App.state);
  };

  /* ---------------------------------------------------------
     Theme
     --------------------------------------------------------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', App.state.theme === 'dark' ? 'dark' : 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', App.state.theme === 'dark' ? '#080d0b' : '#f4f6f2');
  }

  function toggleTheme() {
    App.state.theme = App.state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    App.save();
  }

  App.applyTheme = applyTheme;
  App.toggleTheme = toggleTheme;

  /* ---------------------------------------------------------
     Routing
     --------------------------------------------------------- */
  function navigate(target, opts) {
    const o = opts || {};
    if (PAGES.indexOf(target) === -1) target = 'overview';
    App.page = target;

    App.$$('.page').forEach(function (section) {
      section.hidden = section.id !== 'page-' + target;
    });
    App.$$('.nav-item, .tab-item').forEach(function (btn) {
      const isActive = btn.getAttribute('data-page') === target;
      btn.classList.toggle('active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (!o.silentHash && location.hash !== '#' + target) {
      try { history.replaceState(null, '', '#' + target); } catch (err) { /* file:// is fine */ }
    }
    window.scrollTo(0, 0);
    if (typeof App.afterNavigate === 'function') App.afterNavigate(target);
  }

  App.navigate = navigate;

  window.addEventListener('hashchange', function () {
    navigate((location.hash || '#overview').slice(1), { silentHash: true });
  });

  /* ---------------------------------------------------------
     Toasts
     --------------------------------------------------------- */
  function toast(message, type, action) {
    const root = App.$('#toast-root');
    if (!root) return;
    const kind = type || 'success';
    const icon = kind === 'error' ? 'alert' : kind === 'info' ? 'info' : 'check';
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML =
      '<span class="toast-ico">' + App.ic(icon) + '</span>' +
      '<span class="toast-msg">' + App.esc(message) + '</span>' +
      (action
        ? '<button class="toast-action" data-action="' + App.esc(action.action) + '"' +
          (action.id ? ' data-id="' + App.esc(action.id) + '"' : '') + '>' + App.esc(action.label) + '</button>'
        : '') +
      '<button class="toast-x" aria-label="Dismiss notification">' + App.ic('x') + '</button>';

    root.appendChild(el);

    let removed = false;
    function remove() {
      if (removed) return;
      removed = true;
      el.classList.add('leaving');
      window.setTimeout(function () { el.remove(); }, 230);
    }
    el.querySelector('.toast-x').addEventListener('click', remove);
    window.setTimeout(remove, action ? 8000 : 4200);
    return el;
  }

  App.toast = toast;

  /* ---------------------------------------------------------
     Modal shell
     --------------------------------------------------------- */
  function openModal(html, opts) {
    const o = opts || {};
    App.lastFocused = document.activeElement;
    const root = App.$('#modal-root');
    root.innerHTML =
      '<div class="modal-root">' +
        '<div class="modal-overlay" data-action="close-modal" aria-hidden="true"></div>' +
        '<div class="modal ' + (o.size || '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">' +
          html +
        '</div>' +
      '</div>';
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(function () {
      const modal = App.$('#modal-root .modal');
      if (!modal) return;
      const first = modal.querySelector('input:not([type="hidden"]), select, textarea');
      if (first) first.focus({ preventScroll: true });
      else {
        const primary = modal.querySelector('.btn.primary, .btn.danger');
        if (primary) primary.focus({ preventScroll: true });
        else modal.focus({ preventScroll: true });
      }
    });
  }

  function closeModal(restoreFocus) {
    const root = App.$('#modal-root');
    if (!root || !root.firstElementChild) return;
    root.innerHTML = '';
    document.body.style.overflow = '';
    App.confirmAction = null;
    App.entryModal = null;
    App.billEditing = null;
    if (restoreFocus !== false && App.lastFocused && document.contains(App.lastFocused)) {
      try { App.lastFocused.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  App.openModal = openModal;
  App.closeModal = closeModal;

  function openConfirm(opts) {
    const o = opts || {};
    App.confirmAction = o.onConfirm || null;
    openModal(
      '<div class="confirm-box">' +
        '<div class="confirm-ico">' + App.ic(o.icon || 'alert') + '</div>' +
        '<h2 id="modal-title">' + App.esc(o.title || 'Are you sure?') + '</h2>' +
        '<p>' + App.esc(o.text || '') + '</p>' +
        (o.preview ? '<div class="confirm-preview">' + o.preview + '</div>' : '') +
        '<div class="confirm-actions">' +
          '<button type="button" class="btn ghost" data-action="close-modal">Cancel</button>' +
          '<button type="button" class="btn ' + (o.danger === false ? 'primary' : 'danger') + '" data-action="confirm-yes">' +
            App.esc(o.confirmLabel || 'Delete') +
          '</button>' +
        '</div>' +
      '</div>',
      { size: 'sm' }
    );
  }

  App.openConfirm = openConfirm;

  /* ---------------------------------------------------------
     Commit: save + re-render + badge notifications
     --------------------------------------------------------- */
  function commit(message, opts) {
    const o = opts || {};
    const p = App.active();
    const badgeRes = MW.syncBadges(p);
    const saved = App.save();
    App.renderAll();

    if (message) toast(message, o.type || 'success');
    if (!saved) {
      toast('This browser blocked local storage. Your change is here for now, but export a backup.', 'error');
    }
    if (badgeRes.newly.length) {
      badgeRes.newly.slice(0, 2).forEach(function (badge, i) {
        window.setTimeout(function () {
          toast('Badge unlocked · ' + badge.emoji + ' ' + badge.name, 'success');
        }, 700 + i * 350);
      });
    }
    if (o.celebrate) celebrate();
  }

  App.commit = commit;

  App.syncBadgesSilently = function () {
    const res = MW.syncBadges(App.active());
    if (res.newly.length) App.save();
    return res;
  };

  /* ---------------------------------------------------------
     Confetti (goal completion)
     --------------------------------------------------------- */
  function celebrate() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = App.$('#confetti');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const colors = ['#0a9d6c', '#35d69f', '#6d5cf6', '#f0a428', '#ff7a73', '#0ea5e9'];
    const parts = [];
    for (let i = 0; i < 90; i++) {
      parts.push({
        x: W * (0.25 + Math.random() * 0.5),
        y: H * 0.32 + Math.random() * 60,
        vx: (Math.random() - 0.5) * 11,
        vy: -Math.random() * 10 - 3,
        g: 0.3 + Math.random() * 0.16,
        size: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.32,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }

    const start = performance.now();
    function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      parts.forEach(function (p) {
        p.vy += p.g;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.995;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, 1 - t / 2500);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.62);
        ctx.restore();
      });
      if (t < 2500) window.requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    }
    window.requestAnimationFrame(frame);
  }

  App.celebrate = celebrate;

  /* ---------------------------------------------------------
     Downloads
     --------------------------------------------------------- */
  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 400);
  }

  App.download = download;
})();
