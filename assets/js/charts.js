/* =========================================================
   MoneyWise — charts.js
   Small, dependency-free SVG / CSS charts.
   ========================================================= */
(function () {
  'use strict';

  const MW = window.MW;

  /* ---------- Donut: spending by category ---------- */
  function donut(container, data, opts) {
    if (!container) return;
    const o = opts || {};
    const size = o.size || 178;
    const thickness = o.thickness || 19;
    const r = (size - thickness) / 2;
    const cx = size / 2;
    const cy = size / 2;
    const C = 2 * Math.PI * r;
    const total = data.reduce((sum, d) => sum + d.total, 0);
    const centerValue = o.centerValue || MW.money(total);

    if (!data.length) {
      container.innerHTML =
        '<svg class="donut-svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="No spending recorded yet">' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--track)" stroke-width="' + thickness + '"/>' +
          '<text x="' + cx + '" y="' + (cy - 2) + '" text-anchor="middle" class="donut-value" font-size="20">₹0</text>' +
          '<text x="' + cx + '" y="' + (cy + 16) + '" text-anchor="middle" class="donut-caption" font-size="9.5">SPENT</text>' +
        '</svg>';
      return;
    }

    let offset = 0;
    const gap = data.length > 1 ? Math.min(3.2, C * 0.006) : 0;
    const segments = data.map((d) => {
      const len = (d.total / total) * C;
      const visible = Math.max(len - gap, 0.6);
      const seg =
        '<circle class="donut-seg" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none"' +
        ' stroke="' + d.color + '" stroke-width="' + thickness + '"' +
        ' stroke-dasharray="' + visible.toFixed(2) + ' ' + (C - visible).toFixed(2) + '"' +
        ' stroke-dashoffset="' + (-offset).toFixed(2) + '">' +
        '<title>' + d.label + ': ' + MW.money(d.total) + ' (' + Math.round(d.pct) + '%)</title></circle>';
      offset += len;
      return seg;
    }).join('');

    container.innerHTML =
      '<svg class="donut-svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Spending by category, total ' + centerValue + '">' +
        '<g transform="rotate(-90 ' + cx + ' ' + cy + ')">' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--track)" stroke-width="' + thickness + '"/>' +
          segments +
        '</g>' +
        '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" class="donut-value" font-size="19">' + centerValue + '</text>' +
        '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" class="donut-caption" font-size="9.5" letter-spacing="1">SPENT</text>' +
      '</svg>';
  }

  /* ---------- Grouped bars: money in vs out ---------- */
  function bars(container, weeks) {
    if (!container) return;
    if (!weeks.length) {
      container.innerHTML = '';
      return;
    }

    let peak = 0;
    weeks.forEach((w) => { peak = Math.max(peak, w.income, w.expense); });

    if (peak <= 0) {
      container.innerHTML =
        '<div class="empty" style="padding:26px 12px">' +
          '<div class="empty-ico"><svg><use href="#i-trend"/></svg></div>' +
          '<h3>No money movement yet</h3>' +
          '<p>Add an entry and your weekly in vs out chart will start filling up.</p>' +
        '</div>';
      return;
    }

    // A tidy axis maximum (1 / 2 / 5 × 10^n).
    const pow = Math.pow(10, Math.floor(Math.log10(peak)));
    const unit = peak / pow;
    const step = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 3 ? 3 : unit <= 5 ? 5 : 10;
    const axisMax = step * pow;

    const cols = weeks.map((w) => {
      const inH = Math.max(w.income > 0 ? 2 : 0, (w.income / axisMax) * 100);
      const outH = Math.max(w.expense > 0 ? 2 : 0, (w.expense / axisMax) * 100);
      return (
        '<div class="bar-col' + (w.current ? ' current' : '') + '" title="' + w.full + ' — in ' + MW.money(w.income) + ', out ' + MW.money(w.expense) + '">' +
          '<div class="bar-pair">' +
            '<span class="bar in" style="height:' + inH.toFixed(1) + '%"></span>' +
            '<span class="bar out" style="height:' + outH.toFixed(1) + '%"></span>' +
          '</div>' +
          '<span class="bar-label">' + (w.current ? 'This wk' : w.label) + '</span>' +
        '</div>'
      );
    }).join('');

    container.innerHTML =
      '<div class="bars">' +
        '<div class="bars-body">' +
          '<div class="bars-y">' +
            '<span>' + MW.moneyCompact(axisMax) + '</span>' +
            '<span>' + MW.moneyCompact(axisMax / 2) + '</span>' +
            '<span>₹0</span>' +
          '</div>' +
          '<div class="bars-area">' +
            '<div class="bars-grid"><i></i><i></i><i></i></div>' +
            '<div class="bar-cols">' + cols + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ---------- Sparkline: balance trend ---------- */
  function spark(container, points, opts) {
    if (!container) return;
    const o = opts || {};
    const w = 600, h = 68, pad = 8;
    if (!points.length) { container.innerHTML = ''; return; }

    let min = Math.min.apply(null, points.map((p) => p.value));
    let max = Math.max.apply(null, points.map((p) => p.value));
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;

    const coords = points.map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * w;
      const y = pad + (1 - (p.value - min) / span) * (h - pad * 2);
      return [x, y];
    });

    const line = coords.map((c, i) => (i === 0 ? 'M' : 'L') + c[0].toFixed(1) + ' ' + c[1].toFixed(1)).join(' ');
    const area = line + ' L' + w + ' ' + h + ' L0 ' + h + ' Z';
    const gid = 'spark' + Math.random().toString(36).slice(2, 7);

    container.innerHTML =
      '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">' +
        '<defs>' +
          '<linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="' + (o.fill || '#8df5cd') + '" stop-opacity=".34"/>' +
            '<stop offset="100%" stop-color="' + (o.fill || '#8df5cd') + '" stop-opacity="0"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<path d="' + area + '" fill="url(#' + gid + ')"/>' +
        '<path class="spark-line" d="' + line + '" fill="none" stroke="' + (o.stroke || '#9dffdc') + '" stroke-width="2.2"' +
          ' stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
        '<circle cx="' + coords[coords.length - 1][0].toFixed(1) + '" cy="' + coords[coords.length - 1][1].toFixed(1) +
          '" r="3.2" fill="' + (o.stroke || '#9dffdc') + '"/>' +
      '</svg>';
  }

  /* ---------- Gauge: goal progress ---------- */
  function gauge(percent) {
    const pct = MW.clamp(Number(percent) || 0, 0, 100);
    const size = 200, thickness = 15;
    const r = (size - thickness) / 2 - 6;
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const filled = (pct / 100) * C;
    const gid = 'gauge' + Math.random().toString(36).slice(2, 7);
    return (
      '<div class="gauge-wrap">' +
        '<svg class="gauge-svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Goal progress ' + Math.round(pct) + '%">' +
          '<defs>' +
            '<linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0%" stop-color="#0b8f63"/>' +
              '<stop offset="100%" stop-color="#2fd6a1"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<g transform="rotate(-90 ' + cx + ' ' + cy + ')">' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--track)" stroke-width="' + thickness + '" stroke-linecap="round"/>' +
            (pct > 0
              ? '<circle class="gauge-arc" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="url(#' + gid + ')" stroke-width="' + thickness +
                '" stroke-linecap="round" stroke-dasharray="' + filled.toFixed(1) + ' ' + C.toFixed(1) +
                '" style="--arc:' + filled.toFixed(1) + ';--c:' + C.toFixed(1) + '"/>'
              : '') +
          '</g>' +
        '</svg>' +
        '<div class="gauge-center">' +
          '<span class="gauge-pct">' + Math.round(pct) + '%</span>' +
          '<span class="gauge-label">of your goal</span>' +
        '</div>' +
      '</div>'
    );
  }

  /* ---------- Heatmap: last 4 weeks of spending ---------- */
  function heat(entries) {
    const today = MW.todayISO();
    const monday = MW.weekStart(today);
    const start = MW.addDays(monday, -21);
    const sumByDay = {};
    entries.forEach((e) => {
      if (e.type !== 'out') return;
      sumByDay[e.date] = (sumByDay[e.date] || 0) + e.amount;
    });
    let peak = 0;
    for (let i = 0; i < 28; i++) {
      const day = MW.addDays(start, i);
      peak = Math.max(peak, sumByDay[day] || 0);
    }

    const dows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let html = '<div class="heat-grid" role="img" aria-label="Daily spending for the last four weeks">';
    dows.forEach((d) => { html += '<span class="heat-dow">' + d + '</span>'; });
    for (let i = 0; i < 28; i++) {
      const day = MW.addDays(start, i);
      const spent = sumByDay[day] || 0;
      const future = day > today;
      const level = spent === 0 ? 0 : Math.max(1, Math.ceil((spent / peak) * 4));
      const label = MW.fmtDate(day, { weekday: true }) +
        (future ? ' · upcoming' : spent > 0 ? ' · ' + MW.money(spent) + ' spent' : ' · no spending');
      html += '<span class="heat-cell' + (day === today ? ' today' : '') + (future ? ' future' : '') +
        '" data-level="' + (future ? '' : level) + '" title="' + label + '"></span>';
    }
    html += '</div>';
    return html;
  }

  MW.charts = { donut: donut, bars: bars, spark: spark, gauge: gauge, heat: heat };
})();
