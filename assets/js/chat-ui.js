/* =========================================================
   MoneyWise — chat-ui.js
   The AI coach panel: messages, markdown-lite, quick prompts,
   per-profile history, retries and provider status.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;
  const App = window.App;
  const HISTORY_KEY = 'moneywise.chat.v1';
  const SEEN_KEY = 'moneywise.chat.seen.v1';

  const state = {
    open: false,
    sending: false,
    history: [],
    lastFocus: null
  };

  const inflight = Object.create(null);
  const QUICK_PROMPTS = [
    'What bills are due soon?',
    'How much should I save each day?',
    'Where is my money leaking?',
    'Explain the 50/30/20 rule',
    'How does compound interest work?'
  ];

  /* ---------------------------------------------------------
     Storage
     --------------------------------------------------------- */
  function readAll() {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === 'object' ? data : {};
    } catch (err) {
      return {};
    }
  }

  function writeAll(data) {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      return false;
    }
  }

  function profileId() {
    return App.state && App.state.active ? App.state.active : 'default';
  }

  function loadHistory() {
    const all = readAll();
    const list = all[profileId()];
    state.history = Array.isArray(list) ? list.filter(function (m) {
      return m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string';
    }).slice(-40) : [];
  }

  function saveHistory() {
    const all = readAll();
    all[profileId()] = state.history.slice(-40).map(function (m) {
      return {
        id: m.id,
        role: m.role,
        text: String(m.text || '').slice(0, 6000),
        provider: m.provider || '',
        model: m.model || '',
        sources: Array.isArray(m.sources) ? m.sources.slice(0, 4) : [],
        local: !!m.local,
        cached: !!m.cached,
        ts: m.ts || Date.now()
      };
    });
    writeAll(all);
  }

  function markSeen() {
    try { window.localStorage.setItem(SEEN_KEY, '1'); } catch (err) { /* ignore */ }
    const dot = document.getElementById('chat-fab-dot');
    if (dot) dot.hidden = true;
    const top = document.getElementById('chat-top-dot');
    if (top) top.hidden = true;
  }

  /* ---------------------------------------------------------
     Small helpers
     --------------------------------------------------------- */
  function esc(value) {
    return MW.escapeHTML(value);
  }

  function safeUrl(value) {
    try {
      const url = new URL(String(value));
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (err) {
      return '';
    }
  }

  function inline(text) {
    let out = esc(text);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (m, label, url) {
      const safe = safeUrl(url);
      if (!safe) return label;
      return '<a href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
    return out;
  }

  function markdown(text) {
    const lines = String(text || '').replace(/\r\n/g, '\n').trim().split('\n');
    const html = [];
    let list = null;

    function closeList() {
      if (list) {
        html.push('</' + list + '>');
        list = null;
      }
    }

    lines.forEach(function (line) {
      const trimmed = line.trim();
      if (!trimmed) {
        closeList();
        return;
      }
      const bullet = /^[-*•]\s+(.+)$/.exec(trimmed);
      const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
      const heading = /^#{2,4}\s+(.+)$/.exec(trimmed);

      if (heading) {
        closeList();
        html.push('<h4>' + inline(heading[1]) + '</h4>');
      } else if (/^>\s?/.test(trimmed)) {
        closeList();
        html.push('<blockquote>' + inline(trimmed.replace(/^>\s?/, '')) + '</blockquote>');
      } else if (bullet || numbered) {
        const kind = numbered ? 'ol' : 'ul';
        if (list !== kind) {
          closeList();
          html.push('<' + kind + '>');
          list = kind;
        }
        html.push('<li>' + inline((bullet || numbered)[1]) + '</li>');
      } else {
        closeList();
        html.push('<p>' + inline(trimmed) + '</p>');
      }
    });
    closeList();
    return html.join('');
  }

  function timeLabel(ts) {
    try {
      return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    } catch (err) {
      return '';
    }
  }

  function scrollToEnd() {
    const body = document.getElementById('chat-body');
    if (!body) return;
    body.scrollTop = body.scrollHeight;
  }

  function providerLabel(msg) {
    if (!msg || msg.role !== 'assistant') return '';
    const bits = [];
    if (msg.provider) bits.push(msg.provider);
    if (msg.model) bits.push(msg.model);
    if (msg.cached) bits.push('cached');
    if (msg.local) bits.push('on-device');
    return bits.join(' · ');
  }

  /* ---------------------------------------------------------
     Rendering
     --------------------------------------------------------- */
  function messageHTML(msg, isLast) {
    const isUser = msg.role === 'user';
    const meta = providerLabel(msg);
    const sources = !isUser && Array.isArray(msg.sources) && msg.sources.length
      ? '<div class="chat-sources">' + msg.sources.map(function (s) {
          const url = safeUrl(s.uri);
          if (!url) return '';
          return '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' +
            '<svg><use href="#i-link"/></svg>' + esc(s.title || new URL(url).hostname) + '</a>';
        }).join('') + '</div>'
      : '';
    const retry = !isUser && msg.local && isLast
      ? '<button type="button" class="chat-retry" data-chat-retry>Retry AI</button>'
      : '';

    return '<div class="chat-msg ' + (isUser ? 'user' : 'bot') + '" data-msg-id="' + esc(msg.id || '') + '">' +
      (isUser ? '' : '<span class="chat-avatar"><svg><use href="#i-sparkles"/></svg></span>') +
      '<div class="chat-bubble">' +
        '<div class="chat-text">' + markdown(msg.text) + '</div>' +
        sources +
        '<div class="chat-meta">' +
          (meta ? '<span>' + esc(meta) + '</span>' : '') +
          retry +
          '<time>' + esc(timeLabel(msg.ts)) + '</time>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function emptyHTML() {
    return '<div class="chat-empty">' +
      '<span class="chat-empty-badge"><svg><use href="#i-sparkles"/></svg></span>' +
      '<h3>Ask your money coach</h3>' +
      '<p>Uses your real entries and bills to answer questions about saving, markets, money rules and books. Groq answers first; Gemini takes over if Groq is unavailable.</p>' +
      '<div class="chat-quick">' + QUICK_PROMPTS.map(function (q) {
        return '<button type="button" class="chat-chip" data-quick="' + esc(q) + '">' + esc(q) + '</button>';
      }).join('') + '</div>' +
    '</div>';
  }

  function typingHTML() {
    return '<div class="chat-msg bot chat-typing" id="chat-typing">' +
      '<span class="chat-avatar"><svg><use href="#i-sparkles"/></svg></span>' +
      '<div class="chat-bubble"><span class="dot"></span><span class="dot"></span><span class="dot"></span>' +
      '<span class="chat-thinking">Checking your numbers…</span></div></div>';
  }

  function renderBody() {
    const body = document.getElementById('chat-body');
    if (!body) return;
    body.innerHTML = state.history.length
      ? state.history.map(function (m, i) { return messageHTML(m, i === state.history.length - 1); }).join('')
      : emptyHTML();
    if (state.sending) body.insertAdjacentHTML('beforeend', typingHTML());
    scrollToEnd();
  }

  function renderStatus() {
    const el = document.getElementById('chat-status');
    if (!el) return;
    const st = App.ChatCore.configStatus ? App.ChatCore.configStatus() : { tone: 'warn', label: 'Offline coach' };
    el.textContent = st.label;
    el.classList.toggle('offline', st.tone === 'warn');
  }

  function setBusy(busy) {
    state.sending = busy;
    const input = document.getElementById('chat-input');
    const send = document.getElementById('chat-send');
    if (input) input.disabled = busy;
    if (send) {
      send.disabled = busy;
      send.classList.toggle('busy', busy);
    }
  }

  /* ---------------------------------------------------------
     Ask
     --------------------------------------------------------- */
  function pushMessage(msg) {
    state.history.push(msg);
    state.history = state.history.slice(-40);
    saveHistory();
  }

  function failureNotice(err) {
    if (!err) return 'The AI service is unavailable right now.';
    if (err.code === 'not_configured') return 'This server has no AI keys yet. Add GROQ_API_KEY or GEMINI_API_KEY to .env and save the file.';
    if (err.code === 'rate_limited' || err.status === 429) return 'The AI rate limit was hit. Wait a minute, then try again.';
    if (err.kind === 'network') return 'The browser could not reach the AI service. Check the internet connection.';
    if (err.kind === 'auth') return 'The saved API key was rejected. Update it in Settings → AI coach.';
    if (err.kind === 'timeout') return 'The AI service took too long to reply.';
    return String(err.message || 'The AI service is unavailable right now.');
  }

  async function send(text, opts) {
    const o = opts || {};
    const question = String(text || '').trim();
    if (!question || state.sending) return;

    const input = document.getElementById('chat-input');
    if (!o.retry) {
      const userMsg = { id: 'u' + Date.now().toString(36), role: 'user', text: question, ts: Date.now() };
      pushMessage(userMsg);
    } else if (state.history.length && state.history[state.history.length - 1].role === 'assistant') {
      state.history.pop();
    }

    renderBody();
    setBusy(true);
    if (input) {
      input.value = '';
      input.style.height = 'auto';
    }
    scrollToEnd();

    const history = state.history.filter(function (m) { return m.role === 'user' || m.role === 'assistant'; })
      .slice(-8)
      .map(function (m) { return { role: m.role, text: m.text }; });

    const key = question.toLowerCase() + '|' + profileId();

    try {
      let result;
      if (inflight[key]) {
        result = await inflight[key];
      } else {
        inflight[key] = App.ChatCore.ask(question, { history: history.slice(0, -1) });
        try {
          result = await inflight[key];
        } finally {
          delete inflight[key];
        }
      }

      pushMessage({
        id: 'a' + Date.now().toString(36),
        role: 'assistant',
        text: result.text,
        provider: result.provider || 'AI',
        model: result.model || '',
        sources: result.sources || [],
        local: !!result.local,
        cached: !!result.cached,
        ts: Date.now()
      });
      markSeen();
    } catch (err) {
      const offline = App.ChatCore.localAnswer(question, err);
      const note = failureNotice(err);
      const textOut = '> ' + note + '\n\n' + offline.text;
      pushMessage({
        id: 'a' + Date.now().toString(36),
        role: 'assistant',
        text: textOut,
        provider: 'Offline coach',
        local: true,
        ts: Date.now()
      });
    } finally {
      setBusy(false);
      renderBody();
      if (input) input.focus({ preventScroll: true });
    }
  }

  /* ---------------------------------------------------------
     Open / close
     --------------------------------------------------------- */
  function open() {
    const panel = document.getElementById('chat-panel');
    if (!panel) return;
    if (state.open) {
      const input = document.getElementById('chat-input');
      if (input) input.focus({ preventScroll: true });
      return;
    }
    state.lastFocus = document.activeElement;
    state.open = true;
    loadHistory();
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    panel.removeAttribute('inert');
    document.body.classList.add('chat-open');
    const fab = document.getElementById('chat-fab');
    if (fab) {
      fab.setAttribute('aria-expanded', 'true');
      fab.classList.add('active');
    }
    renderStatus();
    renderBody();
    markSeen();
    window.setTimeout(function () {
      const input = document.getElementById('chat-input');
      if (input && window.innerWidth > 720) input.focus({ preventScroll: true });
    }, 260);
  }

  function close() {
    const panel = document.getElementById('chat-panel');
    if (!panel || !state.open) return;
    state.open = false;
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    panel.setAttribute('inert', '');
    document.body.classList.remove('chat-open');
    const fab = document.getElementById('chat-fab');
    if (fab) {
      fab.setAttribute('aria-expanded', 'false');
      fab.classList.remove('active');
    }
    if (state.lastFocus && document.contains(state.lastFocus)) {
      try { state.lastFocus.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  function clear() {
    if (!state.history.length) {
      App.toast('This conversation is already empty.', 'info');
      return;
    }
    App.openConfirm({
      title: 'Clear this conversation?',
      text: 'The chat messages for this profile will be deleted. Your entries, goals and budgets are not affected.',
      confirmLabel: 'Clear chat',
      onConfirm: function () {
        state.history = [];
        saveHistory();
        App.closeModal();
        renderBody();
        App.toast('Conversation cleared.', 'success');
      }
    });
  }

  /* ---------------------------------------------------------
     Wiring
     --------------------------------------------------------- */
  function onInput(e) {
    if (e.target.id !== 'chat-input') return;
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(132, e.target.scrollHeight) + 'px';
  }

  function onKeydown(e) {
    if (e.target.id === 'chat-input') {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send(e.target.value);
      }
      return;
    }
    if (state.open && e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  function onClick(e) {
    const quick = e.target.closest('[data-quick]');
    if (quick) {
      e.preventDefault();
      send(quick.getAttribute('data-quick'));
    }

    const retry = e.target.closest('[data-chat-retry]');
    if (retry) {
      e.preventDefault();
      const lastUser = state.history.slice().reverse().find(function (m) { return m.role === 'user'; });
      if (lastUser) send(lastUser.text, { retry: true });
    }
  }

  function init() {
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('click', onClick);

    // The dot teaches first-time visitors that the coach exists.
    try {
      if (!window.localStorage.getItem(SEEN_KEY)) {
        const dot = document.getElementById('chat-fab-dot');
        if (dot) dot.hidden = false;
        const top = document.getElementById('chat-top-dot');
        if (top) top.hidden = false;
      }
    } catch (err) { /* ignore */ }

    // Keep the panel in sync when the active profile changes.
    const originalRenderAll = App.renderAll;
    if (typeof originalRenderAll === 'function') {
      App.renderAll = function () {
        const result = originalRenderAll.apply(this, arguments);
        if (state.open) {
          loadHistory();
          renderBody();
          renderStatus();
        }
        return result;
      };
    }

    renderStatus();
  }

  App.Chat = {
    open: open,
    close: close,
    toggle: toggle,
    clear: clear,
    send: send,
    refreshStatus: renderStatus,
    isOpen: function () { return state.open; }
  };

  // chat.js loads before chat-ui.js; expose the UI once both exist.
  if (App.ChatCore) App.ChatCore.ui = App.Chat;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
