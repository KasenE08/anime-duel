/* ==========================================================================
   camera.js — a virtual camera over the 1920×1080 "world".

   A camera is a plain object:
     { x, y,     the world point that appears at the centre of the screen
       zoom,     1 = normal, 2 = twice as close
       rot,      dutch tilt in radians (tilted horizon = tension)
       shake }   shake strength in pixels (0 = steady)

   Scenes compute a camera from t (usually with track()), then draw inside
   Camera.begin(ctx, cam, t) … Camera.end(ctx).

   Parallax: far things move less than near things when the camera moves.
   Camera.layer(cam, depth) returns a weaker copy of the camera for a
   background layer: depth 0 = fixed to the screen (sky), depth 1 = moves
   fully with the camera (the ground the fighters stand on).
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;
  const { W, H, noise, lerp } = Duel;

  // The camera "at rest": looking at the middle of the stage.
  const REST = { x: W / 2, y: H / 2, zoom: 1, rot: 0, shake: 0 };

  // Shake offset at time t. Uses noise() (not Math.random) so a shake looks
  // identical every replay. freq = how many direction changes per second.
  function shakeOffset(t, amount, freq = 28, seed = 1) {
    if (!amount) return { x: 0, y: 0, r: 0 };
    const p = t * freq;
    return {
      x: noise(p, seed) * amount,
      y: noise(p, seed + 101) * amount,
      r: noise(p, seed + 202) * amount * 0.0008, // a little rotation sells it
    };
  }

  // Fill in any missing fields from REST, so scenes can write { zoom: 1.3 }.
  function make(partial) {
    return Object.assign({}, REST, partial);
  }

  // Apply the camera to the canvas. Order matters:
  //   move origin to screen centre → shake → tilt → zoom → look at (x, y).
  function begin(ctx, cam, t) {
    const s = shakeOffset(t, cam.shake);
    ctx.save();
    ctx.translate(W / 2 + s.x, H / 2 + s.y);
    ctx.rotate(cam.rot + s.r);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
  }

  function end(ctx) {
    ctx.restore();
  }

  // Weaker camera for a parallax layer at the given depth (0..1).
  function layer(cam, depth) {
    return {
      x: lerp(W / 2, cam.x, depth),
      y: lerp(H / 2, cam.y, depth),
      zoom: lerp(1, cam.zoom, depth),
      rot: cam.rot,              // tilt applies to everything equally
      shake: cam.shake * depth,  // the sky doesn't shake as much as the ground
    };
  }

  // Convert a world point to screen coordinates (ignoring shake). Useful
  // for things drawn in screen space that must line up with the world,
  // like an eye cut-in panel pointing at a character.
  function toScreen(cam, wx, wy) {
    const dx = (wx - cam.x) * cam.zoom;
    const dy = (wy - cam.y) * cam.zoom;
    const c = Math.cos(cam.rot);
    const s = Math.sin(cam.rot);
    return { x: W / 2 + dx * c - dy * s, y: H / 2 + dx * s + dy * c };
  }

  Duel.Camera = { REST, make, begin, end, layer, shakeOffset, toScreen };
})();
