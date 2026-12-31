# Listening to Joyride

Plug in stereo headphones and switch off any extra virtual surround. Open **Options → Spatial sound → Headphones → Test sound**. A motor passes on the left, a siren passes on the right, a helicopter flies overhead, then an impact ahead scatters glass to the left. The 12-second test uses the game's sound generators, spatial renderer and output limiter. It runs independently of the race, even when paused.

Try **Small**, **Standard** and **Large** while the test is running. They scale the time difference between ears and the ear spacing by 0.92, 1 or 1.08. Use the setting that makes the passes easiest to follow. In the cockpit, hold **Z** or **X** or drag the view to turn toward a car. The listener moves with the camera. There is no physical head tracker or microphone input.

Press **F** and pause a run to see the renderer in use, source count and audio context rate.

| Setting | What reaches the headphones or speakers |
| --- | --- |
| Headphones | A direct pair of measured ear filters for each mono source, plus selected early reflections and diffraction. The report says **KEMAR** or **Personal HRTF** when this is active. |
| Browser HRTF | A Web Audio HRTF panner with delay, gain and low-pass filtering per source. This is also the fallback when the measured path cannot load. While the browser loads its filters, each source keeps its direction in stereo. |
| Speakers | Equal-power panning with per-source propagation. Useful when both ears can hear both speakers. |

Web Audio needs a user gesture in many browsers. Start with a click, tap or key. The measured path also needs a secure context (localhost or HTTPS), AudioWorklet, WebAssembly SIMD and a supported sample rate. Joyride requests 48 kHz with interactive latency. If the device uses a different rate, the browser can resample the stereo output. If a different context rate is required, the ear filters support 32–96 kHz. Graphics selection and audio selection are independent.

## Personal ear measurements

If you have a free-field measurement of your own ears in SOFA format, convert it on your computer. The default KEMAR measurements work without this step. From a checkout with Python, NumPy, SciPy and h5py installed, run

```sh
python3 scripts/audio/pack-kemar.py ears.sofa --personal ears.jhr
```

In **Options → Headphones → Ear filters**, choose **Load .jhr**. Leave head size on **Standard** to use the original timing and ear spacing. Start at low volume and try **Test sound**. The renderer should say **Personal HRTF**. Choose **Use KEMAR** to go back to the default. You can change filters while a race is paused.

The browser reads the converted file into memory for this tab. It never sends the measurements to a server or writes them to saved settings, ghosts or replays. Reload the tab to forget them. Keep the SOFA file and the converted profile private.

The converter accepts stereo `SimpleFreeFieldHRIR` files with a fixed listener, Cartesian coordinates in metres or spherical coordinates in degrees and metres, and one measurement distance. The grid must cover the target directions from −40° elevation to the zenith within 18°. It uses receiver positions to order the ears and honours per-channel delays in samples. It separately interpolates magnitude spectra and arrival differences from up to four neighbours onto the 710-direction grid. This is an approximation for sparse measurements. Multi-distance sets, room recordings and headphone EQ curves are unsupported.

Personal files use the `JHR2` header, two little-endian float32 values for measurement distance and half the receiver spacing in metres, then the same packed records as the default bank. No names or SOFA metadata are copied. Run `python3 scripts/audio/test_profiles.py` to check the converter on generated impulse measurements.

## Where the sound comes from

`audio.ts` and `uproar.ts` read the displayed scene. Separate mono emitters feed the spatial renderer. Sources include the engine intake, each fitted exhaust outlet, tyres, wind on the two sides, passing traffic, patrol engines, sirens, horns, the rival's straight-six, the main and tail rotors, projectiles, lightning, impacts and glass. An impact can stay at a point in the world while the camera drives away. The driver hears dispatch, UI cues and music directly.

