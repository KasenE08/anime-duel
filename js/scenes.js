/* ==========================================================================
   scenes.js — the storyboard.

   CURRENT CONTENT (phase 2): the real background (sky, sun, stars, parallax
   cliffs, ground, sunset → night over 60s) plus a 12s demo loop of both
   fighters idling, attacking and reacting. Open index.html?poses for a
   gallery of every pose. Phase 4 replaces the demo with the 9 storyboard
   beats.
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
     PHASE 2 DEMO: both fighters idle, attack and react, on a 12s loop.
     Read the keyframe lists below like an animator's dope sheet:
     [time, pose, easing INTO that pose]. Fast 'outExpo' strikes after
     slower wind-ups is the core of anime timing: long anticipation,
     near-instant hit, a held follow-through, then a slow recovery.
     ======================================================================== */
  const LOOP = 12;
  const KAZE_X = 760;
  const ROOK_X = 1160;
  const HIT_K = 3.62;  // Kaze's slash connects (loop time)
  const HIT_R = 7.72;  // Rook's uppercut connects

  const kazeAnim = Duel.poseTrack(Duel.kaze, [
    [0, 'idle'],
    [2.4, 'idle'],
    [2.9, 'ready', 'inOutQuad'],        // sink: anticipation
    [3.05, 'ready'],
    [3.45, 'slashWind', 'inOutCubic'],  // raise the blade
    [3.52, 'slashWind'],                // tiny hold before the strike
    [HIT_K, 'slash', 'outExpo'],        // STRIKE: ~0.1s
    [4.05, 'slash'],                    // hold the follow-through
    [4.9, 'idle', 'inOutCubic'],        // recover
    [5.75, 'idle'],
    [5.95, 'dodge', 'outCubic'],        // evade Rook's punch
    [6.6, 'dodge'],
    [7.3, 'idle', 'inOutQuad'],
    [HIT_R, 'idle'],
    [HIT_R + 0.1, 'hit', 'outExpo'],    // takes the uppercut
    [8.3, 'hit'],
    [9.3, 'idle', 'inOutCubic'],
    [LOOP, 'idle'],
  ]);

  const rookAnim = Duel.poseTrack(Duel.rook, [
    [0, 'idle'],
    [HIT_K, 'idle'],
    [HIT_K + 0.1, 'hit', 'outExpo'],    // takes the slash
    [4.1, 'hit'],
    [4.9, 'idle', 'inOutQuad'],
    [5.3, 'idle'],
    [5.75, 'punchWind', 'inOutQuad'],
    [5.82, 'punchWind'],
    [5.92, 'punch', 'outExpo'],         // straight punch (Kaze dodges)
    [6.3, 'punch'],
    [6.9, 'idle', 'inOutQuad'],
    [7.0, 'idle'],
    [7.45, 'uppercutWind', 'inOutQuad'],
    [7.55, 'uppercutWind'],
    [HIT_R, 'uppercut', 'outExpo'],     // rising uppercut (connects)
    [8.2, 'uppercut'],
    [9.4, 'idle', 'inOutCubic'],
    [LOOP, 'idle'],
  ]);

  // Forward speed from the pose's x offset, sampled at two nearby times.
  // (Deterministic: just two lookups, no stored previous frame.)
  function speedOf(anim, lt) {
    const dt = 0.04;
    return (anim(lt).x - anim(Math.max(0, lt - dt)).x) / dt;
  }

  const camZoom = track([
    [0, 1.22],
    [2.4, 1.22],
    [HIT_K, 1.38, 'inCubic'],
    [4.6, 1.22, 'inOutQuad'],
    [7.4, 1.22],
    [HIT_R, 1.36, 'inCubic'],
    [9, 1.22, 'inOutQuad'],
  ]);

  // Debug label above a fighter: which poses are blending right now.
  function poseLabel(ctx, cam, x, text, color) {
    const p = Camera.toScreen(cam, x, GROUND_Y - 470);
    ctx.font = '600 24px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const w = ctx.measureText(text).width + 20;
    ctx.fillRect(p.x - w / 2, p.y - 18, w, 34);
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, p.x, p.y);
  }

  function drawDemo(ctx, t) {
    const lt = t % LOOP;
    const kPose = Duel.breathe(kazeAnim(lt), t, 1, 0);
    const rPose = Duel.breathe(rookAnim(lt), t, 1, 1.7);

    const sinceK = lt - HIT_K;
    const sinceR = lt - HIT_R;
    const shake =
      (sinceK >= 0 ? 22 * Math.exp(-sinceK * 7) : 0) + (sinceR >= 0 ? 26 * Math.exp(-sinceR * 7) : 0);
    const cam = Camera.make({ x: 960, y: 600, zoom: camZoom(lt), shake });

    drawBackground(ctx, t, cam);
    Camera.begin(ctx, cam, t);
    // Soft ground shadows under each fighter's hips.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(KAZE_X + kPose.x, GROUND_Y + 2, 110, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(ROOK_X - rPose.x, GROUND_Y + 2, 125, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    Duel.rook.draw(ctx, rPose, { x: ROOK_X, y: GROUND_Y, facing: -1, scale: 1.05, t, vel: speedOf(rookAnim, lt) });
    Duel.kaze.draw(ctx, kPose, { x: KAZE_X, y: GROUND_Y, facing: 1, t, vel: speedOf(kazeAnim, lt) });
    Camera.end(ctx);

    if (Duel.debug) {
      poseLabel(ctx, cam, KAZE_X + kPose.x, 'KAZE: ' + kazeAnim.label(lt), '#9fd4ff');
      poseLabel(ctx, cam, ROOK_X - rPose.x, 'ROOK: ' + rookAnim.label(lt), '#ffab9f');
    }
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('PHASE 2 · CHARACTER RIGS', W - 36, 36);
  }

  /* ------------------------------------------------------------------------
     Pose gallery (open index.html?poses): every pose side by side, still
     except for breathing. Handy for tuning a pose's numbers.
     ------------------------------------------------------------------------ */
  function drawGallery(ctx, t) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a2140');
    g.addColorStop(1, '#5a3550');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const rows = [
      { ch: Duel.kaze, y: 470, facing: 1, scale: 0.82 },
      { ch: Duel.rook, y: 1000, facing: 1, scale: 0.82 },
    ];
    ctx.font = '600 22px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const row of rows) {
      const names = Object.keys(row.ch.poses);
      const step = W / names.length;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, row.y, W, 4);
      names.forEach((name, i) => {
        const cx = step * (i + 0.5) - 40;
        // x/y offsets zeroed so every pose stays in its own column.
        const pose = Duel.breathe(row.ch.pose(name, { x: 0, y: 0, ground: 1 }), t, name === 'idle' ? 1 : 0);
        row.ch.draw(ctx, pose, { x: cx, y: row.y, facing: row.facing, scale: row.scale, t });
        ctx.fillStyle = '#fff';
        ctx.fillText(name, cx + 40, row.y + 12);
      });
    }
  }

  const GALLERY = new URLSearchParams(location.search).has('poses');
  Duel.addScene({
    name: GALLERY ? 'pose-gallery' : 'phase2-demo',
    start: 0,
    end: 60,
    draw: GALLERY ? drawGallery : drawDemo,
  });
})();
