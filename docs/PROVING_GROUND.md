# Bayview Proving Ground

![Two patrols approaching the test wagon on the headland span](media/proving/pursuit.jpg)

**Start at [Bayview](media/proving/dispatch.jpg)** from the landing card or San Fierro's **Proving Ground** link. The chapter switch loads a separate fictional coastal district. The test wagon starts occupied. This mode does not write campaign saves, take over a street mission, submit race times, record Jev traces or change the Pine Gap terrain. The input context, simulation and renderer unmount together.

From a checkout with Bun, run `bun install --frozen-lockfile` followed by `bun run dev`. Append `/?chapter=san-fierro&mode=proving-ground` to the URL printed by Vite. For a production preview run `PORT=3000 bun run preview` and open [the track](http://localhost:3000/?chapter=san-fierro&mode=proving-ground) on the machine running the server. The checked-in course and pursuit controller work offline after installation.

| Try | What to do |
| --- | --- |
| Free Roam | Follow the twin yellow lines over the bridge. Slow for the rising bends. The handling apron connects along the right side of the first straight. |
| Police Chase | Hold W immediately. Watch the patrols line up alongside the rear corners. The counter records contact during an attempt. Steering and braking can cause them to miss. |
| Time Trial | Cross the checkered stripe again in the same direction. The clock starts on movement and uses simulation seconds. If you leave the corridor, rejoin near your last progress or reset. |
| Traffic Highway | Six scripted drivers share the circuit. Try catching the slower lane. |
| Crash Wall and Offset Impact | Hold W until impact. Watch the fuel level, then press I to examine the beams. Full throttle from the start puts you above the automated 60 mph test speed. |
| Ramp Run, Skidpad and Breakaway Lane | Test landing loads, slide on the rings or follow the marked lane through the light standard and rail. |

**Drive** with WASD or arrows. Hold S to brake and continue holding to reverse. Space locks the rear tyres. E or F steps out at rest and re-enters near the car. R restores the player at the exercise start. Esc opens controls and returns to the activity list. Leaving the tab pauses play.

| Key | Action |
| --- | --- |
| B | Ease into or out of 0.16× bullet time |
| C | Cycle chase, hood, cockpit and inspection |
| I | Toggle the structure in inspection. Drag to orbit and scroll to zoom |
| V, Page Up / Page Down | Select automatic or manual, shift up or down |
| T, U, M | Toggle traction control, change units, mute |
| Touch | Hold arrows to steer, accelerate and brake. Slide and Slow control handbrake and time. Tap speed for units, gear for manual, a status or the damage diagram to toggle it. Use the top row for sound, reset, cameras and settings. |

## How the simulation works

`svs-coast/1` lives in [src/game/proving](../src/game/proving). The existing `VehicleController` drives the same `VehiclePhysics` bicycle, suspension and collision model for each participant. The optional dynamics interface only runs for test vehicles. Each owns a cloned specification based on the 2,550 kg utility 4×4. The test engine is tuned to 382 kW and 20.4 kN. Automatic upshifts occur at 8, 15, 23, 32 and 41 m/s. Per-gear speed limits also constrain manual drive. Braking and traction assists modulate aggregate axle grip. Wheel slip, suspension and steering are approximations to a tyre model.

The rigid state owns translation, yaw, pitch, roll and every collision impulse. A 120 Hz step uses three semi-implicit Euler substeps for the local frame. Impacts excite nearby nodes using normal closing speed, mass and distance. There is no second rigid collision solver. The 360 Hz step keeps even an 84 kN/m connection on a light node well below its isolated spring stability limit. Dashpots, displacement stops and four fixed inner sill anchors limit oscillation. A preloaded suspension carries the steady load. The frame receives 22% of planar acceleration and 0.65 m/s² residual vertical load. After impact it stays awake for 1.6 seconds, longer under sustained acceleration. Ordinary loads wake it for at least 0.75 seconds.

| Frame property | Value or consequence |
| --- | --- |
| 37 nodes, 176 beams | Six transverse sections, pillar tops, braced rails, two bumpers, bonnet, doors and four wheel mounts. Node masses are local effective masses. |
| Crush, rail/cage, attachment | 46, 84, 38 kN/m respectively. Damping 680, 1,050, 520 N·s/m. Yield at 5.2%, 8.5%, 9% of original length. |
| Permanent deformation | Each substep moves rest length by 52% of the excess past yield. Failure compares strain against original length. Crush members rupture at 57%, rails and cage at 48%. Mount limits range from 6.3% to 23%. |
| Parts | Breaking two of four mount links releases all four. Detached pieces inherit translational, yaw and node velocity. They tumble, bounce against ground and solid scenery, sleep below 0.16 m/s and retire after 15 s. Limit 24 per vehicle. |
| Damage | Local node displacement on failed or yielded sections sets persistent damage. Steering pull follows left/right wheel asymmetry. Flats lower support 105 mm, lost wheels 230 mm. Two lost wheels, over 23 broken beams, empty fuel, fire or complete thermal derating disable power. |
| Fuel and heat | A crushed rear tank or severe front damage opens a 63 L system. Flow is 1.1–3.6 L/s, plus 4 L/s during fire. Accumulated heat exposure, dragging or overheating can ignite an active leak after 0.45 s. Up to 48 spots per vehicle persist for five seconds. Cooling damage derates power above 102 °C. |
| Scenery | Steel spans release above 10 m/s normal closing speed, lamp posts at 6 m/s. The collision callback disables the exact collider before separation. A limited impulse removes speed. Tyre stacks soften structural loads. Concrete and rock stay fixed. |

The surface and the collision world use metres. Each Godot curve sample spans about 6 m. The 3.7 m lanes use the same centreline for tracking, elevation and ribbon placement. The pad and ramps have analytic heights. Only the marked course and nearby shoulders are intended driving surfaces.

[Skin.ts](../src/game/proving/Skin.ts) binds writable body geometry to its two adjacent sections using eight weighted nodes. It recomputes normals from the deformed positions. Doors follow attachment nodes. Shared tyre geometry is read only. The inspection layer shows intact members in teal, attachments in blue, yield in amber and breaks in red. Values on the diagram refer to the front, cooling block, sides, rear and four corners.

The body contact shape is a yawed box with vertical bounds and shortening front and rear extents. Pitch and roll are sprung and bounded. Jumps and landings work, but full rollover, roof-first impacts and continuous mesh collision are outside this model. Released pieces use circular contact proxies and ignore cars and each other. They do not subtract mass from the original rigid body. The radiator, wheel damage, leaking fuel and ignition are gameplay models. Puddles do not propagate fire between cars. Traffic can stop after a collision. There is no towing, race leaderboard, instant replay or live agent in this mode.

## Engine sources

* **Godot 4** runs [CoastRoad](../native/CoastRoad) as a Path3D authoring project. Edit the cubic knots in `coast.gd`. Running the scene exports 646 metre-space samples to `coast.json`. The authored curve measures 3,874.95 m. The HUD rounds stations to 6 m each for a nominal 3,876 m lap.
* **Unreal Engine 5** has a source plugin in [CoastPursuit](../native/CoastPursuit). Copy the folder into a C++ project's `Plugins` directory, enable Coast Pursuit and build the editor target. The Blueprint library exposes **Pursuit Target**. Supply the signed track gap, patrol minus target lateral offset, target offset, target speed, side (−1 or +1) and remaining cooldown. Use metres and seconds, converting UE centimetres at the boundary. The outputs are desired lateral offset, speed and an attempt flag. Only the host vehicle controller applies steering, throttle and brakes.
* The browser runs that same pure C++ function from `Private/Pursuit.h`, compiled to WebAssembly via `native/browser.cpp`. There is no remote AI service. Run `sh native/bake.sh` on Linux with Godot 4.7.2, Zig 0.13.0 and GNU base64 to rebuild both generated files. Repeating this reproduced both files byte for byte here. Unreal Editor was unavailable and the UHT/Blueprint wrapper remains uncompiled. The playable game targets the existing browser application. The native folders supply the authoring project and plugin. They do not include standalone playable ports.

## Validation

The tested code revision is `1d3f9a3` on base `2c560fb`. The preview uses the production Node build. Screens and footage come from the running browser game. [Play the 10.5-second crash capture](media/proving/crash.mp4?raw=true). The README shows the same clip as a 640 px, 8 FPS GIF ([`crash.gif`](media/proving/crash.gif)). It samples the WebGL canvas once per 12 simulation ticks, then plays the 105 frames at 10 FPS. Audio and the separate DOM instruments are omitted from the clip. Browser screenshots include both the scene and HUD.

| Approach | Inspection | Recovery |
| --- | --- | --- |
| ![Chase view of the Bayview bridge](media/proving/coast.jpg) | ![Crumpled nose, broken connections and fuel fire](media/proving/structure.jpg) | ![Fresh wagon on the start grid](media/proving/recovered.jpg) |

| Check | Result and scope |
| --- | --- |
| Normal operation | Passed. The bounded-load test covers 30 s at rest, 4 s accelerating, 2 s braking, 12 s on a slope and 3 s turning. No yield or rupture, final node offset under 4 cm. The fixed schedule and alternating 8.3/25 ms frames agree. A 2 s stall advances at most 100 ms. |
| Wall | Passed. At 26.8224 m/s the footprint stayed on the approach side of the 92.2 m face within 1 mm. Thresholds were over 15 cm of retained front crush and over 14 cm of bound mesh displacement. At 6 s peak longitudinal front crush was 31.3 cm in body space, rear displacement under 1 mm. 28 beams yielded, six broke and the hood released. |
| Other vehicles | Passed. Opposing vehicles exchange velocity and both deform. Six traffic cars negotiate the first headland for 25 s. A follower stops behind a vehicle placed 45 m ahead. The scripted chase recorded two contacts while attempting a PIT in the first 10 s with the accelerator held. |
| Mechanical and part behaviour | Passed. A loaded front mount changes support, grip, steering and acceleration. A second paired run isolates thermal derating. Released bonnet links carry no further load and the part sleeps. The breakaway lane disables a lamp and rail, then restores both on reset. |
| Reset and ownership | Passed. Four cycles from a burning wreck restore fresh motion and frame state. A real procedural vehicle mesh changes while its peer stays intact. Fresh normals and vertex data match after reset. NPC damage survives. |
| Lap | Passed. A test drives through the virtual steering and pedal axes around the entire loop in about 188 simulated seconds with no broken beams. The time freezes after crossing the start line. |
| Browser | Passed for the tested paths. From the San Fierro link, enter Free Roam, exit/re-enter, change cameras, shift, enter bullet time, reset, drive, pause, resume, switch to pursuit, traffic and breakaway exercises. The separate recording run [shows a fire after the wall impact](media/proving/fire.jpg) and then opens inspection and resets. [Cockpit](media/proving/Cockpit.jpg) and [touch](media/proving/touch-drive.jpg) show actual framing. |
| Input and sound | Passed for audio activation, pause suspension, touch accelerator, camera, reset and resume on Chromium mobile emulation at 390 × 844. Physical phone behaviour, simultaneous multi-touch and subjective audio balance were not measured. |
| Lifecycle | Four browser resets held steady at 165 WebGL geometries and 16 textures. The checks cover scene and collider ownership, teardown, mode re-entry and browser errors. Full JS heap, GPU memory, listener and audio-node leak profiles were not measured. |
| Existing game | The repository suite passed, including city missions, checkpoints, campaign handoff, street logic, Free Roam trace export/replay and agent authority. Full campaigns were not replayed manually in a browser. |
| Tooling | 626 tests across 51 files passed, including 15 proving-ground cases. Typecheck, default build, Node build and credential canary passed. Lint completed with the original 12 fast-refresh warnings and zero errors. Godot export and shared WebAssembly compilation passed. Unreal Editor testing was unavailable. |

### Reproduce

With Bun 1.3.14 and Node 24.22.3 on this machine, the following commands exercise the checkout. Use the Playwright Chromium installation or set `CHROMIUM` to the executable path. The browser script takes `BASE_URL` and `SHOTS` overrides.

```sh
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun test tests/proving-ground.test.ts
bun run test
bun run build
bun run verify:secrets
PORT=3000 bun run preview
```

In a second terminal while the preview runs, use the commands below. Keep the browser focused for the driving sequences.

```sh
node scripts/check-proving-ground.mjs
node scripts/check-proving-ground.mjs --touch
node scripts/check-proving-ground.mjs --record
ffmpeg -framerate 10 -i .verify-shots/proving/frame%03d.jpg -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart crash.mp4
ffmpeg -i crash.mp4 -vf "fps=8,scale=640:-1:flags=lanczos,palettegen=max_colors=96:stats_mode=diff" palette.png
ffmpeg -i crash.mp4 -i palette.png -lavfi "fps=8,scale=640:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" crash.gif
```

## Frame budget and evidence

The target is 60 FPS (16.7 ms) in desktop Chromium at 1920 × 1080 on a GeForce RTX 3060, High, one car. **Unmeasured on that target.** The available Cloud computer exposed a four-core CPU quota on AMD EPYC 9V74 with 16 GiB RAM, Debian 13 and Chromium 156.0.8078.79 using ANGLE Vulkan SwiftShader software rendering. It did not reach the target. The test window was 960 × 540 with an 800 × 450 drawing buffer, Low, production server. Figures use 60 consecutive rendered frames of forward driving after entering the activity. Frame timing comes from consecutive animation frame timestamps. Physics is wall time spent in the fixed-step advance per rendered frame. These short samples include scheduling variance.

| Scenario and raw samples | Mean FPS | Frame p50 / p95 / p99 (ms) | Physics p50 / p95 (ms) |
| --- | ---: | ---: | ---: |
| [Solo](media/proving/free-roam.json) | 7.31 | 133.3 / 166.7 / 183.4 | 0.4 / 0.8 |
| [Six traffic cars](media/proving/traffic.json) | 6.51 | 150.0 / 183.4 / 200.1 | 0.8 / 1.5 |

Catch-up is limited to 12 physics steps and 100 ms per frame. Excess elapsed time is dropped, so under heavy load the simulation runs slowly. Poses interpolate between fixed steps. Bullet time changes the accumulated interval. Course surfaces use 32-segment strips and scenery is instanced in 100 m cells. Low removes shadow maps and caps buffer size. Cars beyond 120 m on Low or 245 m on High retain full physics and structural state with hidden bodies. No agent, replay or traffic simulation switches solvers with distance.
