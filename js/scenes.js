/* ==========================================================================
   scenes.js — the storyboard.

   PHASE 1 CONTENT: the real background (sky, sun, stars, parallax cliffs,
   ground, sunset → night over 60s) plus a TEST loop: two placeholder shapes
   (blue = Kaze, red = Rook) dash, clash, recoil and leap. It exists to prove
   the engine: keyframes, easing, camera, parallax and repeatable randomness.
   Phase 4 replaces the test loop with the real 9 storyboard beats.
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;
  const { W, H, track, Ease, range, lerp, rgb, rand, makeRng, Camera } = Duel;

  /* ------------------------------------------------------------------------
     Storyboard sections → tall markers on the scrub bar.
     ------------------------------------------------------------------------ */
  const SECTIONS = [
    [0, 'Stare-down'],
    [5, 'First clash'],
    [12, 'Fast exchange'],
    [22, 'Rook lands a hit'],
    [28, 'Kaze powers up'],
    [36, 'Aerial chase'],
    [44, 'Beam clash'],
    [52, 'Final strike'],
    [57, 'Aftermath'],
  ];
  SECTIONS.forEach(([t, label]) => Duel.addBeat(t, label, 'section'));

  const GROUND_Y = 860; // where feet touch the ground, in world coordinates

  /* ========================================================================
     BACKGROUND — reused by every scene in phase 4.
     ======================================================================== */

  // Colour tracks over the full 60 seconds: sunset → dusk → night.
  const skyTop = track([
    [0, [96, 54, 124]],
    [22, [72, 40, 112]],
    [40, [30, 24, 72]],
    [56, [9, 11, 32]],
  ]);
  const skyBottom = track([
    [0, [255, 156, 92]],
    [22, [240, 108, 92]],
    [40, [112, 60, 112]],
    [56, [32, 28, 68]],
  ]);
  const farColor = track([[0, [134, 76, 116]], [40, [52, 36, 84]], [58, [18, 18, 44]]]);
  const cliffColor = track([[0, [78, 42, 72]], [40, [32, 24, 56]], [58, [12, 12, 30]]]);
  const groundColor = track([[0, [92, 54, 60]], [40, [38, 28, 54]], [58, [16, 16, 34]]]);
  const sunY = track([[0, 560], [46, 1040, 'inQuad']]);

  // Fixed layouts are generated ONCE from a seed, so they never change.
  const rng = makeRng(1234);

  const STARS = Array.from({ length: 160 }, () => ({
    x: rng() * W,
    y: rng() * 640,
    r: 0.8 + rng() * 2.2,
    phase: rng() * Math.PI * 2,
  }));

  // Jagged silhouette from x0 to x1: a list of [x, y] points.
  function ridge(x0, x1, step, baseY, height, jag) {
    const pts = [];
    for (let x = x0; x <= x1; x += step * (0.6 + rng() * 0.8)) {
      const hill = Math.sin(x * 0.0021) * 0.5 + Math.sin(x * 0.0057 + 1.3) * 0.3;
      pts.push([x, baseY - height * (0.5 + hill * 0.5) - rng() * jag]);
    }
    pts.push([x1, baseY]);
    return pts;
  }
  const FAR_RIDGE = ridge(-1600, 3600, 70, 760, 260, 50);
  const NEAR_RIDGE = ridge(-1800, 3800, 110, 860, 360, 90);

  function drawShape(ctx, pts, bottomY) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], bottomY);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(pts[pts.length - 1][0], bottomY);
    ctx.closePath();
  }

  // Draw sky + parallax layers for camera `cam` at time t.
  function drawBackground(ctx, t, cam) {
    // --- Sky (depth 0: does not move with the camera) ---
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(skyTop(t)));
    g.addColorStop(0.75, rgb(skyBottom(t)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Stars fade in as night falls, each twinkling on its own phase.
    const starA = range(t, 30, 50);
    if (starA > 0) {
      ctx.fillStyle = '#fff';
      for (const s of STARS) {
        ctx.globalAlpha = starA * (0.55 + 0.45 * Math.sin(t * 2.5 + s.phase));
        ctx.fillRect(s.x, s.y, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }

    // Sun (depth 0.05: barely moves) with an additive glow.
    Camera.begin(ctx, Camera.layer(cam, 0.05), t);
    const sy = sunY(t);
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(1300, sy, 40, 1300, sy, 420);
    glow.addColorStop(0, 'rgba(255,190,120,0.55)');
    glow.addColorStop(1, 'rgba(255,120,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(880, sy - 420, 840, 840);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgb(255,226,170)';
    ctx.beginPath();
    ctx.arc(1300, sy, 100, 0, Math.PI * 2);
    ctx.fill();
    Camera.end(ctx);

    // Far mountains (depth 0.25).
    Camera.begin(ctx, Camera.layer(cam, 0.25), t);
    drawShape(ctx, FAR_RIDGE, H + 400);
    ctx.fillStyle = rgb(farColor(t));
    ctx.fill();
    Camera.end(ctx);

    // Near cliffs (depth 0.55), with a warm rim light along the top edge
    // (a simple cel-shading trick: a bright line where the sky lights them).
    Camera.begin(ctx, Camera.layer(cam, 0.55), t);
    drawShape(ctx, NEAR_RIDGE, H + 500);
    ctx.fillStyle = rgb(cliffColor(t));
    ctx.fill();
    ctx.strokeStyle = rgb(skyBottom(t), 0.5);
    ctx.lineWidth = 4;
    ctx.stroke();
    Camera.end(ctx);

    // Ground (depth 1: moves with the camera, like the fighters).
    Camera.begin(ctx, cam, t);
    ctx.fillStyle = rgb(groundColor(t));
    ctx.fillRect(-2000, GROUND_Y, W + 4000, 1400);
    ctx.fillStyle = rgb(skyBottom(t), 0.35); // lit edge of the ground plane
    ctx.fillRect(-2000, GROUND_Y, W + 4000, 6);
    Camera.end(ctx);
  }

  Duel.drawBackground = drawBackground;
  Duel.GROUND_Y = GROUND_Y;

  /* ========================================================================
     PHASE 1 TEST LOOP (12 seconds, repeats 5× over the 60s)
     ======================================================================== */
  const LOOP = 12;
  const CLASH = 3.2; // when the shapes meet, in loop time

  // Keyframes for both shapes. Read these like an animator's dope sheet.
  const blueX = track([
    [0, 420],
    [2, 420],
    [CLASH, 900, 'inCubic'],     // dash: slow start, slams into the clash
    [4.2, 640, 'outBack'],        // recoil with a little overshoot
    [6, 640],
    [7.5, 1560, 'inOutQuad'],     // leap over Rook
    [10, 1560],
    [11.5, 420, 'inOutQuad'],     // leap back home
    [12, 420],
  ]);
  const redX = track([
    [0, 1500],
    [2, 1500],
    [CLASH, 1020, 'inCubic'],
    [4.2, 1280, 'outBack'],
    [10.5, 1280],
    [12, 1500, 'inOutQuad'],      // walk back home
  ]);
  // Jump height: a half sine over each leap window.
  function blueJump(lt) {
    if (lt > 6 && lt < 7.5) return Math.sin(range(lt, 6, 7.5) * Math.PI) * 380;
    if (lt > 10 && lt < 11.5) return Math.sin(range(lt, 10, 11.5) * Math.PI) * 380;
    return 0;
  }
  // A full spin during each leap, easing out so it "lands" the rotation.
  function blueSpin(lt) {
    if (lt > 6 && lt < 7.5) return Ease.outCubic(range(lt, 6, 7.5)) * Math.PI * 2;
    if (lt > 10 && lt < 11.5) return -Ease.outCubic(range(lt, 10, 11.5)) * Math.PI * 2;
    return 0;
  }
  // Rook ducks as Kaze flies over (squash = shorter and wider).
  const redSquash = track([[0, 1], [6.2, 1], [6.5, 0.7, 'outQuad'], [7.2, 0.7], [7.6, 1, 'outBack']]);
  // Stretch along the direction of travel during the dash.
  const dashStretch = track([[0, 1], [2, 1], [3.0, 1.35, 'inQuad'], [CLASH, 0.8, 'outQuad'], [3.7, 1, 'outBack']]);

  // Camera: punch in on the clash, settle, slight tilt during leaps.
  const camZoom = track([
    [0, 1],
    [2, 1],
    [CLASH, 1.28, 'inCubic'],
    [3.8, 1.12, 'outQuad'],
    [5.5, 1],
    [12, 1],
  ]);

  // One placeholder fighter: a cel-shaded, outlined shape.
  function drawTestFighter(ctx, x, y, pal, kind, rot, sx, sy) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);
    ctx.translate(0, -110); // pivot at the shape's centre, feet at y
    ctx.rotate(rot);

    ctx.beginPath();
    if (kind === 'diamond') {
      ctx.moveTo(0, -110);
      ctx.lineTo(70, 0);
      ctx.lineTo(0, 110);
      ctx.lineTo(-70, 0);
    } else {
      ctx.roundRect(-85, -105, 170, 210, 22);
    }
    ctx.closePath();

    // 1) base colour
    ctx.fillStyle = rgb(pal.main);
    ctx.fill();
    // 2) cel shadow: a hard-edged darker half, clipped to the shape.
    ctx.save();
    ctx.clip();
    ctx.fillStyle = rgb(pal.shade);
    ctx.fillRect(10, -200, 200, 400);
    ctx.restore();
    // 3) bold outline on top
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = Duel.Palette.outline;
    ctx.stroke();
    ctx.restore();
  }

  // A soft oval shadow on the ground; shrinks as the fighter goes up.
  function drawGroundShadow(ctx, x, height) {
    const k = 1 - Math.min(height / 500, 0.7);
    ctx.fillStyle = `rgba(0,0,0,${0.35 * k})`;
    ctx.beginPath();
    ctx.ellipse(x, GROUND_Y + 4, 90 * k, 16 * k, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clash burst: an expanding ring plus sparks. The sparks show the
  // "repeatable randomness" idea: spark i always gets the same angle and
  // speed from rand(i, seed), so scrubbing back shows the identical burst.
  function drawClash(ctx, lt, x, y, loopIndex) {
    const age = lt - CLASH;
    if (age < 0 || age > 0.8) return;
    const k = age / 0.8;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // ring
    ctx.strokeStyle = `rgba(255,240,200,${1 - k})`;
    ctx.lineWidth = 18 * (1 - k) + 2;
    ctx.beginPath();
    ctx.arc(x, y, 30 + 520 * Ease.outCubic(k), 0, Math.PI * 2);
    ctx.stroke();
    // sparks (a different pattern each loop: the seed includes loopIndex)
    for (let i = 0; i < 24; i++) {
      const ang = rand(i, 50 + loopIndex, 0, Math.PI * 2);
      const dist = rand(i, 80 + loopIndex, 150, 480) * Ease.outQuart(k);
      const len = 40 * (1 - k);
      const px = x + Math.cos(ang) * dist;
      const py = y + Math.sin(ang) * dist + 300 * k * k; // gravity pulls them down
      ctx.strokeStyle = i % 2 ? `rgba(120,200,255,${1 - k})` : `rgba(255,150,60,${1 - k})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(ang) * len, py - Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  Duel.addScene({
    name: 'phase1-test',
    start: 0,
    end: 60,
    draw(ctx, t) {
      const loopIndex = Math.floor(t / LOOP);
      const lt = t % LOOP; // time within the current 12s loop

      // --- positions for this frame (all computed from lt) ---
      const bob = Math.sin(t * 3) * 6; // idle breathing
      const bx = blueX(lt);
      const bh = blueJump(lt);
      const rx = redX(lt);

      // --- camera: follow the midpoint, lift with the jump, punch on clash ---
      const age = lt - CLASH;
      const cam = Camera.make({
        x: (bx + rx) / 2,
        y: 540 - bh * 0.35,
        zoom: camZoom(lt),
        rot: Math.sin(range(lt, 6, 7.5) * Math.PI) * 0.06 - Math.sin(range(lt, 10, 11.5) * Math.PI) * 0.06,
        shake: age >= 0 ? 34 * Math.exp(-age * 5) : 0, // big jolt that dies away
      });

      drawBackground(ctx, t, cam);

      // --- fighters + effects, in world space ---
      Camera.begin(ctx, cam, t);
      drawGroundShadow(ctx, bx, bh);
      drawGroundShadow(ctx, rx, 0);
      const st = dashStretch(lt);
      drawTestFighter(ctx, rx, GROUND_Y + (bh ? 0 : bob * 0.5), Duel.Palette.rook, 'square', 0, st, redSquash(lt));
      drawTestFighter(ctx, bx, GROUND_Y - bh + bob, Duel.Palette.kaze, 'diamond', blueSpin(lt), st, 1 / st);
      drawClash(ctx, lt, 960, GROUND_Y - 120, loopIndex);
      Camera.end(ctx);

      // --- screen-space label ---
      ctx.font = '700 28px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText('PHASE 1 · ENGINE TEST', W - 36, 36);
    },
  });
})();
