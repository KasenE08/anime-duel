/* ==========================================================================
   timeline.js — the engine.

   THE ONE BIG RULE OF THIS PROJECT
   --------------------------------
   Every frame is a *pure function of time*:   picture = render(t)

   Nothing is remembered from the previous frame. No "x += velocity" each
   frame, no Math.random(). Instead, everything asks "where should I be at
   time t?". That is what makes pause, scrub, 0.5x speed and replay show
   exactly the same picture every time, and it's why an "impact frame" at
   t = 52.300s will always be there when you scrub back to it.

   This file provides the building blocks for that:
     • math helpers        clamp, lerp, range, smoothstep
     • Ease                easing curves (how motion speeds up / slows down)
     • track()             keyframes → a function of t
     • hash / noise / rng  randomness that is repeatable
     • Clock               the play/pause/seek/speed state
     • scenes + beats      what to draw when, and the scrub-bar markers
     • render()            draws one complete frame for time t
   ========================================================================== */
(function () {
  'use strict';

  // One global namespace for the whole project. Every file adds to it.
  const Duel = (window.Duel = window.Duel || {});

  // Logical stage size. All drawing code uses these coordinates; the player
  // scales the canvas so 1920×1080 fits whatever screen we're on.
  Duel.W = 1920;
  Duel.H = 1080;
  Duel.DURATION = 60;   // seconds
  Duel.FPS = 60;        // only used for frame-stepping and the debug frame count
  Duel.debug = true;    // show the debug HUD (press D to toggle)

  /* ------------------------------------------------------------------------
     Math helpers
     ------------------------------------------------------------------------ */
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  // Linear interpolation: k=0 → a, k=1 → b, k=0.5 → halfway.
  const lerp = (a, b, k) => a + (b - a) * k;

  // How far t is through the window [start, end], as 0..1 (clamped).
  // This is used constantly: range(t, 5, 7) is 0 before 5s, 1 after 7s,
  // and climbs smoothly in between. Feed it to an easing curve for style.
  const range = (t, start, end) => clamp((t - start) / (end - start), 0, 1);

  // Smooth 0..1 ramp with gentle start and end.
  const smoothstep = (k) => k * k * (3 - 2 * k);

  // Goes 0 → 1 → 0 over [start, end] (a "bump"). Handy for flashes.
  const pulse = (t, start, end) => {
    const k = range(t, start, end);
    return Math.sin(k * Math.PI);
  };

  /* ------------------------------------------------------------------------
     Easing curves
     Input k is progress 0..1 (linear). Output is "how far along the motion
     looks". outCubic starts fast and lands softly (a dash that brakes);
     inCubic starts slow and slams in (a wind-up punch); outBack overshoots
     and settles (a recoil). These names follow the common easings.net set.
     ------------------------------------------------------------------------ */
  const Ease = {
    linear: (k) => k,
    inQuad: (k) => k * k,
    outQuad: (k) => 1 - (1 - k) * (1 - k),
    inOutQuad: (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2),
    inCubic: (k) => k * k * k,
    outCubic: (k) => 1 - Math.pow(1 - k, 3),
    inOutCubic: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
    inQuart: (k) => k * k * k * k,
    outQuart: (k) => 1 - Math.pow(1 - k, 4),
    inOutQuart: (k) => (k < 0.5 ? 8 * k * k * k * k : 1 - Math.pow(-2 * k + 2, 4) / 2),
    inExpo: (k) => (k === 0 ? 0 : Math.pow(2, 10 * k - 10)),
    outExpo: (k) => (k === 1 ? 1 : 1 - Math.pow(2, -10 * k)),
    inOutExpo: (k) =>
      k === 0 ? 0 : k === 1 ? 1 : k < 0.5 ? Math.pow(2, 20 * k - 10) / 2 : (2 - Math.pow(2, -20 * k + 10)) / 2,
    inBack: (k) => 2.70158 * k * k * k - 1.70158 * k * k,
    outBack: (k) => 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2),
    outElastic: (k) =>
      k === 0 ? 0 : k === 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1,
    // Hold the previous value, then snap at the very end. Anime loves
    // snapping between poses ("animating on twos/threes"); this is how.
    step: (k) => (k < 1 ? 0 : 1),
  };

  /* ------------------------------------------------------------------------
     mix(a, b, k): interpolate numbers, arrays or objects of numbers.
     So a keyframe value can be 5, or [x, y], or {x, y, zoom}, or a whole
     character pose {hip: 0.2, knee: -1.1, ...}, and track() just works.
     ------------------------------------------------------------------------ */
  function mix(a, b, k) {
    if (typeof a === 'number') return a + (b - a) * k;
    if (Array.isArray(a)) {
      const out = new Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = mix(a[i], b[i], k);
      return out;
    }
    const out = {};
    for (const key in a) out[key] = key in b ? mix(a[key], b[key], k) : a[key];
    return out;
  }

  /* ------------------------------------------------------------------------
     track(keys) — the keyframe system.

       const x = track([
         [0,   200],               // at 0s, x = 200
         [1.5, 900, 'inCubic'],    // by 1.5s, x = 900, easing *into* this key
         [2,   900],               // hold until 2s
         [3,   400, 'outBack'],    // recoil back with an overshoot
       ]);
       x(1.0)  // → somewhere between 200 and 900, on an inCubic curve

     Each key is [time, value, easing?]. The easing on a key describes the
     motion that *arrives* at it. Default easing is 'inOutQuad'.
     Before the first key we hold the first value; after the last, the last.
     ------------------------------------------------------------------------ */
  function track(keys) {
    // Pre-resolve easing names into functions once, not every frame.
    const ks = keys.map(([time, value, ease]) => ({
      time,
      value,
      ease: typeof ease === 'function' ? ease : Ease[ease || 'inOutQuad'],
    }));
    for (const k of ks) {
      if (!k.ease) throw new Error('track(): unknown easing in key at t=' + k.time);
    }
    const fn = function (t) {
      if (t <= ks[0].time) return ks[0].value;
      const last = ks[ks.length - 1];
      if (t >= last.time) return last.value;
      // Find the key we're heading towards (tracks are short; a linear scan is fine).
      let i = 1;
      while (ks[i].time < t) i++;
      const a = ks[i - 1];
      const b = ks[i];
      const k = (t - a.time) / (b.time - a.time);
      return mix(a.value, b.value, b.ease(k));
    };
    fn.keys = ks; // exposed for debugging
    return fn;
  }

  /* ------------------------------------------------------------------------
     Repeatable randomness.

     Math.random() gives a different answer each call, which would make every
     replay different. Instead we *hash* a number: hash(17) always returns the
     same "random-looking" value. Particle #17 of an explosion therefore
     always flies in the same direction, no matter when you scrub to it.
     ------------------------------------------------------------------------ */

  // hash(x, seed) → float in [0, 1). x and seed should be integers.
  function hash(x, seed) {
    let h = Math.imul((x | 0) ^ Math.imul((seed | 0) + 0x9e3779b9, 0x85ebca6b), 0xc2b2ae35);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  // Random float in [min, max) for item i of a group identified by seed.
  const rand = (i, seed, min = 0, max = 1) => min + (max - min) * hash(i, seed);

  // Smooth 1-D "value noise" in [-1, 1]: like a random walk that you can
  // sample at any x and always get the same answer. Used for camera shake,
  // wind gusts, flicker. Larger x steps = more jittery.
  function noise(x, seed = 0) {
    const i = Math.floor(x);
    const f = x - i;
    const a = hash(i, seed) * 2 - 1;
    const b = hash(i + 1, seed) * 2 - 1;
    return lerp(a, b, smoothstep(f));
  }

  // A seeded sequence generator, for building fixed layouts once at load
  // time (star positions, cliff outlines). Same seed → same sequence.
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      // mulberry32
      s = (s + 0x6d2b79f5) | 0;
      let r = Math.imul(s ^ (s >>> 15), 1 | s);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------------
     Colour helpers. Colours are kept as [r, g, b] arrays so track() can
     blend them (sunset → night is just a track of colours).
     ------------------------------------------------------------------------ */
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

  /* ------------------------------------------------------------------------
     Clock — the only thing in the project that changes over real time.
     It holds the current time and whether we're playing. The player calls
     clock.update(realSeconds) each animation frame; everyone else just reads
     clock.time.
     ------------------------------------------------------------------------ */
  class Clock {
    constructor(duration) {
      this.duration = duration;
      this.time = 0;
      this.playing = false;
      this.speed = 1;
      this._listeners = new Set();
    }

    // Advance by real elapsed seconds. Returns true if time moved.
    update(realDt) {
      if (!this.playing) return false;
      // If the tab was in the background, realDt could be huge. Cap it so we
      // don't jump a whole scene ahead when the user comes back.
      const dt = Math.min(realDt, 0.1) * this.speed;
      this.time += dt;
      if (this.time >= this.duration) {
        this.time = this.duration;
        this.playing = false;
        this._emit();
      }
      return true;
    }

    play() {
      if (this.time >= this.duration) this.time = 0; // replay from the end
      this.playing = true;
      this._emit();
    }
    pause() {
      this.playing = false;
      this._emit();
    }
    toggle() {
      this.playing ? this.pause() : this.play();
    }
    seek(t) {
      this.time = clamp(t, 0, this.duration);
      this._emit();
    }
    restart() {
      this.time = 0;
      this.play();
    }
    setSpeed(s) {
      this.speed = s;
      this._emit();
    }

    // Tiny event system: the UI subscribes to redraw buttons on change.
    on(fn) {
      this._listeners.add(fn);
    }
    _emit() {
      for (const fn of this._listeners) fn(this);
    }
  }

  /* ------------------------------------------------------------------------
     Scenes and beats.

     A scene is { name, start, end, draw(ctx, t, local) }. render() calls
     every scene whose [start, end) contains t. "local" is t - start, i.e.
     seconds since the scene began, which is easier to keyframe against.
     Scenes may overlap (e.g. a background scene spanning all 60s plus a
     foreground scene for one shot); they are drawn in the order added,
     sorted by `layer` (lower first).

     A beat is a marker on the scrub bar: { t, label, kind }.
     kind 'section' = start of a storyboard section, 'hit' = a key moment.
     ------------------------------------------------------------------------ */
  Duel.scenes = [];
  Duel.beats = [];

  Duel.addScene = function (scene) {
    scene.layer = scene.layer || 0;
    Duel.scenes.push(scene);
    Duel.scenes.sort((a, b) => a.layer - b.layer);
  };

  Duel.addBeat = function (t, label, kind = 'section') {
    Duel.beats.push({ t, label, kind });
    Duel.beats.sort((a, b) => a.t - b.t);
  };

  // Name of the storyboard section that contains time t.
  Duel.sectionAt = function (t) {
    let label = '';
    for (const b of Duel.beats) {
      if (b.kind === 'section' && b.t <= t) label = b.label;
    }
    return label;
  };

  /* ------------------------------------------------------------------------
     render(ctx, t) — draw one complete frame.
     ctx is already scaled so that (0,0)–(1920,1080) covers the canvas.
     ------------------------------------------------------------------------ */
  Duel.render = function (ctx, t) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, Duel.W, Duel.H);

    for (const s of Duel.scenes) {
      // A scene ending exactly at DURATION also shows on the very last frame.
      const active = t >= s.start && (t < s.end || (s.end >= Duel.DURATION && t <= s.end));
      if (!active) continue;
      ctx.save(); // each scene starts with a clean drawing state
      s.draw(ctx, t, t - s.start);
      ctx.restore();
    }

    if (Duel.debug) drawHUD(ctx, t);
  };

  // Debug overlay: exact time, frame number and section. Press D to toggle.
  function drawHUD(ctx, t) {
    ctx.save();
    ctx.font = '600 26px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';
    const lines = [
      `t = ${t.toFixed(3)}s`,
      `frame ${Math.floor(t * Duel.FPS)} @${Duel.FPS}`,
      Duel.sectionAt(t),
    ];
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(24, 24, 360, 30 * lines.length + 20);
    ctx.fillStyle = '#fff';
    lines.forEach((line, i) => ctx.fillText(line, 36, 34 + i * 30));
    ctx.restore();
  }

  // Export everything for the other files.
  Object.assign(Duel, {
    clamp, lerp, range, smoothstep, pulse,
    Ease, mix, track,
    hash, rand, noise, makeRng,
    rgb,
    Clock,
  });
  Duel.clock = new Clock(Duel.DURATION);
})();
