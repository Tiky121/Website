/* simontibensky.com/gaussian
   Every [data-g] block is rasterised offscreen, a Sobel-weighted set of anisotropic 2D Gaussians is sampled from that raster,
   and a WebGL2 layer replays their fit while the block scrolls into view. Diagrams and the playground are drawn on canvas. */
(() => {
  'use strict';
  const root = document.documentElement;
  const darkMq = matchMedia('(prefers-color-scheme: dark)');
  const reduceMq = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const rng = (seed) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2831853 * r());

  /* ---------- Colours ---------- */
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.canvas.width = probe.canvas.height = 1;
  const colorCache = new Map();
  function rgba(str) {
    let c = colorCache.get(str);
    if (c) return c;
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = '#000';
    probe.fillStyle = str;
    probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    c = d[3] ? [d[0] / d[3], d[1] / d[3], d[2] / d[3], d[3] / 255] : [0, 0, 0, 0];
    colorCache.set(str, c);
    return c;
  }
  const tok = (name) => getComputedStyle(root).getPropertyValue(name).trim();
  let P = {};
  function readPalette() {
    colorCache.clear();
    P = { bg: tok('--bg'), surface: tok('--surface'), ink: tok('--ink'), ink2: tok('--ink-2'), muted: tok('--muted'), line: tok('--line'), lineStrong: tok('--line-strong'), accent: tok('--accent'), pink: tok('--pink'), green: tok('--green') };
  }
  const isDark = () => { const t = root.getAttribute('data-theme'); return t ? t === 'dark' : darkMq.matches; };
  const alpha = (hex, a) => { const c = rgba(hex); return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`; };

  /* ---------- Canvas helpers ---------- */
  function prep(canvas, W, H) {
    const k = 2;
    if (canvas.width !== W * k) { canvas.width = W * k; canvas.height = H * k; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, H);
    return ctx;
  }
  // A Gaussian blob: radial gradient in the Gaussian's own frame, stops at exp(-r^2/2).
  function blob(ctx, x, y, sx, sy, th, col, a) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(th); ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 3);
    g.addColorStop(0, alpha(col, a)); g.addColorStop(1 / 3, alpha(col, a * .61)); g.addColorStop(2 / 3, alpha(col, a * .135)); g.addColorStop(1, alpha(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, 6.2832); ctx.fill();
    ctx.restore();
  }
  function ellipse(ctx, x, y, sx, sy, th, k) {
    ctx.beginPath(); ctx.ellipse(x, y, sx * k, sy * k, th, 0, 6.2832);
  }
  // Sum of Gaussians rendered into a pixel field, composited over the surface colour.
  function sumField(ctx, gs, X, Y, W, H, step) {
    const w = Math.ceil(W / step), h = Math.ceil(H / step);
    const img = ctx.createImageData(w, h), d = img.data, bg = rgba(P.surface);
    const pre = gs.map((g) => { const c = Math.cos(g.th), s = Math.sin(g.th); return { g, c, s, col: rgba(g.col) }; });
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = (i + .5) * step, py = (j + .5) * step;
      let r = 0, gg = 0, b = 0, ws = 0;
      for (const q of pre) {
        const dx = px - q.g.x, dy = py - q.g.y;
        const u = (q.c * dx + q.s * dy) / q.g.sx, v = (-q.s * dx + q.c * dy) / q.g.sy;
        const e = u * u + v * v;
        if (e > 12) continue;
        const wt = Math.exp(-.5 * e) * (q.g.w || 1);
        r += wt * q.col[0]; gg += wt * q.col[1]; b += wt * q.col[2]; ws += wt;
      }
      const a = Math.min(1, ws * .9), k = ws > 1e-5 ? 1 / ws : 0, o = (j * w + i) * 4;
      d[o] = 255 * (bg[0] + (r * k - bg[0]) * a); d[o + 1] = 255 * (bg[1] + (gg * k - bg[1]) * a); d[o + 2] = 255 * (bg[2] + (b * k - bg[2]) * a); d[o + 3] = 255;
    }
    const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tmp, X, Y, W, H);
  }
  const label = (ctx, txt, x, y, col, font) => { ctx.font = font || '500 15px "JetBrains Mono", monospace'; ctx.fillStyle = col || P.muted; ctx.fillText(txt, x, y); };

  /* ---------- Fig. 2: tiled rendering ---------- */
  function drawTiles() {
    const cv = document.getElementById('fig-tiles');
    if (!cv) return;
    const W = 960, H = 460, ctx = prep(cv, W, H);
    const X = 32, Y = 38, T = 48, C = 12, R = 8, PW = C * T, PH = R * T;
    const col = [P.accent, P.pink, P.green];
    const raw = [[120, 120, 58, 24, 20, 0], [236, 250, 38, 38, 0, 1], [334, 150, 66, 20, -35, 0], [430, 300, 30, 16, 60, 2], [500, 108, 24, 50, 15, 1], [160, 300, 62, 26, -10, 2], [384, 222, 16, 13, 0, 0], [262, 82, 22, 11, 80, 2], [470, 214, 42, 18, 40, 0], [70, 250, 18, 34, 0, 1], [540, 330, 32, 22, -50, 0], [300, 338, 24, 13, 10, 1]];
    const gs = raw.map(([x, y, sx, sy, th, c], i) => ({ i: i + 1, x, y, sx, sy, th: th * Math.PI / 180, col: col[c] }));
    for (const g of gs) {
      const c = Math.cos(g.th), s = Math.sin(g.th);
      g.ex = 3 * Math.hypot(g.sx * c, g.sy * s); g.ey = 3 * Math.hypot(g.sx * s, g.sy * c);
    }
    ctx.save(); ctx.beginPath(); ctx.rect(X, Y, PW, PH); ctx.clip();
    sumField(ctx, gs.map((g) => ({ ...g, x: g.x, y: g.y })), X, Y, PW, PH, 2);
    ctx.restore();
    // Pick the tile whose list is closest to four Gaussians, near the middle.
    let best = null;
    for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) {
      const x0 = c * T, y0 = r * T;
      const hit = gs.filter((g) => g.x + g.ex > x0 && g.x - g.ex < x0 + T && g.y + g.ey > y0 && g.y - g.ey < y0 + T);
      const score = Math.abs(hit.length - 4) * 10 + Math.hypot(c - 6.5, r - 3.5);
      if (!best || score < best.score) best = { c, r, hit, score };
    }
    // Grid.
    ctx.strokeStyle = alpha(P.ink, isDark() ? .16 : .12); ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= C; c++) { ctx.moveTo(X + c * T + .5, Y); ctx.lineTo(X + c * T + .5, Y + PH); }
    for (let r = 0; r <= R; r++) { ctx.moveTo(X, Y + r * T + .5); ctx.lineTo(X + PW, Y + r * T + .5); }
    ctx.stroke();
    // Contours and centres.
    for (const g of gs) {
      const on = best.hit.includes(g);
      ctx.strokeStyle = alpha(P.ink, on ? .75 : .28); ctx.lineWidth = on ? 1.3 : 1;
      ellipse(ctx, X + g.x, Y + g.y, g.sx, g.sy, g.th, 1); ctx.stroke();
      ctx.fillStyle = alpha(P.ink, on ? .9 : .45);
      ctx.beginPath(); ctx.arc(X + g.x, Y + g.y, on ? 2.4 : 1.8, 0, 6.2832); ctx.fill();
    }
    ctx.save(); ctx.beginPath(); ctx.rect(X, Y, PW, PH); ctx.clip();
    ctx.setLineDash([4, 4]); ctx.strokeStyle = P.accent; ctx.lineWidth = 1.2;
    for (const g of best.hit) ctx.strokeRect(X + g.x - g.ex, Y + g.y - g.ey, 2 * g.ex, 2 * g.ey);
    ctx.restore();
    ctx.setLineDash([]);
    ctx.strokeStyle = P.accent; ctx.lineWidth = 2.5;
    ctx.strokeRect(X + best.c * T, Y + best.r * T, T, T);
    ctx.fillStyle = alpha(P.accent, .14); ctx.fillRect(X + best.c * T, Y + best.r * T, T, T);
    label(ctx, 'image plane · 16 × 16 px tiles', X, Y - 14);
    // Tile list.
    const LX = X + PW + 40;
    label(ctx, `tile (${best.c}, ${best.r})`, LX, Y + 8, P.ink, '600 20px "Inter Tight", sans-serif');
    label(ctx, 'reads only these', LX, Y + 34);
    best.hit.forEach((g, k) => {
      const y = Y + 80 + k * 50;
      ctx.fillStyle = P.bg; ctx.strokeStyle = P.line;
      ctx.beginPath(); ctx.roundRect(LX, y - 21, 250, 42, 8); ctx.fill(); ctx.stroke();
      blob(ctx, LX + 22, y - 1, 6, 4, g.th, g.col, .95);
      label(ctx, `G${g.i}`, LX + 44, y + 5, P.ink, '500 15px "JetBrains Mono", monospace');
      label(ctx, `μ (${g.x}, ${g.y})`, LX + 96, y + 5);
    });
    label(ctx, `${gs.length - best.hit.length} others skipped`, LX, Y + 80 + best.hit.length * 50 + 6);
    const n = document.getElementById('fig-tiles-n');
    if (n) n.textContent = best.hit.length;
  }

  /* ---------- Fig. 3: Sobel initialisation ---------- */
  function drawInit() {
    const cv = document.getElementById('fig-init');
    if (!cv) return;
    const W = 960, H = 380, ctx = prep(cv, W, H);
    const PW = 280, PH = 300, Y = 50, xs = [32, 340, 648];
    // Target: a small synthetic landscape, drawn at panel size.
    const t = document.createElement('canvas'); t.width = PW; t.height = PH;
    const c = t.getContext('2d', { willReadFrequently: true });
    const sky = c.createLinearGradient(0, 0, 0, PH);
    sky.addColorStop(0, '#CFC8FF'); sky.addColorStop(.62, '#F3EEFF'); sky.addColorStop(.62, '#2F2A6B'); sky.addColorStop(1, '#1D1A47');
    c.fillStyle = sky; c.fillRect(0, 0, PW, PH);
    c.fillStyle = '#E8467C'; c.beginPath(); c.arc(196, 92, 34, 0, 6.2832); c.fill();
    c.fillStyle = '#5B45FF'; c.beginPath(); c.moveTo(-10, 186); c.lineTo(78, 74); c.lineTo(132, 140); c.lineTo(168, 110); c.lineTo(290, 186); c.closePath(); c.fill();
    c.fillStyle = '#14AE5C'; c.beginPath(); c.moveTo(-10, 186); c.lineTo(40, 150); c.lineTo(110, 186); c.closePath(); c.fill();
    c.fillStyle = '#FFFFFF'; c.globalAlpha = .55;
    for (let k = 0; k < 6; k++) c.fillRect(30 + k * 40, 214 + k * 11, 70 - k * 6, 3);
    c.globalAlpha = 1;
    const img = c.getImageData(0, 0, PW, PH).data;
    const gray = new Float32Array(PW * PH);
    for (let k = 0; k < PW * PH; k++) gray[k] = (.299 * img[4 * k] + .587 * img[4 * k + 1] + .114 * img[4 * k + 2]) / 255;
    const { mag, gx, gy } = sobel(gray, PW, PH);
    // Panel frames.
    const names = ['target I', 'Sobel |∇I|', 'init · 900 Gaussians'];
    xs.forEach((x, i) => { label(ctx, names[i], x, Y - 14); });
    const clipPanel = (x) => { ctx.save(); ctx.beginPath(); ctx.roundRect(x, Y, PW, PH, 10); ctx.clip(); };
    clipPanel(xs[0]); ctx.drawImage(t, xs[0], Y); ctx.restore();
    // Sobel panel.
    let mmax = 0; for (let k = 0; k < mag.length; k++) mmax = Math.max(mmax, mag[k]);
    const sob = c.createImageData(PW, PH), sd = sob.data, s0 = rgba(P.surface), s1 = rgba(P.ink);
    for (let k = 0; k < PW * PH; k++) {
      const v = Math.pow(mag[k] / mmax, .55);
      sd[4 * k] = 255 * (s0[0] + (s1[0] - s0[0]) * v); sd[4 * k + 1] = 255 * (s0[1] + (s1[1] - s0[1]) * v); sd[4 * k + 2] = 255 * (s0[2] + (s1[2] - s0[2]) * v); sd[4 * k + 3] = 255;
    }
    const st = document.createElement('canvas'); st.width = PW; st.height = PH; st.getContext('2d').putImageData(sob, 0, 0);
    clipPanel(xs[1]); ctx.drawImage(st, xs[1], Y); ctx.restore();
    // Sampled Gaussians.
    const N = 900, r = rng(11), uni = .3;
    let msum = 0; for (let k = 0; k < mag.length; k++) msum += mag[k];
    const p = new Float32Array(PW * PH);
    for (let k = 0; k < p.length; k++) p[k] = uni / p.length + (1 - uni) * mag[k] / msum;
    const idx = systematic(p, N, r);
    clipPanel(xs[2]);
    ctx.fillStyle = P.surface; ctx.fillRect(xs[2], Y, PW, PH);
    for (const k of idx) {
      const y = (k / PW) | 0, x = k - y * PW;
      const sig = clamp(.6 / Math.sqrt(p[k] * N), .8, 16), e = clamp(mag[k] / mmax * 2, 0, 1);
      const th = Math.atan2(gy[k], gx[k]) + Math.PI / 2;
      const col = `rgb(${img[4 * k]},${img[4 * k + 1]},${img[4 * k + 2]})`;
      blob(ctx, xs[2] + x + r(), Y + y + r(), sig * (1 + .8 * e), sig * (1 - .45 * e), th, col, .8);
    }
    ctx.restore();
    xs.forEach((x) => { ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x + .5, Y + .5, PW - 1, PH - 1, 10); ctx.stroke(); });
    // Arrows between panels.
    ctx.strokeStyle = P.muted; ctx.fillStyle = P.muted; ctx.lineWidth = 1.4;
    [xs[0] + PW, xs[1] + PW].forEach((x) => {
      const y = Y + PH / 2;
      ctx.beginPath(); ctx.moveTo(x + 8, y); ctx.lineTo(x + 50, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 52, y); ctx.lineTo(x + 45, y - 4.5); ctx.lineTo(x + 45, y + 4.5); ctx.closePath(); ctx.fill();
    });
  }
  function sobel(a, W, H) {
    const mag = new Float32Array(W * H), gx = new Float32Array(W * H), gy = new Float32Array(W * H);
    const at = (x, y) => a[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const Y = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const k = y * W + x; gx[k] = X; gy[k] = Y; mag[k] = Math.hypot(X, Y);
    }
    return { mag, gx, gy };
  }
  // Low-variance (systematic) sampling of N indices from weights p.
  function systematic(p, N, r) {
    let total = 0; for (let k = 0; k < p.length; k++) total += p[k];
    const out = new Int32Array(N), step = total / N;
    let u = r() * step, acc = 0, k = 0;
    for (let n = 0; n < N; n++) {
      while (k < p.length - 1 && acc + p[k] < u) { acc += p[k]; k++; }
      out[n] = k; u += step;
    }
    return out;
  }

  /* ---------- Fig. 4: moving the budget ---------- */
  function drawAdc() {
    const cv = document.getElementById('fig-adc');
    if (!cv) return;
    const W = 960, H = 300, ctx = prep(cv, W, H);
    const cols = [32, 344, 656], CW = 272;
    const arrow = (x, y) => {
      ctx.strokeStyle = P.muted; ctx.fillStyle = P.muted; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x + 12, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 15, y); ctx.lineTo(x + 8, y - 4.5); ctx.lineTo(x + 8, y + 4.5); ctx.closePath(); ctx.fill();
    };
    const target = (x, y, w, h) => { ctx.setLineDash([3, 4]); ctx.strokeStyle = alpha(P.ink, .35); ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.stroke(); ctx.setLineDash([]); };
    const cy = 128;
    cols.forEach((x) => { ctx.fillStyle = P.bg; ctx.beginPath(); ctx.roundRect(x, 28, CW, 196, 12); ctx.fill(); ctx.strokeStyle = P.line; ctx.stroke(); });
    // Clone.
    let x = cols[0];
    target(x + 18, cy - 36, 92, 72); blob(ctx, x + 50, cy, 10, 6, .3, P.accent, .95);
    arrow(x + CW / 2, cy);
    target(x + 162, cy - 36, 92, 72); blob(ctx, x + 194, cy - 4, 10, 6, .3, P.accent, .95); blob(ctx, x + 222, cy + 12, 10, 6, .3, P.pink, .95);
    // Split.
    x = cols[1];
    target(x + 18, cy - 44, 100, 88); blob(ctx, x + 68, cy, 30, 20, -.4, P.accent, .8);
    arrow(x + CW / 2, cy);
    target(x + 156, cy - 44, 100, 88); blob(ctx, x + 190, cy + 12, 18, 12, -.4, P.pink, .9); blob(ctx, x + 222, cy - 12, 18, 12, -.4, P.pink, .9);
    // Relocate.
    x = cols[2];
    blob(ctx, x + 36, cy - 44, 14, 9, .2, P.accent, .14); ctx.setLineDash([3, 3]); ctx.strokeStyle = alpha(P.ink, .35); ellipse(ctx, x + 36, cy - 44, 14, 9, .2, 1); ctx.stroke(); ctx.setLineDash([]);
    [[80, 26, 12, 7, .9], [96, 40, 9, 6, -.4], [70, 46, 8, 5, 1.2]].forEach(([dx, dy, a, b, t]) => blob(ctx, x + dx, cy + dy, a, b, t, P.green, .9));
    arrow(x + CW / 2, cy);
    [[80, 26, 12, 7, .9], [96, 40, 9, 6, -.4], [70, 46, 8, 5, 1.2]].forEach(([dx, dy, a, b, t]) => blob(ctx, x + 140 + dx, cy + dy, a, b, t, P.green, .9));
    blob(ctx, x + 140 + 86, cy + 14, 7, 5, .6, P.pink, .95);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = alpha(P.ink, .25); ellipse(ctx, x + 140 + 36, cy - 44, 14, 9, .2, 1); ctx.stroke(); ctx.setLineDash([]);
    const names = [['Clone', 'small Gaussian, high gradient'], ['Split', 'large Gaussian, high gradient'], ['Relocate', 'opacity near zero']];
    cols.forEach((x, i) => {
      label(ctx, names[i][0], x, 256, P.ink, '600 21px "Inter Tight", sans-serif');
      label(ctx, names[i][1], x, 282);
    });
  }

  /* ---------- Playground ---------- */
  const pg = { x: 360, y: 210, sx: 72, sy: 30, th: 28 * Math.PI / 180 };
  const sMin = 6, sMax = 120;
  const toS = (v) => sMin * Math.pow(sMax / sMin, v / 1000);
  const toV = (s) => 1000 * Math.log(s / sMin) / Math.log(sMax / sMin);
  function drawPlayground() {
    const cv = document.querySelector('.pg-canvas');
    if (!cv) return;
    const W = 720, H = 420, ctx = prep(cv, W, H);
    ctx.strokeStyle = alpha(P.ink, isDark() ? .07 : .06); ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x <= W; x += 30) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); }
    for (let y = 0; y <= H; y += 30) { ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); }
    ctx.stroke();
    const { x, y, sx, sy, th } = pg;
    blob(ctx, x, y, sx, sy, th, P.accent, isDark() ? .95 : .85);
    [[3, .35, [5, 5]], [2, .55, [2, 4]], [1, .95, []]].forEach(([k, a, dash]) => {
      ctx.setLineDash(dash); ctx.strokeStyle = alpha(P.ink, a); ctx.lineWidth = 1.2;
      ellipse(ctx, x, y, sx, sy, th, k); ctx.stroke();
      const lx = x + Math.cos(th + .9) * 0 + (sx * k) * Math.cos(th) * .0;
      void lx;
    });
    ctx.setLineDash([]);
    // Contour labels on the minor axis.
    [1, 2, 3].forEach((k) => {
      const px = x + Math.sin(th) * sy * k, py = y - Math.cos(th) * sy * k;
      if (px > 8 && px < W - 30 && py > 12 && py < H - 6) label(ctx, `${k}σ`, px + 6, py + 5, alpha(P.ink, .75));
    });
    // Principal axes.
    const ax = (len, ang, name) => {
      const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
      ctx.strokeStyle = P.ink; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(ex, ey, 3, 0, 6.2832); ctx.fill();
      ctx.font = 'italic 24px "STIX Two Text", serif'; ctx.fillText(name, ex + 12 * Math.cos(ang) - 4, ey + 12 * Math.sin(ang) + 7);
    };
    ax(sx, th, 'sₓ'); ax(sy, th + Math.PI / 2, 'sᵧ');
    ctx.fillStyle = P.surface; ctx.strokeStyle = P.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.2832); ctx.fill(); ctx.stroke();
    label(ctx, `μ = (${Math.round(x)}, ${Math.round(y)})`, 16, H - 16, P.muted);
    // Readouts.
    const c = Math.cos(th), s = Math.sin(th), a = sx * sx * c * c + sy * sy * s * s, d = sx * sx * s * s + sy * sy * c * c, b = (sx * sx - sy * sy) * s * c;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('pg-a', fmt(a)); set('pg-b', fmt(b)); set('pg-b2', fmt(b)); set('pg-c', fmt(d));
    set('pg-sx-v', `${Math.round(sx)} px`); set('pg-sy-v', `${Math.round(sy)} px`); set('pg-th-v', `${Math.round(th * 180 / Math.PI)}°`);
  }
  function bindPlayground() {
    const cv = document.querySelector('.pg-canvas');
    if (!cv) return;
    const sxI = document.getElementById('pg-sx'), syI = document.getElementById('pg-sy'), thI = document.getElementById('pg-th');
    sxI.value = toV(pg.sx); syI.value = toV(pg.sy); thI.value = Math.round(pg.th * 180 / Math.PI);
    const upd = () => { pg.sx = toS(+sxI.value); pg.sy = toS(+syI.value); pg.th = +thI.value * Math.PI / 180; drawPlayground(); engine && engine.dirty(cv.closest('[data-g]')); };
    [sxI, syI, thI].forEach((i) => i.addEventListener('input', upd));
    let drag = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * 720 / r.width, (e.clientY - r.top) * 420 / r.height]; };
    cv.addEventListener('pointerdown', (e) => { const [x, y] = pos(e); drag = [x - pg.x, y - pg.y]; cv.setPointerCapture(e.pointerId); cv.classList.add('is-drag'); });
    cv.addEventListener('pointermove', (e) => { if (!drag) return; const [x, y] = pos(e); pg.x = clamp(x - drag[0], 10, 710); pg.y = clamp(y - drag[1], 10, 410); drawPlayground(); });
    const end = () => { if (drag) { drag = null; cv.classList.remove('is-drag'); engine && engine.dirty(cv.closest('[data-g]')); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  const drawAll = () => { readPalette(); drawTiles(); drawInit(); drawAdc(); drawPlayground(); };

  /* ---------- Engine ---------- */
  function createEngine() {
    const layer = document.querySelector('.gs-layer');
    const gl = layer && layer.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    const VS = `#version 300 es
      layout(location=0) in vec2 aC;
      layout(location=1) in vec4 a0; layout(location=2) in vec4 a1; layout(location=3) in vec4 a2; layout(location=4) in vec4 a3; layout(location=5) in vec4 a4;
      uniform float uP, uFade; uniform vec2 uOrigin, uView;
      out vec2 vQ; out vec4 vCol;
      void main() {
        float d = a3.y;
        float k = clamp((uP - 0.1 - d * 0.5) / 0.5, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - k, 3.0);
        float ap = smoothstep(d * 0.3, d * 0.3 + 0.12, uP);
        float em = 1.0 - (1.0 - e) * (1.0 - e);
        vec2 mu = a0.xy + a2.yz * (1.0 - em);
        vec2 s = exp(mix(vec2(a2.w), a0.zw, pow(e, 1.6)));
        float th = mix(a3.x, a1.x, em);
        vec3 col = mix(a4.rgb, a1.yzw, smoothstep(0.35, 1.0, e));
        float al = a2.x * mix(0.32, 1.0, e) * ap * uFade;
        vec2 q = aC * 3.0;
        float c = cos(th), sn = sin(th);
        vec2 px = uOrigin + mu + vec2(c * q.x * s.x - sn * q.y * s.y, sn * q.x * s.x + c * q.y * s.y);
        gl_Position = al < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
        vQ = q; vCol = vec4(col * al, al);
      }`;
    const FS = `#version 300 es
      precision mediump float;
      in vec2 vQ; in vec4 vCol; out vec4 o;
      void main() { float g = exp(-0.5 * dot(vQ, vQ)); o = vCol * g; }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const U = {}; ['uP', 'uFade', 'uOrigin', 'uView'].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const STRIDE = 20;

    const units = [...document.querySelectorAll('[data-g]')].map((el, i) => {
      const sec = el.closest('section');
      const h = sec && sec.querySelector('h2, h1');
      return { el, i, name: h ? h.textContent.trim() : 'Footer', vao: null, buf: null, n: 0, ready: false, p: 0, ps: 0, base: 1, introAt: -1, fitted: false, ox: 0, oy: 0 };
    });
    const R = document.createElement('canvas');
    const rctx = R.getContext('2d', { willReadFrequently: true });
    const range = document.createRange();
    let total = 0, raf = 0, last = 0, running = false;

    /* Rasterise a block the way the browser laid it out: boxes, borders, canvases, images and every word at its own rect. */
    function rasterize(u) {
      const r = u.el.getBoundingClientRect();
      const W = Math.max(1, Math.ceil(r.width)), H = Math.max(1, Math.ceil(r.height));
      R.width = W; R.height = H;
      rctx.setTransform(1, 0, 0, 1, 0, 0); rctx.clearRect(0, 0, W, H);
      walk(u.el, r.left, r.top);
      return { img: rctx.getImageData(0, 0, W, H), W, H, left: r.left, top: r.top };
    }
    function radii(cs) { return [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v) => parseFloat(v) || 0); }
    function box(el, cs, ox, oy) {
      const r = el.getBoundingClientRect(), x = r.left - ox, y = r.top - oy;
      const bg = rgba(cs.backgroundColor);
      if (bg[3] > 0) { rctx.fillStyle = cs.backgroundColor; rctx.beginPath(); rctx.roundRect(x, y, r.width, r.height, radii(cs)); rctx.fill(); }
      const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({ w: parseFloat(cs[`border${s}Width`]) || 0, c: cs[`border${s}Color`], st: cs[`border${s}Style`] }));
      if (sides.every((s) => s.w === 0 || s.st === 'none')) return;
      const same = sides.every((s) => s.w === sides[0].w && s.c === sides[0].c && s.st === sides[0].st && s.w > 0);
      if (same) { const w = sides[0].w; rctx.strokeStyle = sides[0].c; rctx.lineWidth = w; rctx.beginPath(); rctx.roundRect(x + w / 2, y + w / 2, r.width - w, r.height - w, radii(cs).map((v) => Math.max(0, v - w / 2))); rctx.stroke(); return; }
      const [t, ri, b, l] = sides;
      const f = (s, X, Y, Wd, Ht) => { if (s.w > 0 && s.st !== 'none') { rctx.fillStyle = s.c; rctx.fillRect(X, Y, Wd, Ht); } };
      f(t, x, y, r.width, t.w); f(b, x, y + r.height - b.w, r.width, b.w); f(l, x, y, l.w, r.height); f(ri, x + r.width - ri.w, y, ri.w, r.height);
    }
    function walk(node, ox, oy) {
      if (node.nodeType === 3) { text(node, ox, oy); return; }
      if (node.nodeType !== 1 || node.classList.contains('sr')) return;
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      box(node, cs, ox, oy);
      const tag = node.tagName;
      if (tag === 'CANVAS' || tag === 'IMG') {
        const r = node.getBoundingClientRect();
        try { if (tag === 'CANVAS' || node.complete) rctx.drawImage(node, r.left - ox, r.top - oy, r.width, r.height); } catch (e) { /* not drawable yet */ }
        return;
      }
      if (tag === 'INPUT' || tag === 'svg') return;
      for (const ch of node.childNodes) walk(ch, ox, oy);
    }
    function text(tn, ox, oy) {
      const el = tn.parentElement, cs = getComputedStyle(el);
      if (!/\S/.test(tn.data)) return;
      rctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      rctx.fillStyle = cs.color;
      if ('letterSpacing' in rctx) rctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const up = cs.textTransform === 'uppercase';
      const re = /\S+/g; let m;
      const put = (str, rect) => {
        if (rect.width < .5) return;
        const mt = rctx.measureText(str);
        const asc = mt.fontBoundingBoxAscent || mt.actualBoundingBoxAscent, desc = mt.fontBoundingBoxDescent || mt.actualBoundingBoxDescent;
        const y = rect.top - oy + (rect.height - (asc + desc)) / 2 + asc;
        const k = mt.width > 0 ? clamp(rect.width / mt.width, .85, 1.15) : 1;
        rctx.setTransform(k, 0, 0, 1, rect.left - ox, 0);
        rctx.fillText(str, 0, y);
        rctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      while ((m = re.exec(tn.data))) {
        range.setStart(tn, m.index); range.setEnd(tn, m.index + m[0].length);
        const rects = range.getClientRects();
        if (rects.length === 1) put(up ? m[0].toUpperCase() : m[0], rects[0]);
        else if (rects.length > 1) {
          for (let j = 0; j < m[0].length; j++) {
            range.setStart(tn, m.index + j); range.setEnd(tn, m.index + j + 1);
            const cr = range.getClientRects()[0];
            if (cr) put(up ? m[0][j].toUpperCase() : m[0][j], cr);
          }
        }
      }
    }

    /* Sobel-guided initialisation from the block's own raster, plus the scattered starting state the fit begins from. */
    function build(u) {
      const { img, W, H, left, top } = rasterize(u);
      const d = img.data, n = W * H;
      const a = new Float32Array(n), lum = new Float32Array(n);
      for (let k = 0; k < n; k++) { const al = d[4 * k + 3] / 255; a[k] = al; lum[k] = al * (.299 * d[4 * k] + .587 * d[4 * k + 1] + .114 * d[4 * k + 2]) / 255; }
      const sa = sobel(a, W, H), sl = sobel(lum, W, H);
      const w = new Float32Array(n);
      let sum = 0;
      for (let k = 0; k < n; k++) { const e = clamp((sa.mag[k] + sl.mag[k]) / 4, 0, 1); w[k] = e + .07 * a[k]; sum += w[k]; }
      if (sum < 1) { u.n = 0; u.ready = true; return; }
      const N = clamp(Math.round(sum / 5), 24, 4000);
      const r = rng(1013 + u.i * 7919);
      const idx = systematic(w, N, r);
      const acc = rgba(P.accent);
      const data = new Float32Array(N * STRIDE);
      const span = Math.max(W, H);
      for (let j = 0; j < N; j++) {
        const k = idx[j], y = (k / W) | 0, x = k - y * W;
        const p = w[k] / sum;
        const sig = clamp(.55 / Math.sqrt(p * N), .45, 26);
        const gxk = sa.gx[k] + sl.gx[k], gyk = sa.gy[k] + sl.gy[k];
        const e = clamp(Math.hypot(gxk, gyk) / 2, 0, 1);
        const th = Math.atan2(gyk, gxk) + Math.PI / 2;
        const sx = sig * (1 + .7 * e), sy = Math.max(.5, sig * (1 - .35 * e));
        // Colour and coverage: the most opaque pixel in the 3x3 neighbourhood, so edge samples do not fade.
        let best = k, ba = a[k];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = clamp(x + dx, 0, W - 1), yy = clamp(y + dy, 0, H - 1), kk = yy * W + xx;
          if (a[kk] > ba) { ba = a[kk]; best = kk; }
        }
        const al = d[4 * best + 3] / 255;
        const cr = d[4 * best] / 255, cg = d[4 * best + 1] / 255, cb = d[4 * best + 2] / 255;
        const o = j * STRIDE;
        // a0: target centre and log scales
        data[o] = x + r(); data[o + 1] = y + r(); data[o + 2] = Math.log(sx); data[o + 3] = Math.log(sy);
        // a1: rotation and colour
        data[o + 4] = th; data[o + 5] = cr; data[o + 6] = cg; data[o + 7] = cb;
        // a2: opacity, start offset, log of the start scale
        const reach = Math.min(28 + span * .16, 110);
        data[o + 8] = clamp(al * 1.05, 0, 1);
        data[o + 9] = gauss(r) * reach * .75; data[o + 10] = gauss(r) * reach * .5 + reach * .6;
        data[o + 11] = Math.log(Math.max(sx, sy) * 1.8 + 2 + 5 * r());
        // a3: start rotation, delay (large Gaussians settle first)
        const size = clamp(Math.log(sig / .45) / Math.log(26 / .45), 0, 1);
        data[o + 12] = th + (r() - .5) * 1.2; data[o + 13] = clamp(.55 * (1 - size) * .7 + .3 * r(), 0, .75);
        // a4: start colour, accent tinted
        const t = .08 + .22 * r();
        data[o + 16] = acc[0] + (cr - acc[0]) * t; data[o + 17] = acc[1] + (cg - acc[1]) * t; data[o + 18] = acc[2] + (cb - acc[2]) * t;
        data[o + 19] = 0;
      }
      if (!u.vao) { u.vao = gl.createVertexArray(); u.buf = gl.createBuffer(); }
      gl.bindVertexArray(u.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, u.buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      for (let l = 1; l <= 5; l++) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, STRIDE * 4, (l - 1) * 16); gl.vertexAttribDivisor(l, 1); }
      gl.bindVertexArray(null);
      u.n = N; u.ready = true;
      // Raster origin relative to the element box (they coincide; kept for sub-pixel layouts).
      const rr = u.el.getBoundingClientRect(); u.ox = left - rr.left; u.oy = top - rr.top;
    }

    function scrollP(rect, vh, maxS) {
      const top = rect.top, start = vh * .96, end = vh * .5;
      const topAtMax = top + scrollY - maxS;
      const e = Math.max(end, topAtMax + 2), s = Math.max(start, e + 140);
      return clamp((s - top) / (s - e), 0, 1);
    }

    const hud = document.querySelector('.hud'), hudWhat = hud.querySelector('.hud-what'), hudIt = hud.querySelector('.hud-it'), hudN = hud.querySelector('.hud-n');
    const totalEl = document.getElementById('gs-total');
    function resize() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      layer.width = Math.round(innerWidth * dpr); layer.height = Math.round(innerHeight * dpr);
    }

    function frame(now) {
      raf = 0;
      if (!running) return;
      const dt = Math.min(.1, (now - (last || now)) / 1000); last = now;
      const vh = innerHeight, maxS = Math.max(0, root.scrollHeight - vh);
      const rects = units.map((u) => u.el.getBoundingClientRect());
      let again = false, builds = 0, hudU = null;
      units.forEach((u, i) => {
        const rect = rects[i];
        let p = scrollP(rect, vh, maxS);
        if (u.introAt >= 0) {
          const ip = clamp((now - u.introAt) / 1500, 0, 1);
          p = Math.min(ip, clamp(p / u.base, 0, 1));
          if (ip < 1) again = true;
          u.ps = p;
        } else {
          u.ps += (p - u.ps) * (1 - Math.exp(-dt * 9));
          if (Math.abs(p - u.ps) < .002) u.ps = p; else again = true;
        }
        u.p = u.ps;
        const near = rect.top < vh * 1.8 && rect.bottom > -vh * .5;
        if (!u.ready && near && builds < 2 && rect.height > 0) { build(u); builds++; if (!u.ready) again = true; }
        if (!u.ready && near) again = true;
        u.el.style.opacity = u.ready ? smooth(.8, 1, u.p).toFixed(3) : (u.p >= 1 ? '1' : '0');
        if (u.p >= 1 && !u.fitted) { u.fitted = true; total += u.n; if (totalEl) totalEl.textContent = fmt(total); }
        if (u.p > 0 && u.p < 1 && rect.bottom > 0 && rect.top < vh && (!hudU || u.p < hudU.p)) hudU = u;
      });
      gl.viewport(0, 0, layer.width, layer.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.uView, innerWidth, innerHeight);
      let live = 0;
      units.forEach((u, i) => {
        if (!u.ready || !u.n || u.p <= 0 || u.p >= 1) return;
        const rect = rects[i];
        if (rect.bottom < -80 || rect.top > vh + 80) return;
        gl.uniform1f(U.uP, u.p); gl.uniform1f(U.uFade, 1 - smooth(.86, 1, u.p));
        gl.uniform2f(U.uOrigin, rect.left + u.ox, rect.top + u.oy);
        gl.bindVertexArray(u.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, u.n);
        live += u.n;
      });
      gl.bindVertexArray(null);
      if (hudU) {
        hud.classList.add('is-on');
        hudWhat.textContent = `fitting · ${hudU.name}`;
        hudIt.textContent = `iter ${fmt(clamp(hudU.p / .95, 0, 1) * 1000)} / 1,000`;
        hudN.textContent = `${fmt(live)} Gaussians`;
      } else hud.classList.remove('is-on');
      if (again) kick();
    }
    const kick = () => { if (!raf && running) raf = requestAnimationFrame(frame); };

    function start() {
      running = true; last = 0;
      resize();
      const vh = innerHeight, maxS = Math.max(0, root.scrollHeight - vh), now = performance.now();
      let order = 0;
      units.forEach((u) => {
        const rect = u.el.getBoundingClientRect();
        const p = scrollP(rect, vh, maxS);
        u.introAt = -1; u.base = 1; u.ps = 0;
        if (p > 0 && rect.bottom > 0 && rect.top < vh) { u.introAt = now + 120 + order++ * 220; u.base = p; }
        else u.ps = p;
      });
      kick();
    }
    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf); raf = 0;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      units.forEach((u) => { u.el.style.opacity = ''; });
      hud.classList.remove('is-on');
    }
    function invalidate() { units.forEach((u) => { u.ready = false; }); kick(); }
    function dirty(el) { const u = units.find((x) => x.el === el); if (u) { u.ready = false; kick(); } }
    // Once an intro has played, the block follows the scroll like the rest.
    const leaveIntro = () => { const now = performance.now(); units.forEach((u) => { if (u.introAt >= 0 && now - u.introAt > 1500) { u.introAt = -1; u.base = 1; } }); };

    addEventListener('scroll', () => { leaveIntro(); kick(); }, { passive: true });
    let rt = 0;
    addEventListener('resize', () => { resize(); kick(); clearTimeout(rt); rt = setTimeout(invalidate, 160); });
    return { start, stop, invalidate, dirty, kick };
  }

  /* ---------- Wiring ---------- */
  let engine = null;
  const toggle = document.getElementById('gs-toggle');
  const themeBtn = document.getElementById('theme-toggle');
  const meta = document.querySelector('meta[name="theme-color"]');
  function onTheme() {
    drawAll();
    if (meta) meta.setAttribute('content', tok('--bg'));
    if (engine) engine.invalidate();
  }
  themeBtn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
    onTheme();
  });
  darkMq.addEventListener('change', () => { if (!root.hasAttribute('data-theme')) onTheme(); });

  function setOn(on) {
    toggle.setAttribute('aria-pressed', String(on));
    root.classList.toggle('gs', on);
    root.classList.toggle('gs-off', !on);
    try { localStorage.setItem('gs-off', on ? '0' : '1'); } catch (e) { /* private mode */ }
    if (!engine) return;
    if (on) engine.start(); else engine.stop();
  }

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    drawAll();
    bindPlayground();
    try { engine = createEngine(); } catch (e) { engine = null; console.warn('Gaussian layer disabled:', e); }
    if (!engine) {
      root.classList.remove('gs'); root.classList.add('no-gs');
      toggle.hidden = true;
      return;
    }
    const on = root.classList.contains('gs');
    toggle.setAttribute('aria-pressed', String(on));
    toggle.addEventListener('click', () => setOn(toggle.getAttribute('aria-pressed') !== 'true'));
    if (on) engine.start();
  });
  void reduceMq;
})();
