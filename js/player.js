/* ==========================================================================
   player.js — connects the engine to the screen and the controls.

   Jobs:
     1. Fit the 16:9 canvas to any screen, sharp on retina displays.
     2. Run the animation loop (requestAnimationFrame).
     3. Wire up the playback controls, auto-hide them, and keyboard shortcuts.

   Nothing here decides *what* is drawn; that's Duel.render(ctx, t).
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;
  const clock = Duel.clock;

  const app = document.getElementById('app');
  const frame = document.getElementById('frame');
  const canvas = document.getElementById('stage');
  // alpha:false tells the browser the canvas is opaque, so it can skip
  // blending it with the page. A small but free speed-up.
  const ctx = canvas.getContext('2d', { alpha: false });

  let scale = 1;      // canvas pixels per logical (1920×1080) unit
  let dirty = true;   // does the canvas need redrawing even if paused?

  /* ------------------------------------------------------------------------
     1. Fit the stage
     ------------------------------------------------------------------------ */
  function fit() {
    // The space available (inside #app's safe-area padding).
    const style = getComputedStyle(app);
    const availW = app.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const availH = app.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

    // Largest 16:9 box that fits.
    let w = availW;
    let h = (w * 9) / 16;
    if (h > availH) {
      h = availH;
      w = (h * 16) / 9;
    }
    w = Math.floor(w);
    h = Math.floor(h);
    frame.style.width = w + 'px';
    frame.style.height = h + 'px';

    // On a retina screen 1 CSS pixel = 2–3 real pixels. Give the canvas that
    // many pixels so lines stay crisp, but cap at 2× because 3× (iPhone)
    // means 2.25× more pixels to fill per frame for very little visible gain.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    scale = canvas.width / Duel.W;
    dirty = true;
  }
  // ResizeObserver catches everything: window resize, phone rotation,
  // Safari's toolbar collapsing, entering/leaving fullscreen.
  new ResizeObserver(fit).observe(app);
  fit();

  /* ------------------------------------------------------------------------
     2. The animation loop
     ------------------------------------------------------------------------ */
  let lastNow = performance.now();

  function tick(now) {
    const realDt = (now - lastNow) / 1000;
    lastNow = now;

    const prevT = clock.time;
    const moved = clock.update(realDt);
    if (moved) Duel.audio.update(prevT, clock.time);

    // Only draw when something changed: saves battery while paused.
    if (moved || dirty) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      Duel.render(ctx, clock.time);
      dirty = false;
      updateTimeUI();
    }
    requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------------
     3. Controls
     ------------------------------------------------------------------------ */
  // Icons as inline SVG (no image files to load).
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>',
    restart: '<svg viewBox="0 0 24 24"><path d="M12 5V1.5L7 6.5l5 5V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z"/></svg>',
    replay: '<svg viewBox="0 0 24 24"><path d="M12 5V1.5L7 6.5l5 5V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5v2H6v3zm11-5h5v5h-2V6h-3zM6 15v3h3v2H4v-5zm12 0h2v5h-5v-2h3z"/></svg>',
    exitFull: '<svg viewBox="0 0 24 24"><path d="M7 4h2v5H4V7h3zm8 0h2v3h3v2h-5zM4 15h5v5H7v-3H4zm11 0h5v2h-3v3h-2z"/></svg>',
  };

  const $ = (id) => document.getElementById(id);
  const btnPlay = $('btnPlay');
  const btnRestart = $('btnRestart');
  const btnSpeed = $('btnSpeed');
  const btnSound = $('btnSound');
  const btnFull = $('btnFull');
  const bigPlay = $('bigPlay');
  const timeEl = $('time');
  const toastEl = $('toast');
  const scrub = $('scrub');
  const fill = scrub.querySelector('.scrub-fill');
  const thumb = scrub.querySelector('.scrub-thumb');
  const beatsEl = scrub.querySelector('.scrub-beats');
  const bubble = scrub.querySelector('.scrub-bubble');

  btnRestart.innerHTML = ICON.restart;

  // Beat markers on the scrub bar.
  for (const b of Duel.beats) {
    const el = document.createElement('div');
    el.className = 'beat ' + b.kind;
    el.style.left = (b.t / Duel.DURATION) * 100 + '%';
    el.title = `${b.t.toFixed(1)}s · ${b.label}`;
    beatsEl.appendChild(el);
  }

  // Refresh buttons whenever the clock changes state.
  function updateButtons() {
    btnPlay.innerHTML = clock.playing ? ICON.pause : ICON.play;
    btnPlay.setAttribute('aria-label', clock.playing ? 'Pause' : 'Play');
    btnSpeed.textContent = clock.speed === 1 ? '1×' : '0.5×';
    btnSound.innerHTML = Duel.audio.muted ? ICON.soundOff : ICON.soundOn;
    const atEnd = clock.time >= Duel.DURATION;
    bigPlay.innerHTML = atEnd ? ICON.replay : ICON.play;
    // Big button only at the very start or the very end, so it never
    // covers a paused frame you're inspecting.
    bigPlay.classList.toggle('hidden', clock.playing || !(clock.time === 0 || atEnd));
  }

  function updateTimeUI() {
    const k = clock.time / Duel.DURATION;
    fill.style.width = k * 100 + '%';
    thumb.style.left = k * 100 + '%';
    timeEl.textContent = `${clock.time.toFixed(1)} / ${Duel.DURATION.toFixed(1)}`;
    scrub.setAttribute('aria-valuenow', clock.time.toFixed(1));
  }

  clock.on(() => {
    dirty = true;
    updateButtons();
    showUI();
  });

  btnPlay.addEventListener('click', () => clock.toggle());
  bigPlay.addEventListener('click', () => clock.play());
  btnRestart.addEventListener('click', () => clock.restart());
  btnSpeed.addEventListener('click', () => clock.setSpeed(clock.speed === 1 ? 0.5 : 1));
  btnSound.addEventListener('click', () => {
    Duel.audio.setMuted(!Duel.audio.muted); // the tap itself unlocks iOS audio
    updateButtons();
  });

  /* ---------- scrubbing ---------- */
  let scrubbing = false;
  let wasPlaying = false;

  // Pointer x → time. Snaps to a beat marker if within 8 screen pixels,
  // which makes it easy to jump exactly to a section start.
  function timeFromPointer(e) {
    const r = scrub.getBoundingClientRect();
    const k = Duel.clamp((e.clientX - r.left) / r.width, 0, 1);
    let t = k * Duel.DURATION;
    const snapT = (8 / r.width) * Duel.DURATION;
    for (const b of Duel.beats) if (Math.abs(b.t - t) < snapT) t = b.t;
    return t;
  }

  function showBubble(t) {
    bubble.textContent = `${t.toFixed(2)}s · ${Duel.sectionAt(t)}`;
    bubble.style.left = (t / Duel.DURATION) * 100 + '%';
  }

  scrub.addEventListener('pointerdown', (e) => {
    scrubbing = true;
    wasPlaying = clock.playing;
    clock.pause();
    scrub.classList.add('dragging');
    scrub.setPointerCapture(e.pointerId); // keep getting moves outside the bar
    const t = timeFromPointer(e);
    clock.seek(t);
    showBubble(t);
  });
  scrub.addEventListener('pointermove', (e) => {
    const t = timeFromPointer(e);
    showBubble(t); // hover preview on desktop
    if (scrubbing) clock.seek(t);
  });
  const endScrub = () => {
    if (!scrubbing) return;
    scrubbing = false;
    scrub.classList.remove('dragging');
    if (wasPlaying) clock.play();
  };
  scrub.addEventListener('pointerup', endScrub);
  scrub.addEventListener('pointercancel', endScrub);

  /* ---------- fullscreen ---------- */
  const fsSupported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;

  function toggleFullscreen() {
    if (!fsSupported) {
      // iPhone Safari only allows fullscreen for <video>, not a canvas.
      toast('iPhone Safari can’t go fullscreen from a web page.<br>Tip: Share → <b>Add to Home Screen</b>, then open it from the icon for a full-screen view.');
      return;
    }
    if (fsElement()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      (app.requestFullscreen || app.webkitRequestFullscreen).call(app);
      // On Android, also try to lock to landscape (ignored if unsupported).
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    }
  }
  function updateFullIcon() {
    btnFull.innerHTML = fsElement() ? ICON.exitFull : ICON.full;
  }
  btnFull.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullIcon);
  document.addEventListener('webkitfullscreenchange', updateFullIcon);
  updateFullIcon();

  let toastTimer;
  function toast(html) {
    toastEl.innerHTML = html;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 5000);
  }

  /* ---------- auto-hide ---------- */
  // Controls stay visible while paused. While playing, they fade out after
  // 2.5s without input. Mouse movement or a tap brings them back.
  let hideTimer;
  function showUI() {
    frame.classList.remove('ui-hidden');
    clearTimeout(hideTimer);
    if (clock.playing && !scrubbing) {
      hideTimer = setTimeout(() => frame.classList.add('ui-hidden'), 2500);
    }
  }
  frame.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') showUI();
  });
  // Remember whether the controls were hidden at the moment of the press,
  // *before* showUI() reveals them (pointerdown fires before click).
  let hiddenAtPress = false;
  frame.addEventListener('pointerdown', () => {
    hiddenAtPress = frame.classList.contains('ui-hidden');
    showUI();
  });

  // Tapping the picture: if the controls were hidden, just reveal them
  // (so a tap on a phone doesn't accidentally pause). Otherwise play/pause.
  canvas.addEventListener('click', () => {
    if (!hiddenAtPress) clock.toggle();
  });

  /* ---------- keyboard ---------- */
  //  Space/K play-pause · ←/→ ±1s (Shift ±5s) · ,/. one frame back/forward
  //  R restart · S speed · M mute · F fullscreen · D debug overlay · B bones
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const frameDt = 1 / Duel.FPS;
    switch (e.key) {
      case ' ':
      case 'k':
        clock.toggle();
        break;
      case 'ArrowLeft':
        clock.seek(clock.time - (e.shiftKey ? 5 : 1));
        break;
      case 'ArrowRight':
        clock.seek(clock.time + (e.shiftKey ? 5 : 1));
        break;
      case ',':
        clock.pause();
        clock.seek(clock.time - frameDt);
        break;
      case '.':
        clock.pause();
        clock.seek(clock.time + frameDt);
        break;
      case 'r':
        clock.restart();
        break;
      case 's':
        btnSpeed.click();
        break;
      case 'm':
        btnSound.click();
        break;
      case 'f':
        toggleFullscreen();
        break;
      case 'd':
        Duel.debug = !Duel.debug;
        dirty = true;
        break;
      case 'b':
        Duel.showBones = !Duel.showBones; // skeleton overlay
        dirty = true;
        break;
      default:
        return; // don't block keys we don't use
    }
    e.preventDefault();
  });

  // Start: paused on frame 0, waiting for the big play button.
  updateButtons();
  updateTimeUI();
  requestAnimationFrame(tick);
})();
