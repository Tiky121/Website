/*
 * Simon Tibensky — "living canvas".
 *
 * The page is built by agent cursors, like in a design tool. Three phases:
 *  1. Before start: empty canvas, the name in the middle, a swarm of cursors circling it.
 *     Building starts when the visitor scrolls / presses a key, or touches the swarm with the mouse.
 *  2. Building: a free agent picks a task (selection with live dimensions, guides, typing text,
 *     grey placeholder, wireframe + fill, duplicating repeated blocks). With a lot of work more
 *     agents fly in from the edges; idle ones wander around and eventually leave.
 *  3. Done: tools disappear, the whole crew flies in and swarms around the mouse cursor
 *     (without a mouse it slowly floats around). The mouse is an obstacle — agents bounce off it.
 *
 * Without JavaScript or with reduced motion the page is fully visible right away.
 * The engine is adapted from the AI Bridge (ai.umikt.sk) "living canvas" variant.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  initTheme();
  initMisc();
  initContactForm();
  if (!root.classList.contains('vb')) return;

  const small = window.matchMedia('(max-width: 700px)').matches;
  const COLORS = ['#FF7262', '#FFC700', '#9747FF', '#E8467C', '#14AE5C', '#0D99FF', '#FF8A00', '#00B5CE', '#5B45FF', '#F97316', '#22C55E', '#A855F7'];
  const START_AGENTS = small ? 8 : 18;   // swarm around the name
  const MIN_WORKERS = small ? 4 : 6;     // this many stay even without work
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  // The page is built by 21–26 agents (a different number each visit); that many cursors stay at the end.
  const CREW = Math.floor(rnd(21, 27));
  const MAX_WORKERS = CREW;
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // "Skip build" fast-forwards every running animation to its end.
  let skipped = false;
  const wait = (ms) => (skipped ? Promise.resolve() : sleep(ms));
  /** Runs frame(p) with p going 0 → 1 over dur ms (jumps to 1 when the build is skipped). */
  const anim = (dur, frame) => new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => {
      const p = skipped ? 1 : clamp((now - t0) / Math.max(1, dur), 0, 1);
      frame(p);
      if (p < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });

  /* ---------- Layer in document coordinates ---------- */
  const layer = document.createElement('div');
  layer.className = 'layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  const make = (cls, parent = layer) => { const el = document.createElement('div'); el.className = cls; parent.appendChild(el); return el; };
  const docRect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };

  const intro = document.querySelector('.intro-logo') || make('intro-logo', document.body);

  /* ---------- Visitor's mouse ---------- */
  let mouse = null; // screen coordinates
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY }; }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse = null; });
  const mouseDoc = () => (mouse ? { x: mouse.x + scrollX, y: mouse.y + scrollY } : null);

  /* ---------- Agents (cursors) ---------- */
  const ARROW = (c) => `<svg class="arrow" width="18" height="18" viewBox="0 0 18 18"><path d="M2 1.5 15.5 7.6 9.2 9.4 6.6 15.8z" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const IBEAM = (c) => `<svg class="ibeam" width="12" height="22" viewBox="0 0 12 22"><path d="M2 1h8M2 21h8M6 1v20" stroke="${c}" stroke-width="2" stroke-linecap="round"/></svg>`;
  const agents = [];
  let nextId = 0;
  let usedCount = 0;

  function spawn(x, y, mode) {
    const id = nextId++;
    const color = COLORS[id % COLORS.length];
    const el = make('agent');
    el.innerHTML = ARROW(color) + IBEAM(color) + `<span class="tag" style="background:${color}">Agent ${String((id % CREW) + 1).padStart(2, '0')}</span>`;   // returning agents keep their names
    const fast = Math.random() < 0.25;
    const a = {
      el, arrow: el.firstElementChild, color, mode, x, y, vx: 0, vy: 0, angle: 0,
      busy: false, used: false, idleFor: 0, wander: null, pause: 0,
      // Different "personalities": some are quick and sharp, most are calmer.
      speed: fast ? rnd(1000, 1500) : rnd(300, 750), force: fast ? rnd(3500, 6000) : rnd(700, 1800),
      spin: fast ? rnd(2.2, 3.4) : rnd(0.8, 1.8), orbit: rnd(70, 170),
    };
    agents.push(a);
    render(a);
    return a;
  }

  const fromEdge = () => ({ x: (Math.random() < 0.5 ? -30 : innerWidth + 30) + scrollX, y: scrollY + rnd(0.1, 0.9) * innerHeight });

  for (let i = 0; i < START_AGENTS; i++) {
    const t = (i / START_AGENTS) * Math.PI * 2;
    spawn(scrollX + innerWidth / 2 + Math.cos(t) * 160, scrollY + innerHeight / 2 + Math.sin(t) * 160, 'flock');
  }

  /** Instant placement (during a task the task script drives the position). */
  function place(a, x, y) {
    a.vx = (x - a.x) * 60; a.vy = (y - a.y) * 60;
    a.x = x; a.y = y;
  }

  /** Smooth move during a task. */
  function moveTo(a, x, y, ms) {
    const x0 = a.x, y0 = a.y;
    return anim(ms, (p) => { const e = easeIO(p); place(a, x0 + (x - x0) * e, y0 + (y - y0) * e); });
  }

  function render(a) {
    a.el.style.transform = `translate(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px)`;
    a.arrow.style.transform = `rotate(${a.angle.toFixed(1)}deg)`;
  }

  /* ---------- Motion: flock, wander, leave ---------- */
  let time = 0;

  // Flock target: the mouse cursor, otherwise a slow figure-eight around the screen centre.
  function flockTarget() {
    const m = mouseDoc();
    if (m) return m;
    return { x: scrollX + innerWidth * (0.5 + 0.28 * Math.sin(time * 0.37)), y: scrollY + innerHeight * (0.5 + 0.25 * Math.sin(time * 0.53 + 1)) };
  }

  // Before start the swarm circles around the whole name (not through it), but stays on screen.
  function introRing() {
    const w = intro.isConnected ? intro.offsetWidth : 0;
    const fit = Math.min(innerWidth, innerHeight * 1.6) * 0.42 / 135 / 1.5;
    return clamp((w / 2 + 50) / 135 / 0.62, 0.7, Math.max(0.7, fit));
  }

  /** The swarm orbits the target, aligns with neighbours and bounces off the mouse. Returns whether anyone touched the mouse. */
  function flock(dt, list, target, scale = 1) {
    const ring = 135 * scale * (1 + 0.18 * Math.sin(time * 0.55));
    const swirl = Math.tanh(Math.cos(time * 0.11) * 3);
    const want = list.map((a) => {
      const dx = a.x - target.x, dy = a.y - target.y, d = Math.hypot(dx, dy) || 0.01;
      const ux = dx / d, uy = dy / d, ang = Math.atan2(dy, dx);
      const r = ring * (1 + 0.3 * Math.sin(3 * ang + time * 0.7)) + (a.orbit - 120) * 0.55 * scale;
      const tang = 300 * (0.7 + a.spin * 0.2) * swirl;
      const radial = clamp((r - d) * 4, -2600, 1400);
      return [-uy * tang + ux * radial, ux * tang + uy * radial];
    });
    list.forEach((a, i) => {
      let ax = 0, ay = 0, w = 0;
      for (const b of list) {
        if (b === a) continue;
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d > 90) continue;
        const k = 1 - d / 90; ax += b.vx * k; ay += b.vy * k; w += k;
      }
      let [fx, fy] = want[i];
      if (w > 0) { fx = fx * 0.7 + (ax / w) * 0.3; fy = fy * 0.7 + (ay / w) * 0.3; }
      const far = Math.max(0, Math.hypot(a.x - target.x, a.y - target.y) - 180 * scale);
      const vmax = a.speed * (1.3 + Math.min(3.2, far / 90));
      const n = Math.hypot(fx, fy); if (n > vmax) { fx *= vmax / n; fy *= vmax / n; }
      let sx = (fx - a.vx) * 6, sy = (fy - a.vy) * 6;
      const fmax = a.force * (1.4 + Math.min(5, far / 50));
      const c = Math.hypot(sx, sy); if (c > fmax) { sx *= fmax / c; sy *= fmax / c; }
      a.vx += sx * dt; a.vy += sy * dt; a.x += a.vx * dt; a.y += a.vy * dt;
    });
    // The mouse as an obstacle.
    const m = mouseDoc();
    let touched = false;
    if (m) for (const a of list) {
      const dx = a.x - m.x, dy = a.y - m.y, d = Math.hypot(dx, dy) || 0.01;
      if (d >= 48) continue;
      touched = true;
      const ux = dx / d, uy = dy / d;
      a.x = m.x + ux * 48; a.y = m.y + uy * 48;
      const vn = a.vx * ux + a.vy * uy;
      if (vn < 0) { a.vx -= ux * vn * 1.6; a.vy -= uy * vn * 1.6; }
      a.vx += ux * 260; a.vy += uy * 260;
    }
    return touched;
  }

  /** The arrow tip turns in the direction of motion. */
  function steerAngle(a, dt, upright) {
    const v = Math.hypot(a.vx, a.vy);
    let target = 0;
    if (!upright && v > 30) target = (Math.atan2(a.vy, a.vx) * 180) / Math.PI + 133;
    const d = ((target - a.angle + 540) % 360) - 180;
    a.angle += d * Math.min(1, dt * (upright ? 10 : 8));
  }

  function wander(a, dt) {
    const top = scrollY, h = innerHeight;
    const wrap = document.querySelector('main .wrap');
    const wr = wrap ? wrap.getBoundingClientRect() : { left: 80, right: innerWidth - 80 };
    if (!a.wander || a.wander.y < top || a.wander.y > top + h) a.wander = { x: scrollX + rnd(wr.left, wr.right), y: top + rnd(0.2, 0.8) * h };
    const dx = a.wander.x - a.x, dy = a.wander.y - a.y, d = Math.hypot(dx, dy);
    if (d < 6) {
      a.vx *= 0.8; a.vy *= 0.8;
      a.pause -= dt;
      if (a.pause <= 0) { a.wander = null; a.pause = rnd(0.4, 1.4); }
      return;
    }
    const sp = Math.min(260, d * 3);
    a.vx += ((dx / d) * sp - a.vx) * Math.min(1, dt * 5);
    a.vy += ((dy / d) * sp - a.vy) * Math.min(1, dt * 5);
    a.x += a.vx * dt; a.y += a.vy * dt;
  }

  function leaving(a, dt) {
    const right = a.x - scrollX > innerWidth / 2;
    const tx = scrollX + (right ? innerWidth + 80 : -80);
    a.vx += ((right ? 1 : -1) * 700 - a.vx) * Math.min(1, dt * 4);
    a.vy *= 0.9;
    a.x += a.vx * dt; a.y += a.vy * dt;
    if ((right && a.x > tx) || (!right && a.x < tx)) {
      a.el.remove();
      agents.splice(agents.indexOf(a), 1);
    }
  }

  let last = performance.now();
  let spawnCooldown = 0;
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;

    if (!started) {
      // The swarm circles the name; touching it with the mouse starts the build.
      const c = { x: scrollX + innerWidth / 2, y: scrollY + innerHeight / 2 };
      if (flock(dt, agents, c, introRing())) start();
    } else if (finished) {
      spawnCooldown -= dt;
      // Exactly as many cursors stay as agents built the page (the number under the page).
      const crew = agents.filter((a) => a.mode !== 'leave');
      if (crew.length < usedCount && spawnCooldown <= 0) { const p = fromEdge(); spawn(p.x, p.y, 'flock'); spawnCooldown = 0.04; }
      if (crew.length > usedCount) crew[crew.length - 1].mode = 'leave';
      for (const a of agents.filter((b) => b.mode === 'leave')) leaving(a, dt);
      flock(dt, agents.filter((a) => a.mode !== 'leave'), flockTarget());
    } else {
      const free = agents.filter((a) => !a.busy && a.mode !== 'leave');
      for (const a of agents.slice()) {
        if (a.busy) continue;
        if (a.mode === 'leave') { leaving(a, dt); continue; }
        a.mode = 'idle';
        a.idleFor += dt;
        // Whoever has been idle for long leaves — only a small reserve stays.
        if (a.idleFor > 2.5 && free.length > MIN_WORKERS && agents.filter((b) => b.mode !== 'leave').length > MIN_WORKERS) { a.mode = 'leave'; continue; }
        wander(a, dt);
      }
    }
    for (const a of agents) { steerAngle(a, dt, a.busy); render(a); }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  /* ---------- Start ---------- */
  let started = false;
  let finished = false;
  function start() {
    if (started) return;
    started = true;
    root.classList.add('vb-started');
    intro.classList.add('out');
    setTimeout(() => intro.remove(), 700);
    for (const a of agents) { a.mode = 'idle'; a.idleFor = 0; }
    pump();
    catchUp();
  }
  window.addEventListener('wheel', start, { passive: true, once: true });
  window.addEventListener('touchstart', start, { passive: true, once: true });
  window.addEventListener('keydown', start, { once: true });
  window.addEventListener('scroll', () => { if (scrollY > 0) start(); }, { passive: true });

  /* ---------- Task queue ---------- */
  const items = Array.from(document.querySelectorAll('[data-build]'));
  document.querySelectorAll('[data-splat]').forEach((m) => { m.splat = createSplat(m); });

  // Groups of identical blocks (pillars, rows, cards, menu links…): the first agent draws a wireframe
  // and fills it, the others copy the empty wireframe into place and fill in their own content.
  // Copies form a tree (1 → 2, 3; 2 → 4, 5 …), so they appear half in parallel.
  const source = new Map();
  const grouped = new Set();
  for (const parent of new Set(items.map((el) => el.parentElement))) {
    const kids = items.filter((el) => el.parentElement === parent && el.dataset.build !== 'text');
    const byClass = new Map();
    kids.forEach((el) => { const key = el.tagName + '.' + el.className; if (!byClass.has(key)) byClass.set(key, []); byClass.get(key).push(el); });
    for (const group of byClass.values()) {
      if (group.length < 2) continue;
      group.forEach((el) => grouped.add(el));
      group.slice(1).forEach((el, i) => source.set(el, group[i >> 1]));
    }
  }
  // Inside a container (form, contact list) things are built field by field, in order. The form is
  // built by three agents at once with an offset (each element waits for the one three places back).
  const prev = new Map();
  const inBox = new Map();
  for (const el of items) {
    const box = el.parentElement && el.parentElement.closest('[data-build], [data-build-seq]');
    if (!box) continue;
    if (!inBox.has(box)) inBox.set(box, []);
    const list = inBox.get(box);
    const lanes = box.matches('.form-wrap') ? 3 : 1;
    if (list.length >= lanes) prev.set(el, list[list.length - lanes]);
    list.push(el);
  }
  const queued = new Set();
  const queue = [];
  let built = 0;

  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting || queued.has(en.target)) continue;
      queued.add(en.target);
      queue.push(en.target);
    }
    queue.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    pump();
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.01 });
  items.forEach((el) => io.observe(el));

  function finish(el) {
    if (el.classList.contains('is-built')) return;
    el.classList.remove('is-typing');
    el.style.clipPath = '';
    el.classList.add('is-built');
    io.unobserve(el);
    built++;
    if (built === items.length) done();
  }

  /** Builds an element instantly (clears every partial reveal inside it). */
  function finishNow(el) {
    el.querySelectorAll(MEDIA).forEach((m) => { m.style.clipPath = ''; if (m.splat) m.splat.finish(); });
    textParts(el).forEach((t) => { t.style.clipPath = ''; });
    finish(el);
  }

  // Whatever the visitor already scrolled past is built right away — content above them is never missing.
  function catchUp() {
    if (!started) return;
    for (const el of items) {
      if (el.classList.contains('is-built') || el.dataset.working) continue;
      // Hidden elements (e.g. the menu on mobile) are counted as built, otherwise the build would never end.
      if (!el.getClientRects().length) { finish(el); continue; }
      if (el.getBoundingClientRect().bottom < 0) finishNow(el);
    }
  }
  window.addEventListener('scroll', catchUp, { passive: true });

  // A block can start once its template (when copying), the previous block in its container and its parent block are built.
  const ready = (el) => {
    const src = source.get(el);
    if (src && !src.classList.contains('is-built')) return false;
    const before = prev.get(el);
    if (before && !before.classList.contains('is-built')) return false;
    const parent = el.parentElement && el.parentElement.closest('[data-build]');
    return !parent || parent.classList.contains('is-built');
  };
  let lastSpawn = 0;

  function pump() {
    if (!started || finished || skipped) return;
    for (;;) {
      const i = queue.findIndex((el) => !el.classList.contains('is-built') && ready(el));
      if (i < 0) return;
      // Until CREW agents have worked, new agents get the work; after that the same ones take turns.
      const fresh = usedCount < CREW;
      let a = agents.find((x) => !x.busy && x.mode !== 'leave' && (!fresh || !x.used));
      // Lots of work and nobody free: another agent flies in from the edge.
      if (!a && agents.length < MAX_WORKERS && performance.now() - lastSpawn > 120) {
        const p = fromEdge(); a = spawn(p.x, p.y, 'idle'); lastSpawn = performance.now();
        if (!fresh) a.used = true;
      }
      if (!a && agents.length >= MAX_WORKERS) a = agents.find((x) => !x.busy && x.mode !== 'leave');
      if (!a) { setTimeout(pump, 150); return; }
      const el = queue.splice(i, 1)[0];
      if (source.has(el)) duplicate(a, el, source.get(el)); else work(a, el);
    }
  }

  function begin(a, el) {
    a.busy = true; a.mode = 'task'; a.idleFor = 0;
    if (!a.used) { a.used = true; if (usedCount < CREW) { usedCount++; updateCount(); } }
    el.dataset.working = '1';
    a.el.classList.add('busy');
  }
  function end(a, el) {
    delete el.dataset.working;
    a.el.classList.remove('busy', 'typing');
    a.busy = false; a.mode = finished ? 'flock' : 'idle'; a.wander = null;
    pump();
  }
  // With a long queue the agents speed up so content doesn't lag behind the scrolling.
  const tempo = () => clamp(1.2 - queue.length * 0.08, 0.35, 1);

  /** Selection rectangle with corner handles and a live "w × h" label. */
  function selection(r) {
    const sel = make('sel'); sel.innerHTML = '<i></i><b></b>';
    Object.assign(sel.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w || 0}px`, height: `${r.h || 0}px` });
    return sel;
  }
  const fadeOut = (...els) => { els.forEach((e) => e.classList.add('out')); setTimeout(() => els.forEach((e) => e.remove()), 600); };

  /* ---------- One agent task ---------- */
  async function work(a, el) {
    begin(a, el);
    const k = tempo();
    const r = docRect(el);
    await moveTo(a, r.x, r.y, 520 * k);

    const gv = make('guide v'); gv.style.left = `${r.x}px`; gv.style.height = `${document.documentElement.scrollHeight}px`;
    const gh = make('guide h'); gh.style.top = `${r.y}px`;
    const sel = selection({ x: r.x, y: r.y });

    // Drag the selection out from the top-left corner, dimensions update live.
    await anim(420 * k, (p) => {
      const e = 1 - Math.pow(1 - p, 3);
      const w = r.w * e, h = r.h * e;
      sel.style.width = `${w}px`; sel.style.height = `${h}px`;
      sel.lastChild.textContent = `${Math.round(w)} × ${Math.round(h)}`;
      place(a, r.x + w, r.y + h);
    });

    if (el.dataset.build === 'text') await typeText(a, el, r, k);
    else if (grouped.has(el) || el.querySelector(MEDIA)) {
      const mock = mockup(el);
      await wait(520 * k);
      await fill(a, el, mock, k);
    } else await drawBox(el, r, k);

    finish(el);
    fadeOut(sel, gv, gh);
    end(a, el);
  }

  /**
   * Duplicating: the agent grabs a copy of the template, moves it (resizing if needed) to the next
   * block's place, then the copy disappears under the real block and the agent types in its texts.
   */
  async function duplicate(a, el, src) {
    begin(a, el);
    await wait(Math.random() * 450 * tempo());   // agents don't all start at the same moment
    const k = tempo();
    const from = docRect(src), to = docRect(el);
    await moveTo(a, from.x + 12, from.y + 12, 480 * k);

    // What gets carried is the empty wireframe of the template, not the finished block.
    const ghost = mockup(src, 'mock lift');
    ghost.classList.add('ghost');
    Object.assign(ghost.style, { left: `${from.x}px`, top: `${from.y}px`, width: `${from.w}px`, height: `${from.h}px`, transitionDuration: `${0.6 * k}s` });
    const sel = selection(from);
    sel.style.transition = `left ${0.6 * k}s, top ${0.6 * k}s, width ${0.6 * k}s, height ${0.6 * k}s, opacity .35s`;
    sel.lastChild.textContent = `⌥ ${Math.round(to.w)} × ${Math.round(to.h)}`;
    const gv = make('guide v dash'); gv.style.left = `${to.x}px`; gv.style.height = `${document.documentElement.scrollHeight}px`;
    await wait(60);

    // Move the copy to its new place (the agent "carries" it by the corner).
    Object.assign(ghost.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.w}px`, height: `${to.h}px` });
    Object.assign(sel.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.w}px`, height: `${to.h}px` });
    await moveTo(a, to.x + 12, to.y + 12, 600 * k);

    // The wireframe landed: the agent gradually fills it with this block's content.
    const mock = mockup(el, 'mock ready');
    ghost.classList.add('out');
    setTimeout(() => ghost.remove(), 400);
    await fill(a, el, mock, k * 0.8);
    finish(el);

    fadeOut(sel, gv);
    end(a, el);
  }

  const TEXT_PARTS = 'h3, p, .num, .badge, .chip, .row-period, .tags, .link, .portrait-cap span, .grant-status, .grant-period, .grant-code, .pub-year, .pub-venue';
  const textParts = (el) => Array.from(el.querySelectorAll(TEXT_PARTS)).filter((t) => t.textContent.trim() && !t.querySelector(TEXT_PARTS));

  /** Text is "typed" line by line; the agent follows it as a text cursor. */
  function typeLines(a, el, r, dur) {
    const lh = parseFloat(getComputedStyle(el).lineHeight) || r.h;
    const lines = Math.max(1, Math.round(r.h / lh));
    a.el.classList.add('typing');
    return anim(dur, (p) => {
      const line = Math.min(lines - 1, Math.floor(p * lines));
      const x = (p >= 1 ? 1 : p * lines - line) * 100;
      const y1 = (line / lines) * 100, y2 = ((line + 1) / lines) * 100;
      el.style.clipPath = p >= 1 ? '' : `polygon(0 0, 100% 0, 100% ${y1}%, ${x}% ${y1}%, ${x}% ${y2}%, 0 ${y2}%)`;
      place(a, r.x + (r.w * x) / 100, r.y + (r.h * y1) / 100);
    });
  }
  function typeText(a, el, r, k) {
    el.classList.add('is-typing');
    return typeLines(a, el, r, clamp((el.textContent || '').trim().length * 22, 380, 1500) * k);
  }
  function typeInto(a, el, k) {
    return typeLines(a, el, docRect(el), clamp((el.textContent || '').trim().length * 18, 220, 1100) * k);
  }

  /* ---------- Wireframe of a block ---------- */
  const MEDIA = '.card-media, .portrait-media, .logo-tile';
  // Text parts of a block; a small element without nested texts (link, button) is its own text.
  const partsOf = (el) => { const t = textParts(el); return t.length || el.querySelector(MEDIA) || !el.textContent.trim() ? t : [el]; };
  const CROSS = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0L100 100M100 0L0 100" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" fill="none"/></svg>';

  /** Grey shapes in place of media and text lines, in percent of the block (so the wireframe can be dragged and resized). */
  function mockup(el, cls = 'mock') {
    const r = el.getBoundingClientRect();
    const box = make(cls);
    const d = docRect(el);
    Object.assign(box.style, { left: `${d.x}px`, top: `${d.y}px`, width: `${d.w}px`, height: `${d.h}px` });
    const pct = (q, part) => {
      const i = make('bar' + (part ? ' media ' + part : ''), box);
      Object.assign(i.style, {
        left: `${((q.left - r.left) / r.width) * 100}%`, top: `${((q.top - r.top) / r.height) * 100}%`,
        width: `${(q.width / r.width) * 100}%`, height: `${(q.height / r.height) * 100}%`,
        animationDelay: `${box.children.length * 45}ms`,
      });
      if (part) i.innerHTML = CROSS;
      return i;
    };
    box.parts = new Map();
    const media = el.querySelector(MEDIA);
    if (media) box.parts.set(media, [pct(media.getBoundingClientRect(), media.classList.contains('logo-tile') ? 'logo' : 'photo')]);
    for (const t of partsOf(el)) {
      const range = document.createRange(); range.selectNodeContents(t);
      const lines = Array.from(range.getClientRects()).filter((q) => q.width > 2);
      const lh = lines[0] ? lines[0].height : 0;
      // Text lines as bars (narrowed to the glyph height).
      box.parts.set(t, lines.map((q) => pct({ left: q.left, top: q.top + lh * 0.22, width: q.width, height: lh * 0.56 })));
    }
    return box;
  }

  /** The agent fills the wireframe: first the media (revealed top to bottom), then texts one by one. */
  async function fill(a, el, mock, k) {
    const media = el.querySelector(MEDIA);
    const texts = partsOf(el);
    const splat = media && media.splat;
    if (media && !splat) media.style.clipPath = 'inset(0 0 100% 0)';
    texts.forEach((t) => { t.style.clipPath = 'inset(0 100% 0 0)'; });
    el.classList.add('is-typing');   // the block is visible, its parts still hidden
    const drop = (part) => (mock.parts.get(part) || []).forEach((b) => b.classList.add('out'));

    if (splat) {
      // The portrait is not revealed but fitted from 2D Gaussians; the agent sweeps over it while it forms.
      drop(media);
      const m = docRect(media);
      await moveTo(a, m.x + m.w / 2, m.y + 12, 320 * k);
      await splat.play((t, total) => {
        const p = clamp(t / total, 0, 1);
        place(a, m.x + m.w * (0.5 + 0.36 * Math.sin(t * 4.4)), m.y + m.h * (0.04 + 0.9 * p));
      });
    } else if (media) {
      const m = docRect(media);
      await moveTo(a, m.x + m.w / 2, m.y + 10, 320 * k);
      await anim(560 * k, (p) => {
        const e = 1 - Math.pow(1 - p, 2);
        media.style.clipPath = p >= 1 ? '' : `inset(0 0 ${100 - e * 100}% 0)`;
        place(a, m.x + m.w / 2, m.y + m.h * e);
      });
      drop(media);
    }
    for (const t of texts) { drop(t); await typeInto(a, t, k * 0.7); }
    mock.classList.add('out');
    setTimeout(() => mock.remove(), 400);
  }

  /** Other elements: grey rectangle, then the real content is revealed. */
  async function drawBox(el, r, k) {
    const ph = make('ph');
    Object.assign(ph.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    await wait(260 * k);
    finish(el);
    fadeOut(ph);
    await wait(120 * k);
  }

  /* ---------- Counter and end of the build ---------- */
  const countEl = document.querySelector('[data-built-count]');
  function updateCount() {
    if (!countEl) return;
    const n = usedCount;
    const tpl = n === 1 ? countEl.dataset.templateOne : countEl.dataset.template;
    countEl.textContent = (tpl || '%d').replace('%d', String(n));
  }
  updateCount();

  function done() {
    if (finished) return;
    finished = true;
    // If the visitor skipped a lot and fewer agents worked, the rest "catch up" — the swarm always has CREW cursors.
    if (usedCount < CREW) { usedCount = CREW; updateCount(); }
    root.classList.add('vb-done');
    io.disconnect();
    window.removeEventListener('scroll', catchUp);
    // Everyone turns into a swarm around the mouse; missing builders fly back in from the edges.
    for (const a of agents) { if (a.mode !== 'leave') a.mode = 'flock'; a.el.classList.remove('busy', 'typing'); }
  }

  /* ---------- Skip ---------- */
  function skipAll() {
    if (finished) return;
    start();
    skipped = true;
    queue.length = 0;
    for (const el of items) finishNow(el);
    setTimeout(() => layer.querySelectorAll('.sel, .guide, .ph, .mock').forEach((n) => n.remove()), 80);
  }
  const skipBtn = document.querySelector('[data-skip-build]');
  if (skipBtn) skipBtn.addEventListener('click', skipAll);

  /* ---------- Rulers ---------- */
  const rx = document.querySelector('.ruler-x canvas');
  const ry = document.querySelector('.ruler-y canvas');
  function drawRulers() {
    if (root.classList.contains('vb-done') || small) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const R = 22;
    for (const [cv, len, horiz] of [[rx, innerWidth, true], [ry, innerHeight, false]]) {
      if (!cv) continue;
      const w = horiz ? len : R, h = horiz ? R : len;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = `${w}px`; cv.style.height = `${h}px`; }
      const c = cv.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#8A8F99'; c.strokeStyle = '#4A4E57'; c.font = '9px JetBrains Mono, monospace';
      const offset = horiz ? scrollX : scrollY;
      const startV = Math.floor(offset / 10) * 10;
      for (let v = startV; v < offset + len + 10; v += 10) {
        const p = v - offset;
        const big = v % 100 === 0;
        c.beginPath();
        if (horiz) { c.moveTo(p + 0.5, R); c.lineTo(p + 0.5, big ? 6 : R - 5); }
        else { c.moveTo(R, p + 0.5); c.lineTo(big ? 6 : R - 5, p + 0.5); }
        c.stroke();
        if (big) {
          if (horiz) c.fillText(String(v), p + 3, 9);
          else { c.save(); c.translate(9, p + 3); c.rotate(-Math.PI / 2); c.fillText(String(v), -c.measureText(String(v)).width, 0); c.restore(); }
        }
      }
    }
  }
  window.addEventListener('scroll', () => requestAnimationFrame(drawRulers), { passive: true });
  window.addEventListener('resize', drawRulers);
  if (document.fonts) document.fonts.ready.then(drawRulers);
  drawRulers();

  if (scrollY > 0) start(); // page restored mid-way

  /* ================= Portrait fitted from 2D Gaussians ================= */
  /*
   * The photo is analysed coarse-to-fine: every cell of a 16 → 8 → 4 → 2 px grid becomes one anisotropic
   * Gaussian (mean colour of the cell, oriented along the local edge by the structure tensor). Fine levels
   * only keep cells with detail, like adding primitives where the residual is large. WebGL draws them as
   * instanced splats: they fly in and grow level by level in grayscale, a colour front sweeps down the face,
   * and the real photo cross-fades in at the end.
   */
  function createSplat(box) {
    const img = box.querySelector('img');
    const canvas = document.createElement('canvas');
    canvas.className = 'splat-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    box.insertBefore(canvas, img.nextSibling);
    const hud = make('splat-hud mono', box);
    hud.setAttribute('aria-hidden', 'true');
    const show = () => { box.classList.remove('splat-running'); box.classList.add('splat-done'); };

    let gl = null;
    try { gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false }); } catch (e) { gl = null; }
    if (!gl) return { play: async () => show(), finish: show };

    const VS = `#version 300 es
      in vec2 aCorner; in vec2 aPos; in vec2 aSig; in float aRot; in vec3 aCol; in float aAlpha; in float aDelay; in vec2 aFrom;
      uniform vec2 uGrid; uniform float uTime;
      out vec2 vLocal; out vec3 vCol; out float vA; out float vY;
      float back(float t) { float c1 = 1.70158, c3 = c1 + 1.0; return 1.0 + c3 * pow(t - 1.0, 3.0) + c1 * pow(t - 1.0, 2.0); }
      void main() {
        float p = clamp((uTime - aDelay) / 0.6, 0.0, 1.0);
        float grow = p > 0.0 ? back(p) : 0.0;
        float fly = 1.0 - pow(1.0 - p, 3.0);
        vec2 local = aCorner * 3.0;
        vec2 q = local * aSig * grow;
        float c = cos(aRot), s = sin(aRot);
        q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
        vec2 w = aPos + aFrom * (1.0 - fly) + q;
        vY = w.y / uGrid.y;
        gl_Position = vec4(w.x / uGrid.x * 2.0 - 1.0, 1.0 - w.y / uGrid.y * 2.0, 0.0, 1.0);
        vLocal = local; vCol = aCol; vA = aAlpha * min(1.0, p * 2.5);
      }`;
    const FS = `#version 300 es
      precision mediump float;
      in vec2 vLocal; in vec3 vCol; in float vA; in float vY;
      uniform float uColor; uniform vec3 uAccent;
      out vec4 o;
      void main() {
        float a = exp(-0.5 * dot(vLocal, vLocal)) * vA;
        if (a < 0.004) discard;
        float l = dot(vCol, vec3(0.299, 0.587, 0.114));
        vec3 mono = mix(vec3(l), vec3(l) * uAccent * 1.6, 0.18);
        float front = uColor * 1.3 - 0.15;
        float sat = clamp((front - vY) / 0.12, 0.0, 1.0);
        float band = exp(-pow((vY - front) / 0.025, 2.0)) * step(0.001, uColor) * (1.0 - step(0.999, uColor));
        vec3 rgb = mix(mono, vCol, sat) + uAccent * band * 0.55;
        o = vec4(rgb * a, a);
      }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { play: async () => show(), finish: show };

    let data = null;       // analysed Gaussians
    let vao = null;
    let running = false;
    let token = 0;

    async function analyse() {
      if (!img.complete || !img.naturalWidth) await new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); });
      if (!img.naturalWidth) return null;
      const aspect = (box.clientWidth / box.clientHeight) || 0.8;
      const W = 128, H = Math.round(W / aspect);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x2 = c.getContext('2d', { willReadFrequently: true });
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const sw = Math.min(iw, ih * aspect), shh = Math.min(ih, iw / aspect);
      x2.drawImage(img, (iw - sw) * 0.5, (ih - shh) * 0.2, sw, shh, 0, 0, W, H);   // same crop as object-position 50% 20%
      let px;
      try { px = x2.getImageData(0, 0, W, H).data; } catch (e) { return null; }
      const L = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) L[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
      const levels = [{ s: 16, t: -1, k: 0.8, a: 1 }, { s: 8, t: 0.012, k: 0.62, a: 0.96 }, { s: 4, t: 0.03, k: 0.55, a: 0.94 }, { s: 2, t: 0.05, k: 0.55, a: 0.92 }];
      const g = [];
      levels.forEach((lv, li) => {
        for (let cy = 0; cy < H; cy += lv.s) for (let cx = 0; cx < W; cx += lv.s) {
          let n = 0, r = 0, gg = 0, b = 0, m = 0, m2 = 0, jxx = 0, jyy = 0, jxy = 0;
          for (let y = cy; y < Math.min(H, cy + lv.s); y++) for (let x = cx; x < Math.min(W, cx + lv.s); x++) {
            const i = y * W + x;
            r += px[i * 4]; gg += px[i * 4 + 1]; b += px[i * 4 + 2];
            const l = L[i]; m += l; m2 += l * l; n++;
            const gx = L[y * W + Math.min(W - 1, x + 1)] - L[y * W + Math.max(0, x - 1)];
            const gy = L[Math.min(H - 1, y + 1) * W + x] - L[Math.max(0, y - 1) * W + x];
            jxx += gx * gx; jyy += gy * gy; jxy += gx * gy;
          }
          m /= n;
          const std = Math.sqrt(Math.max(0, m2 / n - m * m));
          if (std < lv.t) continue;
          const tr = jxx + jyy;
          const coh = tr > 1e-6 ? Math.min(1, Math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / tr) : 0;
          const rot = 0.5 * Math.atan2(2 * jxy, jxx - jyy) + Math.PI / 2;   // along the edge
          const base = lv.s * lv.k;
          const ang = Math.random() * Math.PI * 2, dist = (10 + Math.random() * 34) * (1 - li * 0.18);
          g.push({
            x: cx + lv.s * (0.5 + (Math.random() - 0.5) * 0.3), y: cy + lv.s * (0.5 + (Math.random() - 0.5) * 0.3),
            sx: base * (1 + 0.9 * coh), sy: base * (1 - 0.45 * coh), rot,
            r: r / n / 255, g: gg / n / 255, b: b / n / 255, a: lv.a,
            delay: li * 0.42 + Math.random() * 0.5 + (cy / H) * 0.25,
            fx: Math.cos(ang) * dist, fy: Math.sin(ang) * dist,
          });
        }
      });
      g.sort((p, q) => p.delay - q.delay < 0 ? -1 : 1);
      // Draw order: coarse first (keeps detail on top), start times stay random within a level.
      const order = g.slice().sort((p, q) => q.sx * q.sy - p.sx * p.sy);
      const buf = new Float32Array(order.length * 12);
      order.forEach((p, i) => buf.set([p.x, p.y, p.sx, p.sy, p.rot, p.r, p.g, p.b, p.a, p.delay, p.fx, p.fy], i * 12));
      const end = Math.max(...g.map((p) => p.delay)) + 0.6;
      return { W, H, buf, count: order.length, delays: g.map((p) => p.delay), end };
    }

    function setup() {
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = (n) => gl.getAttribLocation(prog, n);
      gl.enableVertexAttribArray(loc('aCorner'));
      gl.vertexAttribPointer(loc('aCorner'), 2, gl.FLOAT, false, 0, 0);
      const inst = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.bufferData(gl.ARRAY_BUFFER, data.buf, gl.STATIC_DRAW);
      let off = 0;
      for (const [name, size] of [['aPos', 2], ['aSig', 2], ['aRot', 1], ['aCol', 3], ['aAlpha', 1], ['aDelay', 1], ['aFrom', 2]]) {
        const l = loc(name);
        gl.enableVertexAttribArray(l);
        gl.vertexAttribPointer(l, size, gl.FLOAT, false, 48, off * 4);
        gl.vertexAttribDivisor(l, 1);
        off += size;
      }
    }

    function accent() {
      const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      const m = /^#?([0-9a-f]{6})$/i.exec(v);
      if (!m) return [0.36, 0.27, 1];
      const n = parseInt(m[1], 16);
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }

    function draw(t, color) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(box.clientWidth * dpr), h = Math.round(box.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniform2f(gl.getUniformLocation(prog, 'uGrid'), data.W, data.H);
      gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), t);
      gl.uniform1f(gl.getUniformLocation(prog, 'uColor'), color);
      gl.uniform3fv(gl.getUniformLocation(prog, 'uAccent'), accent());
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.count);
    }

    const fmt = (n) => n.toLocaleString('en-US');
    function countAt(t) {
      let lo = 0, hi = data.delays.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (data.delays[mid] <= t) lo = mid + 1; else hi = mid; }
      return lo;
    }

    /** Plays the fit; onFrame(t, total) lets the caller move an agent along. Resolves when the photo is in. */
    async function play(onFrame) {
      if (running) return;
      if (!data) { data = await analyse(); if (data) setup(); }
      if (!data || skipped && !root.classList.contains('vb-done')) { show(); return; }
      running = true;
      const my = ++token;
      box.classList.remove('splat-done');
      box.classList.add('splat-running');
      const COLOR_AT = data.end + 0.1, COLOR_DUR = 1.1, FADE_AT = COLOR_AT + COLOR_DUR + 0.3;
      const total = FADE_AT;
      const t0 = performance.now();
      await new Promise((res) => {
        const step = (now) => {
          if (my !== token) return res();
          const t = (now - t0) / 1000;
          const color = clamp((t - COLOR_AT) / COLOR_DUR, 0, 1);
          draw(t, color);
          const n = countAt(t);
          hud.innerHTML = color > 0
            ? `<span>2D Gaussian fit · <b>${fmt(data.count)}</b> splats</span><span>${color < 1 ? 'colorizing…' : 'done'}</span>`
            : `<span>2D Gaussian fit · <b>${fmt(n)}</b> splats</span><span>level ${Math.min(4, 1 + Math.floor(t / 0.42))} / 4 · fitting…</span>`;
          if (onFrame) onFrame(Math.min(t, total), total);
          if (t >= total || skipped && !root.classList.contains('vb-done')) return res();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      if (my === token) { show(); running = false; }
    }

    function finish() { token++; running = false; show(); }

    // Replay button (after the first fit).
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = 'splat-replay';
    replay.innerHTML = '<span aria-hidden="true">↻</span> replay fit';
    replay.setAttribute('aria-label', 'Replay the Gaussian fitting animation');
    replay.addEventListener('click', () => { if (!running) play(); });
    box.appendChild(replay);

    return { play, finish };
  }

  /* ================= Page helpers (run with or without the build) ================= */

  function initTheme() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const dark = () => {
      const t = root.getAttribute('data-theme');
      if (t) return t === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    };
    const sync = () => {
      btn.setAttribute('aria-pressed', String(dark()));
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = dark() ? '#0C0E12' : '#F6F7F9';
    };
    btn.addEventListener('click', () => {
      const next = dark() ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) { /* storage unavailable */ }
      sync();
    });
    sync();
  }

  function initMisc() {
    document.querySelectorAll('.current-year').forEach((el) => { el.textContent = String(new Date().getFullYear()); });
    document.querySelectorAll('[data-years-since]').forEach((el) => { el.textContent = String(new Date().getFullYear() - Number(el.dataset.yearsSince)); });
    const ageEl = document.getElementById('age');
    if (ageEl) {
      const today = new Date();
      const birth = { y: 1995, m: 7, d: 20 }; // 20 August 1995 (months are zero-based)
      let age = today.getFullYear() - birth.y;
      if (today.getMonth() < birth.m || (today.getMonth() === birth.m && today.getDate() < birth.d)) age--;
      ageEl.textContent = String(age);
    }
  }

  function initContactForm() {
    const form = document.querySelector('[data-contact-form]');
    if (!form) return;
    const doneEl = document.querySelector('.form-done');
    const errBox = form.querySelector('.form-error');
    const submit = form.querySelector('button[type="submit"]');
    const label = submit.textContent;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      form.querySelectorAll('.field').forEach((f) => f.classList.remove('has-error'));
      errBox.hidden = true;
      const invalid = Array.from(form.querySelectorAll('input[required], textarea[required]')).filter((el) => !el.checkValidity());
      if (invalid.length) { invalid.forEach((el) => el.closest('.field').classList.add('has-error')); invalid[0].focus(); return; }
      submit.disabled = true;
      submit.textContent = submit.dataset.sending || 'Sending…';
      try {
        const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          errBox.textContent = (data.errors || []).map((x) => x.message).join(' ') || 'Something went wrong. Please try again or email me directly.';
          errBox.hidden = false;
          return;
        }
        form.reset(); form.hidden = true; doneEl.hidden = false; doneEl.focus();
      } catch (err) {
        form.submit();   // network/CORS problem: fall back to a normal form post (redirects to thank_you.html)
      } finally {
        submit.disabled = false; submit.textContent = label;
      }
    });
  }
})();
