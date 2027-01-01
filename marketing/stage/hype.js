/* Hype cuts: beat-cut kinetic type, real reel footage and the studio UI. */
(() => {
  window.initFlybyHype = (api) => {
    const {
      D,
      META,
      FPS,
      IS_LAND,
      $,
      $$,
      clamp,
      lerp,
      easeOutCubic,
      easeInCubic,
      easeInOutCubic,
      easeOutBack,
      prog,
      pad,
      setImg,
      updateCursor,
      appEl,
      appImg,
      endEl,
      captionEl,
      cursorEl,
      flashEl,
      reelFullEl,
      reelFullImg,
      reelScrimEl,
      hypeRoot,
      renderEnd,
    } = api;

    const BRAND_BUG = `<span class="bug-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z"/></svg></span>flyby<i>.</i>`;

    const G_CARDS = [
      {
        theme: "coral",
        l1: "NO",
        l2: "ACCOUNT.",
        sub: "No sign-up. No email. Just make your reel.",
      },
      {
        theme: "sun",
        l1: "NO",
        l2: "UPLOADS.",
        sub: "Everything runs right in your browser — your files stay on your device.",
      },
      {
        theme: "sky",
        l1: "NO",
        l2: "WATERMARK.",
        sub: "Your finished MP4 is clean, 1080×1920, ready to post.",
      },
      {
        theme: "ink",
        l1: "JUST",
        l2: "FLY.",
        sub: "flyby.zzacong.com — free, in your browser.",
      },
    ];
    const G_THEMES = G_CARDS.map((c) => c.theme);

    const gCardsHTML = () =>
      G_CARDS.map(
        (c, i) => `
        <div class="hg-card" data-c="${i}" style="display:none">
          <div class="hg-copy">
            <span class="hg-line hg-l1">${c.l1}</span>
            <span class="hg-line hg-l2">${c.l2}</span>
            <div class="hg-sub">${c.sub}</div>
          </div>
        </div>`,
      ).join("");

    const HD_COPY_LAND = `
      <div class="hd-copy" id="h-d-copy">
        <div class="hd-kicker" id="h-d-kicker">3 · WATCH IT FLY</div>
        <div class="hd-texts">
          <div class="hd-t" data-i="0">
            <span class="l">WATCH</span>
            <span class="l">IT <span class="accent">FLY.</span></span>
          </div>
          <div class="hd-t" data-i="1">
            <span class="l">3D SATELLITE</span>
            <span class="l">GLOBE.</span>
          </div>
          <div class="hd-t" data-i="2">
            <span class="l">REAL FLIGHT</span>
            <span class="l"><span class="accent">PATHS.</span></span>
          </div>
          <div class="hd-t" data-i="3">
            <span class="l">EVERY STOP,</span>
            <span class="l">IN <span class="accent">MOTION.</span></span>
          </div>
        </div>
        <div class="hd-chips" id="h-d-chips">
          <span>3D globe</span><span>Flight trails</span><span>Stop cards</span><span>Ending title</span>
        </div>
      </div>`;

    let H;
    if (IS_LAND) {
      hypeRoot.innerHTML = `
        <div class="h-bug" id="h-bug" style="display:none">${BRAND_BUG}</div>
        <div class="ha" id="h-a" style="display:none">
          <span class="ha-line ha-l1">YOUR TRIP</span>
          <span class="ha-line ha-l2"><em>→</em>A REEL.</span>
        </div>
        <div class="h-tag" id="h-b" style="left:88px;bottom:70px;display:none">
          <div class="num">1</div>
          <div><div class="main">Add your stops</div><div class="sub">Search any city or country — 1,600+ built in.</div></div>
        </div>
        <div class="hc-dark" id="h-c-dark" style="display:none"><div class="hc-stars"></div></div>
        <div class="hc-copy day" id="h-c-day" style="display:none">
          <div class="hc-pill">LOOK 01 · DAYLIGHT</div>
          <div class="hc-word">DAYLIGHT.</div>
          <div class="hc-sub">NASA Blue Marble — with glowing country highlights.</div>
        </div>
        <div class="hc-copy night" id="h-c-night" style="display:none">
          <div class="hc-pill">LOOK 02 · NIGHT</div>
          <div class="hc-word">NIGHT<em>.</em></div>
          <div class="hc-sub">City lights, glowing trails and a whole different mood.</div>
        </div>
        <div class="hd h-scene" id="h-d" style="display:none">
          <div class="hd-sun-halo"></div>
          <div class="hd-sun"></div>
          <div class="hd-dots"></div>
          <svg class="hd-arc" viewBox="0 0 1920 1080" preserveAspectRatio="none"><path d="M -60 1020 C 420 940 980 770 1990 820"/></svg>
          ${HD_COPY_LAND}
          <div class="hd-phone" id="h-d-phone-wrap">
            <div class="hd-badge">REEL<b>9:16</b></div>
            <img id="h-d-phone" alt="" />
          </div>
        </div>
        <div class="he h-scene" id="h-e" style="display:none">
          <div class="he-dots"></div>
          <div class="he-halo"></div>
          <div class="he-head">
            <div class="he-kicker" id="h-e-kicker">STOP BY STOP · ASIA TOUR</div>
            <h2 class="he-title" id="h-e-title">Every stop gets its moment.</h2>
          </div>
          <div class="he-tiles" id="h-e-tiles">
            ${["bangkok", "seoul", "hongkong", "newdelhi", "shanghai"]
              .map(
                (key) =>
                  `<div class="he-tile"><img src="../assets/${D.stops[key]}" alt="" /></div>`,
              )
              .join("")}
          </div>
          <div class="he-meta" id="h-e-meta">5 countries · 4 flights · 16s reel · 1080×1920 MP4</div>
        </div>
        <div class="h-tag" id="h-f" style="left:88px;bottom:64px;display:none">
          <div class="num">4</div>
          <div><div class="main">Export your reel</div><div class="sub">1080×1920 MP4 — rendered right in your browser.</div></div>
        </div>
        <div class="hg h-scene" id="h-g" data-theme="coral" style="display:none">
          <div class="hg-dots"></div>
          <div class="hg-ring"></div>
          <div class="hg-phone" id="h-g-phone-wrap"><img id="h-g-phone" alt="" /></div>
          ${gCardsHTML()}
        </div>`;
      H = {
        bug: $("#h-bug"),
        a: $("#h-a"),
        b: $("#h-b"),
        cDark: $("#h-c-dark"),
        cStars: $("#h-c-dark .hc-stars"),
        cDay: $("#h-c-day"),
        cNight: $("#h-c-night"),
        d: $("#h-d"),
        dCopy: $("#h-d-copy"),
        dKicker: $("#h-d-kicker"),
        dTexts: $$(".hd-t"),
        dChips: $$("#h-d-chips span"),
        dPhoneWrap: $("#h-d-phone-wrap"),
        dPhone: $("#h-d-phone"),
        e: $("#h-e"),
        eKicker: $("#h-e-kicker"),
        eTitle: $("#h-e-title"),
        eTiles: $$("#h-e-tiles .he-tile"),
        eMeta: $("#h-e-meta"),
        f: $("#h-f"),
        g: $("#h-g"),
        gPhoneWrap: $("#h-g-phone-wrap"),
        gPhone: $("#h-g-phone"),
        gCards: $$(".hg-card"),
        haLines: $$("#h-a .ha-line"),
      };
      H.allShots = [
        H.a,
        H.b,
        H.cDark,
        H.cDay,
        H.cNight,
        H.d,
        H.e,
        H.f,
        H.g,
      ];
    } else {
      hypeRoot.innerHTML = `
        <div class="h-bug" id="h-bug" style="display:none">${BRAND_BUG}</div>
        <div class="ha" id="h-a" style="display:none">
          <span class="ha-line ha-l1">YOUR TRIP</span>
          <span class="ha-line ha-l2"><em>→</em>A REEL.</span>
        </div>
        <div class="h-tag" id="h-b" style="left:54px;bottom:104px;display:none">
          <div class="num">1</div>
          <div><div class="main">Add your stops</div><div class="sub">Search any city or country — 1,600+ built in.</div></div>
        </div>
        <div class="hcp-card hcp-day" id="h-c-day">
          <div class="word">DAYLIGHT.</div>
          <div class="hcp-sub">Blue Marble globe · country highlights</div>
        </div>
        <div class="hcp-card hcp-night" id="h-c-night">
          <div class="word">NIGHT<em>.</em></div>
          <div class="hcp-sub">City lights · glowing flight trails</div>
        </div>
        <div class="hd-port-copy" id="h-d" style="display:none">
          <div class="hd-port-t" data-i="0">
            <span class="l accent">3D</span>
            <span class="l">GLOBE.</span>
          </div>
          <div class="hd-port-t" data-i="1">
            <span class="l">REAL FLIGHT</span>
            <span class="l">PATHS.</span>
          </div>
        </div>
        <div class="he-port" id="h-e" style="display:none">EVERY STOP <em>POPS.</em></div>
        <div class="h-tag" id="h-f" style="right:44px;left:auto;top:82px;bottom:auto;display:none">
          <div class="num">4</div>
          <div><div class="main">Export your reel</div><div class="sub">1080×1920 MP4 — right in your browser.</div></div>
        </div>
        <div class="hg h-scene" id="h-g" data-theme="coral" style="display:none">
          <div class="hg-dots"></div>
          <div class="hg-ring"></div>
          ${gCardsHTML()}
        </div>`;
      H = {
        bug: $("#h-bug"),
        a: $("#h-a"),
        b: $("#h-b"),
        cDay: $("#h-c-day"),
        cNight: $("#h-c-night"),
        d: $("#h-d"),
        dTexts: $$(".hd-port-t"),
        e: $("#h-e"),
        f: $("#h-f"),
        g: $("#h-g"),
        gCards: $$(".hg-card"),
        haLines: $$("#h-a .ha-line"),
      };
      H.allShots = [H.a, H.b, H.cDay, H.cNight, H.d, H.e, H.f, H.g];
    }

    // ── Shared helpers ─────────────────────────────────────────────────────
    function clipFrame(clipName, reelTime) {
      const clip = D.clips[clipName];
      const idx = clamp(Math.floor((reelTime - clip.start) * FPS + 1e-6), 0, clip.count - 1);
      return `reel_frames/${clipName}/f_${pad(idx + 1)}.jpg`;
    }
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
    function worldToScreen(cam, x, y) {
      return { x: (x - cam.cx) * cam.s + 960, y: (y - cam.cy) * cam.s + 540 };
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
    function applyAppCam(cam) {
      appEl.style.transform = `translate(${(960 - cam.cx * cam.s).toFixed(2)}px, ${(540 - cam.cy * cam.s).toFixed(2)}px) scale(${cam.s.toFixed(4)})`;
    }
    function styleReel({ w, h, top = 0, left = 0, scale = 1, origin = "50% 50%" }) {
      reelFullImg.style.width = `${w}px`;
      reelFullImg.style.height = `${h}px`;
      reelFullImg.style.left = `${left}px`;
      reelFullImg.style.top = `${top}px`;
      reelFullImg.style.transformOrigin = origin;
      reelFullImg.style.transform = `scale(${scale.toFixed(4)})`;
      reelFullEl.style.transform = "none";
    }
    function hideEverything() {
      for (const el of H.allShots) el.style.display = "none";
      H.bug.style.display = "none";
      appEl.style.display = "none";
      reelFullEl.style.display = "none";
      reelScrimEl.style.background = "none";
      reelFullImg.style.transform = "none";
      cursorEl.style.display = "none";
      captionEl.style.display = "none";
      api.playGlyphEl.style.display = "none";
      api.hookEl.style.display = "none";
      flashEl.style.opacity = "0";
    }
    function hypeFlash(t, times) {
      let flash = 0;
      for (const [c, dur, peak] of times) {
        const d = t - c;
        if (d >= 0 && d <= dur) flash = Math.max(flash, peak * (1 - d / dur) ** 2);
      }
      return flash;
    }
    function animateTag(el, t, start, end, rot = -1.5) {
      const inU = prog(t, start, start + 0.2);
      const e = easeOutBack(inU);
      const exit = prog(t, end - 0.08, end);
      el.style.display = "inline-flex";
      el.style.opacity = String(clamp(inU * 2.4) * (1 - exit));
      el.style.transform = `translateY(${((1 - e) * 26 + exit * 18).toFixed(2)}px) scale(${(0.8 + 0.2 * e).toFixed(4)}) rotate(${rot}deg)`;
    }
    function animateLines(container, local, { stagger = 0.055, dur = 0.21, distance = 34 } = {}) {
      const lines = container.querySelectorAll(".l, .hg-line, .ha-line");
      lines.forEach((line, j) => {
        const u = prog(local, j * stagger, j * stagger + dur);
        const e = easeOutBack(u);
        line.style.opacity = String(clamp(u * 3));
        line.style.transform = `translateY(${((1 - e) * distance).toFixed(2)}px) scale(${(0.84 + 0.16 * e).toFixed(4)})`;
      });
    }
    function queryState(prefix, t, typingStart, charDur) {
      if (t < typingStart - 0.02) return `${prefix}/4_day.png`;
      const c = clamp(Math.floor((t - typingStart) / charDur) + 1, 1, 8);
      if (c <= 2) return `${prefix}/q1.png`;
      if (c <= 5) return `${prefix}/q3.png`;
      if (c <= 7) return `${prefix}/q6.png`;
      return `${prefix}/q8.png`;
    }

    // ── Landscape ──────────────────────────────────────────────────────────
    const B_KEY = [
      [1.0, 960, 540, 1.0],
      [1.1, 880, 470, 1.15],
      [1.72, 880, 471, 1.15],
      [2.0, 855, 480, 1.17],
    ];
    const B_CURSOR = [
      [1.0, 1040, 505],
      [1.05, 1001.5, 374],
      [1.55, 1001.5, 374],
      [1.73, 1006.5, 305.1],
      [1.86, 1006.5, 305.1],
      [2.0, 1090, 430],
    ];
    const F_CAM = [
      [6.0, 660, 705, 1.5],
      [7.0, 666, 703, 1.53],
    ];
    const F_CURSOR = [
      [6.0, 640, 860],
      [6.08, 542.4, 773.5],
      [6.36, 542.4, 773.5],
      [6.62, 610, 822],
      [7.0, 640, 830],
    ];
    const FLASH_LAND = [
      [2.5, 0.14, 0.28],
      [6.12, 0.12, 0.2],
      [6.7, 0.1, 0.26],
    ];
    const TILE_ROT = [-3, 2, -1.5, 2.5, -2];
    const G_PHONE_ROT = [2.4, -2.0, 2.0, -1.6];
    const A_LAND_TOP = -870;

    async function renderLand(t) {
      hideEverything();

      if (t < 1.0) {
        // Shot A — full-bleed night flight + hook type.
        H.bug.style.display = "inline-flex";
        reelFullEl.style.display = "block";
        const frame = clipFrame("night_flight", 1.4 + t);
        await setImg(reelFullImg, frame);
        styleReel({ w: 1920, h: 3414, top: A_LAND_TOP, left: 0, scale: 1 });
        reelFullEl.style.transform = `scale(${(1.055 - 0.055 * easeOutCubic(t)).toFixed(4)})`;
        reelScrimEl.style.background =
          "linear-gradient(90deg, rgba(7,16,31,.92) 0%, rgba(7,16,31,.66) 34%, rgba(7,16,31,.16) 62%, rgba(7,16,31,.28) 100%)";
        H.a.style.display = "block";
        animateLines(H.a, t, { stagger: 0.5, dur: 0.2, distance: 46 });
        return;
      }

      if (t < 2.0) {
        // Shot B — fast add-a-stop.
        appEl.style.display = "block";
        let asset;
        if (t < 1.8) asset = queryState("land", t, 1.14, 0.055);
        else asset = "land/5_day.png";
        await setImg(appImg, asset);
        const cam = sampleCam(B_KEY, t);
        applyAppCam(cam);
        const cp = sampleCursor(B_CURSOR, t);
        const sp = worldToScreen(cam, cp.x, cp.y);
        updateCursor(t, sp.x, sp.y, 1.0, [1.08, 1.79], 1);
        animateTag(H.b, t, 1.0, 2.0, -1.5);
        flashEl.style.opacity = hypeFlash(t, FLASH_LAND).toFixed(3);
        return;
      }

      if (t < 3.0) {
        // Shot C — daylight / night flip in the studio preview.
        appEl.style.display = "block";
        const night = t >= 2.5;
        const halfStart = night ? 2.5 : 2.0;
        const local = t - halfStart;
        const u = local / 0.5;
        let asset;
        let cam;
        if (night) {
          asset = "land/5_night.png";
          cam = { cx: 1296, cy: 540, s: 1.58 + 0.04 * u };
        } else {
          asset = "land/5_day.png";
          cam = { cx: 1290, cy: 540, s: 1.56 + 0.04 * u };
        }
        await setImg(appImg, asset);
        applyAppCam(cam);
        H.cDark.style.display = "block";
        if (night) {
          H.cDark.style.background =
            "linear-gradient(90deg, rgba(7,16,31,.97) 0%, rgba(7,16,31,.94) 31%, rgba(7,16,31,.6) 40%, rgba(7,16,31,0) 47%)";
          H.cStars.style.display = "block";
          H.cNight.style.display = "block";
          H.cDay.style.display = "none";
        } else {
          H.cDark.style.background =
            "linear-gradient(90deg, rgba(199,232,255,1) 0%, rgba(199,232,255,1) 39%, rgba(199,232,255,.86) 44%, rgba(199,232,255,0) 53%)";
          H.cStars.style.display = "none";
          H.cDay.style.display = "block";
          H.cNight.style.display = "none";
        }
        const el = night ? H.cNight : H.cDay;
        const e = easeOutCubic(clamp(local / 0.22));
        const eb = easeOutBack(clamp(local / 0.26));
        el.style.opacity = String(clamp(local / 0.08));
        el.style.transform = `translateX(${((1 - e) * -44).toFixed(2)}px)`;
        const word = el.querySelector(".hc-word");
        word.style.transform = `scale(${(0.84 + 0.16 * eb).toFixed(4)})`;
        const pill = el.querySelector(".hc-pill");
        pill.style.opacity = String(clamp(local / 0.12));
        const sub = el.querySelector(".hc-sub");
        const se = easeOutCubic(clamp((local - 0.08) / 0.24));
        sub.style.opacity = String(se);
        sub.style.transform = `translateY(${((1 - se) * 14).toFixed(2)}px)`;
        flashEl.style.opacity = hypeFlash(t, FLASH_LAND).toFixed(3);
        return;
      }

      if (t < 5.0) {
        // Shot D — phone mockup running the real night reel.
        H.bug.style.display = "inline-flex";
        H.d.style.display = "block";
        const beat = clamp(Math.floor((t - 3.0) / 0.5), 0, 3);
        const bt = t - (3.0 + beat * 0.5);
        H.dTexts.forEach((el, i) => {
          if (i === beat) {
            el.style.display = "block";
            animateLines(el, bt, { stagger: 0.05, dur: 0.2, distance: 34 });
          } else {
            el.style.display = "none";
          }
        });
        const kU = prog(t, 3.0, 3.22);
        const kE = easeOutBack(kU);
        H.dKicker.style.opacity = String(clamp(kU * 2.4));
        H.dKicker.style.transform = `translateY(${((1 - kE) * 14).toFixed(2)}px) scale(${(0.82 + 0.18 * kE).toFixed(4)}) rotate(-1.6deg)`;
        H.dChips.forEach((chip, i) => {
          const u = prog(t, 3.12 + i * 0.045, 3.36 + i * 0.045);
          const e = easeOutBack(u);
          chip.style.opacity = String(clamp(u * 2.4));
          chip.style.transform = `translateY(${((1 - e) * 16).toFixed(2)}px) scale(${(0.82 + 0.18 * e).toFixed(4)})`;
        });
        const frame = clipFrame("night_flight", 1.4 + (t - 3.0));
        await setImg(H.dPhone, frame);
        const rot = 2.4 + 0.9 * Math.sin((t - 3.0) * 1.8);
        const ty = 6 * Math.sin((t - 3.0) * 2.1);
        const sc = 1 + 0.012 * Math.sin((t - 3.0) * 1.5);
        H.dPhoneWrap.style.transform = `rotate(${rot.toFixed(2)}deg) translateY(${ty.toFixed(2)}px) scale(${sc.toFixed(4)})`;
        return;
      }

      if (t < 6.0) {
        // Shot E — five stop cards popping in.
        H.bug.style.display = "inline-flex";
        H.e.style.display = "block";
        const kU = prog(t, 5.0, 5.22);
        const kE = easeOutBack(kU);
        H.eKicker.style.opacity = String(clamp(kU * 2.4));
        H.eKicker.style.transform = `translateY(${((1 - kE) * 16).toFixed(2)}px) scale(${(0.82 + 0.18 * kE).toFixed(4)})`;
        const tU = prog(t, 5.02, 5.32);
        const tE = easeOutBack(tU);
        H.eTitle.style.opacity = String(clamp(tU * 2.4));
        H.eTitle.style.transform = `translateY(${((1 - tE) * 24).toFixed(2)}px) scale(${(0.86 + 0.14 * tE).toFixed(4)})`;
        const mU = prog(t, 5.34, 5.58);
        const mE = easeOutCubic(mU);
        H.eMeta.style.opacity = String(mE);
        H.eMeta.style.transform = `translateY(${((1 - mE) * 12).toFixed(2)}px)`;
        H.eTiles.forEach((tile, i) => {
          const start = 5.0 + i * 0.065;
          const u = prog(t, start, start + 0.34);
          const e = easeOutBack(u);
          const rot = TILE_ROT[i] + (1 - e) * (i % 2 ? 9 : -8);
          const float = 3 * Math.sin((t - 5) * 2.4 + i * 0.7) * e;
          tile.style.opacity = String(clamp(prog(t, start, start + 0.1) * 1.5));
          tile.style.transform = `translateY(${(float - (1 - e) * 38).toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${(0.7 + 0.3 * e).toFixed(4)})`;
        });
        return;
      }

      if (t < 7.0) {
        // Shot F — export progress to saved toast.
        appEl.style.display = "block";
        let asset;
        if (t < 6.12) asset = "land/5_night.png";
        else if (t < 6.7) {
          const states = META.land.exportStates;
          const idx = clamp(Math.floor((t - 6.12) / (0.58 / states.length)), 0, states.length - 1);
          asset = states[idx].file;
        } else asset = "land/exported.png";
        await setImg(appImg, asset);
        const cam = sampleCam(F_CAM, t);
        applyAppCam(cam);
        const cp = sampleCursor(F_CURSOR, t);
        const sp = worldToScreen(cam, cp.x, cp.y);
        updateCursor(t, sp.x, sp.y, 1.0, [6.1], 1);
        animateTag(H.f, t, 6.0, 7.0, -1.5);
        flashEl.style.opacity = hypeFlash(t, FLASH_LAND).toFixed(3);
        return;
      }

      // Shot G — colour-card statements with the reel outro in the phone.
      H.bug.style.display = "inline-flex";
      H.g.style.display = "block";
      const card = clamp(Math.floor((t - 7.0) / 0.5), 0, 3);
      const local = t - (7.0 + card * 0.5);
      H.g.dataset.theme = G_THEMES[card];
      H.gCards.forEach((c, i) => {
        c.style.display = i === card ? "block" : "none";
      });
      const active = H.gCards[card];
      animateLines(active, local, { stagger: 0.05, dur: 0.21, distance: 40 });
      const sub = active.querySelector(".hg-sub");
      const sU = prog(local, 0.11, 0.32);
      const sE = easeOutCubic(sU);
      sub.style.opacity = String(sE * 0.86);
      sub.style.transform = `translateY(${((1 - sE) * 16).toFixed(2)}px)`;
      const frame = clipFrame("night_outro", 14.2 + (t - 7.0));
      await setImg(H.gPhone, frame);
      const prevRot = card === 0 ? G_PHONE_ROT[0] : G_PHONE_ROT[card - 1];
      const pE = easeOutCubic(prog(local, 0, 0.3));
      const rot = lerp(prevRot, G_PHONE_ROT[card], pE);
      const scale = 1 + 0.035 * (1 - pE);
      const ty = 5 * Math.sin((t - 7.0) * 2.2);
      H.gPhoneWrap.style.transform = `rotate(${rot.toFixed(2)}deg) translateY(${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    }

    // ── Portrait ───────────────────────────────────────────────────────────
    const B_CURSOR_P = [
      [1.0, 770, 900],
      [1.07, 538, 752],
      [1.56, 538, 752],
      [1.75, 352, 615],
      [1.88, 352, 615],
      [2.0, 560, 760],
    ];
    const F_CURSOR_P = [
      [6.0, 600, 1600],
      [6.08, 410, 1767],
      [6.4, 410, 1767],
      [6.72, 835, 1840],
      [7.0, 850, 1850],
    ];
    const FLASH_PORT = [
      [6.12, 0.12, 0.2],
      [6.68, 0.1, 0.24],
    ];

    async function renderPort(t) {
      hideEverything();

      if (t < 1.0) {
        H.bug.style.display = "inline-flex";
        H.a.style.display = "block";
        reelFullEl.style.display = "block";
        const frame = clipFrame("night_flight", 1.4 + t);
        await setImg(reelFullImg, frame);
        styleReel({ w: 1080, h: 1920, scale: 1.045 - 0.045 * easeOutCubic(t) });
        reelScrimEl.style.background =
          "linear-gradient(180deg, rgba(7,16,31,.88) 0%, rgba(7,16,31,.56) 30%, rgba(7,16,31,0) 54%, rgba(7,16,31,.4) 100%)";
        animateLines(H.a, t, { stagger: 0.5, dur: 0.2, distance: 46 });
        return;
      }

      if (t < 2.0) {
        appEl.style.display = "block";
        let asset;
        if (t < 1.8) asset = queryState("port", t, 1.14, 0.055);
        else asset = "port/5_day.png";
        appEl.style.transform = "translateY(0px)";
        await setImg(appImg, asset);
        const cp = sampleCursor(B_CURSOR_P, t);
        updateCursor(t, cp.x, cp.y, 1.28, [1.08, 1.78], 1);
        animateTag(H.b, t, 1.0, 2.0, -1.5);
        return;
      }

      if (t < 3.0) {
        H.bug.style.display = "inline-flex";
        reelFullEl.style.display = "block";
        if (t < 2.5) {
          const frame = clipFrame("day_flight", 1.15 + (t - 2.0));
          await setImg(reelFullImg, frame);
          styleReel({ w: 1080, h: 1920, scale: 1 });
          reelScrimEl.style.background =
            "linear-gradient(180deg, rgba(7,16,31,.35) 0%, rgba(7,16,31,0) 24%)";
          H.cDay.style.display = "block";
          H.cNight.style.display = "none";
          const local = t - 2.0;
          const e = easeOutBack(clamp(local / 0.22));
          H.cDay.style.opacity = String(clamp(local / 0.07));
          H.cDay.style.transform = `translateX(-50%) rotate(${(-2 + (1 - e) * -7).toFixed(2)}deg) scale(${(0.74 + 0.26 * e).toFixed(4)})`;
        } else {
          const frame = clipFrame("night_flight", 1.9 + (t - 2.5));
          await setImg(reelFullImg, frame);
          styleReel({ w: 1080, h: 1920, scale: 1 });
          reelScrimEl.style.background =
            "linear-gradient(180deg, rgba(7,16,31,.35) 0%, rgba(7,16,31,0) 24%)";
          H.cNight.style.display = "block";
          H.cDay.style.display = "none";
          const local = t - 2.5;
          const e = easeOutBack(clamp(local / 0.22));
          H.cNight.style.opacity = String(clamp(local / 0.07));
          H.cNight.style.transform = `translateX(-50%) rotate(${(2 + (1 - e) * 7).toFixed(2)}deg) scale(${(0.74 + 0.26 * e).toFixed(4)})`;
        }
        return;
      }

      if (t < 5.0) {
        H.bug.style.display = "inline-flex";
        H.d.style.display = "block";
        reelFullEl.style.display = "block";
        const frame = clipFrame("night_west", 4.3 + (t - 3.0));
        await setImg(reelFullImg, frame);
        styleReel({ w: 1080, h: 1920, scale: 1 });
        reelScrimEl.style.background =
          "linear-gradient(180deg, rgba(7,16,31,.93) 0%, rgba(7,16,31,.68) 24%, rgba(7,16,31,.14) 46%, rgba(7,16,31,0) 60%)";
        const beat = clamp(Math.floor(t - 3.0), 0, 1);
        const local = t - (3.0 + beat);
        H.dTexts.forEach((el, i) => {
          if (i === beat) {
            el.style.display = "block";
            animateLines(el, local, { stagger: 0.06, dur: 0.22, distance: 42 });
          } else {
            el.style.display = "none";
          }
        });
        return;
      }

      if (t < 6.0) {
        H.bug.style.display = "inline-flex";
        H.e.style.display = "block";
        reelFullEl.style.display = "block";
        let frame;
        let start;
        if (t < 5.5) {
          frame = D.stops.seoul;
          start = 5.0;
        } else {
          frame = D.stops.newdelhi;
          start = 5.5;
        }
        await setImg(reelFullImg, frame);
        const u = (t - start) / 0.5;
        styleReel({ w: 1080, h: 1920, scale: 1 + 0.06 * u, origin: "50% 42%" });
        const e = easeOutBack(prog(t, 5.0, 5.22));
        const cutLocal = t >= 5.5 ? t - 5.5 : t - 5.0;
        const pulse = 1 + 0.045 * (1 - easeOutCubic(clamp(cutLocal / 0.14)));
        H.e.style.opacity = String(clamp(prog(t, 5.0, 5.07) * 1.6));
        H.e.style.transform = `translateX(-50%) rotate(${(-1.5 + (1 - e) * -4).toFixed(2)}deg) scale(${((0.78 + 0.22 * e) * pulse).toFixed(4)})`;
        return;
      }

      if (t < 7.0) {
        appEl.style.display = "block";
        let asset;
        if (t < 6.12) asset = "play_port/f_000.png";
        else if (t < 6.68) {
          const states = META.port.exportStates;
          const idx = clamp(
            Math.floor((t - 6.12) / (0.56 / states.length)),
            0,
            states.length - 1,
          );
          asset = states[idx].file;
        } else asset = "port/exported.png";
        appEl.style.transform = "translateY(0px)";
        await setImg(appImg, asset);
        const cp = sampleCursor(F_CURSOR_P, t);
        updateCursor(t, cp.x, cp.y, 1.28, [6.11], 1);
        animateTag(H.f, t, 6.0, 7.0, -1.5);
        flashEl.style.opacity = hypeFlash(t, FLASH_PORT).toFixed(3);
        return;
      }

      // Shot G — typographic colour cards.
      H.bug.style.display = "inline-flex";
      H.g.style.display = "block";
      const card = clamp(Math.floor((t - 7.0) / 0.5), 0, 3);
      const local = t - (7.0 + card * 0.5);
      H.g.dataset.theme = G_THEMES[card];
      H.gCards.forEach((c, i) => {
        c.style.display = i === card ? "block" : "none";
      });
      const active = H.gCards[card];
      animateLines(active, local, { stagger: 0.05, dur: 0.21, distance: 42 });
      const sub = active.querySelector(".hg-sub");
      const sU = prog(local, 0.11, 0.32);
      const sE = easeOutCubic(sU);
      sub.style.opacity = String(sE * 0.86);
      sub.style.transform = `translateY(${((1 - sE) * 18).toFixed(2)}px)`;
    }

    window.renderHypeAt = async (t) => {
      if (t >= 9.0) {
        hideEverything();
        hypeRoot.style.display = "none";
        endEl.style.display = "block";
        renderEnd(t, 9.0);
        return;
      }
      endEl.style.display = "none";
      hypeRoot.style.display = "block";
      if (IS_LAND) await renderLand(t);
      else await renderPort(t);
    };
  };
})();