- Exhaust outlets share positions and directions with the rendered parts in `exhaust.ts`. The V8's two banks share a firing clock and complementary pulse patterns. The exhaust has more high-frequency energy along its axis. Reflections also mirror that radiation pattern.
- The transmission tunnel has a separate gear mesh and shift transient. A torque cut, the engine pitch change, the tachometer and controller feedback all read the same shift state. A downshift blips the throttle.
- A bent wheel has a position and an angle. The deepest runout on each loaded wheel sets the phase of its tyre sound and the controller pulse. The beat slows as the wheel stops, and disappears if the tyre leaves the road.
- `sound/failures.ts` places a short crack at the broken suspension link or buckled strut and a burst of air at a puncture. Each corner remembers which parts have already failed. Seeking a replay or transferring the driver to the wreck solver keeps old fractures quiet.
- The helicopter uses the hub positions and blade rates in `rotors.ts`. Each hub produces its own blade-passage pulses and broadband noise.
- In rain, the two halves of the windscreen and the fabric above the driver's seat each have a mono emitter. The normal speed of the drops against each surface controls impact density. The wind and fall speeds match the visible storm. Each emitter represents a group of impacts. The sound and the visible streaks use independent samples. A worker prepares the six sparse and dense patterns while the track loads. Dry runs use no rain voices.
- Each moving wiper has a separate mono source at the middle of the rubber strip. The sound of sliding follows the blade speed. A brief lower sound marks each reversal. The renderer, glass and sound use the same sweep phase, so the blades stay together through slow motion and camera changes. Parked blades are quiet.
- In the cockpit, the Mustang’s door windows are down. A car passing alongside sounds clearer than one behind the windscreen or the small quarter windows. `sound/cabin.ts` fits planes to the model, follows the moving chassis and checks the route to each ear. Canvas, glass and steel transmit different amounts of sound. The tyres and engine also excite the body. These losses are estimates. The glass fit is tested against the triangles in the shipped car model.
- `sound/landings.ts` compares the impulse and distance of individual tyre, panel, bumper and glass contacts. It places each audible bounce at the chosen contact point. Short intervals between sounds of the same material and a reserve of 12 inputs keep a shower of fragments from crowding out the next impact.
- Playback and the listening test use independent graphs. Turning or muting sound never changes handling, scoring or simulation time.

## From source to ear

The files below live under `src/game/joyride/sound/`.

