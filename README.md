# Ocean Rider

A third-person arcade surfing game for the browser, set on a golden evening coast. Drop into a wave several times your height, carve back up the face, launch off the lip, land and do it again, or just roam the coast. Built with Three.js (WebGL2), GLSL, Rapier and TypeScript.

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
| W | Paddle, much faster when you head out to sea or along the coast. Standing: weight forward, more speed |
| S | Slow down. Standing: weight back, stall for the barrel |
| A / D | Lean and steer |
| Space | Stand up. Off the lip: launch |
| W + Shift | Sprint paddle, uses stamina |
| Shift | Standing: hold to crouch and tuck into the barrel, press and release in rhythm to pump for speed |
| Q / E | Commit to a cutback / a snap |
| A / D in the air | Spin |
| Q / E in the air | Hold for an indy / a melon grab |
| E on the beach | Sit down, or board a jukung |
| C | Camera: chase, close, first person, cinematic side |
| R | Go to the nearest line-up. In Free Surf you keep your place along the coast |
| Mouse, wheel | Look around, camera distance |
| Esc | Pause |

**Catching a wave:** the first wave arrives about four seconds after the start. Hold W straight away and press Space as the wave lifts you; a press up to 0.6 seconds early still counts. Then turn along the face with A or D. For a barrel, hold S so the breaking section catches up, then crouch.

**Camera:** the camera sits low and close behind your direction of travel, so A always goes left on the screen and D always goes right. Move the mouse to look anywhere. The view stays where you put it for four seconds while riding, eight while resting, and then drifts back. When water would block the view, the camera moves to the beach side or closer to you, and inside a barrel it follows through the tube. When you fall it moves back, holds its direction and keeps clear of the loose board.

**Whitewater:** broken water shakes you off the board within a few seconds. Hold Shift to stay low and ride it towards the beach, or steer back to the open face.

**Falling:** a fall has a clear cause: the lip hits you, the whitewater swallows you, a big wave breaks on you while you paddle, the board turns over, or you land a big jump of your own sideways. Small hops, dropping off the wave and a shaky balance never end a ride. The wave pulls you under and tumbles you for about three seconds, then you come up, swim to the board and climb back on.

**On the beach:** paddle, ride or swim into shallow water and you stand up with the board under your arm. W walks, W + Shift runs, S steps back, A and D turn. To surf again, run into the sea: at knee depth you jump onto the board and keep your speed. At walking pace, press Space when the water reaches your knees.

**Places to relax:** eleven spots along the coast, from a thatched beach bar with bean bags and string lights to campfires, sunbeds, Balinese jukung boats and a swing in the shallows. Press E next to a bean bag, a sunbed, a log or the swing to sit down with the board planted in the sand, and W to get up. The first spot is on the beach straight in front of the starting line-up. You can walk 140 m inland, through the palms.

**Jukung ride:** press E next to a jukung and a boatman sails you out to the waves in about half a minute, with your board tied on. Press Space to jump in earlier, once the water is deep enough.

**Board and clothes:** choose the board, the shorts and a printed T-shirt (or none) under "Board & Clothes" in the main menu or the pause menu. Clothes only change the look. The all-round board is balanced. The shortboard turns fastest, but it catches waves later and loses balance sooner. The longboard paddles fastest, catches waves early and stays steady, and it turns slowly.

**Other people:** some sit at the beach spots, stroll and jog along the water, or wait at the line-up and ride waves. A seat someone is using is taken, and surfers in the water leave the wave to you. Rain sends the strollers and guests home, and a storm clears the beach and the line-up. The boatman sails in any weather.

**Beach weather:** wind bends the palms and the bamboo poles, rain wets the sand and wood and weakens the campfires, and a storm leaves only embers and folds the umbrellas. Feet leave prints that fade, faster in the rain.

**Sprinting:** the stamina bar drains in about five seconds of sprinting and refills while you rest. Once it is empty, it must refill a little before you can sprint again, so save it for the moment the wave arrives.

**The loop:** drop down the face to gain speed, turn hard at the bottom, climb, press Space near the top, land in front of the wave and turn back up. Dropping and carving both add speed.

**Pumping:** press Shift for about a third of a second, release, and repeat. Each release on the wave face gives a push. Holding Shift only crouches.

**Aerials:** ride up the face and press Space near the top. The higher on the face and the faster you climb, the bigger the launch; crouching adds a little more. Hold A or D to spin, and let go to line the board up with your direction of travel. Hold Q or E to grab, and let go before you land: landing with a hand on the board costs balance, and landing a big air sideways is a fall. A grab, a 360 and both together each score more than a plain aerial.

## Modes

- **Free Surf:** 4.8 km of coast without a clock or a wave limit. You are never moved: after a ride or a fall you carry on from where you are, and waves break wherever you go. Green headlands close both ends, and a gentle current turns you around there and far out at sea.
- **Five-Wave Heat:** best two rides count. You return to the line-up after every ride or fall.
- **Time Attack:** three minutes, every ride adds to the total. You return to the line-up in the same way.

Three conditions change wave height, wind, light and difficulty: perfect surf (golden evening, 4.5 m), rain (5 m), rain and storm (6.5 m). Taller waves also travel faster. Scores and settings are kept in the browser's `localStorage`.

## How it works

