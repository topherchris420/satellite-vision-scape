<h1 align="center">Pine Gap</h1>

<p align="center"><strong>What if the machine is certain, but wrong?</strong></p>

<p align="center">
  A playable open world and an instrument for comparing human and AI decisions under the same rules.<br />
  Explore the fictional scenarios, drive the world, or inspect a recorded run.
</p>

<p align="center">
  <a href="https://geotwn.vercel.app/"><strong>Explore Pine Gap</strong></a> ·
  <a href="#recorded-runs"><strong>Recorded evidence</strong></a> ·
  <a href="#run-locally"><strong>Run locally</strong></a>
</p>

<p align="center">
  <strong>Joyride · Dome Rush</strong> · 20 seconds · Silent preview with flashing lights<br />
  <a href="https://geotwn.vercel.app/joyride?watch=rush">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/pine-gap-joyride-dome-rush.jpg" />
      <img src="docs/media/pine-gap-joyride-dome-rush.webp" width="640" alt="A Mustang sideswipes a cruiser, skids through a pile-up and escapes past the domes. Select the preview to watch Dome Rush with sound." />
    </picture>
  </a><br />
  <a href="https://geotwn.vercel.app/joyride?watch=rush"><strong>▶ Watch with headphones</strong></a> ·
  <a href="https://geotwn.vercel.app/joyride?inspect=rush"><strong>Inspect the crash in 3D</strong></a> ·
  <a href="https://geotwn.vercel.app/joyride?challenge=rush"><strong>Race the film</strong></a> ·
  <a href="https://geotwn.vercel.app/joyride"><strong>Play Joyride</strong></a>
</p>

<table align="center">
  <tr>
    <td width="50%" align="center">
      <a href="docs/media/pine-gap-joyride.mp4?raw=true"><img src="docs/media/pine-gap-joyride.gif" alt="A white Mustang breaks through a barricade and jumps two police cruisers at sunset." width="100%" /></a><br />
      <a href="docs/media/pine-gap-joyride.mp4?raw=true"><strong>▶ Remastered cinematic</strong></a> · 0:24
    </td>
    <td width="50%" align="center">
      <a href="docs/media/pine-gap-joyride-gameplay.mp4?raw=true"><img src="docs/media/pine-gap-joyride-gameplay.jpg" alt="The white Mustang drifts through a wet bend at sunset. The HUD shows four wanted stars." width="100%" /></a><br />
      <a href="docs/media/pine-gap-joyride-gameplay.mp4?raw=true"><strong>▶ Remastered gameplay</strong></a> · 0:40
    </td>
  </tr>
</table>

<p align="center">
  Two cruisers on your tail. Three jumps. 72 seconds.<br />
  <a href="https://geotwn.vercel.app/joyride"><strong>Play Joyride</strong></a> ·
  <a href="docs/media/pine-gap-joyride-full-run.mp4?raw=true"><strong>Full run (remastered)</strong></a> · 0:57<br />
  <sub>The staged cinematic inspired this fictional course. The gameplay trailer and full run show the same scripted drive, captured frame by frame with the original HUD and game audio. Only the gameplay trailer adds camera angles.</sub>
</p>

<h2 align="center">A red desert. A white Mustang.<br />An AI with a time to beat.</h2>

<p align="center">
  All of it opens in a browser tab, on a computer or a phone.<br />
  No download. No account. No key.
</p>

<p align="center">
  <a href="https://geotwn.vercel.app/"><strong>Play Pine Gap</strong></a> ·
  <a href="https://geotwn.vercel.app/mustang"><strong>See the Mustang up close</strong></a> ·
  <a href="https://geotwn.vercel.app/?controller=mock"><strong>Watch the scripted baseline</strong></a> ·
  <a href="#recorded-runs"><strong>Inspect the evidence</strong></a> ·
  <a href="#run-locally"><strong>Run locally</strong></a>
</p>

<p align="center">
  <sub><a href="docs/media/mustang-drive.mp4?raw=true">Watch the original Mustang drive at game speed</a>. A script used the player controls, and the game rendered each frame on software graphics.</sub><br />
  <sub>Built by <a href="https://github.com/topherchris420">Christopher Woodyard</a> at <a href="https://vers3dynamics.com">Vers3Dynamics</a>, on Satellite Vision Scape.</sub>
</p>

---

<h2 align="center">Take the wheel.</h2>

<p align="center">
  One click and you are at the driver's door.<br />
  White paint, white top, red pleated leather, and a road that runs out past the domes.<br />
  Press <code>B</code> and you are looking over the steering wheel.
</p>

| The one with the white top | Red all the way through |
| --- | --- |
| ![The white Mustang convertible with its white top up in the car park, the black-topped one behind it](docs/media/screens/mustang/lot.jpg) | ![Red pleated leather seats in low sun, the steering wheel throwing its shadow on them](docs/media/screens/mustang/cabin.jpg) |

There are two Mustangs in the lot, both white over red. A program drew them: about 4,350 lines of Python that build every panel, lamp, stitch and pleat in Blender, with nothing downloaded. Now walk up and read the number plates. Each has something etched into it, just deep enough to catch the light.

| 232,214 | 0 | 4.615 m | 1,200 |
| :---: | :---: | :---: | :---: |
| triangles in every car on a computer’s screen | image textures | from bumper to bumper, true to scale | times a second, the body is solved |

<p align="center"><a href="docs/MUSTANG.md"><strong>How the car was made</strong></a></p>

<h2 align="center">Come closer.</h2>

<p align="center">
  The studio follows light itself: through the windshield, off the red leather and back out again.<br />
  Photon, a path tracer written for this one car, does it live on your graphics card.
</p>

| Noon | Golden hour |
| --- | --- |
| ![The white Mustang path traced at noon on an asphalt lot, with two radomes on the horizon](docs/media/screens/mustang/photon-noon.jpg) | ![The same car in low, warm sunlight](docs/media/screens/mustang/photon-golden-hour.jpg) |
| ![The car at dusk with its headlamps lighting the ground ahead](docs/media/screens/mustang/photon-dusk-lamps.jpg) | ![The car in red metallic under softboxes](docs/media/screens/mustang/photon-studio-red-metallic.jpg) |
| **Dusk, lamps on** | **Red metallic, under softboxes** |

<p align="center">
  <a href="https://geotwn.vercel.app/mustang"><strong>Open the studio</strong></a> · <a href="docs/MUSTANG_STUDIO.md"><strong>How the light works</strong></a><br />
  <sub>Path tracing needs WebGPU. Without it, the page shows the game's own car and says so.</sub>
</p>

<h2 align="center">Hit something.</h2>

<p align="center">
  It stays hit. The Mustang has no rigid body underneath, only masses and beams that stretch, fold and snap.<br />
  In the Proving Ground you can slow time down, then look at the frame you just bent.
</p>

