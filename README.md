# Ocean Rider

A third-person arcade surfing game for the browser. Drop into a wave several times your height, carve back up the face, launch off the lip, land and do it again. Built with Three.js (WebGL2), GLSL, Rapier and TypeScript.

## Run it

You need Node.js 22.12 or newer and a browser with WebGL2.

```
npm install
npm run dev
```

Open http://localhost:5173. All game assets are already in `public/assets`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type check, then production build into `dist` |
| `npm run preview` | Serve the production build on http://localhost:4173 |
| `npm test` | Physics, ride and scoring tests |
| `npm run assets` | Rebuild `public/assets` from the original sources (needs network, Python 3 with numpy and Pillow, and ffmpeg) |

## Controls

| Input | Action |
| --- | --- |
| W | Paddle. Standing: weight forward, more speed |
| S | Slow down. Standing: weight back, stall for the barrel |
| A / D | Lean and steer |
| Space | Stand up. Off the lip: launch |
| W + Shift | Sprint paddle, uses stamina |
| Shift | Standing: hold to crouch and tuck into the barrel, press and release in rhythm to pump for speed |
| Q / E | Commit to a cutback / a snap |
| A / D in the air | Spin |
| Q / E in the air | Hold for an indy / a melon grab |
| C | Camera: chase, close, first person, cinematic side |
| R | Back to the line-up |
| Mouse, wheel | Look around, camera distance |
| Esc | Pause |

**Catching a wave:** the first wave arrives about four seconds after the start. Hold W straight away, press Space once the wave carries you, then turn along the face with A or D. For a barrel, hold S so the breaking section catches up, then crouch.

**Sprinting:** the stamina bar drains in about five seconds of sprinting and refills while you rest. Once it is empty, it must refill a little before you can sprint again, so save it for the moment the wave arrives.

**The loop:** drop down the face to gain speed, turn hard at the bottom, climb, press Space near the top, land in front of the wave and turn back up. Dropping and carving both add speed. After a fall or a finished ride you are back in the line-up within seconds.

**Pumping:** press Shift for about a third of a second, release, and repeat. Each release on the wave face gives a push. Holding Shift only crouches.

**Aerials:** ride up the face and press Space near the top. The higher on the face and the faster you climb, the bigger the launch; crouching adds a little more. Hold A or D to spin, and let go to line the board up with your direction of travel. Hold Q or E to grab, and let go before you land: landing with a hand on the board costs balance, and landing sideways is a fall. A grab, a 360 and both together each score more than a plain aerial.

## Modes

- **Play Game:** a five-wave heat, best two rides count.
- **Free Surf:** no limits.
- **Time Attack:** three minutes, every ride adds to the total.

Three conditions change wave height, wind, light and difficulty: perfect surf (4.5 m), rain (5 m), rain and storm (6.5 m). Taller waves also travel faster. Scores and settings are kept in the browser's `localStorage`.

## How it works

```
src/
  core/       GameEngine (loop, session flow), state machine, input, settings, asset loading
  waves/      WaveField (swell sets, breaking, surface queries), WaveProfile (overhanging cross-sections)
  ocean/      Ocean mesh, GLSL, synthesised ripple and foam textures
  physics/    Surfboard on Rapier: multi-point buoyancy, planing lift, rail and fin forces, drag
  player/     Player states, balance, wipeouts, swimming
  character/  Skinned surfer, inverse-kinematics poses, board and leash
  scoring/    Manoeuvre detection from motion, combos, high scores
  camera/     Spring camera, barrel and underwater behaviour
  world/      Beach and hills, palms and forest, birds, sky and weather
  effects/    Pooled spray, foam, bubbles, rain, board wake
  rendering/  HDR target, ambient occlusion, bloom, ACES tone mapping, underwater grade, FXAA
  audio/      Spatial Web Audio mix
  ui/         Menus and HUD
```

- **One wave, two implementations.** `WaveField.ts` (CPU) and `WAVE_GLSL` in `oceanShaders.ts` (GPU) compute the same surface: Gerstner chop plus swells whose cross-section comes from a shared profile table. A change to one must be made in the other. Physics and rendering advance in the same sub-steps, so the board sits on the water you see.
- **Breaking waves are geometry.** Mesh rows follow the overhanging profile, so the lip curls over a hollow tube you can ride through.
- **Manoeuvres are detected, not triggered.** The detector sees arc angle, turn rate, speed, height on the face and distance to the lip. For aerials it uses time in the air, rotation, and which grab was held long enough.

## Performance

Quality presets are Low, Medium, High and Ultra. The first start picks Low on integrated or mobile graphics and High otherwise. Low, Medium and High render at 70%, 75% and 85% of the window size and the browser scales the picture up; Ultra renders at full resolution. Edges are smoothed with FXAA. The blur at the screen edges at high speed is off on Low, and lower presets use fewer spray particles. "Lower resolution to hold 60 FPS" scales the render resolution with load, and an FPS counter is available in Settings. On integrated graphics at 1080p, use Low for the smoothest result.

## Known limitations

- The surfer's animation is procedural: hand-authored poses, inverse kinematics and blending. It is not motion capture.
- The surf physics favours arcade speed over realism. The board gets extra drive on a wave, the fins follow the turn you ask for, and in the air you are carried along with the wave so you land in front of it. Waves adjust their peeling speed slightly to the rider, and "Line assist" (Settings) helps hold a line; set it to 0 to turn the assist off.
- Water near the shore does not simulate individual wave run-up; the swash is an animated approximation.
- Textures are WebP, not GPU-compressed KTX2, so they take more video memory than they could.
- Keyboard and mouse only. There is no touch or gamepad support.

Asset sources and licences are in [ASSETS.md](ASSETS.md).
