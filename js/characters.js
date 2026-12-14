/* ==========================================================================
   characters.js — KAZE and ROOK skeleton rigs, poses and drawing.

   Phase 2 fills this in: bones + joints, pose keyframes, easing between
   poses, cel-shaded vector body parts, Kaze's scarf.
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;

  // Placeholder palette so phase-1 test shapes already use the final colours.
  Duel.Palette = {
    kaze: { main: [70, 150, 255], light: [235, 245, 255], shade: [30, 70, 160] },
    rook: { main: [220, 45, 40], dark: [25, 20, 25], shade: [120, 20, 20] },
    outline: '#0b0b12',
  };
})();
