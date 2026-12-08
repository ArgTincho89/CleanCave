// Login transition (WebGL).
//
// The login card crumbles into fine dust that drifts down and settles into a
// shaded mound; the CleanCave mark breathes, grows and spins its ring; the
// broom wiggles loose, spins once and lands beside the mound, then sweeps it
// away in two strokes (wind-up, push, step back, push) with bending bristles
// and dust clouds, revealing the app behind a soft edge. The mark finally
// lands on the app's own logo.
//
// Every grain's whole life (rest, fall, landing spot on the pile, the moment
// the broom reaches it and its flight afterwards) is computed once on the CPU
// in prepare(), which runs while the login request is in flight. Each frame
// the vertex shader only evaluates those trajectories for the current time, so
// the CPU does no per-grain work while the animation plays. DOM pieces (mark,
// broom, masks) run on the shared Motion frame loop (ui.js).
(function () {
  'use strict';

  // ---------------------------------------------------------------- artwork
  const BROOM_HANDLE = `
      <path d="M46.2 9.6 36.1 36.2" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>
      <path d="M46.2 9.6 36.1 36.2" stroke="#2447C8" stroke-width="2.2" stroke-linecap="round"/>`;
  const BROOM_HEAD = `
      <path d="M33.1 35 39 37.2 38.2 47.7C34.9 47.9 31.1 46.6 28.2 44.1z" fill="#F26B1D" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M33.6 38.4 31.5 44.6M35.8 39.2 34.7 46.4M37.6 39.6 37.4 46.9" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".7"/>`;
  const BROOM = `<svg viewBox="24 6 26 44" overflow="visible" aria-hidden="true">${BROOM_HANDLE}<g class="b-head">${BROOM_HEAD}</g></svg>`;
  const markSvg = (cls, house, extra) => `
    <svg class="${cls}" viewBox="0 0 64 64" overflow="visible" aria-hidden="true">
      <g class="ring">
        <path d="M6.39 27.48A26 26 0 0 1 56.43 23.11" fill="none" stroke="#2447C8" stroke-width="5" stroke-linecap="round"/>
        <path d="M57.61 36.52A26 26 0 0 1 7.57 40.89" fill="none" stroke="#F26B1D" stroke-width="5" stroke-linecap="round"/>
      </g>
      <path fill="${house}" fill-rule="evenodd" d="M18 46.5V31.2L32 18.6l14 12.6v15.3zM27.2 46.5v-6.3a4.8 4.8 0 0 1 9.6 0v6.3z"/>
      <path d="M21 15.5c.45 2.3 1.25 3.1 3.5 3.5-2.25.4-3.05 1.2-3.5 3.5-.45-2.3-1.25-3.1-3.5-3.5 2.25-.4 3.05-1.2 3.5-3.5z" fill="#F26B1D"/>
      ${extra}
    </svg>`;
  // Two stacked copies: white house over the dark login panel, ink house over
  // the app. Both are clipped with the sweep's mask so each pixel matches
  // whatever is behind it.
  const MARK = markSvg('mk-light', '#fff', '') +
    markSvg('mk-dark', '#14204A', `<g class="mark-broom" opacity="0">${BROOM_HANDLE}${BROOM_HEAD}</g>`);
  // Broom box inside the 64-unit mark (matches BROOM's viewBox) and the
  // bristle tip relative to that box's centre, in mark units.
  const BROOM_BOX = { x: 24, y: 6, w: 26, h: 44 };
  const TIP = { x: -3.6, y: 18.5 };
  const LEAN = -38; // degrees: handle leans back while pushing to the right

  // ---------------------------------------------------------------- helpers
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const phase = (t, a, b) => clamp01((t - a) / (b - a));
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutBack = t => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const buzz = p => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) { /* not supported */ } };

  function alphaOf(color) {
    const m = /rgba?\(([^)]+)\)/.exec(color || '');
    if (!m) return 0;
    const p = m[1].split(',').map(s => parseFloat(s));
    return p.length > 3 ? p[3] : 1;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Draws a flat copy of `root` (backgrounds, borders, input values, every
  // word at its real position) at `scale` device pixels per css px.
  function rasterize(root, scale) {
    const box = root.getBoundingClientRect();
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(box.width * scale);
    cv.height = Math.ceil(box.height * scale);
    const ctx = cv.getContext('2d');
    ctx.scale(scale, scale);
    const pageBg = getComputedStyle(document.body).backgroundColor;
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const fontOf = cs => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

    root.querySelectorAll('*').forEach(el => {
      if (!visible(el) || el.closest('[hidden], .sr-only')) return;
      const cs = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      const x = b.left - box.left, y = b.top - box.top;
      const rad = parseFloat(cs.borderTopLeftRadius) || 0;
      if (alphaOf(cs.backgroundColor) > 0 && cs.backgroundColor !== pageBg) {
        ctx.fillStyle = cs.backgroundColor;
        roundRect(ctx, x, y, b.width, b.height, rad);
        ctx.fill();
      }
      const bw = parseFloat(cs.borderTopWidth) || 0;
      if (bw > 0 && alphaOf(cs.borderTopColor) > 0) {
        ctx.strokeStyle = cs.borderTopColor;
        ctx.lineWidth = bw;
        roundRect(ctx, x + bw / 2, y + bw / 2, b.width - bw, b.height - bw, rad);
        ctx.stroke();
      }
      if (el.tagName === 'INPUT') {
        const value = el.type === 'password' ? '•'.repeat(el.value.length) : el.value;
        ctx.font = fontOf(cs);
        ctx.fillStyle = value ? cs.color : '#7D87A6';
        ctx.textBaseline = 'middle';
        ctx.fillText(value || el.placeholder || '', x + bw + parseFloat(cs.paddingLeft), y + b.height / 2);
      }
    });

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || !visible(parent) || parent.closest('[hidden], .sr-only')) continue;
      const cs = getComputedStyle(parent);
      ctx.font = fontOf(cs);
      ctx.fillStyle = cs.color;
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(node.data))) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        if (!r.width) continue;
        ctx.fillText(m[0], r.left - box.left, r.top - box.top + r.height / 2);
      }
    }
    return { canvas: cv, box };
  }

  // ---------------------------------------------------------------- planning
  // Self-contained (no outer references) so the same source runs on the main
  // thread and inside a Web Worker.
  function planLib() {
    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp01 = t => Math.max(0, Math.min(1, t));
    const phase = (t, a, b) => clamp01((t - a) / (b - a));
    const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const easeQuad = t => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
    function hash(x, y) {
      let h = (x * 374761393 + y * 668265263) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }
    function noise(x, y) {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
    }

    // Broom tip x along the sweep (ms since the sweep began): wind-up, push
    // into the pile, step back with a small lift, push everything off screen.
    const SWEEP = { windup: 200, push1: 640, back: 820, end: 1450 };
    function sweepTip(s, g) {
      const a = g.tipStart, b = g.pileCx + 22, c = g.pileCx - 40, d = g.vw + 170;
      if (s < SWEEP.windup) return { x: a - 16 * easeInOut(s / SWEEP.windup), lift: 0, push: false };
      if (s < SWEEP.push1) return { x: lerp(a - 16, b, easeQuad(phase(s, SWEEP.windup, SWEEP.push1))), lift: 0, push: true };
      if (s < SWEEP.back) {
        const q = phase(s, SWEEP.push1, SWEEP.back);
        return { x: lerp(b, c, easeInOut(q)), lift: Math.sin(q * Math.PI) * 20, push: false };
      }
      return { x: lerp(c, d, easeQuad(phase(s, SWEEP.back, SWEEP.end))), lift: 0, push: true };
    }

    // in: { pixels, RW, RH, box, vw, vh, dpr, safe }
    function plan(input) {
      const { pixels: px, RW, RH, box, vw, vh, dpr, safe } = input;
      let opaque = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 40) opaque++;
      if (!opaque) return null;
      const step = Math.max(1, Math.sqrt(opaque / 200000)); // device px between samples
      // Extra grains so the mound has real volume: copies of sampled grains
      // that stay hidden inside the card and break off as it crumbles.
      const DUP = 0.3;

      // 1. Sample the raster.
      let n = 0;
      const cap = Math.ceil(Math.min(opaque, 200000 * 1.1) * 1.05 * (1 + DUP)) + 16;
      const sx = new Float32Array(cap), sy = new Float32Array(cap), sc = new Uint8Array(cap * 3);
      for (let fy = 0; fy < RH; fy += step) {
        const y = Math.floor(fy);
        for (let fx = 0; fx < RW; fx += step) {
          const x = Math.floor(fx), i = (y * RW + x) * 4;
          if (px[i + 3] <= 40 || n >= cap) continue;
          sx[n] = box.left + (x + step / 2) / dpr;
          sy[n] = box.top + (y + step / 2) / dpr;
          sc[n * 3] = px[i]; sc[n * 3 + 1] = px[i + 1]; sc[n * 3 + 2] = px[i + 2];
          n++;
        }
      }

      const n0 = n;
      const dup = new Uint8Array(cap);
      for (let k = 0, m = Math.round(n0 * DUP); k < m && n < cap; k++, n++) {
        const s = Math.floor(Math.random() * n0);
        sx[n] = sx[s] + (Math.random() - 0.5) * 1.5;
        sy[n] = sy[s] + (Math.random() - 0.5) * 1.5;
        sc[n * 3] = sc[s * 3]; sc[n * 3 + 1] = sc[s * 3 + 1]; sc[n * 3 + 2] = sc[s * 3 + 2];
        dup[n] = 1;
      }

      // 2. Ground and the mound's target profile: a rounded, slightly lopsided
      //    and lumpy bump whose area matches the amount of dust.
      const ground = vh - 6 - safe;
      const pileCx = Math.min(vw - 90, Math.max(90, box.left + box.width / 2));
      // Kept well under the broom's height (~24% of the screen) so the broom
      // reads bigger than the mound it sweeps.
      const peak = Math.min(vh * 0.1, 90);
      const sigma = Math.min(72, Math.max(40, box.width * 0.16));
      const cols = Math.ceil(vw) + 4;
      const profile = new Float32Array(cols);
      let area = 0;
      for (let c = 0; c < cols; c++) {
        const d = (c - pileCx) * (c < pileCx ? 1 : 0.93);
        const lump = 0.95 + 0.1 * noise(c / 48, 3.7);
        profile[c] = Math.max(0, peak * Math.exp(-Math.pow(Math.abs(d) / sigma, 2.1) / 2) * lump - 1.5);
        area += profile[c];
      }
      const K = area / n;
      const G = 2200; // px/s²

      // 3. Release times, drag and estimated landing order.
      const rel = new Float32Array(n), drag = new Float32Array(n), seed = new Float32Array(n);
      const fallMs = (h, dr) => 1000 * Math.sqrt(2 * Math.max(8, h) / G) * dr;
      const bucket = new Uint32Array(4096), est = new Uint16Array(n);
      for (let i = 0; i < n; i++) {
        const fy = (sy[i] - box.top) / box.height;
        rel[i] = 220 + fy * 780 + noise(sx[i] / 36, sy[i] / 36) * 300 + Math.random() * 60 + (dup[i] ? 30 + Math.random() * 140 : 0);
        drag[i] = 1.05 + Math.random() * 0.28;
        seed[i] = Math.random() + (dup[i] ? 2 : 0); // copies are flagged with seed >= 2
        est[i] = Math.min(4095, (rel[i] + fallMs(ground - peak * 0.4 - sy[i], drag[i])) | 0);
        bucket[est[i]]++;
      }
      for (let i = 1; i < 4096; i++) bucket[i] += bucket[i - 1];
      const order = new Uint32Array(n);
      for (let i = n - 1; i >= 0; i--) order[--bucket[est[i]]] = i;

      // 4. Grow the mound: at fill fraction f its width is scaled by f^0.3 and
      //    its height by f^0.7 (area ~ f), so it starts as a wide low drift and
      //    swells upward, like dust falling from a wide sheet. Every slot (column, height) therefore has an
      //    exact fill time; grains take the slots in landing order, matched left
      //    to right within small batches so their paths do not cross.
      const sAt = (c, f) => {
        const src = pileCx + (c - pileCx) / Math.pow(f, 0.3), s0 = Math.floor(src);
        if (s0 < 0 || s0 >= cols - 1) return 0;
        return lerp(profile[s0], profile[s0 + 1], src - s0) * Math.pow(f, 0.7);
      };
      const slotC = new Uint16Array(n), slotH = new Float32Array(n), slotF = new Float32Array(n);
      let m = 0, acc = 0;
      for (let c = 0; c < cols && m < n; c++) {
        const before = Math.floor(acc / K);
        acc += profile[c];
        const count = (c === cols - 1 ? n : Math.floor(acc / K)) - before;
        for (let k = 1; k <= count && m < n; k++) {
          const h = k * K;
          let lo = 0.0005, hi = 1;
          for (let it = 0; it < 16; it++) { const mid = (lo + hi) / 2; if (sAt(c, mid) >= h) hi = mid; else lo = mid; }
          slotC[m] = c; slotH[m] = h; slotF[m] = hi; m++;
        }
      }
      for (; m < n; m++) { slotC[m] = Math.round(pileCx); slotH[m] = peak; slotF[m] = 1; }
      const fb = new Uint32Array(8193), slotOrder = new Uint32Array(n);
      for (let s = 0; s < n; s++) fb[Math.min(8192, (slotF[s] * 8192) | 0)]++;
      for (let i = 1; i < 8193; i++) fb[i] += fb[i - 1];
      for (let s = n - 1; s >= 0; s--) slotOrder[--fb[Math.min(8192, (slotF[s] * 8192) | 0)]] = s;

      const lx = new Float32Array(n), ly = new Float32Array(n), hAt = new Float32Array(n), col = new Uint16Array(n);
      const H = new Float32Array(cols);
      const BATCH = 1500;
      for (let j0 = 0; j0 < n; j0 += BATCH) {
        const j1 = Math.min(n, j0 + BATCH);
        const gs = Array.from(order.subarray(j0, j1)).sort((p, q) => sx[p] - sx[q]);
        const ss = Array.from(slotOrder.subarray(j0, j1)).sort((p, q) => slotC[p] - slotC[q]);
        for (let k = 0; k < gs.length; k++) {
          const i = gs[k], s = ss[k], c = slotC[s];
          col[i] = c;
          hAt[i] = slotH[s];
          lx[i] = c + Math.random();
          ly[i] = ground - slotH[s] + Math.random() * K;
          H[c] = Math.max(H[c], slotH[s]);
        }
      }
      let pileL = cols, pileR = 0;
      for (let c = 0; c < cols; c++) if (H[c] > 1) { pileL = Math.min(pileL, c); pileR = Math.max(pileR, c); }
      // Far enough right that the leaning broom stays fully on screen.
      const tipStart = Math.max(pileL - 8, vw * 0.22, 60);
      const g = { vw, vh, pileCx, tipStart };

      // 5. Shading over the smoothed surface, dust colours, sweep hits.
      const Hs = new Float32Array(cols);
      for (let c = 0; c < cols; c++) {
        let s = 0, w = 0;
        for (let k = -9; k <= 9; k++) { const cc = c + k; if (cc >= 0 && cc < cols) { s += H[cc]; w++; } }
        Hs[c] = s / w;
      }
      const LX = -0.55, LY = 0.83; // light from the upper left
      const TS = 4, steps = Math.ceil(SWEEP.end / TS) + 1;
      const tipX = new Float32Array(steps), tipV = new Float32Array(steps);
      for (let k = 0; k < steps; k++) tipX[k] = sweepTip(k * TS, g).x;
      for (let k = 0; k < steps; k++) tipV[k] = (tipX[Math.min(steps - 1, k + 1)] - tipX[Math.max(0, k - 1)]) / (2 * TS / 1000);
      const k1a = Math.ceil(SWEEP.windup / TS), k1b = Math.floor(SWEEP.push1 / TS);
      const k2a = Math.ceil(SWEEP.back / TS), k2b = steps - 1;
      const firstReach = (x, ka, kb) => {
        if (tipX[ka] >= x) return ka;
        if (tipX[kb] < x) return -1;
        let lo = ka, hi = kb;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tipX[m] >= x) hi = m; else lo = m; }
        return hi;
      };

      const colors = new Uint8Array(n * 8);
      const geo = new Float32Array(n * 10);
      let maxLand = 0, minLand = 1e9;
      for (let i = 0; i < n; i++) {
        const c = col[i];
        const slope = (Hs[Math.min(cols - 1, c + 3)] - Hs[Math.max(0, c - 3)]) / 6;
        const nl = Math.hypot(slope, 1);
        const lambert = Math.max(0, (-slope / nl) * LX + (1 / nl) * LY);
        const depth = H[c] - hAt[i];
        let shade = (0.7 + 0.42 * lambert) * (1 - 0.3 * clamp01(depth / (peak * 0.35)));
        shade *= 0.9 + Math.random() * 0.2;
        const warm = Math.random() * 12, l = (Math.random() - 0.5) * 22;
        colors[i * 8] = sc[i * 3]; colors[i * 8 + 1] = sc[i * 3 + 1]; colors[i * 8 + 2] = sc[i * 3 + 2]; colors[i * 8 + 3] = 255;
        colors[i * 8 + 4] = Math.max(0, Math.min(255, (214 + l + warm) * shade));
        colors[i * 8 + 5] = Math.max(0, Math.min(255, (192 + l) * shade));
        colors[i * 8 + 6] = Math.max(0, Math.min(255, (156 + l * 0.9 - warm) * shade));
        colors[i * 8 + 7] = 255;

        const D = fallMs(ly[i] - sy[i], drag[i]);
        maxLand = Math.max(maxLand, rel[i] + D);
        minLand = Math.min(minLand, rel[i] + D);

        let k = lx[i] <= tipX[k1b] ? firstReach(lx[i], k1a, k1b) : firstReach(lx[i], k2a, k2b);
        if (k < 0) k = k2b;
        const speed = Math.max(320, tipV[k]);
        const buried = clamp01((ground - ly[i]) / Math.max(1, peak));
        const o = i * 10;
        geo[o] = sx[i]; geo[o + 1] = sy[i]; geo[o + 2] = lx[i]; geo[o + 3] = ly[i];
        geo[o + 4] = rel[i]; geo[o + 5] = D; geo[o + 6] = k * TS; geo[o + 7] = seed[i];
        geo[o + 8] = speed * (0.45 + Math.random() * 1.0);
        geo[o + 9] = -(60 + Math.random() * 360) * (0.35 + buried * 0.9);
      }

      // 6. Dust puffs: soft clouds where grains land and where the broom hits.
      const PUFFS_LAND = 420, PUFFS_SWEEP = 760;
      const puffs = new Float32Array((PUFFS_LAND + PUFFS_SWEEP) * 10);
      for (let j = 0; j < PUFFS_LAND; j++) {
        const i = order[Math.floor(Math.random() * n)], o = j * 10;
        puffs[o] = lx[i]; puffs[o + 1] = ly[i]; puffs[o + 2] = geo[i * 10 + 4] + geo[i * 10 + 5]; puffs[o + 3] = 0;
        puffs[o + 4] = (Math.random() - 0.5) * 70; puffs[o + 5] = -15 - Math.random() * 35;
        puffs[o + 6] = 3; puffs[o + 7] = 12 + Math.random() * 18;
        puffs[o + 8] = 900 + Math.random() * 700; puffs[o + 9] = 0.07 + Math.random() * 0.06;
      }
      for (let j = 0; j < PUFFS_SWEEP; j++) {
        const i = Math.floor(Math.random() * n), o = (PUFFS_LAND + j) * 10, a = i * 10;
        puffs[o] = lx[i]; puffs[o + 1] = ly[i] - Math.random() * 6; puffs[o + 2] = geo[a + 6]; puffs[o + 3] = 1;
        puffs[o + 4] = geo[a + 8] * 0.32; puffs[o + 5] = geo[a + 9] * 0.32 - 30;
        puffs[o + 6] = 5; puffs[o + 7] = 22 + Math.random() * 34;
        puffs[o + 8] = 1000 + Math.random() * 900; puffs[o + 9] = 0.09 + Math.random() * 0.09;
      }

      return {
        vw, vh, dpr, n, geo, colors, puffs, puffCount: PUFFS_LAND + PUFFS_SWEEP,
        restSize: Math.max(1, Math.ceil(step)), cardBox: box, ground, pileCx, tipStart,
        pileLeft: pileL, pileRight: pileR, peak, minLand, maxLand, g
      };
    }

    return { plan, sweepTip, SWEEP };
  }

  const LIB = planLib();
  const SWEEP = LIB.SWEEP;
  const sweepTip = LIB.sweepTip;

  // ---------------------------------------------------------------- prepare
  let glOk = null;
  function webglAvailable() {
    if (glOk !== null) return glOk;
    try { glOk = !!document.createElement('canvas').getContext('webgl'); } catch (_) { glOk = false; }
    return glOk;
  }

  let worker = null;
  function getWorker() {
    if (worker !== null) return worker;
    try {
      const src = `const LIB = (${planLib.toString()})();
        onmessage = e => {
          const r = LIB.plan(e.data.input);
          postMessage({ id: e.data.id, r }, r ? [r.geo.buffer, r.colors.buffer, r.puffs.buffer] : []);
        };`;
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    } catch (_) { worker = false; }
    return worker;
  }
  let jobId = 0;
  function runPlan(input) {
    const w = getWorker();
    if (!w) return Promise.resolve(LIB.plan(input));
    const id = ++jobId;
    return new Promise(resolve => {
      const onMsg = e => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', onMsg);
        resolve(e.data.r);
      };
      w.addEventListener('message', onMsg);
      w.addEventListener('error', () => resolve(LIB.plan(input)), { once: true });
      w.postMessage({ id, input }, [input.pixels.buffer]);
    });
  }

  // What the card currently shows; a cached plan is reused only if it matches.
  const signature = card => `${window.innerWidth}x${window.innerHeight}|` +
    [...card.querySelectorAll('input')].map(i => i.value).join('\u0001');
  let cached = null;

  // Rasterizes the card (main thread, needs the DOM) and plans every grain in
  // a worker. Resolves to null when the animation should not run.
  function prepare(card) {
    if (!card || Motion.reduced() || !webglAvailable()) return Promise.resolve(null);
    const key = signature(card);
    if (cached && cached.key === key) return cached.promise;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { canvas, box } = rasterize(card, dpr);
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0;
    const input = {
      pixels, RW: canvas.width, RH: canvas.height, dpr, safe,
      box: { left: box.left, top: box.top, width: box.width, height: box.height },
      vw: window.innerWidth, vh: window.innerHeight
    };
    const promise = runPlan(input).catch(() => null);
    cached = { key, promise };
    return promise;
  }

  // Plans ahead while the user types, so pressing "Ingresar" starts at once.
  function warm(card) {
    let timer = 0;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { try { prepare(card); } catch (_) { /* planned again on submit */ } }, 350);
    };
    card.addEventListener('input', schedule);
    window.addEventListener('resize', () => { cached = null; schedule(); });
  }

  // ---------------------------------------------------------------- WebGL
  const GRAIN_VS = `
    precision highp float;
    attribute vec4 aA;   // origin.xy, land.xy (css px)
    attribute vec4 aB;   // release, fall duration, sweep hit (ms), seed
    attribute vec2 aV;   // velocity after the hit (px/s)
    attribute vec4 aC;   // original colour
    attribute vec4 aD;   // dust colour
    uniform vec2 uView;
    uniform float uT, uS, uRest, uBreath;
    uniform vec2 uCardC;
    varying vec4 vCol;
    vec2 turb(vec2 p, float t) {
      return vec2(sin(p.y * 1.7 + t * 1.3 + cos(p.x * 1.1 + t * 0.7)),
                  cos(p.x * 1.5 - t * 1.1 + sin(p.y * 0.9 - t * 0.5)));
    }
    void main() {
      vec2 o = aA.xy, l = aA.zw;
      float sd = aB.w;
      float tr = uT - aB.x;
      float grain = 1.0 + 1.5 * fract(sd * 91.7);
      vec2 p; float size; vec3 col; float a = 1.0;
      if (tr < 0.0) {
        // Still part of the card; trembles just before crumbling.
        float pre = clamp(1.0 + tr / 170.0, 0.0, 1.0);
        p = uCardC + (o - uCardC) * uBreath
          + pre * pre * 0.8 * vec2(sin(uT * 0.08 + sd * 40.0), cos(uT * 0.1 + sd * 31.0));
        size = uRest; col = aC.rgb;
        if (sd >= 2.0) a = 0.0; // a copy: hidden until it breaks off
      } else if (tr < aB.y) {
        float u = tr / aB.y;
        float lift = 0.15 + 0.3 * fract(sd * 13.1);
        vec2 base = vec2(mix(o.x, l.x, smoothstep(0.0, 0.75, u)), mix(o.y, l.y, u * u * (1.0 + lift) - lift * u));
        p = base + sin(3.14159 * min(1.0, u * 1.25)) * turb(base * 0.011 + sd * 9.0, uT * 0.0011) * (16.0 + 30.0 * fract(sd * 7.3));
        col = mix(aC.rgb, aD.rgb, smoothstep(sd >= 2.0 ? 0.0 : 0.03, sd >= 2.0 ? 0.2 : 0.5, u));
        size = mix(uRest, grain, smoothstep(0.0, 0.18, u));
      } else {
        p = l; col = aD.rgb; size = grain;
        if (uS >= aB.z) {
          float tau = (uS - aB.z) / 1000.0;
          float e = exp(-2.0 * tau);
          p = l + aV * (1.0 - e) / 2.0 + vec2(0.0, 230.0 * tau * tau);
          p += turb(p * 0.008 + sd * 5.0, uT * 0.0015) * tau * 70.0;
          float life = 0.55 + 0.8 * fract(sd * 17.3);
          a = clamp(1.0 - tau / life, 0.0, 1.0);
          a *= a;
          size = grain * (1.0 + tau * 1.3);
          col = mix(col, vec3(0.88, 0.83, 0.74), clamp(tau * 1.6, 0.0, 1.0));
        }
      }
      if (a <= 0.003) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }
      gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
      gl_PointSize = size;
      vCol = vec4(col * a, a);
    }`;
  const GRAIN_FS = `
    precision mediump float;
    varying vec4 vCol;
    void main() { gl_FragColor = vCol; }`;
  const PUFF_VS = `
    precision highp float;
    attribute vec4 aP;   // x, y, start (ms), clock (0 main, 1 sweep)
    attribute vec4 aQ;   // vx, vy, r0, r1
    attribute vec2 aR;   // life (ms), peak alpha
    uniform vec2 uView;
    uniform float uT, uS, uDpr, uMaxSize;
    varying float vA;
    void main() {
      float clock = aP.w < 0.5 ? uT : uS;
      float tau = (clock - aP.z) / aR.x;
      if (clock < -1.0 || tau < 0.0 || tau > 1.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
      float s = tau * aR.x / 1000.0;
      vec2 p = aP.xy + aQ.xy * (1.0 - exp(-1.8 * s)) / 1.8;
      float r = mix(aQ.z, aQ.w, 1.0 - (1.0 - tau) * (1.0 - tau));
      vA = aR.y * smoothstep(0.0, 0.12, tau) * (1.0 - tau);
      gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
      gl_PointSize = min(uMaxSize, r * 2.0 * uDpr);
    }`;
  const PUFF_FS = `
    precision mediump float;
    varying float vA;
    void main() {
      vec2 d = gl_PointCoord - 0.5;
      float q = 1.0 - dot(d, d) * 4.0;
      if (q <= 0.0) discard;
      float a = vA * q * q;
      gl_FragColor = vec4(vec3(0.85, 0.78, 0.66) * a, a);
    }`;

  function program(gl, vs, fs) {
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = {};
    const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < na; i++) { const a = gl.getActiveAttrib(p, i); loc[a.name] = gl.getAttribLocation(p, a.name); }
    const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const u = gl.getActiveUniform(p, i); loc[u.name] = gl.getUniformLocation(p, u.name); }
    return { p, loc };
  }

  function createRenderer(canvas, prep) {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) return null;
    const grains = program(gl, GRAIN_VS, GRAIN_FS);
    const puffs = program(gl, PUFF_VS, PUFF_FS);
    const geoBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, geoBuf);
    gl.bufferData(gl.ARRAY_BUFFER, prep.geo, gl.STATIC_DRAW);
    const colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, prep.colors, gl.STATIC_DRAW);
    const puffBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, puffBuf);
    gl.bufferData(gl.ARRAY_BUFFER, prep.puffs, gl.STATIC_DRAW);
    const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;
    const cardC = [prep.cardBox.left + prep.cardBox.width / 2, prep.cardBox.top + prep.cardBox.height / 2];

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    const attr = (loc, buf, size, type, norm, stride, offset) => {
      if (loc === undefined || loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, norm, stride, offset);
    };
    const disableAll = () => { for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i); };

    return {
      draw(t, s, breath) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        const G = grains.loc;
        gl.useProgram(grains.p);
        disableAll();
        attr(G.aA, geoBuf, 4, gl.FLOAT, false, 40, 0);
        attr(G.aB, geoBuf, 4, gl.FLOAT, false, 40, 16);
        attr(G.aV, geoBuf, 2, gl.FLOAT, false, 40, 32);
        attr(G.aC, colBuf, 4, gl.UNSIGNED_BYTE, true, 8, 0);
        attr(G.aD, colBuf, 4, gl.UNSIGNED_BYTE, true, 8, 4);
        gl.uniform2f(G.uView, prep.vw, prep.vh);
        gl.uniform1f(G.uT, t);
        gl.uniform1f(G.uS, s);
        gl.uniform1f(G.uRest, prep.restSize);
        gl.uniform1f(G.uBreath, breath);
        gl.uniform2f(G.uCardC, cardC[0], cardC[1]);
        gl.drawArrays(gl.POINTS, 0, prep.n);

        const P = puffs.loc;
        gl.useProgram(puffs.p);
        disableAll();
        attr(P.aP, puffBuf, 4, gl.FLOAT, false, 40, 0);
        attr(P.aQ, puffBuf, 4, gl.FLOAT, false, 40, 16);
        attr(P.aR, puffBuf, 2, gl.FLOAT, false, 40, 32);
        gl.uniform2f(P.uView, prep.vw, prep.vh);
        gl.uniform1f(P.uT, t);
        gl.uniform1f(P.uS, s);
        gl.uniform1f(P.uDpr, prep.dpr);
        gl.uniform1f(P.uMaxSize, maxPoint);
        gl.drawArrays(gl.POINTS, 0, prep.puffCount);
      },
      dispose() {
        [geoBuf, colBuf, puffBuf].forEach(b => gl.deleteBuffer(b));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    };
  }

  // ---------------------------------------------------------------- play
  function plainExit({ viewLogin, startApp, onReveal, onDone }) {
    const end = () => {
      onReveal();
      if (Motion.reduced()) { onDone(); return; }
      viewLogin.style.transition = 'opacity 260ms ease';
      viewLogin.style.opacity = '0';
      setTimeout(() => { viewLogin.style.transition = viewLogin.style.opacity = ''; onDone(); }, 280);
    };
    startApp().then(end, end);
  }

  let playing = false;
  function play(prep, opts) {
    // Never run two transitions on top of each other.
    if (playing) return;
    playing = true;
    const { card, mark, brand, viewLogin, startApp, onReveal = () => {} } = opts;
    const onDone = () => { playing = false; opts.onDone(); };
    const o = { ...opts, onReveal, onDone };
    if (!prep || prep.vw !== window.innerWidth || prep.vh !== window.innerHeight) return plainExit(o);

    const { vw, vh, dpr, ground, pileCx, tipStart } = prep;
    const markRect = mark.getBoundingClientRect();
    const brandRect = brand.getBoundingClientRect();
    const scrollY = window.scrollY;

    // ---- stage
    const stage = document.createElement('div');
    stage.className = 'login-stage';
    stage.innerHTML = `<canvas></canvas><div class="stage-shadow"></div><div class="stage-mark">${MARK}</div><div class="stage-broom">${BROOM}</div><p class="stage-skip">Tocá para saltear</p>`;
    const canvas = stage.querySelector('canvas');
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    let gfx;
    try { gfx = createRenderer(canvas, prep); } catch (_) { gfx = null; }
    if (!gfx) return plainExit(o);
    document.body.appendChild(stage);

    const markEl = stage.querySelector('.stage-mark');
    const markBroom = markEl.querySelector('.mark-broom');
    const rings = [...markEl.querySelectorAll('.ring')];
    const mkLight = markEl.querySelector('.mk-light'), mkDark = markEl.querySelector('.mk-dark');
    const broomEl = stage.querySelector('.stage-broom');
    const broomHead = broomEl.querySelector('.b-head');
    const skipEl = stage.querySelector('.stage-skip');
    const shadowEl = stage.querySelector('.stage-shadow');
    const setMask = (el, v) => { el.style.webkitMaskImage = el.style.maskImage = v; };
    setMask(mkDark, 'linear-gradient(#0000, #0000)');

    // ---- timeline (ms since start)
    const sweepAt = Math.max(1750, prep.maxLand + 120);
    const T = {
      breath: [0, 220], grow: [120, 1450], ring: [180, 1900],
      wiggle: [sweepAt - 1300, sweepAt - 1050], fly: [sweepAt - 1050, sweepAt - 180], squash: [sweepAt - 180, sweepAt]
    };
    const LAND_AT = SWEEP.end - 260, LAND_DUR = 820;

    // ---- mark geometry
    const bigSize = Math.min(168, Math.max(120, Math.min(vw, brandRect.width) * 0.42));
    const bigUnit = bigSize / 64;
    const brandBottom = Math.min(vh, brandRect.bottom);
    const markTo = {
      cx: brandRect.left + brandRect.width / 2,
      cy: Math.max(bigSize / 2 + 24, Math.min(brandBottom - bigSize / 2 - 24, (brandRect.top + brandBottom) / 2))
    };
    const markFrom = { cx: markRect.left + markRect.width / 2, cy: markRect.top + markRect.height / 2, size: markRect.width };
    markEl.style.width = markEl.style.height = bigSize + 'px';
    const broomW = BROOM_BOX.w * bigUnit, broomH = BROOM_BOX.h * bigUnit;
    broomEl.style.width = broomW + 'px';
    broomEl.style.height = broomH + 'px';
    const broomBig = Math.min(2.4, (vh * 0.24) / broomH);
    const halfBase = Math.max(40, (prep.pileRight - prep.pileLeft) / 2);
    shadowEl.style.cssText = `left:${pileCx - halfBase * 1.2}px;top:${ground - 9}px;width:${halfBase * 2.4}px;height:18px;opacity:0`;

    let landTarget = null, appMark = null;

    function markPose(t, s) {
      const g = phase(t, T.grow[0], T.grow[1]);
      const pg = easeInOut(g);
      let cx = lerp(markFrom.cx, markTo.cx, pg), cy = lerp(markFrom.cy, markTo.cy, pg);
      let size = lerp(markFrom.size, bigSize, easeOutBack(g));
      const br = phase(t, T.breath[0], T.breath[1]);
      size *= 1 - 0.08 * Math.sin(br * Math.PI);
      let broomIn = 0;
      if (s >= LAND_AT && landTarget) {
        const q = phase(s, LAND_AT, LAND_AT + LAND_DUR);
        cx = lerp(markTo.cx, landTarget.cx, easeInOut(q));
        cy = lerp(markTo.cy, landTarget.cy, easeOut(q));
        size = lerp(bigSize, landTarget.size, easeOut(q));
        broomIn = phase(q, 0.5, 0.92);
      }
      return { cx, cy, size, broomIn };
    }

    function tipOffset(rot, sc) {
      const a = rot * Math.PI / 180, u = bigUnit * sc;
      return { x: (TIP.x * Math.cos(a) - TIP.y * Math.sin(a)) * u, y: (TIP.x * Math.sin(a) + TIP.y * Math.cos(a)) * u };
    }
    const startOff = tipOffset(LEAN, broomBig);
    const restCenter = { x: tipStart - startOff.x, y: ground - 3 - startOff.y };

    // Bristle spring.
    let bend = 0, bendV = 0, lastTip = tipStart, tipVel = 0;

    function broomPose(t, s, m, dt) {
      const unit = m.size / 64;
      const homeX = m.cx - m.size / 2 + (BROOM_BOX.x + BROOM_BOX.w / 2) * unit;
      const homeY = m.cy - m.size / 2 + (BROOM_BOX.y + BROOM_BOX.h / 2) * unit;
      const homeS = unit / bigUnit;
      let pose;
      if (t < T.fly[0]) {
        const w = phase(t, T.wiggle[0], T.wiggle[1]);
        const rot = Math.sin(w * Math.PI * 3) * 9 * Math.sin(w * Math.PI);
        pose = { cx: homeX, cy: homeY - Math.sin(w * Math.PI) * 3 * unit, rot, sx: homeS, sy: homeS, tip: null };
      } else if (s < 0) {
        const p = phase(t, T.fly[0], T.fly[1]), e = easeInOut(p);
        const ctrlX = lerp(homeX, restCenter.x, 0.5) + vw * 0.1;
        const ctrlY = Math.min(homeY, restCenter.y) - vh * 0.08;
        const cx = (1 - e) * (1 - e) * homeX + 2 * (1 - e) * e * ctrlX + e * e * restCenter.x;
        const cy = (1 - e) * (1 - e) * homeY + 2 * (1 - e) * e * ctrlY + e * e * restCenter.y;
        const sc = lerp(homeS, broomBig, easeOut(p));
        // Lands with a squash, then breathes while waiting for the app.
        const q = phase(t, T.squash[0], T.squash[1]);
        const squash = Math.sin(q * Math.PI) * 0.09;
        const idle = t > T.squash[1] ? Math.sin((t - T.squash[1]) / 260) * 1.5 : 0;
        pose = { cx, cy: cy - idle, rot: (360 + LEAN) * e, sx: sc * (1 + squash), sy: sc * (1 - squash), tip: null };
      } else {
        const tp = sweepTip(s, prep.g);
        if (dt > 0) tipVel = lerp(tipVel, (tp.x - lastTip) / dt, 0.4);
        lastTip = tp.x;
        const rot = 360 + LEAN - Math.max(-1, Math.min(1, tipVel / 1500)) * 13;
        const off = tipOffset(rot, broomBig);
        pose = { cx: tp.x - off.x, cy: ground - 3 - tp.lift - off.y, rot, sx: broomBig, sy: broomBig, tip: tp };
      }
      // Bristles trail behind the motion and spring back.
      const target = -Math.max(-1, Math.min(1, tipVel / 1300)) * 24;
      if (dt > 0) {
        bendV += ((target - bend) * 170 - bendV * 15) * dt;
        bend += bendV * dt;
      }
      return pose;
    }

    // ---- frame state
    const t0 = performance.now();
    let sweepStart = -1, appReady = false, finished = false, revealed = false, edge = -1e9, cleared = 0;
    const fired = new Set();
    const once = (key, fn) => { if (!fired.has(key)) { fired.add(key); fn(); } };
    const brandWords = [...brand.querySelectorAll('.login-brand-word, .login-brand-line')];

    function reveal() {
      if (revealed) return;
      revealed = true;
      skipEl.style.opacity = '0';
      onReveal();
    }

    function render(t, dt) {
      const s = sweepStart >= 0 ? t - sweepStart : -1e6;
      const m = markPose(t, s);
      markEl.style.transform = `translate3d(${m.cx - bigSize / 2}px, ${m.cy - bigSize / 2}px, 0) scale(${m.size / bigSize})`;
      const ringRot = 360 * easeInOut(phase(t, T.ring[0], T.ring[1]));
      rings.forEach(r => r.setAttribute('transform', `rotate(${ringRot.toFixed(2)} 32 32)`));
      if (m.broomIn > 0) markBroom.setAttribute('opacity', m.broomIn.toFixed(3));

      const b = broomPose(t, s, m, dt);
      broomEl.style.transform = `translate3d(${b.cx - broomW / 2}px, ${b.cy - broomH / 2}px, 0) rotate(${b.rot}deg) scale(${b.sx}, ${b.sy})`;
      broomHead.setAttribute('transform', `translate(36 36) skewX(${bend.toFixed(2)}) translate(-36 -36)`);
      broomEl.style.opacity = s > SWEEP.end ? '0' : '1';

      if (b.tip) {
        // The reveal wipes in from the left and catches up with the broom.
        const ramp = easeInOut(phase(s, SWEEP.windup, SWEEP.windup + 650));
        const target = b.tip.push ? lerp(-110, b.tip.x - 24, ramp) : edge;
        if (target > edge) {
          edge = target;
          viewLogin.style.webkitMaskImage = viewLogin.style.maskImage = `linear-gradient(90deg, transparent ${edge - 110}px, #000 ${edge}px)`;
        }
        if (b.tip.push) cleared = Math.max(cleared, clamp01((b.tip.x - prep.pileLeft) / Math.max(1, prep.pileRight - prep.pileLeft)));
      }
      if (s >= SWEEP.end) { viewLogin.style.visibility = 'hidden'; edge = Math.max(edge, vw * 4); }
      if (edge > -1e8) {
        const sc = m.size / bigSize;
        const a = (edge - 110 - m.cx) / sc + bigSize / 2, c = (edge - m.cx) / sc + bigSize / 2;
        setMask(mkLight, `linear-gradient(90deg, transparent ${a}px, #000 ${c}px)`);
        setMask(mkDark, `linear-gradient(90deg, #000 ${a}px, transparent ${c}px)`);
      }
      shadowEl.style.opacity = (phase(t, prep.minLand, prep.maxLand) * (1 - cleared) * 0.9).toFixed(3);

      // Haptics on the beats.
      if (t >= T.squash[0]) once('land', () => buzz(12));
      if (s >= SWEEP.windup) once('push1', () => buzz(18));
      if (s >= SWEEP.back) once('push2', () => buzz(22));

      const breath = 1 - 0.015 * Math.sin(phase(t, T.breath[0], T.breath[1]) * Math.PI);
      gfx.draw(t, s, breath);
    }

    function finish() {
      if (finished) return;
      finished = true;
      reveal();
      gfx.dispose();
      stage.remove();
      viewLogin.classList.remove('is-leaving');
      ['top', 'webkitMaskImage', 'maskImage', 'visibility'].forEach(k => { viewLogin.style[k] = ''; });
      card.style.visibility = '';
      mark.style.visibility = '';
      if (appMark) appMark.style.visibility = '';
      brandWords.forEach(el => { el.style.transition = ''; el.style.opacity = ''; });
      onDone();
    }

    // Freeze the login view on top of the app and swap the card for its
    // particles in the same frame.
    viewLogin.classList.add('is-leaving');
    viewLogin.style.top = (-scrollY) + 'px';
    window.scrollTo(0, 0);
    render(0, 0);
    card.style.visibility = 'hidden';
    mark.style.visibility = 'hidden';
    brandWords.forEach(el => { el.style.transition = 'opacity 500ms ease'; el.style.opacity = '0'; });

    startApp().then(() => { appReady = true; }, () => { appReady = true; });
    stage.addEventListener('pointerdown', () => { if (appReady) finish(); });

    Motion.onFrame((now, dt) => {
      if (finished) return false;
      const t = now - t0;
      if (sweepStart < 0 && t >= sweepAt && appReady) {
        sweepStart = t;
        reveal();
        appMark = [...document.querySelectorAll('#view-app .brand-mark')].find(el => el.getBoundingClientRect().width > 0) || null;
        if (appMark) {
          const r = appMark.getBoundingClientRect();
          landTarget = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, size: r.width };
          appMark.style.visibility = 'hidden';
        }
      }
      render(t, dt || 1 / 60);
      if (sweepStart >= 0 && t - sweepStart >= LAND_AT + LAND_DUR) { finish(); return false; }
      return true;
    });
  }

  window.LoginTransition = { prepare, warm, play };
})();
