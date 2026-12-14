# ANIME DUEL

A 60-second 1v1 anime fight animation, drawn live on an HTML `<canvas>` with plain JavaScript.
No build step, no frameworks, no image or audio files.

**Watch:** https://kasene08.github.io/anime-duel/

## Run locally
Open `index.html` in a browser, or serve the folder:
```
python3 -m http.server 8000   # then open http://localhost:8000
```

## Controls
| Key | Action |
|---|---|
| Space / K | Play / pause |
| ← / → | Back / forward 1s (Shift: 5s) |
| , / . | One frame back / forward |
| R | Restart |
| S | Toggle 0.5× / 1× speed |
| M | Sound on / off |
| F | Fullscreen |
| D | Debug overlay (time, frame, section, current poses) |
| B | Show skeleton bones |

## How it works
Every frame is a pure function of time: `render(t)`. Nothing is carried over from the previous frame,
so pausing, scrubbing and replaying always show the same picture.

| File | Job |
|---|---|
| `js/timeline.js` | Clock, keyframe tracks, easing, repeatable randomness, scenes, beat markers |
| `js/camera.js` | Pan, zoom, dutch tilt, shake, parallax layers |
| `js/characters.js` | Kaze and Rook skeleton rigs, poses and vector drawing |
| `js/vfx.js` | Anime effects library *(phase 3)* |
| `js/scenes.js` | Background and storyboard |
| `js/audio.js` | Web Audio synthesized sound *(phase 5)* |
| `js/player.js` | Canvas sizing, animation loop, playback controls |

## Status
- [x] Phase 1: engine, stage scaling, playback UI, test animation
- [x] Phase 2: character rigs and poses (pose gallery: `index.html?poses`)
- [ ] Phase 3: VFX library and demo page
- [ ] Phase 4: full storyboard
- [ ] Phase 5: audio, performance, final deploy
