(function (global) {
  'use strict';
  const ns = global.Mortgage360 = global.Mortgage360 || {};
  const chartState = new WeakMap();

  function colors() {
    const s = getComputedStyle(document.documentElement);
    return { primary: s.getPropertyValue('--primary').trim(), accent: s.getPropertyValue('--accent').trim(), safe: s.getPropertyValue('--safe').trim(), warning: s.getPropertyValue('--warning').trim(), danger: s.getPropertyValue('--danger').trim(), text: s.getPropertyValue('--text').trim(), muted: s.getPropertyValue('--muted').trim(), border: s.getPropertyValue('--border').trim(), surface: s.getPropertyValue('--surface').trim() };
  }
  function setup(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(global.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr)); canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx, width: rect.width, height: rect.height };
  }
  function compact(v) { return new Intl.NumberFormat('sk-SK', { notation: 'compact', maximumFractionDigits: 1 }).format(v); }
  function eur(v) { return new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v); }
  function attachTooltip(canvas) {
    if (canvas.dataset.tooltipReady) return;
    canvas.dataset.tooltipReady = 'true';
    const tip = canvas.parentElement.querySelector('.chart-tooltip');
    canvas.addEventListener('mousemove', (event) => {
      const state = chartState.get(canvas); if (!state || !state.points.length) return;
      const rect = canvas.getBoundingClientRect(); const x = event.clientX - rect.left; const y = event.clientY - rect.top;
      let nearest = null; let distance = Infinity;
      state.points.forEach((point) => { const d = Math.hypot(point.x - x, point.y - y); if (d < distance) { nearest = point; distance = d; } });
      if (nearest && distance < 32) { tip.textContent = nearest.label; tip.style.display = 'block'; tip.style.left = `${Math.min(rect.width - 130, Math.max(4, nearest.x + 10))}px`; tip.style.top = `${Math.max(4, nearest.y - 32)}px`; } else tip.style.display = 'none';
    });
    canvas.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  }
  function axes(ctx, w, h, max, palette) {
    const pad = { l: 48, r: 14, t: 14, b: 30 }; ctx.strokeStyle = palette.border; ctx.fillStyle = palette.muted; ctx.lineWidth = 1; ctx.font = '11px sans-serif';
    for (let i = 0; i <= 4; i += 1) { const y = pad.t + (h - pad.t - pad.b) * i / 4; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.fillText(compact(max * (1 - i / 4)), 3, y + 4); }
    return pad;
  }
  function line(canvas, labels, series) {
    const { ctx, width: w, height: h } = setup(canvas); const p = colors(); const all = series.flatMap(s => s.data).filter(Number.isFinite); const max = Math.max(...all, 1); const pad = axes(ctx, w, h, max, p); const points = [];
    series.forEach((s, si) => { ctx.strokeStyle = s.color || [p.primary, p.accent, p.safe][si % 3]; ctx.lineWidth = 2.5; ctx.beginPath(); s.data.forEach((v, i) => { const x = pad.l + (w - pad.l - pad.r) * (s.data.length <= 1 ? 0 : i / (s.data.length - 1)); const y = pad.t + (h - pad.t - pad.b) * (1 - v / max); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); points.push({ x, y, label: `${s.name}: ${eur(v)} · ${labels[i] || ''}` }); }); ctx.stroke(); });
    ctx.fillStyle = p.muted; const ticks = Math.min(5, labels.length); for (let i = 0; i < ticks; i += 1) { const idx = Math.round(i * (labels.length - 1) / Math.max(1, ticks - 1)); const x = pad.l + (w - pad.l - pad.r) * idx / Math.max(1, labels.length - 1); ctx.fillText(labels[idx] || '', x - 8, h - 9); }
    chartState.set(canvas, { points }); attachTooltip(canvas);
  }
  function bars(canvas, labels, values, customColors) {
    const { ctx, width: w, height: h } = setup(canvas); const p = colors(); const max = Math.max(...values, 1); const pad = axes(ctx, w, h, max, p); const slot = (w - pad.l - pad.r) / Math.max(1, values.length); const barW = Math.min(52, slot * .58); const points = [];
    values.forEach((v, i) => { const barH = (h - pad.t - pad.b) * v / max; const x = pad.l + slot * i + (slot - barW) / 2; const y = h - pad.b - barH; ctx.fillStyle = customColors && customColors[i] ? customColors[i] : [p.primary, p.accent, p.safe, p.warning][i % 4]; ctx.beginPath(); ctx.roundRect(x, y, barW, barH, 6); ctx.fill(); ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.fillText(labels[i], x + barW / 2, h - 9); points.push({ x: x + barW / 2, y, label: `${labels[i]}: ${eur(v)}` }); }); ctx.textAlign = 'left'; chartState.set(canvas, { points }); attachTooltip(canvas);
  }
  function donut(canvas, labels, values) {
    const { ctx, width: w, height: h } = setup(canvas); const p = colors(); const palette = [p.primary, p.accent, p.safe, p.warning, p.danger]; const total = values.reduce((a,b) => a+b,0) || 1; const cx = w * .37, cy = h / 2, radius = Math.min(w, h) * .3; let start = -Math.PI / 2; const points = [];
    values.forEach((v, i) => { const arc = v / total * Math.PI * 2; ctx.beginPath(); ctx.strokeStyle = palette[i % palette.length]; ctx.lineWidth = Math.max(18, radius * .35); ctx.arc(cx, cy, radius * .72, start, start + arc); ctx.stroke(); const mid = start + arc / 2; points.push({ x: cx + Math.cos(mid) * radius * .72, y: cy + Math.sin(mid) * radius * .72, label: `${labels[i]}: ${eur(v)}` }); start += arc; });
    ctx.fillStyle = p.text; ctx.textAlign = 'center'; ctx.font = '700 15px sans-serif'; ctx.fillText(eur(total), cx, cy + 5); ctx.textAlign = 'left'; ctx.font = '11px sans-serif'; labels.forEach((label, i) => { const y = 38 + i * 26; ctx.fillStyle = palette[i % palette.length]; ctx.fillRect(w * .7, y - 8, 9, 9); ctx.fillStyle = p.muted; ctx.fillText(label, w * .7 + 15, y); }); chartState.set(canvas, { points }); attachTooltip(canvas);
  }
  function render(id, type, data) { const canvas = document.getElementById(id); if (!canvas || canvas.clientWidth === 0) return; if (type === 'line') line(canvas, data.labels, data.series); else if (type === 'donut') donut(canvas, data.labels, data.values); else bars(canvas, data.labels, data.values, data.colors); }
  ns.Charts = { render };
})(window);
