/* ==========================================================================
   characters.js — KAZE and ROOK: skeleton rigs, poses, and drawing.

   HOW A CHARACTER IS BUILT
   ------------------------
   1. SKELETON. A tree of bones (spine → chest → neck → head, arms off the
      chest, legs off the hips). Each bone has a length and an angle
      *relative to its parent*. Rotate the upper arm and the forearm and
      hand follow, just like a real arm. This is "forward kinematics" (FK).

   2. POSE. A plain object of joint angles in DEGREES plus a few extras:
        { spine: 10, armF: 35, foreF: 55, legF: 24, shinF: -30, x: 0, ... }
      Poses are numbers only, so track() can blend between them with easing.

   3. SKIN. Vector shapes are attached to the bones each frame: capsules
      for limbs, custom outlines for torso/head/hair. Each group gets a bold
      outline, a flat base colour, and one hard-edged shadow (cel shading).

   ANGLE CONVENTIONS (character facing right; mirrored automatically when
   facing left):
     spine, chest, neck, head : + leans/nods FORWARD,  − leans back
     armF / armB  (upper arm) : 0 hangs down, +90 points forward, +180 up
     foreF / foreB (forearm)  : + bends the elbow (forearm swings forward/up)
     legF / legB  (thigh)     : 0 straight down, + forward (knee up), − back
     shinF / shinB            : − bends the knee (normal), + hyper-extends
     footF / footB            : ABSOLUTE: 0 = flat on the ground, + toes up
     x, y                     : hip offset in px (x = forward, y = up)
     ground                   : 1 = auto-plant the lowest foot on the floor,
                                0 = free (jumps, flying), in between = blend
     sword (Kaze)             : blade angle vs. the fist. 0 = blade points
                                "up out of the fist"; − tips it forward/down
     eye                      : 0 open … 1 shut       mouth: 0 shut … 1 shout
     wind                     : scarf/headband flutter strength 0…1
   "F" = front limb (nearer the camera, drawn over the body),
   "B" = back limb (drawn behind the body, slightly darker).
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;
  const { track, rgb, lerp, clamp } = Duel;

  const DEG = Math.PI / 180;
  const PI = Math.PI;
  const OUTLINE = '#0b0b12';
  const OUT_W = 9;          // outline thickness (stroke is centred on the edge,
                            // and the fill covers the inner half → ~4.5px visible)

  /* ------------------------------------------------------------------------
     Colours
     ------------------------------------------------------------------------ */
  // Cel-shade colour: darker, and pushed towards violet (sunset ambient light).
  const shadeOf = (c) => [c[0] * 0.58 + 14, c[1] * 0.52 + 8, c[2] * 0.66 + 34];
  // Back limbs are a touch darker, which reads as "further away".
  const dimOf = (c) => [c[0] * 0.8, c[1] * 0.8, c[2] * 0.84];

  Duel.Palette = {
    outline: OUTLINE,
    kaze: {
      main: [70, 150, 255],     // used by placeholder art / VFX
      shade: [30, 70, 160],
      light: [235, 245, 255],
      skin: [255, 224, 200],
      hair: [36, 58, 128],
      hairHi: [92, 138, 220],
      white: [240, 244, 252],   // haori jacket
      navy: [34, 44, 92],       // hakama trousers
      scarf: [60, 150, 255],
      trim: [44, 112, 230],
      eye: [70, 170, 255],
      steel: [222, 232, 244],
    },
    rook: {
      main: [220, 45, 40],
      shade: [120, 20, 20],
      dark: [25, 20, 25],
      skin: [222, 164, 122],
      hair: [24, 18, 22],
      hairTip: [235, 60, 40],
      top: [34, 28, 36],        // sleeveless top
      pants: [116, 24, 30],
      gaunt: [214, 46, 38],     // gauntlets
      plate: [30, 24, 30],
      band: [220, 40, 36],
      eye: [255, 150, 40],
    },
  };

  /* ------------------------------------------------------------------------
     Poses
     ------------------------------------------------------------------------ */
  const DEFAULT_POSE = {
    x: 0, y: 0, ground: 1,
    spine: 0, chest: 0, neck: 0, head: 0,
    armB: 0, foreB: 0, handB: 0, armF: 0, foreF: 0, handF: 0,
    legB: 0, shinB: 0, footB: 0, legF: 0, shinF: 0, footF: 0,
    sword: 0, swordBack: 0, eye: 0, mouth: 0, wind: 0.3,
  };
  const fullPose = (p) => Object.assign({}, DEFAULT_POSE, p);

  // Idle "breathing": a gentle additive layer on top of any pose.
  // amt = 0 turns it off (e.g. mid-attack), 1 = normal.
  function breathe(pose, t, amt = 1, seed = 0) {
    if (!amt) return pose;
    const p = Object.assign({}, pose);
    const b = Math.sin(t * 2.4 + seed);          // in/out
    const b2 = Math.sin(t * 2.4 + seed + 0.9);   // arms lag slightly
    p.chest += b * 2.2 * amt;
    p.neck -= b * 1.4 * amt;
    p.armF += b2 * 2.5 * amt;
    p.armB += b2 * 2.5 * amt;
    p.foreF += b2 * 2 * amt;
    p.shinF -= (b + 1) * 2 * amt;                // knees dip → body bobs
    p.shinB -= (b + 1) * 2 * amt;
    return p;
  }

  /* ------------------------------------------------------------------------
     Skeleton
     ------------------------------------------------------------------------ */
  // Build the bone list from a set of lengths. Bones are listed parent-first,
  // so a single pass computes every position.
  //   base : rest angle relative to the parent (degrees, y-up maths angles)
  //   sign : +1 → positive pose values rotate counter-clockwise (when facing
  //          right), −1 → clockwise. Chosen so "+" always means "forward".
  //   at   : where along the parent it attaches (1 = parent's tip)
  //   side : sideways shift (+ = towards the chest/face side)
  //   absolute : ignore the parent's angle (used for feet, so 0 = flat)
  function makeRig(L) {
    return {
      L,
      hipH: L.thigh + L.shin + L.footR, // hip height when standing straight
      bones: [
        { name: 'spine', parent: 'root', len: L.spine, base: 0, sign: -1 },
        { name: 'chest', parent: 'spine', len: L.chest, base: 0, sign: -1 },
        { name: 'neck', parent: 'chest', len: L.neck, base: 0, sign: -1 },
        { name: 'head', parent: 'neck', len: L.head, base: 0, sign: -1 },
        { name: 'armB', parent: 'chest', at: L.shoulderAt, side: -L.shoulderSide, len: L.upper, base: 180, sign: 1 },
        { name: 'foreB', parent: 'armB', len: L.fore, base: 0, sign: 1 },
        { name: 'handB', parent: 'foreB', len: L.hand, base: 0, sign: 1 },
        { name: 'armF', parent: 'chest', at: L.shoulderAt, side: L.shoulderSide, len: L.upper, base: 180, sign: 1 },
        { name: 'foreF', parent: 'armF', len: L.fore, base: 0, sign: 1 },
        { name: 'handF', parent: 'foreF', len: L.hand, base: 0, sign: 1 },
        { name: 'legB', parent: 'root', at: 0, side: -L.hipSide, len: L.thigh, base: 180, sign: 1 },
        { name: 'shinB', parent: 'legB', len: L.shin, base: 0, sign: 1 },
        { name: 'footB', parent: 'shinB', len: L.foot, base: 0, sign: 1, absolute: true },
        { name: 'legF', parent: 'root', at: 0, side: L.hipSide, len: L.thigh, base: 180, sign: 1 },
        { name: 'shinF', parent: 'legF', len: L.shin, base: 0, sign: 1 },
        { name: 'footF', parent: 'shinF', len: L.foot, base: 0, sign: 1, absolute: true },
      ],
    };
  }

  // Forward kinematics: pose → joint positions.
  // Works in y-up maths space (easier angles), then converts to the canvas's
  // y-down space. Result: J[name] = { x0, y0, x1, y1, a } where (x0,y0) is
  // the joint, (x1,y1) the bone's tip, a the angle in canvas radians.
  // Origin (0,0) = the floor under the character.
  function solve(rig, pose) {
    const J = {};
    const rootY = rig.hipH + pose.y;
    J.root = { x0: pose.x, y0: rootY, x1: pose.x, y1: rootY, w: 90 };

    for (const b of rig.bones) {
      const p = J[b.parent];
      const at = b.at === undefined ? 1 : b.at;
      let sx = lerp(p.x0, p.x1, at);
      let sy = lerp(p.y0, p.y1, at);
      if (b.side) {
        const perp = (p.w - 90) * DEG; // parent direction turned 90° clockwise
        sx += Math.cos(perp) * b.side;
        sy += Math.sin(perp) * b.side;
      }
      const w = (b.absolute ? 0 : p.w) + b.base + b.sign * (pose[b.name] || 0);
      J[b.name] = {
        x0: sx, y0: sy,
        x1: sx + Math.cos(w * DEG) * b.len,
        y1: sy + Math.sin(w * DEG) * b.len,
        w,
      };
    }

    // y-up → y-down (canvas). Angles flip sign too.
    let maxY = -Infinity;
    for (const k in J) {
      const j = J[k];
      j.y0 = -j.y0;
      j.y1 = -j.y1;
      j.a = -j.w * DEG;
    }
    for (const k of ['footB', 'footF', 'shinB', 'shinF']) {
      maxY = Math.max(maxY, J[k].y0, J[k].y1);
    }
    // Plant the lowest foot on the floor (y = 0), blended by pose.ground.
    const shift = -(maxY + rig.L.footR) * pose.ground;
    for (const k in J) {
      J[k].y0 += shift;
      J[k].y1 += shift;
    }
    return J;
  }

  /* ------------------------------------------------------------------------
     Shape helpers
     A "frame" maps local (u, v) coordinates on a bone to character space.
     along(j)   : u runs along the bone, v sideways   (limbs)
     upright(j) : u = forward, v = down, rotated with the bone (torso, head),
                  so shapes can be drawn as if the body part stood upright.
     ------------------------------------------------------------------------ */
  function frame(ox, oy, ang) {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return (u, v) => [ox + u * c - v * s, oy + u * s + v * c];
  }
  const along = (j) => frame(j.x0, j.y0, j.a);
  const upright = (j) => frame(j.x0, j.y0, j.a + PI / 2);

  // Build a closed Path2D from a compact point list in frame F:
  //   [u, v]               → line to the point (the first one starts the path)
  //   ['q', cu, cv, u, v]  → quadratic curve with control point (cu, cv)
  function shape(F, pts) {
    const p = new Path2D();
    pts.forEach((pt, i) => {
      if (pt[0] === 'q') {
        const c = F(pt[1], pt[2]);
        const e = F(pt[3], pt[4]);
        p.quadraticCurveTo(c[0], c[1], e[0], e[1]);
      } else {
        const e = F(pt[0], pt[1]);
        i === 0 ? p.moveTo(e[0], e[1]) : p.lineTo(e[0], e[1]);
      }
    });
    p.closePath();
    return p;
  }

  // Tapered capsule along a bone, from fraction f0 to f1 of its length.
  function capsule(j, r0, r1, f0 = 0, f1 = 1) {
    const x0 = lerp(j.x0, j.x1, f0), y0 = lerp(j.y0, j.y1, f0);
    const x1 = lerp(j.x0, j.x1, f1), y1 = lerp(j.y0, j.y1, f1);
    const a = j.a;
    const p = new Path2D();
    p.arc(x1, y1, r1, a - PI / 2, a + PI / 2);
    p.arc(x0, y0, r0, a + PI / 2, a + PI * 1.5);
    p.closePath();
    return p;
  }

  function circle(x, y, r) {
    const p = new Path2D();
    p.arc(x, y, r, 0, PI * 2);
    return p;
  }

  /* ------------------------------------------------------------------------
     Painting
     ------------------------------------------------------------------------ */
  // Light comes from the upper right of the world (the setting sun).
  // `light` is that direction in the character's own (possibly mirrored)
  // space; set per character in draw().
  let light = { x: 7, y: -7 };

  // Cel shading in one trick: clip to the shape, fill it with the shadow
  // colour, then fill the same shape again in the base colour but nudged
  // TOWARDS the light. Only a crescent on the far side stays dark.
  function celFill(ctx, path, color, shade) {
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle = rgb(shade || shadeOf(color));
    ctx.fill(path);
    ctx.translate(light.x, light.y);
    ctx.fillStyle = rgb(color);
    ctx.fill(path);
    ctx.restore();
  }

  // Draw a group of pieces as one silhouette: outline ALL pieces first, then
  // fill them. That way the outline goes round the outside of the group
  // (e.g. a whole arm) instead of cutting across every joint.
  function paintGroup(ctx, pieces, outW = OUT_W) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = outW;
    for (const pc of pieces) ctx.stroke(pc.path);
    for (const pc of pieces) {
      if (pc.flat) {
        ctx.fillStyle = rgb(pc.color);
        ctx.fill(pc.path);
      } else {
        celFill(ctx, pc.path, pc.color, pc.shade);
      }
    }
  }

  // Thin inner line (creases, borders between hair and face, etc).
  function line(ctx, path, w = 3, color = OUTLINE) {
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke(path);
  }

  // Run fn with the canvas transformed into a bone's frame, for detail
  // drawing (eyes, mouth) with plain canvas calls in (u, v) coordinates.
  function inFrame(ctx, j, isUpright, fn) {
    ctx.save();
    ctx.translate(j.x0, j.y0);
    ctx.rotate(j.a + (isUpright ? PI / 2 : 0));
    fn();
    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Cloth ribbons (Kaze's scarf, Rook's headband tails).
     A chain of points. Each link's angle blends between "hanging down" and
     "streaming straight back", plus a travelling sine wave for flutter.
     All from t, so it's deterministic. The cloth also twists: where the
     twist shows the back side of the fabric, we paint it in the shade
     colour (a cheap, very anime-looking cel effect).
     ------------------------------------------------------------------------ */
  function ribbon(ctx, x, y, t, o) {
    const n = o.n, seg = o.seg;
    const trail = clamp(o.trail, 0, 1);
    const pts = [[x, y]];
    const hang = PI * 0.56;    // down and slightly back
    const stream = PI * 1.04;  // straight back, slightly up
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const wave = Math.sin(t * 10 - i * 0.75 + o.phase) * (0.06 + 0.34 * k) * (0.25 + trail);
      const droop = (1 - trail) * 0.35 * k;
      const a = lerp(hang, stream, trail) + wave - droop;
      const prev = pts[i - 1];
      pts.push([prev[0] + Math.cos(a) * seg, prev[1] + Math.sin(a) * seg]);
    }
    // Edges: offset each point sideways by half the (tapering, twisting) width.
    const left = [], right = [], twist = [];
    for (let i = 0; i <= n; i++) {
      const a = pts[Math.min(i + 1, n)], b = pts[Math.max(i - 1, 0)];
      const dx = a[0] - b[0], dy = a[1] - b[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const tw = Math.cos(t * 7 - i * 0.55 + o.phase);
      twist.push(tw);
      const w = lerp(o.w0, o.w1, i / n) * (0.45 + 0.55 * Math.abs(tw)) / 2;
      left.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
      right.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
    }
    const outline = new Path2D();
    left.forEach((p, i) => (i ? outline.lineTo(p[0], p[1]) : outline.moveTo(p[0], p[1])));
    for (let i = n; i >= 0; i--) outline.lineTo(right[i][0], right[i][1]);
    outline.closePath();

    ctx.lineJoin = 'round';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 7;
    ctx.stroke(outline);
    ctx.fillStyle = rgb(o.color);
    ctx.fill(outline);
    // back-side segments
    ctx.fillStyle = rgb(o.shade || shadeOf(o.color));
    for (let i = 0; i < n; i++) {
      if (twist[i] + twist[i + 1] >= 0) continue;
      ctx.beginPath();
      ctx.moveTo(left[i][0], left[i][1]);
      ctx.lineTo(left[i + 1][0], left[i + 1][1]);
      ctx.lineTo(right[i + 1][0], right[i + 1][1]);
      ctx.lineTo(right[i][0], right[i][1]);
      ctx.closePath();
      ctx.fill();
    }
    return pts;
  }

  /* ========================================================================
     KAZE — lean wind swordsman
     ======================================================================== */
  const KAZE_RIG = makeRig({
    spine: 62, chest: 58, neck: 16, head: 50,
    upper: 60, fore: 56, hand: 16,
    thigh: 88, shin: 86, foot: 30, footR: 7,
    shoulderAt: 0.86, shoulderSide: 4, hipSide: 4,
  });

  const KAZE_POSES = {
    // Guard stance: knees soft, sword out front aimed at the opponent.
    idle: {
      spine: 10, chest: 2, neck: -4, head: -6,
      legF: 24, shinF: -30, legB: -20, shinB: -12,
      armF: 35, foreF: 55, sword: -53,
      armB: -15, foreB: 40,
      wind: 0.4,
    },
    // Anticipation: sink low, sword swept back and down, ready to dash.
    ready: {
      spine: 30, chest: 8, neck: -16, head: -16,
      legF: 52, shinF: -84, legB: -42, shinB: -42,
      armF: -20, foreF: 60, sword: -160,
      armB: 30, foreB: 70,
      wind: 0.5,
    },
    // Wind-up: rise, sword raised high behind the head.
    slashWind: {
      x: -10, spine: -6, chest: -8, neck: 4, head: 8,
      legF: 40, shinF: -50, legB: -30, shinB: -30,
      armF: 196, foreF: 26, sword: -30, swordBack: 1,
      armB: 175, foreB: 50,
      wind: 0.6,
    },
    // Follow-through: long lunge, blade swept down and through.
    slash: {
      x: 190, spine: 40, chest: 10, neck: -20, head: -20,
      legF: 75, shinF: -85, legB: -55, shinB: -10,
      armF: 70, foreF: 0, sword: -50,
      armB: -60, foreB: 20,
      mouth: 1, wind: 1,
    },
    // Evade backwards.
    dodge: {
      x: -70, spine: -18, chest: -10, neck: 10, head: 8,
      legF: 30, shinF: -20, legB: -10, shinB: -50,
      armF: 50, foreF: 60, sword: -70,
      armB: -40, foreB: 50,
      wind: 0.8,
    },
    // Struck: thrown back, arms flung up, eyes squeezed shut.
    hit: {
      x: -60, spine: -24, chest: -12, neck: -4, head: 2,
      legF: 40, shinF: -10, legB: -20, shinB: -30,
      armF: 100, foreF: 10, sword: -40,
      armB: 130, foreB: 30,
      eye: 1, mouth: 0.6, wind: 0.9,
    },
  };
  for (const k in KAZE_POSES) KAZE_POSES[k] = fullPose(KAZE_POSES[k]);

  function drawKaze(ctx, J, pose, o) {
    const L = KAZE_RIG.L;
    const C = Duel.Palette.kaze;
    const t = o.t;
    const trail = clamp(pose.wind + Math.abs(o.vel || 0) / 900, 0, 1);
    const chestF = upright(J.chest);
    const spineF = upright(J.spine);

    // --- 1. Scarf tails (behind everything) ---
    const [sx, sy] = chestF(-8, -L.chest + 4);
    ribbon(ctx, sx, sy, t, { n: 8, seg: 15, w0: 18, w1: 8, trail: trail * 0.9, phase: 1.9, color: shadeOf(C.scarf) });
    ribbon(ctx, sx, sy, t, { n: 12, seg: 17, w0: 22, w1: 10, trail, phase: 0, color: C.scarf });

    // --- 2. Sword, when it's behind the body (raised overhead) ---
    if (pose.swordBack > 0.5) drawKatana(ctx, J, pose);

    // --- 3. Back arm and back leg (dimmed) ---
    paintGroup(ctx, [
      { path: capsule(J.armB, 13, 11), color: dimOf(C.white) },
      { path: capsule(J.foreB, 11, 9), color: dimOf(C.white) },
      { path: capsule(J.foreB, 10, 10, 0.78, 0.98), color: dimOf(C.trim) },
      { path: circle(lerp(J.handB.x0, J.handB.x1, 0.5), lerp(J.handB.y0, J.handB.y1, 0.5), 9), color: dimOf(C.skin) },
    ]);
    drawKazeLeg(ctx, J.legB, J.shinB, J.footB, true);

    // --- 4. Front leg ---
    drawKazeLeg(ctx, J.legF, J.shinF, J.footF, false);

    // --- 5. Neck, torso (white haori), sash ---
    paintGroup(ctx, [{ path: capsule(J.neck, 9, 8, -0.3, 1), color: C.skin }]);
    const torso = shape(chestF, [
      [-18, 4], [16, 4],
      ['q', 28, -30, 15, -L.chest],
      [6, -L.chest - 5], [-9, -L.chest - 5], [-19, -L.chest + 2],
      ['q', -26, -26, -18, 4],
    ]);
    const hem = shape(spineF, [
      [-27, 26], [25, 26], [17, -L.spine + 2], [-19, -L.spine + 2],
    ]);
    paintGroup(ctx, [
      { path: hem, color: C.white },
      { path: torso, color: C.white },
    ]);
    // Sash (obi) around the waist.
    paintGroup(ctx, [{ path: shape(chestF, [[-21, -7], [19, -7], [21, 11], [-23, 11]]), color: C.trim }], 6);
    // Collar trim: the kimono-style crossover.
    const collar = new Path2D();
    const c0 = chestF(9, -L.chest - 3), c1 = chestF(-1, -10), c2 = chestF(-6, -L.chest - 4);
    collar.moveTo(c0[0], c0[1]);
    collar.lineTo(c1[0], c1[1]);
    collar.moveTo(c2[0], c2[1]);
    collar.lineTo(c1[0], c1[1]);
    line(ctx, collar, 10, OUTLINE);
    line(ctx, collar, 5, rgb(C.trim));
    // A fold crease on the jacket hem.
    const crease = new Path2D();
    const k0 = spineF(2, -6), k1 = spineF(-4, 22);
    crease.moveTo(k0[0], k0[1]);
    crease.lineTo(k1[0], k1[1]);
    line(ctx, crease, 3, rgb(shadeOf(C.white)));

    // Sheath (saya), tucked into the sash, pointing back and down.
    const sheath = { x0: 0, y0: 0, x1: 0, y1: 0, a: 0 };
    [sheath.x0, sheath.y0] = spineF(10, -L.spine + 6);
    [sheath.x1, sheath.y1] = spineF(-92, 40);
    sheath.a = Math.atan2(sheath.y1 - sheath.y0, sheath.x1 - sheath.x0);
    paintGroup(ctx, [
      { path: capsule(sheath, 6, 5), color: C.navy },
      { path: capsule(sheath, 7, 7, 0, 0.06), color: C.trim },
    ], 6);

    // --- 6. Scarf wrapped round the neck ---
    paintGroup(ctx, [{
      path: shape(chestF, [[-15, -L.chest - 14], [13, -L.chest - 14], [16, -L.chest + 6], [-16, -L.chest + 8]]),
      color: C.scarf,
    }], 7);

    // --- 7. Head ---
    drawKazeHead(ctx, J.head, pose, t, trail);

    // --- 8. Sword (in front) and the front arm holding it ---
    if (pose.swordBack <= 0.5) drawKatana(ctx, J, pose);
    paintGroup(ctx, [
      { path: capsule(J.armF, 13, 11), color: C.white },
      { path: capsule(J.foreF, 11, 9), color: C.white },
      { path: capsule(J.foreF, 10, 10, 0.78, 0.98), color: C.trim },
      { path: circle(lerp(J.handF.x0, J.handF.x1, 0.5), lerp(J.handF.y0, J.handF.y1, 0.5), 10), color: C.skin },
    ]);
  }

  // Hakama legs: wide trousers that flare towards the ankle.
  function drawKazeLeg(ctx, thigh, shin, foot, isBack) {
    const C = Duel.Palette.kaze;
    const d = isBack ? dimOf : (c) => c;
    paintGroup(ctx, [
      { path: capsule(foot, 8, 7, -0.25, 1), color: d([44, 44, 60]) },
      { path: capsule(thigh, 18, 17), color: d(C.navy) },
      { path: capsule(shin, 17, 21, 0, 0.92), color: d(C.navy) },
    ]);
  }

  function drawKazeHead(ctx, j, pose, t, trail) {
    const C = Duel.Palette.kaze;
    const H = upright(j);
    // Face: rounded skull, sharp anime chin, small nose.
    const face = shape(H, [
      [-12, -4],
      ['q', -22, -28, -6, -46],
      ['q', 12, -52, 19, -36],
      [21, -27], [24, -23], [20, -20], [19, -15],
      ['q', 17, -4, 8, -1],
      ['q', -2, 1, -12, -4],
    ]);
    // Hair: spikes swept back by the wind. Tips sway with t.
    const sway = (i) => Math.sin(t * 9 + i * 1.3) * (1 + 3 * trail) - trail * 6;
    const hair = shape(H, [
      [21, -31], [25, -19], [15, -33], [16, -23], [6, -37],
      [12, -50], [-2, -57], [-16 + sway(0), -62 + sway(1) * 0.5],
      [-12, -52], [-40 + sway(2), -52 + sway(3) * 0.5],
      [-22, -42], [-44 + sway(4), -33], [-24, -29],
      [-38 + sway(5), -15], [-16, -16], [-12, -6],
      [-6, -22], [4, -34],
    ]);
    paintGroup(ctx, [
      { path: face, color: C.skin },
      { path: hair, color: C.hair },
    ]);
    line(ctx, hair, 3);
    // A shine streak on the hair.
    const shine = shape(H, [[-6, -50], [6, -49], [-10, -44]]);
    ctx.fillStyle = rgb(C.hairHi);
    ctx.fill(shine);

    inFrame(ctx, j, true, () => {
      drawEye(ctx, 13, -27, pose.eye, C.eye, 0);
      drawMouth(ctx, 17, -11, pose.mouth, false);
    });
  }

  // Katana gripped in the front hand.
  function drawKatana(ctx, J, pose) {
    const C = Duel.Palette.kaze;
    const h = J.handF;
    const gx = lerp(h.x0, h.x1, 0.5), gy = lerp(h.y0, h.y1, 0.5);
    // "+90" so that sword = 0 sticks up out of the fist, like a real grip.
    const ang = h.a - (90 + pose.sword) * DEG;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(ang);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = OUTLINE;

    // Blade: slightly curved, spine on top, edge below.
    const blade = new Path2D();
    blade.moveTo(10, -4);
    blade.quadraticCurveTo(110, -7, 196, -15);
    blade.lineTo(184, -8);
    blade.quadraticCurveTo(100, 2, 10, 3);
    blade.closePath();
    ctx.lineWidth = 5;
    ctx.stroke(blade);
    ctx.fillStyle = rgb(C.steel);
    ctx.fill(blade);
    // Bright edge line (hamon) along the cutting edge.
    ctx.beginPath();
    ctx.moveTo(14, 1);
    ctx.quadraticCurveTo(100, -1, 182, -9);
    ctx.strokeStyle = 'rgba(150,210,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Handle with a blue wrap, and the guard.
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(-40, -5, 46, 10, 4);
    ctx.stroke();
    ctx.fillStyle = rgb(C.navy);
    ctx.fill();
    ctx.strokeStyle = rgb(C.trim);
    ctx.lineWidth = 2;
    for (let u = -34; u < 4; u += 8) {
      ctx.beginPath();
      ctx.moveTo(u, -4);
      ctx.lineTo(u + 5, 4);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(8, 0, 4, 12, 0, 0, PI * 2);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = 'rgb(210,180,90)';
    ctx.fill();
    ctx.restore();
  }

  /* ========================================================================
     ROOK — heavy fire brawler
     ======================================================================== */
  const ROOK_RIG = makeRig({
    spine: 60, chest: 70, neck: 14, head: 46,
    upper: 64, fore: 60, hand: 22,
    thigh: 86, shin: 80, foot: 34, footR: 9,
    shoulderAt: 0.82, shoulderSide: 6, hipSide: 6,
  });

  const ROOK_POSES = {
    // Boxer's guard: fists up by the chin, wide planted stance.
    idle: {
      spine: 14, chest: 6, neck: -8, head: -10,
      legF: 26, shinF: -32, legB: -22, shinB: -18,
      armF: 55, foreF: 115, handF: 10,
      armB: 35, foreB: 125, handB: 10,
      wind: 0.3,
    },
    // Twist back, cock the front fist.
    punchWind: {
      x: -15, spine: 4, chest: -10, neck: 0, head: -6,
      legF: 30, shinF: -40, legB: -26, shinB: -26,
      armF: 20, foreF: 140, handF: 10,
      armB: 60, foreB: 120, handB: 10,
      wind: 0.4,
    },
    // Straight punch, full extension, weight thrown forward.
    punch: {
      x: 110, spine: 30, chest: 14, neck: -20, head: -22,
      legF: 60, shinF: -60, legB: -50, shinB: -6,
      armF: 134, foreF: 0, handF: 0,
      armB: 20, foreB: 130, handB: 10,
      mouth: 1, wind: 0.8,
    },
    // Crouch low, back fist loaded at the hip.
    uppercutWind: {
      x: 60, spine: 30, chest: 10, neck: -22, head: -18,
      legF: 55, shinF: -90, legB: -40, shinB: -50,
      armB: -10, foreB: 70, handB: 0,
      armF: 55, foreF: 115, handF: 10,
      wind: 0.5,
    },
    // Rising uppercut: body extends upward, feet leave the ground.
    uppercut: {
      x: 260, y: 40, ground: 0.4, spine: -6, chest: -16, neck: 10, head: 8,
      legF: 60, shinF: -70, legB: -30, shinB: -20, footB: -20,
      armB: 125, foreB: 15, handB: 0,
      armF: 10, foreF: 100, handF: 10,
      mouth: 1, wind: 1,
    },
    // Struck: rocked back.
    hit: {
      x: -40, spine: -20, chest: -10, neck: -6, head: 0,
      legF: 30, shinF: -20, legB: -20, shinB: -30,
      armF: 30, foreF: 100, armB: 10, foreB: 90,
      eye: 0.7, mouth: 0.5, wind: 0.8,
    },
  };
  for (const k in ROOK_POSES) ROOK_POSES[k] = fullPose(ROOK_POSES[k]);

  function drawRook(ctx, J, pose, o) {
    const L = ROOK_RIG.L;
    const C = Duel.Palette.rook;
    const t = o.t;
    const trail = clamp(pose.wind + Math.abs(o.vel || 0) / 900, 0, 1);
    const chestF = upright(J.chest);
    const spineF = upright(J.spine);

    // --- 1. Headband tails (behind) ---
    const hb = upright(J.head)(-20, -34);
    ribbon(ctx, hb[0], hb[1], t, { n: 6, seg: 14, w0: 12, w1: 7, trail: trail * 0.8, phase: 2.4, color: shadeOf(C.band) });
    ribbon(ctx, hb[0], hb[1], t, { n: 7, seg: 15, w0: 13, w1: 7, trail, phase: 0.6, color: C.band });

    // --- 2. Back arm, back leg ---
    drawRookArm(ctx, J.armB, J.foreB, J.handB, true);
    drawRookLeg(ctx, J.legB, J.shinB, J.footB, true);
    drawRookLeg(ctx, J.legF, J.shinF, J.footF, false);

    // --- 3. Neck + torso ---
    paintGroup(ctx, [{ path: capsule(J.neck, 15, 13, -0.4, 1), color: C.skin }]);
    // Bare shoulders/chest (skin) under a sleeveless black top.
    const chestSkin = shape(chestF, [
      [-30, -L.chest + 14], ['q', -20, -L.chest - 8, 0, -L.chest - 6],
      ['q', 24, -L.chest - 8, 32, -L.chest + 10], [30, -30], [-26, -30],
    ]);
    const top = shape(chestF, [
      [-22, 4], [22, 4],
      ['q', 36, -26, 26, -L.chest + 8],
      [14, -L.chest + 2], [4, -L.chest + 22], [-6, -L.chest + 4],
      [-20, -L.chest + 8],
      ['q', -30, -30, -22, 4],
    ]);
    const hem = shape(spineF, [[-26, 18], [-8, 24], [6, 18], [26, 22], [21, -L.spine + 2], [-22, -L.spine + 2]]);
    paintGroup(ctx, [
      { path: chestSkin, color: C.skin },
      { path: hem, color: C.top },
      { path: top, color: C.top },
    ]);
    // Pec line visible in the V of the top.
    const pec = new Path2D();
    const p0 = chestF(0, -L.chest + 18), p1 = chestF(8, -L.chest + 26);
    pec.moveTo(p0[0], p0[1]);
    pec.lineTo(p1[0], p1[1]);
    line(ctx, pec, 3, rgb(shadeOf(C.skin)));
    // Red sash belt with a knot.
    paintGroup(ctx, [
      { path: shape(chestF, [[-24, -6], [23, -6], [25, 12], [-26, 12]]), color: C.band },
      { path: shape(chestF, [[-22, 4], [-34, 30], [-26, 32], [-16, 10]]), color: C.band },
    ], 6);

    // --- 4. Head ---
    drawRookHead(ctx, J.head, pose, t);

    // --- 5. Front arm (in front of everything) ---
    drawRookArm(ctx, J.armF, J.foreF, J.handF, false);
  }

  // Muscular bare upper arm + big armoured gauntlet and fist.
  function drawRookArm(ctx, upper, fore, hand, isBack) {
    const C = Duel.Palette.rook;
    const d = isBack ? dimOf : (c) => c;
    const H = along(hand);
    const fist = shape(H, [[-8, -20], [24, -20], ['q', 34, -20, 34, -8], [34, 10], ['q', 34, 20, 24, 20], [-8, 20]]);
    const knuckles = shape(H, [[20, -19], [34, -12], [34, 12], [20, 19]]);
    paintGroup(ctx, [
      { path: capsule(upper, 17, 14), color: d(C.skin) },
      { path: capsule(fore, 16, 22, 0.05, 1), color: d(C.gaunt) },
      { path: fist, color: d(C.gaunt) },
    ]);
    // Black armour bands across the gauntlet: rectangles across the bone,
    // clipped to the gauntlet's outline so they wrap neatly.
    const F = along(fore);
    const gauntlet = capsule(fore, 16, 22, 0.05, 1);
    ctx.save();
    ctx.clip(gauntlet);
    ctx.fillStyle = rgb(d(C.plate));
    const len = Math.hypot(fore.x1 - fore.x0, fore.y1 - fore.y0);
    for (const [k0, k1] of [[0.3, 0.38], [0.64, 0.74]]) {
      ctx.fill(shape(F, [[k0 * len, -40], [k1 * len, -40], [k1 * len, 40], [k0 * len, 40]]));
    }
    ctx.restore();
    ctx.fillStyle = rgb(d(C.plate));
    ctx.fill(knuckles);
    line(ctx, knuckles, 3);
  }

  function drawRookLeg(ctx, thigh, shin, foot, isBack) {
    const C = Duel.Palette.rook;
    const d = isBack ? dimOf : (c) => c;
    paintGroup(ctx, [
      { path: capsule(foot, 10, 9, -0.2, 1), color: d(C.plate) },
      { path: capsule(thigh, 22, 19), color: d(C.pants) },
      { path: capsule(shin, 19, 17, 0, 0.8), color: d(C.pants) },
      { path: capsule(shin, 15, 13, 0.72, 1.02), color: d(C.plate) }, // boot
    ]);
  }

  function drawRookHead(ctx, j, pose, t) {
    const C = Duel.Palette.rook;
    const H = upright(j);
    // Heavier, squarer jaw than Kaze.
    const face = shape(H, [
      [-14, -2],
      ['q', -24, -26, -8, -42],
      ['q', 12, -48, 19, -32],
      [21, -25], [25, -21], [21, -17], [22, -11],
      [19, -1], [6, 3], [-8, 0],
    ]);
    // Spiky hair standing up and back like flames.
    const hair = shape(H, [
      [20, -30], [30, -44], [12, -42], [22, -62], [2, -50],
      [-2, -74], [-12, -52], [-26, -70], [-24, -48],
      [-44, -58], [-30, -38], [-46, -32], [-26, -26],
      [-34, -12], [-16, -14], [-14, -4], [-6, -22], [6, -36],
    ]);
    // Hair colour: black fading to red at the tips (gradient in head space).
    const g0 = H(0, -36), g1 = H(0, -72);
    const grad = ctx.createLinearGradient(g0[0], g0[1], g1[0], g1[1]);
    grad.addColorStop(0, rgb(C.hair));
    grad.addColorStop(0.45, rgb(C.hair));
    grad.addColorStop(1, rgb(C.hairTip));
    paintGroup(ctx, [{ path: face, color: C.skin }]);
    ctx.lineWidth = OUT_W;
    ctx.strokeStyle = OUTLINE;
    ctx.lineJoin = 'round';
    ctx.stroke(hair);
    ctx.fillStyle = grad;
    ctx.fill(hair);
    // Headband across the forehead.
    paintGroup(ctx, [{ path: shape(H, [[-20, -40], [18, -44], [20, -35], [-21, -30]]), color: C.band }], 5);

    inFrame(ctx, j, true, () => {
      drawEye(ctx, 12, -25, pose.eye, C.eye, 1);
      drawMouth(ctx, 17, -9, pose.mouth, true);
      // Scar across the nose bridge.
      ctx.strokeStyle = 'rgba(150,70,60,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, -24);
      ctx.lineTo(22, -18);
      ctx.stroke();
    });
  }

  /* ------------------------------------------------------------------------
     Shared face parts, drawn in the head's upright frame (u fwd, v down).
     ------------------------------------------------------------------------ */
  // Anime eye seen from the side: almond white, tall iris, highlight dot,
  // heavy upper lid. `shut` squashes it to a line; `angry` slants the brow.
  function drawEye(ctx, u, v, shut, iris, angry) {
    const open = 1 - clamp(shut, 0, 1);
    ctx.save();
    ctx.translate(u, v);
    if (open > 0.08) {
      ctx.save();
      ctx.scale(1, open);
      ctx.beginPath();
      ctx.moveTo(-6, -2);
      ctx.quadraticCurveTo(0, -7, 7, -3);
      ctx.quadraticCurveTo(2, 5, -5, 3);
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = rgb(iris);
      ctx.beginPath();
      ctx.ellipse(1.5, -0.5, 3.6, 5.2, 0, 0, PI * 2);
      ctx.fill();
      ctx.fillStyle = OUTLINE;
      ctx.beginPath();
      ctx.ellipse(2, 0, 1.6, 2.8, 0, 0, PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(3, -2.5, 1.3, 0, PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
    }
    // Upper lid (stays bold even when shut → reads as a closed eye).
    ctx.strokeStyle = OUTLINE;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-7, -1 - 2 * open);
    ctx.quadraticCurveTo(0, -1 - 7 * open, 8, -2 - 2 * open);
    ctx.stroke();
    // Brow.
    ctx.lineWidth = angry ? 4.5 : 3;
    ctx.beginPath();
    ctx.moveTo(-6, -11 - (angry ? 3 : 0));
    ctx.lineTo(9, -11 + (angry ? 3 : -1));
    ctx.stroke();
    ctx.restore();
  }

  function drawMouth(ctx, u, v, open, fangs) {
    ctx.save();
    ctx.translate(u, v);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    if (open < 0.15) {
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(3, -0.5);
      ctx.stroke();
    } else {
      // Shouting: open triangle-ish mouth.
      const h = 8 * open;
      ctx.beginPath();
      ctx.moveTo(-5, -1);
      ctx.lineTo(4, -2);
      ctx.lineTo(2, h);
      ctx.closePath();
      ctx.fillStyle = '#5a1418';
      ctx.fill();
      ctx.stroke();
      if (fangs) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(1, -1.6);
        ctx.lineTo(3.5, -1.8);
        ctx.lineTo(2.4, 1.8);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Debug: draw the skeleton over a character (press B).
     ------------------------------------------------------------------------ */
  function drawBones(ctx, J) {
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const k in J) {
      if (k === 'root') continue;
      const j = J[k];
      ctx.strokeStyle = k.endsWith('B') ? 'rgba(255,220,0,0.8)' : 'rgba(0,255,160,0.9)';
      ctx.beginPath();
      ctx.moveTo(j.x0, j.y0);
      ctx.lineTo(j.x1, j.y1);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(j.x0, j.y0, 4.5, 0, PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ff3b6b';
    ctx.beginPath();
    ctx.arc(J.root.x0, J.root.y0, 7, 0, PI * 2);
    ctx.fill();
  }

  /* ------------------------------------------------------------------------
     Public API
     ------------------------------------------------------------------------ */
  function makeCharacter(name, rig, poses, drawFn) {
    return {
      name, rig, poses,
      // Look up a pose by name, optionally with overrides:
      //   kaze.pose('idle')  or  kaze.pose('idle', { head: -20 })
      pose(name, overrides) {
        const base = poses[name];
        if (!base) throw new Error(`${this.name}: unknown pose "${name}"`);
        return overrides ? Object.assign({}, base, overrides) : base;
      },
      // Draw at world position (x = feet, y = floor) facing +1 right / −1 left.
      // opts: { x, y, facing, scale, t, vel }  vel = forward speed (px/s),
      // used to stream the scarf/headband back while dashing.
      draw(ctx, pose, opts) {
        const facing = opts.facing || 1;
        const s = opts.scale || 1;
        const J = solve(rig, pose);
        light = { x: 6 * facing, y: -6 };
        ctx.save();
        ctx.translate(opts.x, opts.y);
        ctx.scale(facing * s, s);
        drawFn(ctx, J, pose, opts);
        if (Duel.showBones) drawBones(ctx, J);
        ctx.restore();
        return J;
      },
    };
  }

  Duel.kaze = makeCharacter('KAZE', KAZE_RIG, KAZE_POSES, drawKaze);
  Duel.rook = makeCharacter('ROOK', ROOK_RIG, ROOK_POSES, drawRook);
  Duel.showBones = false;

  // poseTrack: like track(), but keyed by pose NAMES and remembers them,
  // so the debug overlay can say "slashWind → slash".
  //   const anim = Duel.poseTrack(Duel.kaze, [[0, 'idle'], [1, 'ready', 'inOutQuad']]);
  //   anim(t)        → the blended pose
  //   anim.label(t)  → "idle → ready"
  Duel.poseTrack = function (character, keys) {
    const resolved = keys.map(([time, name, ease, overrides]) => [time, character.pose(name, overrides), ease]);
    const fn = track(resolved);
    fn.label = (t) => {
      let i = 0;
      while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
      const cur = keys[i][1];
      const next = keys[i + 1];
      return next && next[1] !== cur && t > keys[i][0] ? `${cur} → ${next[1]}` : cur;
    };
    return fn;
  };

  Duel.breathe = breathe;
})();