1. **Propagation.** `trajectory.ts` keeps the last 256 poses of each moving source. For each arrival it finds the segment on which the source emitted the sound and solves `|p(now − t) − ear| = 343t` in metres and seconds. Position, velocity and exhaust direction can differ between direct and reflected arrivals from the same car. A source reset discards its old path. A cubic fractional delay of 0.5–600 ms produces Doppler. A camera cut crossfades read positions.
2. **Obstructions.** `screens.ts` traces the two ears separately against oriented boxes for the Mustang, traffic, patrol, roadblocks, containers and wrecks. It accounts for the blocker's travel during propagation and samples a spinning wreck's orientation near the crossing. A grazing edge can shade one ear more than the other. The cabin, distance and obstructions affect level and bandwidth.
3. **Reflections.** A road image depends on grazing angle and water. A second image can come from a gate overhead or the closest eligible dome. `reflections.ts` searches for a specular point on the convex sphere. Moving sources refine that point using the travel time. The return has its own delay, direction, filtering and spreading loss. Each ear checks both legs against the blockers at the time of passage. The two ears share a local tangent plane at the dome’s specular point. These are first-order estimates. The road is locally flat, the cover model uses boxes and there is no full wave or room simulation.
4. **Diffraction.** When one car, wreck or container shadows both ears, `diffraction.ts` estimates a separate path over one edge or two parallel edges of the box. The direction is the nearest bend. The distance includes the whole route. Translation and spin give each edge its own velocity. A low-pass filter fits the Maekawa barrier approximation at 125 Hz and 2.4 kHz using the extra path length. The algorithm rejects paths under grounded objects and skips paths around multiple blockers.
5. **Ear filters.** `hrtf.ts` maps camera-local direction (+X right, +Y up, −Z ahead) to the two neighbouring azimuths on each of two elevation rows. It wraps at the azimuth seam. The 710 measured directions span −40° to +90° elevation. Below −40°, the directional contribution decreases with horizontal distance on the unit sphere. Directly beneath the listener both ears have the same arrival time. The filter there is an estimate from the average of each ear’s 56 lowest responses, with a limited correction for power lost in averaging. This avoids a left-to-right jump as the camera passes over a sound. Directional colour and interaural delay are interpolated separately to avoid combining misaligned arrivals. The mixer converts ear delays from arrival time to source samples at the current Doppler ratio so the head keeps the same apparent width as a car passes.
6. **Cockpit reflection.** Each source can have one extra arrival from inside the moving car. The renderer compares the glass, dashboard, doors, floor, rear trim and canvas, then traces the strongest reflection. It solves for the panel’s position at the instant the wave struck it, holding its orientation for the last few milliseconds. The incoming leg crosses the exterior once. The ears and the reflecting panel travel together, so only the incoming leg contributes relative Doppler.
7. **Close sounds.** Inside the measurement radius (1.4 m for KEMAR), a ray from each ear through the source intersects the measurement sphere. Each ear gets its own four filter weights. The renderer also corrects the interaural level and time differences for wavefront curvature. This approximates close listening using a single measured distance. The default database describes a generic dummy head, so elevation and front/back perception vary by listener.
8. **Mix.** `mixer.ts` sends poses up to 120 times a second. Audio stays in Web Audio. Each source has its own mono input, sample history and pair of convolution filters per path. A double-precision delay line position shared by the ears keeps small turns from accumulating rounding error on long paths. The renderer corrects common delay over 32 ms. It spreads changes in ear separation over the observed interval between poses, up to 33 ms. Prediction is limited to 145 µs per ear and stops after 50 ms without an update. The filters crossfade over one to four audio blocks at 48 kHz. A new pose can interrupt a fade without a step in filter coefficients. Camera cuts skip the prediction.

The mixer has 64 input slots, reserving 12 for transients. Each occupied input keeps its direct arrival. Diffracted and reflected arrivals compete by level for the remaining budget of 72 paths, or 48 above 64 kHz. If direct arrivals alone exceed that budget they still play. Hundreds of potential paths do not imply hundreds of simultaneous convolutions. A fully quiet filter window can skip convolution while its read position continues to advance.

Above 64 kHz, ongoing sources refresh their spectral filters in four groups. This spreads the cost of a head turn across four audio blocks. At 96 kHz the final group starts its crossfade 4 ms after the first. Propagation delay, interaural timing, camera cuts and new sources all update immediately. Real-time performance depends on the audio device and available CPU time.

### Air absorption

Distance also changes timbre. `air.ts` uses atmospheric absorption from ISO 9613-1 at an assumed 20°C and 96 kPa. Relative humidity is 25% in Dry and 85% in Rain. These values describe the two game presets. They are not measurements of Pine Gap. Over 100 m the model takes about 19.2 dB off an 8 kHz sound in Dry and 6.6 dB in Rain, before distance gain and occlusion. The loss at 1 kHz is about 0.5 dB in either preset.

When the ear filters load, Joyride calculates a minimum-phase air response every four metres out to 208 m for each preset. Each arrival uses its own full path length, including every leg of a diffracted sound. The worklet interpolates the responses and folds the result into each ear filter when the pose changes. At 48 kHz the air response uses 32 taps and the combined filter retains the original 128 taps. Very deep spectral losses are approximate because the tails are finite. The browser fallback matches the half-power frequency with one low-pass filter.

## Rebuilding the assets

The browser loads three files under `public/assets/joyride/`. They ship with the app. There is no external measurement service.

