/* Deterministic frame renderer for Flyby's marketing videos.
   Every visible value is a pure function of t (seconds); renderAt(t) is async
   only so newly shown images can decode before the screenshot. */
(() => {
  const D = window.__FLYBY_DATA__;
  const META = D.meta;
  const FPS = D.fps;
  const P = new URLSearchParams(location.search);
  const MODE = P.get("mode") || "howto";
  const LAYOUT = P.get("layout") || "land";
  const W = LAYOUT === "land" ? 1920 : 1080;
  const H = LAYOUT === "land" ? 1080 : 1920;
  const IS_LAND = LAYOUT === "land";
  document.body.classList.add(`layout-${LAYOUT}`, `mode-${MODE}`);

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const easeOutCubic = (u) => 1 - (1 - clamp(u)) ** 3;
  const easeInCubic = (u) => clamp(u) ** 3;
  const easeInOutCubic = (u) => {
    const x = clamp(u);
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  };
  const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u));
  const easeOutBack = (u, s = 1.70158) => {
    const x = clamp(u) - 1;
    return 1 + (s + 1) * x ** 3 + s * x ** 2;
  };
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const pad = (n) => String(n).padStart(3, "0");
  const assetUrl = (rel) => `../assets/${rel}`;

  const stage = $("#stage");
  const appEl = $("#app");
  const appImg = $("#appImg");
  const hookEl = $("#howtoHook");
  const endEl = $("#howtoEnd");
  const captionEl = $("#caption");
  const cursorEl = $("#cursor");
  const rippleEl = $("#cursorRipple");
  const playGlyphEl = $("#playGlyph");
  const flashEl = $("#flash");
  const reelFullEl = $("#reelFull");
  const reelFullImg = $("#reelFullImg");
  const reelScrimEl = $("#reelScrim");
  const hypeRoot = $("#hypeRoot");

  async function setImg(el, rel) {
    if (el.dataset.asset === rel) return;
    el.dataset.asset = rel;
    const url = assetUrl(rel);
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      el.onload = done;
      el.onerror = done;
      el.src = url;
      if (el.complete && el.naturalWidth > 0) done();
    });
    try {
      await el.decode();
    } catch {
      /* decode is best effort; rAF wait below still lets layout settle */
    }
  }

  const BRAND_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z"/></svg>`;
  const brandHTML = () =>
    `<div class="brand-badge">${BRAND_SVG}</div><div class="brand-word">flyby<i>.</i></div>`;

  // ── Geometry helpers ─────────────────────────────────────────────────────
  function bezier(p0, p1, p2, p3, u) {
    const v = 1 - u;
    const a = v * v * v;
    const b = 3 * v * v * u;
    const c = 3 * v * u * u;
    const d = u * u * u;
    return {
      x: a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      y: a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    };
  }
  function bezierTangent(p0, p1, p2, p3, u) {
    const v = 1 - u;
    return {
      x: 3 * v * v * (p1[0] - p0[0]) + 6 * v * u * (p2[0] - p1[0]) + 3 * u * u * (p3[0] - p2[0]),
      y: 3 * v * v * (p1[1] - p0[1]) + 6 * v * u * (p2[1] - p1[1]) + 3 * u * u * (p3[1] - p2[1]),
    };
  }
  function pathD(p0, p1, p2, p3) {
    return `M ${p0[0]} ${p0[1]} C ${p1[0]} ${p1[1]} ${p2[0]} ${p2[1]} ${p3[0]} ${p3[1]}`;
  }

  function sampleCursor(keys, t) {
    if (t <= keys[0][0]) return { x: keys[0][1], y: keys[0][2] };
    const last = keys[keys.length - 1];
    if (t >= last[0]) return { x: last[1], y: last[2] };
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (t >= a[0] && t <= b[0]) {
        const u = easeInOutCubic((t - a[0]) / (b[0] - a[0]));
        return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u) };
      }
    }
    return { x: last[1], y: last[2] };
  }

  function clickAmount(t, clicks) {
    let press = 0;
    for (const c of clicks) {
      const d = Math.abs(t - c);
      if (d < 0.09) press = Math.max(press, 1 - d / 0.09);
    }
    return press;
  }
  function rippleAmount(t, clicks) {
    for (const c of clicks) {
      const d = t - c;
      if (d >= 0 && d <= 0.44) return d / 0.44;
    }
    return null;
  }

  // ── Cursor ───────────────────────────────────────────────────────────────
  function updateCursor(t, x, y, scale, clicks, opacity = 1) {
    if (opacity <= 0.001) {
      cursorEl.style.display = "none";
      return;
    }
    cursorEl.style.display = "block";
    const press = clickAmount(t, clicks);
    const s = scale * (1 - 0.14 * press);
    cursorEl.style.opacity = String(opacity);
    cursorEl.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${s.toFixed(3)})`;
    const rp = rippleAmount(t, clicks);
    if (rp === null) {
      rippleEl.style.opacity = "0";
    } else {
      rippleEl.style.opacity = String((1 - rp) ** 2 * 0.92);
      rippleEl.style.transform = `translate(-50%, -50%) scale(${(0.35 + rp * 4.6).toFixed(3)})`;
    }
  }

  // ── Play/pause glyph ─────────────────────────────────────────────────────
  playGlyphEl.innerHTML = `<svg viewBox="0 0 38 38" width="100%" height="100%" aria-hidden="true">
    <circle cx="19" cy="19" r="18" fill="#ff5238" stroke="#11234a" stroke-width="2"/>
    <rect x="10.2" y="7.8" width="6" height="22.4" rx="1.8" fill="#fffdf7"/>
    <rect x="21.8" y="7.8" width="6" height="22.4" rx="1.8" fill="#fffdf7"/>
  </svg>`;
  function updatePlayGlyph(visible, cx, cy, scale) {
    if (!visible) {
      playGlyphEl.style.display = "none";
      return;
    }
    const size = 38 * scale;
    playGlyphEl.style.display = "block";
    playGlyphEl.style.left = `${(cx - 19 * scale).toFixed(2)}px`;
    playGlyphEl.style.top = `${(cy - 19 * scale).toFixed(2)}px`;
    playGlyphEl.style.width = `${size.toFixed(2)}px`;
    playGlyphEl.style.height = `${size.toFixed(2)}px`;
  }

  // ── How-to hook ──────────────────────────────────────────────────────────
  const HOOK_ARC = IS_LAND
    ? [
        [-80, 1020],
        [420, 910],
        [960, 680],
        [1990, 545],
      ]
    : [
        [-70, 1690],
        [320, 1370],
        [740, 1660],
        [1150, 1320],
      ];

  function buildHook() {
    hookEl.innerHTML = `
      <div class="hook-bg">
        <div class="sun-halo"></div>
        <div class="sun-disc"></div>
        <div class="dotgrid"></div>
        <svg class="hook-arc" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${pathD(...HOOK_ARC)}"/></svg>
        <div class="hook-plane"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z"/></svg></div>
      </div>
      <div class="hook-brand brand">${brandHTML()}</div>
      <div class="hook-ticket">HOW IT WORKS · 14 SEC</div>
      <div class="hook-copy">
        <h1 class="hook-title"><span class="ht a">Trips</span><span class="ht b">→</span><br class="port-only" /><span class="ht c">Reels</span></h1>
        <p class="hook-sub">Turn your travel route into a 9:16 reel — right in your browser.</p>
        <div class="hook-chips">
          ${[
            ["1", "Add stops"],
            ["2", "Pick a look"],
            ["3", "Watch it fly"],
            ["4", "Export MP4"],
          ]
            .map(
              ([n, label]) =>
                `<span class="chip"><span class="chip-n">${n}</span>${label}</span>`,
            )
            .join("")}
        </div>
      </div>`;
    hookEl._refs = {
      bg: $(".hook-bg", hookEl),
      halo: $(".sun-halo", hookEl),
      sun: $(".sun-disc", hookEl),
      plane: $(".hook-plane", hookEl),
      words: $$(".ht", hookEl),
      sub: $(".hook-sub", hookEl),
      chips: $$(".chip", hookEl),
      brand: $(".hook-brand", hookEl),
      ticket: $(".hook-ticket", hookEl),
      copy: $(".hook-copy", hookEl),
    };
  }

  function renderHook(t) {
    const r = hookEl._refs;
    const exit = easeInCubic(prog(t, 1.26, 1.4));
    hookEl.style.opacity = String(1 - exit);
    hookEl.style.transform = `translateY(${(-46 * exit).toFixed(2)}px) scale(${(1 + 0.025 * exit).toFixed(4)})`;

    const bgScale = lerp(1.05, 1, easeOutCubic(prog(t, 0, 0.95)));
    r.bg.style.transform = `scale(${bgScale.toFixed(4)})`;
    r.sun.style.transform = `scale(${lerp(0.86, 1, easeOutBack(prog(t, 0.0, 0.55))).toFixed(4)})`;
    r.halo.style.transform = `scale(${lerp(0.9, 1.02, easeOutCubic(prog(t, 0, 1.0))).toFixed(4)})`;

    const starts = [0.02, 0.12, 0.2];
    r.words.forEach((word, i) => {
      const u = prog(t, starts[i], starts[i] + 0.35);
      const e = easeOutBack(u);
      word.style.opacity = String(clamp(u * 2.6));
      word.style.transform = `translateY(${((1 - e) * 48).toFixed(2)}px) scale(${(0.8 + 0.2 * e).toFixed(4)}) rotate(${((1 - e) * -5).toFixed(2)}deg)`;
    });
    const subU = prog(t, 0.26, 0.62);
    const subE = easeOutCubic(subU);
    r.sub.style.opacity = String(clamp(subU * 1.8));
    r.sub.style.transform = `translateY(${((1 - subE) * 24).toFixed(2)}px)`;
    r.chips.forEach((chip, i) => {
      const u = prog(t, 0.36 + i * 0.05, 0.68 + i * 0.05);
      const e = easeOutBack(u);
      chip.style.opacity = String(clamp(u * 2.6));
      chip.style.transform = `translateY(${((1 - e) * 22).toFixed(2)}px) scale(${(0.8 + 0.2 * e).toFixed(4)}) rotate(${((1 - e) * (i % 2 ? 4 : -4)).toFixed(2)}deg)`;
    });
    const brandU = prog(t, 0, 0.32);
    r.brand.style.opacity = String(easeOutCubic(brandU));
    r.brand.style.transform = `translateY(${((1 - easeOutCubic(brandU)) * -16).toFixed(2)}px)`;
    const ticketU = prog(t, 0.1, 0.44);
    const ticketE = easeOutBack(ticketU);
    r.ticket.style.opacity = String(clamp(ticketU * 2.5));
    r.ticket.style.transform = `rotate(3deg) translateY(${((1 - ticketE) * -18).toFixed(2)}px) scale(${(0.85 + 0.15 * ticketE).toFixed(4)})`;

    const planeU = easeInOutSine(prog(t, 0.0, 1.4));
    const pos = bezier(...HOOK_ARC, planeU);
    const tan = bezierTangent(...HOOK_ARC, planeU);
    const angle = (Math.atan2(tan.y, tan.x) * 180) / Math.PI + 22;
    const planeSize = IS_LAND ? 58 : 68;
    r.plane.style.width = `${planeSize}px`;
    r.plane.style.height = `${planeSize}px`;
    r.plane.style.opacity = String(clamp(t / 0.1));
    r.plane.style.transform = `translate(${(pos.x - planeSize / 2).toFixed(2)}px, ${(pos.y - planeSize / 2).toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`;
  }

  // ── How-to end card ──────────────────────────────────────────────────────
  const END_ARC = IS_LAND
    ? [
        [-50, 1040],
        [420, 960],
        [1000, 720],
        [1830, 920],
      ]
    : [
        [-60, 1650],
        [320, 1360],
        [760, 1700],
        [1150, 1410],
      ];

  function buildEnd() {
    endEl.innerHTML = `
      <div class="end">
        <div class="end-dotgrid"></div>
        <div class="end-halo"></div>
        <div class="end-ring"></div>
        <svg class="end-arc" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${pathD(...END_ARC)}"/></svg>
        <div class="end-plane"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z"/></svg></div>
        <div class="end-brand"><div class="brand">${brandHTML()}</div></div>
        <div class="end-copy">
          <div class="end-kicker">FREE · IN YOUR BROWSER</div>
          <h2 class="end-title">Trips <span class="arrow">→</span><br class="port-only" /> Reels.</h2>
          <p class="end-sub">Your route, a 3D globe and a 9:16 travel reel — in seconds.</p>
          <div class="end-url">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
            ${D.siteUrl}
          </div>
          <div class="end-chips">
            <span>No account</span><span>No uploads</span><span>1080×1920 MP4</span>
          </div>
          <div class="end-stops">🇹🇭 🇰🇷 🇭🇰 🇮🇳 🇨🇳 <span>5 stops · 13,823 km</span></div>
        </div>
        <div class="end-phone">
          <div class="end-reel-badge">REEL<b>9:16</b></div>
          <img src="../assets/reel_frames/night_outro/f_046.jpg" alt="" />
          <div class="end-flagstamp">🇹🇭 🇰🇷 🇭🇰 🇮🇳 🇨🇳</div>
        </div>
      </div>`;
    endEl._refs = {
      end: $(".end", endEl),
      halo: $(".end-halo", endEl),
      ring: $(".end-ring", endEl),
      plane: $(".end-plane", endEl),
      brand: $(".end-brand .brand", endEl),
      kicker: $(".end-kicker", endEl),
      title: $(".end-title", endEl),
      sub: $(".end-sub", endEl),
      url: $(".end-url", endEl),
      chips: $$(".end-chips span", endEl),
      stops: $(".end-stops", endEl),
      phone: $(".end-phone", endEl),
    };
  }

  function renderEnd(t, t0) {
    const r = endEl._refs;
    const local = t - t0;
    const intro = easeOutCubic(prog(local, 0, 0.26));
    endEl.style.opacity = String(clamp(local / 0.12));
    endEl.style.transform = `scale(${(1.035 - 0.035 * intro).toFixed(4)})`;
    r.halo.style.transform = `scale(${(1 + 0.05 * clamp(local / 1.2)).toFixed(4)})`;
    r.ring.style.transform = `rotate(${(clamp(local / 1.2) * 10).toFixed(2)}deg)`;

    const bU = prog(local, 0.02, 0.3);
    const bE = easeOutBack(bU);
    r.brand.style.opacity = String(clamp(bU * 2.4));
    r.brand.style.transform = `scale(${(0.78 + 0.22 * bE).toFixed(4)})`;

    const kU = prog(local, 0.05, 0.32);
    const kE = easeOutCubic(kU);
    r.kicker.style.opacity = String(clamp(kU * 2));
    r.kicker.style.transform = `translateY(${((1 - kE) * 18).toFixed(2)}px) rotate(-1.6deg) scale(${(0.86 + 0.14 * kE).toFixed(4)})`;

    const tU = prog(local, 0.08, 0.42);
    const tE = easeOutBack(tU);
    r.title.style.opacity = String(clamp(tU * 2.2));
    r.title.style.transform = `translateY(${((1 - tE) * 34).toFixed(2)}px) scale(${(0.86 + 0.14 * tE).toFixed(4)})`;

    const sU = prog(local, 0.16, 0.46);
    const sE = easeOutCubic(sU);
    r.sub.style.opacity = String(clamp(sU * 1.8));
    r.sub.style.transform = `translateY(${((1 - sE) * 20).toFixed(2)}px)`;

    const uU = prog(local, 0.21, 0.52);
    const uE = easeOutBack(uU);
    r.url.style.opacity = String(clamp(uU * 2.4));
    r.url.style.transform = `translateY(${((1 - uE) * 26).toFixed(2)}px) scale(${(0.72 + 0.28 * uE).toFixed(4)})`;

    r.chips.forEach((chip, i) => {
      const u = prog(local, 0.28 + i * 0.045, 0.54 + i * 0.045);
      const e = easeOutBack(u);
      chip.style.opacity = String(clamp(u * 2.4));
      chip.style.transform = `translateY(${((1 - e) * 16).toFixed(2)}px) scale(${(0.82 + 0.18 * e).toFixed(4)})`;
    });
    if (!IS_LAND) {
      const u = prog(local, 0.36, 0.64);
      const e = easeOutBack(u);
      r.stops.style.opacity = String(clamp(u * 2.2));
      r.stops.style.transform = `translateY(${((1 - e) * 16).toFixed(2)}px) scale(${(0.84 + 0.16 * e).toFixed(4)})`;
    } else {
      const pU = prog(local, 0.1, 0.5);
      const pE = easeOutBack(pU, 1.2);
      r.phone.style.opacity = String(clamp(pU * 3));
      r.phone.style.transform = `rotate(${(3 + (1 - pE) * 6).toFixed(2)}deg) translateY(${((1 - pE) * 70).toFixed(2)}px) scale(${(0.84 + 0.16 * pE).toFixed(4)})`;
    }

    const planeU = easeInOutSine(prog(local, -0.1, 1.2));
    const pos = bezier(...END_ARC, planeU);
    const tan = bezierTangent(...END_ARC, planeU);
    const angle = (Math.atan2(tan.y, tan.x) * 180) / Math.PI + 22;
    const planeSize = IS_LAND ? 52 : 62;
    r.plane.style.width = `${planeSize}px`;
    r.plane.style.height = `${planeSize}px`;
    r.plane.style.transform = `translate(${(pos.x - planeSize / 2).toFixed(2)}px, ${(pos.y - planeSize / 2).toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`;
  }

  // ── How-to captions ──────────────────────────────────────────────────────
  const HOWTO_STEPS = [
    {
      t0: 1.4,
      t1: 4.4,
      num: "1",
      main: "Add your stops",
      sub: "Search any city or country — 1,600+ built in.",
    },
    {
      t0: 4.4,
      t1: 6.5,
      num: "2",
      main: "Pick your look",
      sub: "Daylight or night — your globe, your vibe.",
    },
    {
      t0: 6.5,
      t1: 10.0,
      num: "3",
      main: "Watch it fly",
      sub: "Plane, trail and stops animate on a 3D globe.",
    },
    {
      t0: 10.0,
      t1: 12.3,
      num: "4",
      main: "Export your reel",
      sub: "1080×1920 MP4, rendered right in your browser.",
    },
  ];
  captionEl.innerHTML = `<div class="cap-num"></div><div class="cap-text"><div class="cap-main"></div><div class="cap-sub"></div></div>`;
  const capNumEl = $(".cap-num", captionEl);
  const capMainEl = $(".cap-main", captionEl);
  const capSubEl = $(".cap-sub", captionEl);
  let lastCaptionStep = null;

  function updateCaption(t) {
    const step = HOWTO_STEPS.find((s) => t >= s.t0 && t < s.t1);
    if (!step) {
      captionEl.style.display = "none";
      lastCaptionStep = null;
      return;
    }
    captionEl.style.display = "flex";
    if (lastCaptionStep !== step.num) {
      capNumEl.textContent = step.num;
      capMainEl.textContent = step.main;
      capSubEl.textContent = step.sub;
      lastCaptionStep = step.num;
    }
    const e = easeOutCubic(prog(t, step.t0, step.t0 + 0.24));
    const dy = 24 * (1 - e);
    const sc = 0.94 + 0.06 * e;
    const op = clamp(e * 1.6);
    const h = captionEl.offsetHeight;
    let top;
    if (IS_LAND) {
      top = 1080 - 38 - h;
    } else {
      const bottomTop = 1920 - 86 - h;
      const topTop = 86;
      const move = easeInOutCubic(prog(t, 4.4, 4.85));
      top = lerp(bottomTop, topTop, move);
    }
    captionEl.style.top = `${top.toFixed(1)}px`;
    captionEl.style.transform = `translateX(-50%) translateY(${dy.toFixed(2)}px) scale(${sc.toFixed(4)})`;
    captionEl.style.opacity = String(op);
  }

  // ── How-to app timeline ──────────────────────────────────────────────────
  const HOWTO_CLICKS = [1.9, 3.42, 4.95, 6.95, 10.42];

  const LAND_CAM = [
    [1.4, 960, 540, 1.0],
    [1.85, 920, 492, 1.1],
    [3.9, 920, 492, 1.1],
    [4.15, 920, 492, 1.1],
    [4.75, 640, 620, 1.5],
    [5.5, 640, 620, 1.52],
    [6.25, 1180, 585, 1.36],
    [6.55, 1180, 585, 1.38],
    [9.9, 1180, 590, 1.42],
    [10.3, 660, 705, 1.48],
    [12.3, 660, 705, 1.52],
  ];

  function sampleCam(keys, t) {
    if (t <= keys[0][0]) return { cx: keys[0][1], cy: keys[0][2], s: keys[0][3] };
    const last = keys[keys.length - 1];
    if (t >= last[0]) return { cx: last[1], cy: last[2], s: last[3] };
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (t >= a[0] && t <= b[0]) {
        const u = easeInOutCubic((t - a[0]) / (b[0] - a[0]));
        return { cx: lerp(a[1], b[1], u), cy: lerp(a[2], b[2], u), s: lerp(a[3], b[3], u) };
      }
    }
    return { cx: last[1], cy: last[2], s: last[3] };
  }
  const worldToScreen = (cam, x, y) => ({
    x: (x - cam.cx) * cam.s + 960,
    y: (y - cam.cy) * cam.s + 540,
  });

  const LAND_CURSOR = [
    [1.4, 1120, 610],
    [1.88, 1001.5, 374],
    [2.85, 1001.5, 374],
    [3.3, 1006.5, 305.1],
    [3.52, 1006.5, 305.1],
    [3.95, 1095, 420],
    [4.85, 195.5, 645.5],
    [5.1, 195.5, 645.5],
    [5.55, 250, 632],
    [6.85, 1406.25, 848.5],
    [7.05, 1406.25, 848.5],
    [7.55, 1270, 760],
    [10.0, 1280, 780],
    [10.38, 542.4, 773.5],
    [10.55, 542.4, 773.5],
    [11.1, 610, 810],
    [12.3, 640, 824],
  ];

  const PORT_CURSOR = [
    [1.4, 770, 900],
    [1.88, 538, 752],
    [2.85, 538, 752],
    [3.3, 540, 891],
    [3.52, 540, 891],
    [3.95, 690, 790],
    [4.75, 430, 1340],
    [4.88, 351, 1373],
    [5.1, 351, 1373],
    [5.55, 430, 1340],
    [6.85, 258, 1140],
    [7.05, 258, 1140],
    [7.55, 560, 720],
    [10.0, 560, 730],
    [10.38, 410, 1767],
    [10.55, 410, 1767],
    [11.1, 470, 1700],
    [12.3, 470, 1720],
  ];

  function queryAsset(prefix, t) {
    if (t < 2.02) return `${prefix}/4_day.png`;
    const c = clamp(Math.floor((t - 2.02) / 0.09) + 1, 1, 8);
    if (c <= 2) return `${prefix}/q1.png`;
    if (c <= 5) return `${prefix}/q3.png`;
    if (c <= 7) return `${prefix}/q6.png`;
    return `${prefix}/q8.png`;
  }

  function exportState(t, states, start, span) {
    const idx = clamp(Math.floor((t - start) / span), 0, states.length - 1);
    return states[idx].file;
  }

  function computeFlash(t) {
    let flash = 0;
    for (const [c, dur, peak] of [
      [4.95, 0.16, 0.3],
      [10.46, 0.13, 0.24],
    ]) {
      const d = t - c;
      if (d >= 0 && d <= dur) flash = Math.max(flash, peak * (1 - d / dur) ** 2);
    }
    return flash;
  }

  async function renderHowtoLand(t) {
    if (t < 1.4) {
      hookEl.style.display = "block";
      renderHook(t);
      appEl.style.display = "none";
      captionEl.style.display = "none";
      cursorEl.style.display = "none";
      playGlyphEl.style.display = "none";
      endEl.style.display = "none";
      flashEl.style.opacity = "0";
      return;
    }
    hookEl.style.display = "none";
    if (t >= 12.3) {
      endEl.style.display = "block";
      renderEnd(t, 12.3);
      appEl.style.display = "none";
      captionEl.style.display = "none";
      cursorEl.style.display = "none";
      playGlyphEl.style.display = "none";
      flashEl.style.opacity = "0";
      return;
    }
    endEl.style.display = "none";
    appEl.style.display = "block";

    let asset;
    if (t < 3.48) asset = queryAsset("land", t);
    else if (t < 4.95) asset = "land/5_day.png";
    else if (t < 6.95) asset = "land/5_night.png";
    else if (t < 10.46) {
      const frame = clamp(Math.floor((t - 6.95) * FPS), 0, META.playFrames - 1);
      asset = `play_land/f_${pad(frame)}.png`;
    } else if (t < 11.6) {
      asset = exportState(t, META.land.exportStates, 10.46, 0.114);
    } else asset = "land/exported.png";

    const cam = sampleCam(LAND_CAM, t);
    appEl.style.transform = `translate(${(960 - cam.cx * cam.s).toFixed(2)}px, ${(540 - cam.cy * cam.s).toFixed(2)}px) scale(${cam.s.toFixed(4)})`;
    await setImg(appImg, asset);

    const cp = sampleCursor(LAND_CURSOR, t);
    const sp = worldToScreen(cam, cp.x, cp.y);
    const fade = Math.min(clamp(prog(t, 1.4, 1.51)), 1 - prog(t, 12.19, 12.29));
    updateCursor(t, sp.x, sp.y, 1.0, HOWTO_CLICKS, fade);

    updateCaption(t);

    const playBox = META.land.measure5.play;
    const playScreen = worldToScreen(cam, playBox.cx, playBox.cy);
    updatePlayGlyph(t >= 6.95 && t < 10.46, playScreen.x, playScreen.y, cam.s);

    flashEl.style.opacity = computeFlash(t).toFixed(3);
  }

  async function renderHowtoPort(t) {
    if (t < 1.4) {
      hookEl.style.display = "block";
      renderHook(t);
      appEl.style.display = "none";
      captionEl.style.display = "none";
      cursorEl.style.display = "none";
      playGlyphEl.style.display = "none";
      endEl.style.display = "none";
      flashEl.style.opacity = "0";
      return;
    }
    hookEl.style.display = "none";
    if (t >= 12.3) {
      endEl.style.display = "block";
      renderEnd(t, 12.3);
      appEl.style.display = "none";
      captionEl.style.display = "none";
      cursorEl.style.display = "none";
      playGlyphEl.style.display = "none";
      flashEl.style.opacity = "0";
      return;
    }
    endEl.style.display = "none";
    appEl.style.display = "block";

    const scrollMax = META.port.scrollMax * 2;
    const scroll = scrollMax * easeInOutCubic(prog(t, 4.15, 4.57));

    let asset;
    let viewport = false;
    if (t < 3.48) asset = queryAsset("port", t);
    else if (t < 4.95) asset = "port/5_day.png";
    else if (t < 6.95) asset = "port/5_night.png";
    else if (t < 10.46) {
      const frame = clamp(Math.floor((t - 6.95) * FPS), 0, META.playFrames - 1);
      asset = `play_port/f_${pad(frame)}.png`;
      viewport = true;
    } else if (t < 11.6) {
      asset = exportState(t, META.port.exportStates, 10.46, 0.0814);
      viewport = true;
    } else {
      asset = "port/exported.png";
      viewport = true;
    }
    appEl.style.transform = viewport ? "translateY(0px)" : `translateY(${(-scroll).toFixed(2)}px)`;
    await setImg(appImg, asset);

    const cp = sampleCursor(PORT_CURSOR, t);
    const fade = Math.min(clamp(prog(t, 1.4, 1.51)), 1 - prog(t, 12.19, 12.29));
    updateCursor(t, cp.x, cp.y, 1.28, HOWTO_CLICKS, fade);

    updateCaption(t);

    const playCy = (META.port.measureBottom.play.cy * 2) - scrollMax;
    updatePlayGlyph(t >= 6.95 && t < 10.46, 258, playCy, 2);

    flashEl.style.opacity = computeFlash(t).toFixed(3);
  }

  // ── Boot ─────────────────────────────────────────────────────────────────
  window.renderAt = async (t) => {
    if (MODE === "howto") {
      if (IS_LAND) await renderHowtoLand(t);
      else await renderHowtoPort(t);
    } else if (typeof window.renderHypeAt === "function") {
      await window.renderHypeAt(t);
    }
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  };

  async function boot() {
    if (MODE === "howto") {
      buildHook();
      buildEnd();
    }
    await Promise.all([
      document.fonts.load('800 100px "Bricolage Grotesque"'),
      document.fonts.load('600 30px "Bricolage Grotesque"'),
      document.fonts.load('500 16px "DM Mono"'),
    ]);
    await document.fonts.ready;
    document.body.dataset.mode = MODE;
    document.body.dataset.layout = LAYOUT;
    if (MODE === "hype") {
      buildEnd();
      if (typeof window.initFlybyHype === "function") {
        window.initFlybyHype(window.__flyby);
      } else {
        throw new Error("hype module missing");
      }
    }
    window.__ready = true;
  }

  window.__flyby = {
    D,
    MODE,
    LAYOUT,
    IS_LAND,
    W,
    H,
    FPS,
    META,
    $,
    $$,
    clamp,
    lerp,
    easeOutCubic,
    easeInCubic,
    easeInOutCubic,
    easeInOutSine,
    easeOutBack,
    prog,
    pad,
    setImg,
    updateCursor,
    computeFlash,
    flashEl,
    appEl,
    appImg,
    captionEl,
    endEl,
    hookEl,
    cursorEl,
    playGlyphEl,
    reelFullEl,
    reelFullImg,
    reelScrimEl,
    hypeRoot,
    buildHook,
    buildEnd,
    renderEnd,
    renderHook,
    CAPTION_UPDATE: updateCaption,
    STEPS: HOWTO_STEPS,
  };

  boot().catch((error) => {
    console.error(error);
    window.__bootError = String(error);
  });
})();
