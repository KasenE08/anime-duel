/* ==========================================================================
   audio.js — sound made in code with the Web Audio API (no audio files).

   Phase 1 sets up only the parts that are tricky on iPhone:
     • Sound starts muted. iOS refuses to play audio until the user taps,
       so the AudioContext is created inside the tap on the sound button.
     • iOS mutes Web Audio when the ringer switch is on silent, unless we
       declare ourselves a "playback" app (navigator.audioSession, iOS 17+).
   As a test it plays a short blip whenever playback crosses a beat marker.
   Phase 5 replaces the blip with real whooshes, impacts and the beam hum.
   ========================================================================== */
(function () {
  'use strict';
  const Duel = window.Duel;

  const audio = {
    muted: true,
    ctx: null,
    master: null,

    // Must be called from inside a user tap/click (iOS rule).
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },

    setMuted(m) {
      this.muted = m;
      if (!m) this.unlock();
      if (this.master) {
        // Ramp instead of jumping to avoid a click.
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(m ? 0 : 0.8, now, 0.02);
      }
    },

    // Called by the player every frame with the time window that just
    // played: (prevT, t]. Anything scheduled inside that window fires now.
    // When scrubbing/paused, the player doesn't call this, so no sound spam.
    update(prevT, t) {
      if (this.muted || !this.ctx || t <= prevT) return;
      for (const b of Duel.beats) {
        if (b.t > prevT && b.t <= t) this.blip(b.kind === 'section' ? 880 : 1320);
      }
    },

    // Phase-1 test sound: a short sine "ping".
    blip(freq) {
      const c = this.ctx;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.3, c.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.15);
      osc.connect(g).connect(this.master);
      osc.start();
      osc.stop(c.currentTime + 0.16);
    },
  };

  Duel.audio = audio;
})();