```
src/
  core/       GameEngine (loop, session flow), state machine, input, settings, boards and clothes, shared maths, asset loading
  waves/      WaveField (swell sets, breaking, surface queries), WaveProfile (overhanging cross-sections)
  ocean/      Ocean mesh, GLSL, synthesised ripple and foam textures
  physics/    Surfboard on Rapier: multi-point buoyancy, planing lift, rail and fin forces, drag
  player/     Player states, balance, wipeouts, swimming, walking on the beach, the jukung ride
  character/  Skinned surfer, inverse-kinematics poses, board, shirt, shorts and leash
  people/     Everyone else: roles on the beach and in the water, and the bodies that play them
  scoring/    Manoeuvre detection from motion, combos, high scores
  camera/     Spring camera, barrel and underwater behaviour
  world/      Beach and hills, rocks, grass, palms and forest, places to relax, birds, sky and weather
  effects/    Pooled spray, foam, bubbles, rain, wakes, footprints
  rendering/  HDR target, ambient occlusion, bloom, sun shafts, speed blur, ACES tone mapping, colour grade, FXAA, shader noise
  audio/      Spatial Web Audio mix, and beach sounds synthesised in code
  ui/         Menus and HUD
```

- **One wave, two implementations.** `WaveField.ts` (CPU) and `WAVE_GLSL` in `oceanShaders.ts` (GPU) compute the same surface: Gerstner chop plus swells whose cross-section comes from a shared profile table. A change to one must be made in the other. Physics and rendering advance in the same sub-steps, so the board sits on the water you see.
- **Breaking waves are geometry.** Mesh rows follow the overhanging profile, so the lip curls over a hollow tube you can ride through.
- **Manoeuvres are detected, not triggered.** The detector sees arc angle, turn rate, speed, height on the face and distance to the lip. For aerials it uses time in the air, rotation, and which grab was held long enough.
- **The light of each condition lives in one place.** `weatherPresets.ts` holds the sun, the glow around it, haze, light through the wave, sun shafts, contrast and the tint of highlights and shadows. In `perfect` the sun stands about 7° high to the side of the wave, so one direction along the face rides into the light and the other away from it.
- **Low sun needs help on flat ground.** At that height the sun barely lights the sand, and shadows would vanish. `terrain.ts` therefore strengthens direct sunlight on the ground, and `rimLight.ts` adds a bright edge to skin, hair and clothes when the sun is behind them.
- **The shirt is made from the body.** `shirt.ts` copies the torso and upper arms, smooths them and lifts them off the skin, so the shirt follows every pose. `clothMaterial.ts` adds the creases, the print and the flutter in the wind.
- **Spray is two sprites.** `ParticleSystem.ts` throws sharp clusters of drops and only a little soft mist, so spray does not hide the rider. The board's wake is a ribbon whose foam breaks up at the edges and thins out over four seconds.
- **Rocks and grass follow the same data.** Boulders are listed in `beachLayout.ts`, so they stop you and the camera. The sea stacks in `rocks.ts` stand beyond the point where the current turns you back, out of every line of surf. `BeachGrass.ts` keeps a few strips of grass around the camera and replants them as you move.
- **The body reacts instead of replaying clips.** The head and shoulders lead a turn and the hips follow, the knees are a spring that gives with the water and on landing, and the arms swing with the acceleration of the board.
- **Walking follows the ground.** `BeachWalk.ts` turns distance into strides, and `Gait.ts` places the feet from walking and running tracks scaled to the stride, so a planted foot stays put. The carried board hangs from the chest bone, which keeps it clear of the body in every step.
- **The beach is laid out as data.** `beachLayout.ts` lists every spot, seat, palm and solid shape without touching the graphics. `beachProps.ts` models the objects in code, and `BeachSpots.ts` merges each spot into a few meshes and hides the distant ones. `sightBlockers.ts` tells the camera what stands between it and the surfer.
- **A board is one record.** `gear.ts` holds the shape, paint and feel of each board. The mesh, the buoyancy points, the collider and the hole cut in the water all follow from its shape.
- **People are roles, not models.** Each role in `src/people` keeps its own place and plan. `People.ts` lends a small pool of bodies to the roles nearest the camera, so a long coast costs no more than a short one.

## Performance

Quality presets are Low, Medium, High and Ultra. The first start picks Low on integrated or mobile graphics and High otherwise. Low, Medium and High render at 70%, 75% and 85% of the window size and the browser scales the picture up; Ultra renders at full resolution. Edges are smoothed with FXAA. The speed blur around the surfer, bloom and sun shafts are off on Low, and ambient occlusion starts at High. Every preset has shadows, sharper on higher ones; switch them off in Settings to save a little more. Lower presets also use fewer spray particles, show fewer people (3, 5, 8 and 14 at once) and grow grass closer to the camera only. "Lower resolution to hold 60 FPS" scales the render resolution with load, and an FPS counter is available in Settings. On integrated graphics at 1080p, use Low for the smoothest result.

## Known limitations

- The surfer's animation is procedural: hand-authored poses, inverse kinematics and blending. It is not motion capture.
- Everyone shares one body model and face. Only skin tone, hair colour, clothes and size differ.
- The sea stacks are scenery: you cannot reach them, and waves pass through them without breaking.
- The surf physics favours arcade speed over realism. The board gets extra drive on a wave, the fins follow the turn you ask for, and in the air you are carried along with the wave so you land in front of it. Waves adjust their peeling speed slightly to the rider, and "Line assist" (Settings) helps hold a line; set it to 0 to turn the assist off.
- Water near the shore does not simulate individual wave run-up; the swash is an animated approximation.
- Textures are WebP, not GPU-compressed KTX2, so they take more video memory than they could.
- Keyboard and mouse only. There is no touch or gamepad support.

Asset sources and licences are in [ASSETS.md](ASSETS.md).