<a href="docs/media/proving/crash.mp4?raw=true"><img src="docs/media/proving/crash.gif" alt="Proving Ground crash test: the test wagon drives along the headland bridge into the Crash Wall, catches fire, and the inspection view shows its deformed frame" width="100%" /></a>

<p align="center">
  <a href="https://geotwn.vercel.app/?chapter=san-fierro&mode=proving-ground"><strong>Crash something</strong></a> · <a href="docs/PROVING_GROUND.md"><strong>The physics of it</strong></a><br />
  <sub>Shown: the Proving Ground's test wagon and Crash Wall.</sub>
</p>

<h2 align="center">1:44.5</h2>

<p align="center">
  That is the time to beat. Jev is an AI agent, and it set that time in this world,<br />
  with your avatar, your vehicles and your rules. Its recorded run drives beside you while you try.
</p>

<p align="center">
  <a href="docs/media/jev-free-roam-live.mp4">
    <img src="docs/media/jev-free-roam-live.gif" alt="Replay of a recorded Jev session: the avatar enters a utility vehicle and drives through the Pine Gap reconstruction to complete Borrowed Wheels." width="100%" />
  </a>
  <br />
  <sub>Recorded Jev run · Borrowed Wheels · 3 October 2026 · replay rendered at 8× speed. Click for the MP4. This is a saved run, not a live inference feed. The time to beat comes from an <a href="docs/traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json">earlier recorded run</a>.</sub>
</p>

<h2 align="center">Then the sun goes down.</h2>

<p align="center">
  After Hours starts with a coffee run. Do not spill it.<br />
  Somewhere between the canteen and midnight, the radio starts counting.
</p>