- `kemar.bin` derives from Bill Gardner and Keith Martin, *HRTF Measurements of a KEMAR Dummy-Head Microphone*, MIT Media Lab, 1994. See the [credits and use terms](../public/assets/joyride/CREDITS.md) and [original database](https://sound.media.mit.edu/resources/KEMAR.html). Use the normal-pinna SOFA file distributed with libmysofa. The packer checks its SHA-256 and direction grid.
- `binaural.wasm` is built from [binaural.c](../scripts/audio/binaural.c) with Zig 0.14.1's Clang. The kernel has no imports or runtime allocator.
- [binaural-worklet.js](../public/assets/joyride/binaural-worklet.js) connects the module to Web Audio. Keep the kernel, worklet, filter bank and TypeScript layout in sync.

With NumPy, SciPy, h5py and Zig on the build machine, run these commands from the repository root. Adjust the path to the SOFA file for your installation.

```sh
python3 scripts/audio/pack-kemar.py /usr/share/libmysofa/MIT_KEMAR_normal_pinna.sofa
sh scripts/audio/build.sh
bun test tests/joyride-audio.test.ts
```

The packer resamples 44.1 kHz measurements to 48 kHz. It estimates sub-sample interaural delay from low-frequency correlation, divides out a smoothed diffuse-field reference, computes minimum-phase impulse responses and tapers the tail. The 364,944-byte bank starts with ASCII `JHR1`. Each direction has 257 signed little-endian 16-bit values. The first is the right-minus-left delay in samples × 512, then 128 left and 128 right coefficients × 8,192. The decoder rescales delays, resamples the filters at the context rate and adds the estimated lower pole once on load. The files still hold 710 directions. The live mixer has 711.

### Worklet interface

The exported buffers are in linear memory. `inputs()`, `outputs()`, `controls()`, `filters()` and `atmosphere()` return byte offsets. They store 32-bit floats. `voices()` returns 64, `fields()` returns 180 and `directions()` returns 711. Each input and each stereo output plane holds 128 samples. `init(taps, sampleRate)` sets the decoded filter length (a multiple of four up to 256) and sample rate. After initialization, `airSize()` returns the length of the air table in floats, 106 × taps / 4. `mix(n, update)` renders 1–128 samples and consumes new pose data when `update` is set.

Each input has five consecutive 36-float records in direct, road, structure, edge and cabin order. Filter references consist of four direction indices followed by four corresponding weights.

| Indices | Contents |
| --- | --- |
| 0 | Source serial, zero when absent. A new serial invalidates samples from the previous occupant. |
| 1–2 | Centre delay in samples and its time derivative |
| 3–7 | Left low-pass pole, left gain, right gain, head scale and cut/surface identifier |
| 8–15 | Centre filter references, also used for measured delay |
| 16–19 | Right pole, close-source flag, extra right-minus-left delay in samples and fractional air table row (0–52 wet, 53–105 dry) |
| 20–27, 28–35 | Close-source filter references for left and right respectively |

## Browser checks

Start `bun run dev` and use its actual origin. Install the Playwright Chromium browser or set `CHROMIUM` to a Chromium executable.

```sh
node scripts/verify-joyride-audio.mjs http://localhost:5173
node scripts/render-joyride-audio.mjs http://localhost:5173 headphones.wav
```

The first script checks left/right symmetry, a source directly below the listener and peak timing at 44.1, 48 and 96 kHz through an actual AudioWorklet. It also checks live source motion, camera reversal, direction during browser filter startup, a change to a synthetic personal profile and fallback when the default bank is blocked. The second renders the listening test through an OfflineAudioContext, checks the channel energy and writes stereo 48 kHz 16-bit PCM. These tests measure routing and signal properties. They cannot establish personalised localisation or real-time performance on your device.

Two additional tests in `tests/joyride-audio.test.ts` exercise continuous motion. One compares the instantaneous frequency of a 1,200 Hz sweep at 30 and 60 pose updates per second with a 3,000-update reference. The other sends opposite periodic signals through 128-sample and 28,000-sample delays. Their travel times differ by an integer number of periods, so the two should cancel in both ears even as the source moves around the listener.