| Keep it in the cup | Stay for midnight |
| --- | --- |
| ![Driving a 4x4 utility vehicle along the site road toward the radomes, with the coffee meter at 99% and the radio playing](docs/media/screens/driving.jpg) | ![The midnight transmission: illuminated radomes beneath a starry sky, with the procedural score's progress bar](docs/media/screens/concert.jpg) |

<p align="center">On the radio: <strong><em>Green Machine</em> by Indigo People</strong>, original music written by Christopher Woodyard. <a href="docs/SOUNDTRACK.md">Soundtrack and credits</a></p>

<h2 align="center">And there is a whole city next door.</h2>

<p align="center">
  In San Fierro, an AI called CERTAIN has flagged a family's vehicle. You decide whether to believe it.<br />
  Five missions. Eight research assignments. Eighteen street jobs. Twenty hidden receipts.<br />
  Any car on the street is yours, if you can live with the sirens.
</p>

| Downtown | Three stars |
| --- | --- |
| ![Downtown north of the plaza: office towers with ribbon windows, the Pacific Trust sign, palms and a parked runabout](docs/media/screens/san-fierro-streets/downtown.jpg) | ![Three stars: an officer aims from beside his cruiser as the screen edge flashes red and the armour bar drains above health](docs/media/screens/san-fierro-streets/police.jpg) |

<p align="center"><a href="https://geotwn.vercel.app/?chapter=san-fierro&story=full"><strong>Play the San Fierro story</strong></a> · <a href="#chapter-i--san-fierro"><strong>Everything in the city</strong></a></p>

<h2 align="center">Sixteen ways to start trouble.</h2>

<p align="center">
  Free Roam has races, deliveries, pursuits, stealth, a shooting range and a getaway.<br />
  Give a friend your seed and they get your world, down to the last pedestrian.<br />
  Or hand the controls to Jev, watch it drive, and take them back with one key.
</p>

<p align="center"><a href="docs/FREE_ROAM.md"><strong>All sixteen scenarios</strong></a></p>

<h2 align="center">The desert lights itself.</h2>

<p align="center">
  Red ground glows under white domes. Sheds shade each other. Clouds have volume, and an HDR display gets the sun.<br />
  Your device gets as much of it as it can carry, and a phone gets a version made for phones.
</p>

![Explore mode: an aerial view of the reconstructed site, radomes and buildings, with the data confidence panel](docs/media/screens/explore.jpg)

<p align="center"><a href="docs/RENDERING.md"><strong>Light, sky and HDR</strong></a> · <a href="docs/PERFORMANCE.md"><strong>How fast it runs</strong></a></p>

<h2 align="center">One world. One set of rules.<br />Human or machine.</h2>

<p align="center">
  Under the game is an instrument. You and the agent share the controls, the physics, the collisions and the task.<br />
  The agent cannot declare itself finished: the world decides, and every decision it made can be exported and read.
</p>

<p align="center">
  <a href="https://geotwn.vercel.app/thesis"><img src="docs/media/digital-twin-thesis.gif" alt="The animated introduction: how public imagery becomes a navigable digital twin." width="70%" /></a><br />
  <sub>The digital twin thesis, animated. <a href="https://geotwn.vercel.app/thesis">Watch it full size</a> or <a href="docs/media/digital-twin-thesis.mp4?raw=true">as an MP4</a>.</sub>
</p>

<h2 align="center"><a href="https://geotwn.vercel.app/">Play Pine Gap</a></h2>

<p align="center"><sub>The site is a reconstruction of its public exterior. The cars, the characters, the coffee and the concert are fiction. There are no interiors and no operational detail.</sub></p>

---

# The full guide

**A game as an instrument for investigating uncertainty.** Satellite Vision Scape is the browser simulation technology underneath. Walk through a reconstruction of Pine Gap, get behind the wheel, deliver a coffee without spilling it, or follow a radio signal into a midnight concert. Then give an agent the same task and inspect what actually happened.

A human and an agent share the world's controls, physics, collisions and task rules. The agent chooses an intention; local controllers carry it out; the simulation determines the outcome. Decisions, handovers and results become exportable traces.

**Status:** experimental. One site, two task modes, recorded live-model sessions and scripted experiments. The agent receives structured observations and uses local movement controllers, so these runs measure decision-making within that setup, not human-equivalent perception or motor skill.

[What to play](#what-to-play) · [San Fierro](#chapter-i--san-fierro) · [Pine Gap](#chapter-ii--pine-gap--browser-experience) · [Controls](#controls) · [How it works](#how-it-works) · [Recorded runs](#recorded-runs) · [Run locally](#run-locally) · [Development](#development) · [Documentation](#documentation)

## What to play

Everything runs in the browser, needs no account or key, and works on desktop and phone. [Open Pine Gap](https://geotwn.vercel.app/) and choose from the menu.

| Mode | What you do |
| --- | --- |
| **[Joyride](https://geotwn.vercel.app/joyride)** | Race a gold coupé, sideswipe cruisers and steer your wreck into a pile-up. Build a Mustang and replay your best hits. |
| **Drive the Mustang** | One click to the driver’s door of a white convertible with a red cabin. [About the car](docs/MUSTANG.md). |
| **Race Jev** | Beat the recorded time of an AI agent on the same course, with the same physics. |
| **After Hours** | Work a night shift, follow a radio signal and see how a midnight concert ends. |
| **Free Roam** | Sixteen seeded scenarios that you, a scripted baseline or a live model can play, then replay and compare. |
| **Walk the site** | No objective. Go on foot, or take a 4x4 or one of [two Mustangs](docs/MUSTANG.md) from the lots. |
| **Explore, Tour and Plan** | Survey the reconstruction from above: antennas from a public 2016 survey, terrain and buildings approximate. |

Pine Gap rewards a careful look. Take your time with the instruments. Discoveries you choose to follow are saved in this browser, and you can return to the survey whenever you like.

There are two ways into **99.9% SURE**. [Open Pine Gap in a browser](https://geotwn.vercel.app/) on desktop or phone, with no download or account. Or [get the San Andreas PC playtest](#the-full-cleo-storyline) to play the mod in your own copy of classic GTA: San Andreas. The PC story does not run in the browser.

### [Joyride](https://geotwn.vercel.app/joyride)

[![A cruiser loses a wheel against the rail as the striped Mustang races past the domes on wet asphalt.](docs/media/pine-gap-joyride-dome-rush.jpg)](https://geotwn.vercel.app/joyride?watch=rush)
*▶ [Dome Rush, 20 seconds](https://geotwn.vercel.app/joyride?watch=rush) · A scripted WebGPU run captured frame by frame. Ten takedowns, one crash and an eight-hit chain. Wear headphones for the binaural mix. Contains flashing lights.*

**[Race the film](https://geotwn.vercel.app/joyride?challenge=rush)** from the Dome Rush player. Chase the cyan Mustang on the same wet road with a stock car and Air One overhead. The [scripted run](docs/JOYRIDE.md#race-the-film) took 19.50 seconds on the race clock. The extra time in the video comes from slow motion.

The gold coupé pulls up beside you. Hold **Z** or **X** to check the window, listen for its exhaust, then tap **Q** or **E** to hit back. Land a counter as its warning builds and you get a full tank of nitrous for the next jump.

| Event | Start | Arcade / Expert | Goal |
| --- | --- | --- | --- |
| **Takedown** | 2.49 km | 72 / 64 s | Wreck the patrol, chain hits within eight seconds and escape. |
| **Dome Rush** | 1.13 km at 144 km/h | 18 / 15 s | Start by the domes. Earn up to 20 extra seconds from takedowns. |
| **Duel** | 2.49 km at 86 km/h | 72 / 64 s | Beat the gold coupé across the line. It can ram, jump and recover from a crash. |
| **Pursuit** | 2.49 km | 72 / 64 s | Dodge the patrol and jump its roadblocks in the original traffic-free chase. |

**Practice** from the event menu to try both counters, hold a six-metre drift and fire nitrous. The drills leave your records and garage alone.

**Drive** with WASD or the arrows. Hold **Shift** for nitrous. Turn with **Space** to start a slide and countersteer to catch it. Drifting refills the tank. A standard controller uses the triggers, **A** or **RB** for nitrous and **B** for drift. Touch starts with auto gas, and you steer by sliding a thumb.

**Feel the damage.** A bent link can pull the steering off-centre. A buckled rim thumps once per turn through the headphones and controller. If a wheel tears free, it leaves with the speed and spin it had at the hub.

**Fight** in the first three events. Flick the right stick, tap a Ram button or press **Q** / **E**. Aim for a rear corner to spin a car out. Steer your wreck or spend nitrous on one last shove into a cruiser for double pay. If you hold nitrous for slow motion during the crash, release it and press again to boost after recovery.

Spend your earnings on upgrades, tune the handling or change the look in the garage. Switch **Rain** to **Dry** for more grip and a clear view of the domes. Records account for weather and the optional police helicopter.

**Come back** for the [daily run](docs/JOYRIDE.md#the-daily-run), the same new traffic and weather for everyone until 00:00 UTC. [Contracts](docs/JOYRIDE.md#contracts) pay for deliberate moves. After an escape, **Challenge a friend** copies a [link with your ghost in it](docs/JOYRIDE.md#challenge-a-friend), with no account and no server.

**Watch** with **C** for chase, hood, cockpit and wide, or **V** to look back. Drag the view or hold the right-stick button and tilt to look sideways. Press **Esc** to pause or **R** to restart. After a close takedown or a crash, open **Crash replay** from pause or results. Choose **Wheel height** with **C** and press **X** for a live X-ray of the chassis, suspension links and rims. Drag to orbit, scrub to freeze and step with the arrow keys. Save a photo or, in browsers with compatible WebCodecs encoders, [save a clip](docs/JOYRIDE.md#crash-replay) with the spatial effects.

**Listen** with stereo headphones. Try **Options → Spatial sound → Headphones** and **Test sound**. The [Web Audio renderer](docs/JOYRIDE_AUDIO.md) filters each source for each ear using measured head responses. Turn in the cockpit and the sound follows the view. Use the built-in KEMAR filters, [load personal measurements](docs/JOYRIDE_AUDIO.md#personal-ear-measurements) or switch to browser HRTF or speakers.

The course is fictional. The view includes red sand, white geodesic panels, dishes, car parks and a dry creek. The radar, event map and scenery share one [public 2016 antenna layout](docs/PINE_GAP_REFERENCE.md). The rest of the exterior is approximate. [Course, controls and crash physics](docs/JOYRIDE.md) covers the distinctions and the rules.

Joyride needs WebGL 2. On supported devices **WebGPU auto** adds depth-tested impact debris, spray and light. The chase runs at 120 simulation steps per second independently of graphics quality. Settings, medals, times and ghosts stay in this browser.

#### Checking frame rate on a laptop

Press **F** or enable **FPS**, drive a chase and pause. The report shows the average, the share of frames within 20 ms (50 FPS), the 95th percentile frame interval, the graphics path and the last drawing-buffer size. It counts real animation intervals, including stalls. Pauses are excluded and restarting clears the report. All measurements stay in the browser.

For a repeatable smoke test, start `bun run preview`, then run `node scripts/perf-joyride.mjs` with Playwright Chromium installed. Keep its window visible. It drives the opening in all four views, using the normal graphics selection, HUD, audio, adaptive resolution and 120 Hz physics. Compare runs on the same device, browser, power mode and display. The opening test does not establish sustained performance. Check a full escape with traffic, rain and jumps too. Set `EVENT=duel`, `EVENT=rush` or `EVENT=pursuit` to try another event. Set `WEBGPU=1 BINAURAL=1` to require both renderers. Use `SOFTWARE=1` for a separate software-rendered check.

## Chapter I · San Fierro

Choose **Proving Ground** on the landing card or at Bayview in the city menu. Drive the 3.87 km headland circuit, evade two patrols or take the test wagon straight to a crash exercise. Try **Crash tests → Crash Wall**, hold W, press I to inspect the frame, then R to recover. [Controls, physics and measurements](docs/PROVING_GROUND.md) · [Crash recording](docs/media/proving/crash.mp4?raw=true)

| Pursuit on the headland span | The headland circuit |
| --- | --- |
| ![Two patrol trucks with red lights closing on the orange test wagon on the bridge at 89 mph](docs/media/proving/pursuit.jpg) | ![The test wagon at the checkered line, with the bridge and the bay ahead](docs/media/proving/coast.jpg) |

**Browser edition.** [**Play Christopher’s San Fierro story**](https://geotwn.vercel.app/?chapter=san-fierro&story=full). Take on five connected missions and eight Vers3Dynamics research assignments, then carry your decisions into Pine Gap. The full story needs writable browser storage for its checkpoints. See the [campaign guide](docs/CAMPAIGN_BRIDGE.md) for the handoff.

![Browser gameplay: Christopher frames a tai chi class beside its community noticeboard, with the framing meter and field radar still visible](docs/media/screens/san-fierro-courtyard.jpg)

*In-game capture from the opening investigation. Look for the mats, the instructor and the community noticeboard before filing a judgment.*

[**Try the original three-observation case**](https://geotwn.vercel.app/?chapter=san-fierro). You play Christopher Woodyard, starting at R.A.I.N.'s field HQ (teal) in a compact, original 3D district. CERTAIN has flagged a family vehicle. Visit the three amber markers for a witness statement, an independent record and a sensor audit, borrow the red car if you like, then return to HQ and choose **accept**, **reject** or **abstain**. Your verdict appears on Pine Gap's menu, and you can reopen the case any time. After the first observation, you can optionally record a first impression. The field notebook sets it beside your filed verdict and shows what you had yet to discover. It stays in this browser and does not affect the outcome.

Choose **Daily Bread** from the city case to play Christopher's waterfront assignment. Follow Dawn Bread in the research wagon, interview the driver at Harbor Table, collect the signed receipt and file both findings at the lab. The chapter saves checkpoints in this browser. The radar marks the current objective in gold.

**The streets are alive, and the city is big.** Daily Bread and the full San Fierro story share a working city about five times the size of the original avenue. Bayview Avenue runs along the docks on the bay and Market Avenue inland, with downtown towers to the north, warehouses to the south and a promenade on the bay.

| In the city | What happens |
| --- | --- |
| **Traffic and people** | Traffic keeps right and pedestrians walk the sidewalks. You can take any car: step in front of one and pull the driver out. |
| **Police** | A wanted level brings cruisers with sirens. At low levels officers run in to arrest you, and from three stars they shoot. Lose them or pay for a respray. |
| **On foot** | Fight with fists or the sidearm, collect health, armour, cash and ammunition, buy supplies at Harbor Outfitters, and jump the stunt ramps. |
| **Morning Rounds** | Run Dawn Bread's delivery job against the clock. |
| **Twenty hidden receipts** | Find them. |
| **Eighteen street jobs, from eight contacts** | Haul frozen stock before it thaws, run down a jamming van and ram sensor masts flat. Tail a flagged cab and photograph the handover, steal a cruiser and lose the police, or get a witness to safety. Repossess a car and wreck a cut-and-shut before it is sold. Jump a ramp, hold a speed and pull off a final stunt under pursuit for a film crew. Run taxi fares, race a rival cab, escort a strike fund truck past contractors who try to ram it, and hold a dock gate against the police. Walk up to a contact's ring and press `E`. |

The pause menu has a map of the whole city. Cash persists between visits. A filed case pays its fee and leaves the city open. See [San Fierro streets](docs/CITY_STREETS.md) for every rule. Add `&streets=quiet` to the address for the original empty street.

**Controls:** `WASD` or arrows to walk and drive, `Shift` to run, `E` to enter any car or use things, `Space` to handbrake, `G` to switch weapon, `Z` to punch or fire, `Q` (or right mouse) to aim, `R` to start or stop Morning Rounds, and drag to look. On a phone, use the on-screen pad, action, punch and fire buttons.

| A living waterfront | Taking a car |
| --- | --- |
| ![Christopher outside the Vers3 field lab beside Ines; a car passes in the northbound lane, Dawn Bread's vans are parked across the avenue and pedestrians walk both sidewalks](docs/media/screens/san-fierro-streets/traffic.jpg) | ![Christopher climbing into a red runabout he has just stopped in the street, its door open, while the driver runs off](docs/media/screens/san-fierro-streets/carjack.jpg) |
| ![Three stars: an officer aims from beside his cruiser as the screen edge flashes red and the armour bar drains above health](docs/media/screens/san-fierro-streets/police.jpg) | ![Morning Rounds in Dawn Bread's van: the banner, a 1:08 countdown and a gold beacon over Harbor Table at the end of the avenue](docs/media/screens/san-fierro-streets/morning-rounds.jpg) |
| **Three stars** | **Morning Rounds** |
| ![A wrecked car burning at the kerb, black smoke rising and debris across the road after it exploded](docs/media/screens/san-fierro-streets/wreck.jpg) | ![A pedestrian knocked down on the sidewalk while a beat officer runs in to make an arrest](docs/media/screens/san-fierro-streets/arrest.jpg) |
| **A wreck goes up** | **Witnessed** |

| The wider city | |
| --- | --- |
| ![Bayview Avenue by the docks: freight sheds with loading doors, the Seaward Freight sign, a stunt ramp on the median and traffic in both lanes](docs/media/screens/san-fierro-streets/docks.jpg) | ![Downtown north of the plaza: office towers with ribbon windows, the Pacific Trust sign, palms and a parked runabout](docs/media/screens/san-fierro-streets/downtown.jpg) |
| **Bayview Avenue, by the docks** | **Downtown** |
| ![The promenade on the bay: a seawall and railing, lamps and benches, the water to one side and the dock warehouses to the other](docs/media/screens/san-fierro-streets/promenade.jpg) | ![The pause menu's map of the whole city: the bay on the west, Bayview, Harbor and Market avenues, the places worth knowing and Christopher's position](docs/media/screens/san-fierro-streets/city-map.jpg) |
| **The bay promenade** | **The city map** |

| Street jobs · browser gameplay | |
| --- | --- |
| ![Convoy: Christopher follows the strike fund truck up Bayview Avenue while the job card tracks two contractor cars](docs/media/screens/san-fierro-streets/job-convoy.jpg) | ![Cold Chain: Christopher drives the reefer truck down Harbor Avenue with 1:22 left to reach Cold Store 9](docs/media/screens/san-fierro-streets/job-cold-chain.jpg) |
| **Convoy** | **Cold Chain** |
| ![Static: Christopher pursues the jamming van in Rex’s purple runabout, with the target tracked on the HUD](docs/media/screens/san-fierro-streets/job-static.jpg) | ![Blind Spots: a red-lit sensor mast stands ahead of Christopher’s van, with the countdown running](docs/media/screens/san-fierro-streets/job-blind-spots.jpg) |
| **Static** | **Blind Spots** |

[See Hold the Gate in progress](docs/media/screens/san-fierro-streets/job-hold-the-gate.jpg).

*Captured in the running browser game (headless Chromium, software WebGL), not in GTA: San Andreas. Software rendering is too slow to drive in real time, so these scenes were placed and advanced with the development-only session handle.*

| Arriving at the case | Collecting evidence |
| --- | --- |
| ![San Fierro opening: Christopher Woodyard at R.A.I.N.'s teal field HQ beside Ines, with the case card, district map and touch controls](docs/media/screens/san-fierro/start.jpg) | ![Christopher on the centre street just after collecting the sensor audit, the first of three pieces of evidence](docs/media/screens/san-fierro/evidence.jpg) |
| ![Driving the red car up the district's centre street](docs/media/screens/san-fierro/driving.jpg) | ![Back at HQ with all three observations: accept, reject or abstain](docs/media/screens/san-fierro/verdict.jpg) |
| **Driving the district** | **The verdict** |

<p align="center"><img src="docs/media/screens/san-fierro/phone.jpg" alt="San Fierro on a phone: chapter switch, case card, map and on-screen arrows" width="260" /></p>

*Actual captures of the browser San Fierro chapter, filmed from the running game with [`scripts/capture-san-fierro-shots.mjs`](scripts/capture-san-fierro-shots.mjs) (headless Chromium, software WebGL). The last one is the phone layout.*

**Controls:** `W A S D` or arrow keys to walk and drive, `E` to collect evidence, enter or leave the car and talk to Ines at HQ. On a phone, hold the on-screen arrows and tap the action button.

### Daily Bread · browser gameplay

[**Play Daily Bread**](https://geotwn.vercel.app/?chapter=san-fierro&mission=bakery) · [Download the desktop playthrough (WebM, 13 MB)](docs/media/daily-bread-desktop.webm?raw=true)

| Get to the wagon | Follow the delivery |
| --- | --- |
| ![Christopher runs toward the teal research wagon, with the gold Dawn Bread van farther up the avenue](docs/media/screens/daily-bread-wagon.jpg) | ![Driving the research wagon behind the gold Dawn Bread van, with the distance and tracking progress on the HUD](docs/media/screens/daily-bread-driving.jpg) |

<details>
<summary>Finish Daily Bread (mission spoilers)</summary>

| Stop at Harbor Table | File the findings |
| --- | --- |
| ![Christopher stands beside the delivery driver and the parked research wagon at Harbor Table](docs/media/screens/daily-bread-harbor-table.jpg) | ![Back at the field lab, Christopher stands beside Ines and the parked wagon, with File findings available](docs/media/screens/daily-bread-file-findings.jpg) |

</details>

*Browser gameplay, not GTA: San Andreas. The wagon approach, Harbor Table and filing frames are from 0:06, 1:28 and 2:05 in the linked desktop playthrough.*

<details>
<summary>See the Pine Gap handoff (mission spoilers)</summary>

<p align="center"><img src="docs/media/screens/daily-bread-pine-gap-briefing.jpg" alt="Pine Gap briefing on mobile, showing the two Daily Bread findings and the Go and look button" width="320" /></p>

The briefing carries your filed judgments into Chapter II. This capture shows the browser's mobile layout.

</details>

### The full CLEO storyline

**An original Vers3Dynamics game storyline set in San Fierro.** Investigate CERTAIN, a predictive-policing AI, alongside Christopher Woodyard and R.A.I.N. across five missions and an interactive research lab. It runs on CLEO 5 inside a separately installed copy of Grand Theft Auto: San Andreas (PC), so it is not playable in the browser.

[Download the PC playtest](https://github.com/topherchris420/satellite-vision-scape/actions/workflows/gta-playtest.yml) · [Install the mod](gta-sa-99-9-percent-sure/docs/INSTALL.md) · [First in-game checklist](gta-sa-99-9-percent-sure/docs/PLAYTEST.md)

Sign in to GitHub, open the latest successful run on `main`, and download **99sure-vers3dynamics** under **Artifacts**. This is a mod-only playtest for classic GTA: San Andreas PC v1.0 US with CLEO 5, not a standalone game or a Definitive Edition mod. In the current PC story you play CJ. [Try Chris as the player in an opt-in free-roam test](gta-sa-99-9-percent-sure/docs/PLAYABLE_CHRIS.md) before testing any story-role changes.

<details>
<summary>Development previews (not GTA gameplay screenshots)</summary>

| R.A.I.N. evidence board | Field validation |
| --- | --- |
| ![Evidence board preview](gta-sa-99-9-percent-sure/docs/media/preview_evidence.png) | ![Validation console preview](gta-sa-99-9-percent-sure/docs/media/preview_console.png) |
| ![Cymatics rig preview](gta-sa-99-9-percent-sure/docs/media/preview_rig.png) | ![Signal receiver preview](gta-sa-99-9-percent-sure/docs/media/preview_receiver.png) |

No native gameplay captures are verified for this edition yet. The script test harness renders these panels from the compiled mission scripts. The [PC playtest guide](gta-sa-99-9-percent-sure/docs/PLAYTEST.md) tracks verification inside GTA: San Andreas.

</details>

## Chapter II · Pine Gap — browser experience

### Browser gameplay screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/media/screens/briefing.jpg" alt="The landing card over the Pine Gap reconstruction: Race Jev with a 1:44.5 time to beat, and Drive the Mustang with a picture of the car." width="100%" /><br /><sub><b>Landing.</b> Race Jev, take the Mustang, or pick another way to play.</sub></td>
    <td width="50%"><img src="docs/media/screens/free-roam.jpg" alt="Free Roam on foot in the compound car park, with the Borrowed Wheels objective, health and attention panels, minimap and radomes ahead." width="100%" /><br /><sub><b>Free Roam.</b> Borrowed Wheels, stage 1: the same avatar for human and agent.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/screens/driving.jpg" alt="Driving a 4x4 utility vehicle along the site road toward the radomes, with the coffee meter at 99% and the radio playing." width="100%" /><br /><sub><b>After Hours · driving.</b> Smooth braking keeps the coffee in the cup.</sub></td>
    <td width="50%"><img src="docs/media/screens/frequency-420.jpg" alt="On foot beside the vehicle at the north antenna hut, holding the receiver on Frequency 420." width="100%" /><br /><sub><b>After Hours · the clue.</b> Tune the receiver to 420 and hold it.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/screens/terminal.jpg" alt="The fictional Rhythm layer tuning terminal, with the reference beat, the player's signal and the match meter." width="100%" /><br /><sub><b>After Hours · terminals.</b> Slide your pulse onto the reference beat.</sub></td>
    <td width="50%"><img src="docs/media/screens/concert.jpg" alt="The midnight transmission: illuminated radomes beneath a starry sky, with the procedural score's progress bar." width="100%" /><br /><sub><b>After Hours · midnight.</b> Four signals become one composition.</sub></td>
  </tr>
</table>

*Actual captures of the Pine Gap browser game, played through its real controls by [`scripts/capture-readme-shots.mjs`](scripts/capture-readme-shots.mjs) at a fixed 60 Hz (1280×720, software WebGL). They do not depict the San Fierro missions.*

<details>
<summary>Field journal · gameplay screenshots (spoilers)</summary>

**99.9% SURE · Pine Gap browser edition.** Christopher Woodyard follows a fictional case across the reconstruction. These frames were captured while playing in Chromium.

![The browser's Pine Gap briefing displaying decisions from the full San Fierro dossier and eight filed research assignments](docs/media/screens/san-fierro-dossier-desktop.jpg)

*The full campaign handoff: the decisions you made in Chapter I reach the Pine Gap briefing before you enter the field.*

![Christopher on foot in front of the survey dish and radomes, with his case objectives visible](docs/media/screens/hidden-case/on-foot.jpg)

| Interviewing Mara Quill | Tuning the receiver |
| --- | --- |
| ![Mara gives Christopher the times of her shift. The dialogue offers questions about the truck and the system’s confidence.](docs/media/screens/hidden-case/mara.jpg) | ![At the west bench, Christopher can sweep the receiver dial and choose which trace to keep](docs/media/screens/hidden-case/west-bench.jpg) |

<p align="center">
  <img src="docs/media/screens/hidden-case/touch-driving.jpg" width="270" alt="The utility 4×4 in motion, with a radio caption, touch joystick and action buttons." /><br />
  <sub>Driving with the touch controls in Chromium’s emulated iPhone viewport.</sub>
</p>

</details>

Human play, the race and the scripted baseline need no API key. Open the [browser experience](https://geotwn.vercel.app/): the first screen offers the race, and everything else is one click further in.

| Experience | What you do | What it makes observable |
| --- | --- | --- |
| **Race Jev** | Take a vehicle, reach the checkpoint and shake the response, on the seed Jev ran, with its recorded run drawn beside you and a live gap. Time to beat: 1:44.5, from a [committed trace](docs/traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json). | The same task, the same rules and a stated difference. [What the comparison does and does not show →](docs/FREE_ROAM.md#racing-a-recorded-run) |
| **After Hours** | Deliver coffee across the site, decode a radio clue, tune four signal terminals and reach a midnight concert. | Planning across stages, smooth driving, feedback-based tuning and knowing when to wait. |
| **GTA-Style Free Roam** | Choose one of 16 seeded scenarios, including free play. Walk, drive, interact with traffic and pedestrians, and attempt challenges with a human, Jev or a scripted controller. | Navigation, vehicle handling, aiming, recovery and the consequences of actions. |
| **Explore, Tour and Plan** | Fly over the site, take a camera tour or inspect the overhead plan. Select a structure to see its source dossier. | The historical reference behind the scene, separated from the fictional gameplay. |

**Then try After Hours.** Collect the coffee at the canteen cart, find a vehicle and follow the objective. The cup reacts to braking, cornering and impacts. After delivery, switch the radio to the Numbers Station and follow its captioned clue.

To watch the same journey without a model key, [open the scripted baseline](https://geotwn.vercel.app/?controller=mock) and start After Hours from **More ways to play**. It is a hand-written policy, clearly labelled in the interface.

The vehicle radio features **_Green Machine_ by Indigo People**, original music written by **Christopher Woodyard**. The puzzle and concert use a separate procedural score. [Soundtrack, credits and permissions →](docs/SOUNDTRACK.md)

<details>
<summary><strong>More from the world</strong></summary>

<table>
  <tr>
    <td width="50%"><img src="docs/media/screens/explore.jpg" alt="Explore mode: an aerial view of the reconstructed site, radomes and buildings, with the data confidence panel." width="100%" /><br /><sub><b>Explore.</b> Fly over the site; select a structure for its source dossier.</sub></td>
    <td width="50%"><img src="docs/media/screens/arrival.jpg" alt="Arriving on foot at the start of After Hours, with the night desk's first message and the radio playing Green Machine." width="100%" /><br /><sub><b>After Hours · arrival.</b> The night desk sends you for coffee.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/screens/credits.jpg" alt="The pause menu's After Hours credits: the Green Machine soundtrack, the procedural score and the fiction notice." width="100%" /><br /><sub><b>Credits.</b> Music permissions and the line between reference and fiction.</sub></td>
    <td width="50%"></td>
  </tr>
</table>

</details>

### Controls

These are Pine Gap's controls. San Fierro's are in [Chapter I](#chapter-i--san-fierro).

| Action | On foot | In a vehicle |
| --- | --- | --- |
| Move / drive | `W A S D` | `W` accelerate · `S` brake / reverse · `A D` steer |
| Look | Mouse | Mouse |
| Sprint / walk | `Shift` / `C` | — |
| Jump / handbrake | `Space` | `Space` |
| Interact / enter / exit | `E` | `E` |
| Headlights | — | `L` |
| First-person view (not in Free Roam) | `B` | `B` |

**General:** `Esc` pauses and releases the mouse; `M` mutes; the mouse wheel adjusts camera distance. `1`–`4` select Play, Explore, Tour and Plan. **Press `H` to reclaim control while an agent is playing.**

**Free Roam:** `Q` or right mouse aims; `Z` or left mouse fires; `F` also enters/exits vehicles. `J` requests Jev control and `K` enables Jev assist. See the [Free Roam guide](docs/FREE_ROAM.md) for modes and scenario rules.

**Touch and performance:** touch controls provide movement, drag-to-look and action buttons, with an eye for the first-person view. Phones download a lighter Mustang. Phones and coarse-pointer devices start at Low quality before the 3D scene mounts, with reduced rendering resolution and shadows disabled. A WebGL-capable browser is required; performance still depends on the device. If the scene struggles, choose Low quality in the viewer.

<details>
<summary><strong>After Hours: radio, accessibility and saved progress</strong></summary>

| Control | Action |
| --- | --- |
| `R` | Radio power; retry playback if the browser blocked it |
| `T` | Next station |
| `,` / `.` | Previous / next album track |
| `[` / `]` | Tune the receiver |
| `-` / `=` | Music volume |
| `A D` or arrow keys | Turn a terminal dial while its panel is open |
| `Y` | Retry the coffee delivery |
| `V` / `X` | Toggle the concert camera / end the transmission |

Pause → **After Hours → Settings** offers reduced motion, clean audio, signal guidance and effect intensity. Radio clues have captions; terminal feedback includes waveforms, meters and text, so the journey can be completed muted.

After Hours saves progress and preferences in browser storage and resumes at safe checkpoints. **Run traces are separate: export a trace before leaving if you want to keep the session's evidence.**

</details>

## How it works

**An agent cannot declare its own task complete.** Progress comes from the game's ordinary interaction and simulation code.

```mermaid
flowchart TD
  H["Human input"] --> C["Shared gameplay controls"]
  A["Agent intent"] --> V["Validation and local controller"]
  V --> C
  C --> W["World physics and task rules"]
  W --> T["Traces and measured outcomes"]
  W -. "Structured observations" .-> A
```

- **Shared mechanics.** Humans and agents use the same world and fixed 120 Hz simulation. Agent code issues controls rather than writing positions, changing collisions or marking objectives complete.
- **Bounded decisions.** The runtime checks the response schema, the offered options and whether the action remains legal when the answer arrives. Stale or rejected responses are recorded.
- **Human authority.** Take over in the current world, with the same vehicle, momentum and progress. After Hours co-pilot suggests a move and acts when delegated; Free Roam assist can add bounded corrections while the human plays.
- **Inspectable records.** Traces distinguish choices, execution outcomes, failures and control changes. The experiment tools read measurements from those traces.

The shared world does **not** make the two controllers identical:

| | Human | Agent |
| --- | --- | --- |
| Perception | Rendered scene, audio and interface | Bounded structured observations of player-visible information |
| Movement | Direct steering and movement input | Intent translated into controls by a local executor |
| Decisions | Continuous player input | Discrete choices, with provider latency |
| Outcome | Determined by the simulation | Determined by the same simulation |

The local planner, driving controller and prompt assists contribute to performance. They must be considered alongside the model when interpreting results. [Runtime contracts and authority boundaries →](docs/AGENT_RUNTIME.md)

## Recorded runs

These measurements come from committed traces. They describe individual historical sessions, not a success rate or a claim about the current model.

| Recorded live Jev session | Task result | Task elapsed | Decisions | Collisions | Human interventions |
| --- | --- | ---: | ---: | --- | ---: |
| [After Hours · 27 September 2026](docs/traces/jev-after-hours-live-2026-09-27.json) | Complete; 100% coffee delivered; all four terminals and concert completed | 457.82 s | 212 | 0 | 0 |
| [Borrowed Wheels · 3 October 2026](docs/traces/jev-free-roam-borrowed-wheels-live-2026-10-03.json) | All three stages completed | 143.6 s | 126 | 1 pedestrian collision | 0 |

**Completion is only one measurement.** The Free Roam run above also records 17 hard-braking events. Keeping those outcomes beside the successful objective is part of the point.

The [After Hours case study](docs/JEV_AFTER_HOURS.md) includes an earlier run that stalled at a terminal and the changes that preceded the completed run. [Experiment reports](experiments/results/) examine control magnitude, tuning feedback, decision latency, travel review and human/agent comparison. No human reference run is currently committed for the After Hours comparison.

### Record and replay your own session

| Mode | Record | Replay boundary |
| --- | --- | --- |
| **After Hours** | Open `/?agentHud=1`, play, then choose **Export trace** in the agent panel. | `svs-agent-trace/v1` replay re-issues agent intentions through validation. It does not restore a world snapshot or replay human control segments. |
| **Free Roam** | Use the mode's run export and comparison controls. | `svs-freeroam-trace/v1` rebuilds the seed/scenario and replays recorded frame controls without model calls. State checkpoints report divergence. |

Free Roam replay depends on compatible simulation code and runtime behaviour. A recording can drift across builds or JavaScript engines; the [acceptance review](docs/FREE_ROAM_ACCEPTANCE.md) documents both matching replays and cross-engine drift. Metrics are computed by the client, not independently attested by a server.

## Run locally

Use **Bun 1.3+**, a Node.js version compatible with Vite 8 (**20.19+ or 22.12+**) and a WebGL-capable browser.

```sh
git clone https://github.com/topherchris420/satellite-vision-scape.git
cd satellite-vision-scape
bun install --frozen-lockfile
bun run dev
```

Open the URL printed by Vite. If your environment cannot bind IPv6, use `bun run dev --host 127.0.0.1`.

| Local entry point | Purpose |
| --- | --- |
| `/` | Chapter II: Pine Gap, human play and the mode selector |
| `/?chapter=san-fierro` | Chapter I: San Fierro entry and original browser case |
| `/?chapter=san-fierro&story=full` | Christopher's five-episode campaign and Vers3Dynamics HQ |
| `/?briefing=san-fierro` | Pine Gap briefing for the locally filed city dossier |
| `/?controller=mock` | Scripted After Hours baseline; press **After Hours** |
| `/?controller=random&seed=42` | Seeded random After Hours policy |
| `/?agentHud=1` | Show the After Hours trace panel during human play |
| `/?controller=replay` | Import an After Hours agent trace |
| `/?chapter=san-fierro&mission=bakery` | Daily Bread |
| `/?chapter=san-fierro&mode=proving-ground` | The Bayview Proving Ground |
| `/mustang` | The Mustang, path traced in the browser |
| `/thesis` | The digital-twin motion piece |

### Optional: run Jev

Jev uses a **TypeSafe API key on the server**. Human play, local baselines and trace replay work without one. The UI reports when Jev is unavailable on a deployment.

Set these in your server environment, or in a local `.env.local` file (ignored by Git), then restart `bun run dev`:

```dotenv
TYPESAFE_API_KEY=your_key_here
TYPESAFE_MODEL=jev-latest
JEV_ASSISTS=full
```

Only `TYPESAFE_API_KEY` is required. `TYPESAFE_MODEL` defaults to `jev-latest`; `JEV_ASSISTS` defaults to `full`, with `lean` and `none` available for comparison.

Choose **Jev After Hours** or **Co-pilot**, or select a Free Roam challenge and **Let Jev Play**. Live decisions call the external API and may incur charges. Keep the key server-side; never use a `VITE_` prefix or commit credentials.

[Configuration and live-run instructions →](docs/JEV_AFTER_HOURS.md) · [Assist profiles and evaluation method →](docs/NEXT_MODEL.md)

## Development

**Stack:** React 19 · TypeScript · TanStack Start / Router · Three.js · React Three Fiber · Drei · Tailwind CSS 4 · Vite 8 · Bun.

### Checks

```sh
bun run test
bun run test:agent
bun run test:freeroam
bun run test:experiments
bun run typecheck
bun run lint
bun run build
bun run preview
```

`bun run preview` builds for Node and serves it the way production runs, on port 3000 unless `PORT` says otherwise. CI runs the same typecheck, lint, tests, build and secret scan on pushes to `main` and on pull requests. The focused test commands are subsets of the full suite. Tests cover world interactions, agent authority, takeover, contracts, replay integrity and experiment definitions. `bun run verify:secrets` performs a separate production build with a canary credential and scans the output for leaks.

### Experiments

Inspect existing evidence or run a local, non-billable experiment:

```sh
bun run experiment list
bun run trace docs/traces/jev-after-hours-live-2026-09-27.json
bun run experiment tuning-control-magnitude --runs 3 --out experiments/results/local-tuning
```

The short experiment is marked partial. Its explicit output directory keeps the committed reference result intact. Full studies define an independent variable, paired seeds, measured outcomes and falsification criteria, with one hashed trace per run. Live experiments require explicit billable-provider opt-in. [Experiment workflow →](docs/EXPERIMENTS.md)

### Where to work

| Area | Entry point |
| --- | --- |
| World, physics, vehicles and interaction | [`src/game/`](src/game/) |
| After Hours and Free Roam task mechanics | [`src/game/afterhours/`](src/game/afterhours/) · [`src/game/freeroam/`](src/game/freeroam/) |
| Agent contracts, providers, execution and traces | [`src/agent/`](src/agent/) · [`src/agent/freeroam/`](src/agent/freeroam/) |
| Server-side Jev adapter | [`src/server/agent/`](src/server/agent/) |
| 3D scene and play interfaces | [`src/components/site/`](src/components/site/) · [`src/components/game/`](src/components/game/) |
| Historical manifest, terrain and spatial transforms | [`src/lib/`](src/lib/) |
| The Mustang, modelled by a program in Blender | [`native/Mustang/`](native/Mustang/) |
| Experiment definitions, runner and reports | [`experiments/`](experiments/) |
| Capability probes and browser verification tools | [`evals/`](evals/) · [`scripts/`](scripts/) |

**Bring your own agent:** implement [`AgentProvider.decide()`](src/agent/provider.ts), receiving a validated observation and returning an intent or typed failure. Keep remote credentials in a server adapter. The [runtime guide](docs/AGENT_RUNTIME.md) covers contracts and extension points.

For a useful contribution, identify the mode and seed, export a trace, describe the expected and observed behaviour, and include browser/device details for rendering problems. Changes to agent behaviour should preserve ordinary input, human takeover and trace provenance.

## Historical reference and scope

Pine Gap is the first environment. Its antenna positions and diameters are anchored to the **February 2016 survey by Desmond Ball, Bill Robinson and Richard Tanter**, with source IDs retained in the scene.

| Layer | What the project represents |
| --- | --- |
| **Historical reference** | Published antenna coordinates and diameters, with a documented longitude correction for `98-A`. |
| **Approximate reconstruction** | Exterior shells, buildings, roads and fences derived from public visual context; synthetic terrain and vegetation. |
| **Fictional gameplay** | Characters, vehicles, coffee delivery, radio stations, signal terminals, crowds, pursuit, challenges and every agent action. |

This is a public-reference exterior reconstruction with invented game mechanics. It does not represent current operations, real access procedures or surveyed terrain, and buildings have no playable interiors.

The simulation uses stylised vehicle dynamics and simplified collision geometry. It is one authored setting, with no environment editor or multiplayer service. Its agent boundary is an application architecture, not a sandbox for untrusted code; live API limits are held in memory per server instance.

[Historical source and correction](docs/PINE_GAP_REFERENCE.md) · [Data sources](DATA_SOURCES.md) · [Provenance](docs/PROVENANCE.md) · [Free Roam limitations](docs/FREE_ROAM.md)

## Documentation

| Read this for… | Guide |
| --- | --- |
| Agent contracts, validation, takeover and evaluation | [Agent runtime](docs/AGENT_RUNTIME.md) |
| Jev configuration, recorded success and failure analysis | [Jev After Hours](docs/JEV_AFTER_HOURS.md) |
| Seeded scenarios, shared actions, replay and comparison | [Free Roam](docs/FREE_ROAM.md) · [Acceptance review](docs/FREE_ROAM_ACCEPTANCE.md) |
| San Fierro's traffic, police, wanted level, side jobs and wallet | [San Fierro streets](docs/CITY_STREETS.md) |
| Crash tests, pursuit and the test wagon's soft frame | [Proving Ground](docs/PROVING_GROUND.md) |
| How decisions travel from San Fierro to Pine Gap | [Campaign bridge](docs/CAMPAIGN_BRIDGE.md) |
| How startup and frame rate were measured and what changed | [Performance](docs/PERFORMANCE.md) |
| Global illumination, volumetric clouds and HDR output | [Light, sky and HDR](docs/RENDERING.md) |
| The soft-bodied Mustangs and denting 4x4s | [The Mustangs](docs/MUSTANG.md) |
| The Mustang path traced in the browser, at `/mustang` | [The Mustang studio](docs/MUSTANG_STUDIO.md) |
| Reproducible experiments and hypothesis tracking | [Experiments](docs/EXPERIMENTS.md) · [Research backlog](experiments/HYPOTHESES.md) |
| Prompt assists, capability probes and model comparisons | [Next-model method](docs/NEXT_MODEL.md) |
| Proposed mathematical extension; not yet tested | [Research proposal](docs/MATH_RESEARCH.md) |
| Hidden content: how it is found, saved and built (contains spoilers) | [Developer notes](docs/HIDDEN_CAMPAIGN.md) |
| Terrain, spatial coordinates and data pipelines | [Terrain architecture](docs/TERRAIN_ARCHITECTURE.md) · [Spatial context](docs/SPATIAL_CONTEXT_ARCHITECTURE.md) · [Offline pipeline](docs/OFFLINE_TERRAIN_PIPELINE.md) · [Layer providers](docs/LAYER_PROVIDERS.md) · [Time](docs/TEMPORAL_MODEL.md) · [Vertical datums](docs/VERTICAL_DATUMS.md) |
| How the site was traced from public photographs | [Reconstruction](docs/image-reconstruction.md) · [Terrain provenance](docs/TERRAIN_PROVENANCE.md) |
| Music and asset permissions | [Soundtrack](docs/SOUNDTRACK.md) · [Attributions](ATTRIBUTIONS.md) · [Data and licence notes](docs/ATTRIBUTION_AND_LICENSES.md) · [Notice](NOTICE) |

**San Fierro runtimes:** the browser prototype needs no installed game. The [full CLEO edition](gta-sa-99-9-percent-sure/README.md) requires a separately installed GTA: San Andreas PC game; CLEO-to-browser save transfer is not implemented.

### Credits and reuse

Created by **Christopher Woodyard / Vers3Dynamics**. **Jev** is provided by TypeSafe. Original recordings by **Indigo People** are used with the songwriter's permission; the procedural puzzle score is credited separately.

Pine Gap's original software and accompanying documentation are licensed under the [MIT Licence](LICENSE).

Music, artwork, films, fonts, reference material, third-party software and data retain their own terms. See the [soundtrack permissions](docs/SOUNDTRACK.md), [attributions](ATTRIBUTIONS.md) and [NOTICE](NOTICE) before reusing these materials.
