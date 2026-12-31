# Joyride

A race on a fictional road beside the reconstruction of Pine Gap.

## The place

The site's 19 domes and nine open dishes keep their relative positions and sizes from the [public 2016 antenna survey](PINE_GAP_REFERENCE.md). `facility.ts` rotates and translates the reconstruction as a single unit alongside an invented road. The event map, radar, 3D scenery and acoustic reflections all use the same placement. The radar draws the antenna footprints and larger buildings as you approach.

Through the windscreen you see red earth, spinifex, mulga and ghost gums, then the seams of geodesic panels and the supports under the open dishes. Look through the side windows for the parked utes, tanks, fence line, low buildings and dry creek. These exteriors, the trees and the distant ranges are approximate. The survey is a historical reference. The game makes no claim about the site today and depicts no interiors, real access route or operations.

The entire race, including the works yard, traffic, jumps, lamps, signs, helicopter and patrol, is fiction. Traffic keeps left. The marked lanes to the right of the white centre lines carry oncoming vehicles.

## Events

| Event | Distance | Arcade / Expert | Start and finish |
| --- | --- | --- | --- |
| Takedown | 2.49 km | 72 / 64 s | Launch from rest. Fight through traffic and beat lockdown. |
| Dome Rush | 1.13 km | 18 / 15 s plus bonuses | Start by the domes at 144 km/h with three cruisers. Clear the last jump and escape. |
| Duel | 2.49 km | 72 / 64 s | Start alongside a gold coupé at 86.4 km/h. Cross first before lockdown. |
| Pursuit | 2.49 km | 72 / 64 s | Dodge the patrol without traffic, side rams or performance upgrades. |

In **Dome Rush** a takedown adds three seconds, a counter or revenge hit adds four and the first hit in a sequence of secondary pile-ups adds one. The whole run can earn 20 extra seconds. The HUD reports what was actually added.

In **Duel** the rival picks gaps in traffic, avoids wrecks, aims for ramps and spends its own nitrous. It can attack you as you draw level. Its acceleration never scales with your lead. Both cars can land on one another. A wrecked opponent keeps moving and can cross the finish while tumbling. It recovers after 2.4 seconds close to its wreck, with 1.4 seconds of protection. If both cars finish on the same simulation step, their crossing times are interpolated.

**Rain or Dry.** Switch conditions beside Air One in the three combat events. Dry roads have full asphalt grip and no standing water. There is no rain, lightning or thunder. The clear sky, reflected light, distant dust haze and dry tarmac give a longer view of the domes and ridges. Gravel and craters still cost grip. Pursuit always uses its original storm.

Each event separates Arcade from Expert and helicopter on from off. Combat events also separate stock from tuned cars and dry from wet conditions. That makes 52 local boards, each with its own medals, time, score and ghost. Takedown's new traffic, scoring and clock start fresh times, scores and ghosts. Earlier Takedown medals carry over and the old saves remain intact. Pursuit keeps legacy results and storage keys. `tests/joyride-classic.test.ts` checks its simulation against recorded outcomes.

## Race the film

Open **Rush** below the driving controls, then choose **Race the film**. You can also open `/joyride?challenge=rush` directly. The cyan Mustang follows the scripted run in the 20-second [Dome Rush film](media/pine-gap-joyride-dome-rush.mp4). Its race time is 19.50 seconds, with ten takedowns and a longest chain of eight. Camera cuts and slow motion stretch the film without changing the race clock.

The setup is Arcade, stock performance, rain and Air One. Your paint and controls stay yours. A negative **Film** gap means you reached this stretch of road sooner. Drive through the ghost freely. At the finish, compare the time, takedowns and longest chain. **Options → Film ghost** hides the car and its live gap. **All events** returns to your previous setup. You earn cash and set personal records on the usual Dome Rush board. The scripted run never counts as your best.

The [film player](https://geotwn.vercel.app/joyride?watch=rush) has three shortcuts. **Crash** starts just before the side impact. **Shifts** takes you into the cockpit for the changes from third through sixth. **Jump** shows the approach, flight and landing. In this run the Mustang leaves the ramp at 237.6 km/h, rises 2.15 m above the lip and spends 1.806 seconds in the air before the first tyre touches down.

`tests/joyride-film-race.test.ts` drives the simulation using ordinary controls and checks its recorded poses and results against `src/game/joyride/domeRush.json`. The ghost uses ten samples per race second. While tumbling, it also interpolates the centre and orientation of the wreck. Older personal ghosts without this information still play.

## The daily run

**Daily** is one race a day: Takedown, Dome Rush or Duel, wet or dry, with or without Air One, and with traffic you have not met. The day decides all of it, so everyone has the same race. It is always Arcade in a stock car, and it changes at 00:00 UTC. A run counts for the day it started.

The page reads the date and hands the race a traffic seed. The simulation still has no clock and no chance in it. Your best time and ghost of the day are kept until the next one, apart from the 52 boards. The run pays cash and counts for contracts, but wins no medals.

## Challenge a friend

After an escape, **Challenge a friend** makes a link with your run in it: the event, conditions, upgrades, number plate, result and ghost. Phones open the share sheet. Other browsers copy the link. Your friend races your ghost in the same traffic, weather and upgrades, and sees both results with the difference.

There is no account and no server. The run is in the part of the link after `#`, which browsers do not send. `challenge.ts` keeps five poses a second, draws the ones between and sends a correction where that would be more than about 20 cm out, or further on a run too rough to fit. A link is 700 to 1,850 characters long.

Anyone can edit a link, so the page checks everything in it and treats the time as a claim. If the link is damaged, the usual menu opens and says so. In upgrades you do not own, the race pays nothing, counts for no contract and leaves your records alone.

## Contracts

Three contracts are on offer at a time, and each asks for something deliberate: a counter, a spin, a clean escape. Pile-ups count for none of them. Moves count even in a run you lose. Each contract has three levels that pay $200, $400 and $800, and goes to the back of the queue when it is done. Swap one that does not suit you. `contracts.ts` lists all sixteen, with targets taken from what scripted drivers reach.

## Driving and fighting

| Action | Keyboard | Standard controller | Touch |
| --- | --- | --- | --- |
| Drive | WASD or arrows | Left stick, RT and LT | Slide a thumb to steer, brake button, auto gas |
| Drift / nitrous | Space / Shift | B / A or RB | Drift / Nitro |
| Side ram | Tap Q left or E right | Flick the right stick | Tap a Ram arrow |
| Change camera | C | Y | Camera button |
| Look sideways | Z or X, or drag the view | Hold the right-stick button and tilt | Drag the view |
| Look back | Hold V | Hold LB | Rear view button |
| Pause | Esc or P | Menu | Pause button |

**Practice.** Choose **Practice** on the event menu. The first two drills hold the warning open until you ram left or right. Next, hold the handbrake and steer through a six-metre drift. Release both brakes and hold nitrous for half a second to finish. Miss a move and that drill starts over. Exit at any time. Practice uses a stock car on dry tarmac and leaves your garage, contracts and records alone.

**Touch steering.** The further your thumb is from the middle of the pad, the harder the turn. It stays with your thumb past the edge and straightens when you lift. **Options → Touch steering → Buttons** brings back one button for each side.

**Side ram.** Spend 16% nitrous at 58 km/h or faster with the tyres planted. A tap drives the car sideways for up to 0.23 seconds. The next tap can fire 0.92 seconds after the first. Release and tap again to spend more. Miss near the barrier and the car can roll. Riding the rail slows you down.

**Spin and counter.** Get your nose level with the other car’s rear quarter, then steer or ram into it at speed to spin it out. Drifting into a car without steering toward it gives no extra force. Hit a car in the last 42% of its warning or during its lunge to counter. A warning wedge shows the threatening side. Aim with the car. The ram has no target lock.

**Other takedowns.** Pin the patrol against a rail. Shove a cruiser into traffic, another car, a roadblock or a ramp. Land on its roof or lead the helicopter's missile onto it.

**Rewards.** The first ordinary takedown pays $150 and 1,000 points and fills the nitrous. Keep the chain alive with a hit within eight seconds. Each link adds $50 and 1,000 points up to $400 and 6,000 points. Counters multiply those rewards by 1.5, revenge hits from your own wreck double them and secondary pile-ups halve them. An escape adds $500. You keep earned cash at the end of a failed run too.

**Traffic.** A near miss pays 200 points and a tenth of a tank. Driving into oncoming traffic at speed earns five points per metre and nitrous. The yard lane is outside this bonus zone. Knock a slower sedan or van into the patrol. Hitting trucks or oncoming traffic can throw your car. A powered nitrous shot can burst a roadblock. Traffic uses a fixed seed, so identical inputs give identical runs.

**Heat.** Up to four cruisers can attack, or three with the gold coupé in Duel. From four stars, heavier units join the patrol. A replacement can arrive about 2.4 seconds after a wreck.

**Barriers.** In a combat event, steer off the rail as soon as the warning appears. A brief lull between shoves gives no new grace period while you stay pinned. After 0.45 seconds of continuous contact above 68 km/h the energy lost to friction wears through the bodywork. A high-speed grind can wreck the car. Armour slows the damage. The recovery shield protects you from this extra wear.

## Gear changes

The six-speed automatic runs at 120 Hz. Wheel speed, slip and throttle set engine speed and load. The tachometer, shift sounds, seat movement and gamepad pulse follow the same shift. In combat events the change briefly reduces drive torque. A downshift blips the throttle. The gearbox is a separate sound source in the transmission tunnel, with the intake ahead and exhaust outlets behind. Use headphones and try the cockpit camera.

The wind grows with the square of speed too. It beats as you pass each pair of street lamps, flutters between the ribs of a gate, and rises on the side nearest a wall.

## Crash physics

**Try a glancing impact first.** In Takedown, Dome Rush or Duel, catch the front corner of another car. Listen for the change in tyre noise and check whether the Mustang still tracks straight. Open a [crash replay](#crash-replay), choose **Wheel height** with **C** and step through the contact. Press **X** to see the load-bearing members underneath the panels.

The race advances at 120 Hz. During a crash the deformable vehicles use smaller time steps, up to 720 Hz. Each four-wheel car has 53 chassis points and ten suspension and upright points per corner. The three-axle truck has 113 points. The simulation assigns 1,650 kg to the Mustang, 1,560 kg to the coupé, 2,100 kg to a standard cruiser and 8,200 kg to the truck.

- **Body.** Seven cross-sections join the sills, tunnel, door beams and roof. Members stretch, take a permanent set or fracture according to their load. The end rails yield more easily than the passenger cell. `structure.ts` fits the car’s pose and inertia to the moving mass. The visible panels follow the structure, with smaller creases from local contact.
- **Impact.** `collision.ts` tests oriented boxes fitted to the changing shape. `contactPatch.ts` distributes a hit between points on the two cars over time. A blow away from the centre also spins the car. `crashMotion.ts` handles individual points hitting the road, barriers and ramps. The wreck can be struck again while it settles.
- **Suspension.** The driven Mustang can heave, pitch and roll on four independent hub masses. Springs, dampers, tyres and stops carry the load. A bent arm changes wheel alignment. A crushed strut loses travel. Damage can lower a corner, pull the steering or increase drag before the next collision. When the driver loses control, the wreck inherits the wheel positions, movement and existing damage.
- **Tyres and rims.** Each wheel has 16 moving sectors. The tyre can flex radially and sideways, recover or lose pressure. A rim can stay out of round. Severed links release a wheel with its own mass, velocity and spin. The same deformation drives the picture, the tyre beat and the gamepad pulse.
- **Jumps.** A sideways ram adds no lift. The ramp sets the launch velocity, limited to 6.5 m/s upward in combat events. After the lip the car falls at 9.81 m/s². It keeps the pitch momentum from take-off. Landing begins as the first drooping axle reaches the road. The suspension absorbs the remaining movement. Aftertouch needs ground contact.

These are real-time game models. The dimensions, stiffnesses, failure loads and tyre parameters are estimates. They have no vehicle-specific crash-test calibration. The energy display describes the simulation and cannot predict real-world damage or occupant safety. Pursuit keeps its original driving rules.

During a crash, steer the wreck for up to 2.5 seconds in Arcade or 2.9 in Expert. After the first tenth of a second you can spend 16% nitrous for one last directional kick. If you have bodywork left, recover on clear road with half the repairable damage fixed and 2.2 seconds of protection. In Arcade, repeated crashes extend protection up to 3.8 seconds. Grinding the rail permanently wears away bodywork for the rest of the run, even during recovery. The clock keeps running.

Steer the wreck or kick it into a patrol car for a revenge bonus. If a cruiser runs into the wreck on its own, you earn a pile-up instead. If you held nitrous for slow motion, release it after recovery and press again to fire the next shot.

### Reproduce the impact checks

Run `bun scripts/verify-joyride-impacts.ts` for 150 car-to-car collisions and six straight-rail impacts. Add `--csv` for one row per car pair. The sweep changes the second vehicle, angle, overlap and closing speed. Its fastest cases stress the solver beyond ordinary driving speeds. Each pair must make contact and keep the same total mass, including detached wheels.

`peak_ratio` compares the highest measured kinetic plus gravitational energy with the starting value over 80 race ticks. The estimate includes wheel spin but omits stored spring, beam and belt energy. An increase above 1% fails the check. `clearance_m` tracks how high the bottom of the fitted vehicle rises above the road.

The barrier test starts the front of the car 15 mm from a straight rail and verifies contact in the first tick. At 15.6 m/s (56 km/h) the two front rails compress by an average of 677 mm at the peak. After a second, both remain 617 mm shorter while the centre sill has moved less than a millimetre along the car. At 3 m/s the front rails deflect by 51 mm but spring back to within 2 mm of their starting positions. The measurements use the local frame of the car, so sliding backwards after impact does not count as crush.

## The garage

The car stands by the domes and wears whatever you point at. Nothing is spent until you press the button that names the price.

**Upgrades** have three levels, at $800, $2,000 and $4,500.

| | Stock | Level 3 |
| --- | --- | --- |
| Engine: push / top speed | 15.4 m/s² / 238 km/h | 20.6 m/s² / 257 km/h |
| Nitrous: push / full tank / top speed | 31 m/s² / 3.7 s / 238 km/h | 39 m/s² / 5.7 s / 255 km/h |
| Armour: damage taken | 100% | 56% |
| Ram bar: hitting power | 100% | 162% |

**Tuning** is free. Gearing trades push for top speed, balance trades grip for easier slides that fill the tank faster, and the nitrous shot trades how long the tank lasts for how hard it pushes. A change to any upgrade or dial moves you to the other board. **Race without upgrades and tuning** moves you back.

**Looks** never change how the car drives: the simulation is only ever given the upgrades and the dials. There are 19 kinds: paint you can mix, finish, livery and its colour, roof, seats, tint, wheels and their colour, wing, front lip, sills, arches, bonnet, exhaust, nitrous flame, underglow, headlights and tail lights. Ride height, camber, track and wheel size slide freely, and the number plate takes seven letters and figures.

The garage is kept in this browser. Damaged or edited storage falls back to what makes sense.

## The camera

**Speed changes the view.** Behind the car, the camera sinks and falls back as you go faster, and the lens opens. The exposure lengthens, the horizon leans away from a bend, and the bodywork trembles until the wheels leave the ground. Lighting the nitrous kicks the lens past its mark before it settles. All of it follows the square of speed, so most of the change comes in the last 100 km/h:

| Following camera | 130 km/h | 238 km/h | 238 km/h on nitrous |
| --- | --- | --- | --- |
| Height above the wheels | 2.23 m | 1.78 m | 1.78 m |
| Distance behind | 6.9 m | 7.5 m | 8.3 m |
| Vertical field of view, landscape | 58° | 68° | 78° |
| Shutter, in 60 Hz frames | 0.63 | 0.92 | 1.22 |

The camera rises to see over whatever comes between it and your car, and only as far as that needs: a little for a sedan, up to 3.7 m for a cruiser. The wide camera changes in the same way. **Hood** and **Cockpit** stay fixed to the car, so only their lens, lean and tremble change. `speed.ts` holds every number. **Camera motion: Reduced** keeps one fixed frame at 2.72 m and 54° (3.75 m and 62° for the wide camera).

In **Cockpit**, the rear-view mirror shows the road behind you. Check the wing mirrors for a car moving into either neighbouring lane. Turn your head with **Z / X**, the right stick held down or a drag. A single rear camera above the boot feeds three curved lenses. Each samples a different part of the image as you turn. They share one viewpoint, so very close cars have approximate parallax. The extra view switches off when you leave the seat.

In rain, the two wipers sweep across the curved windscreen in **Cockpit**. The glass clears along each stroke and the droplets build up again. Both blades stay parked in the dry and with **Camera motion** set to **Reduced**.

A big takedown cuts away for 0.62 seconds. Automatic slow motion lasts 0.12 seconds before easing back to full speed. Hold nitrous to extend slow motion during your own crash. Both change only how fast you see the simulation, never what happens in it. **Takedown camera** off keeps you in your seat. **Camera motion: Reduced** removes slow motion and cuts altogether.

### Crash replay

[![A side view of the Mustang in a slide. Cyan chassis members cross the doors and red fracture markers sit at both axles.](media/pine-gap-joyride-frame.jpg)](https://geotwn.vercel.app/joyride?inspect=rush)

[Inspect the first Mustang crash in the film](https://geotwn.vercel.app/joyride?inspect=rush). The game replays the scripted controls and pauses at race time 4.26 s. Drag around to the far side to see where the two right wheels tore free. The frame is cyan and the suspension is lime. Orange marks bent members and red marks breaks. Turn off **X-ray** to compare the metalwork at the same instant. Closing this replay takes you to **Race the film**. Inspection leaves your records and credits alone.

After a nearby takedown or your own crash, open **Crash replay** on the pause or results screen. Select a hit, choose Trackside, Follow, High angle or Wheel height with **C**, drag to orbit and scroll to zoom. Play at ¼, ½ or full speed. Scrub to freeze, step one 120 Hz tick with ← or →, or add Shift for a quarter second. Press **Esc** to return to the pause or results screen.

**X-ray** or **X** shows the structure at the selected instant. Check the largest displacement, absorbed work and broken members, then compare toe, camber, strut shortening and rim bend at each wheel. Drag or zoom to see the far side. When a wheel comes off, its last rim and strut measurements remain visible. Hits involving both cars keep a separate shot of your Mustang, even during a takedown chain.

**Save photo** downloads a PNG at the current time. **Save clip** renders the entire selected hit from your chosen angle, orbit, zoom and speed. Both leave the HUD out. The video uses your sound mode and ear filters for the effects. Turning sound off makes a silent clip. Music, dispatch, microphone and system audio stay out of the file.

Clip export needs a browser with WebCodecs and WebM encoding on HTTPS or localhost. The result is a 30 fps WebM up to 1280 × 720 or 720 × 1280, with VP9 or VP8 video and 48 kHz stereo Opus when sound is on. A slow GPU takes longer to save the same frames. Keep the tab visible while saving. **Cancel**, **Esc** or switching tabs stops the export. You return to the same paused frame. Encoding runs on the device and uploads nothing.

`replay.ts` records the controls consumed by each step and clones a checkpoint every 400 ms of race time. It groups close impacts into clips. Seeking reconstructs a copy from a checkpoint. Playback has its own camera and audio and cannot award points or update the live race, garage, ghosts or records. Clips last for the current run only.

## The course

| Act | From | Stunt | Choice |
| --- | --- | --- | --- |
| Open country | 0 m | Slide 40 m through the first bend, then the first gap | A safe line, or the slide for 1,500 points |
| Maintenance yard | 830 m | The offset second gap | The road, or a narrow yard between two containers |
| Storm front (Last stretch in the dry) | 1,660 m | The longest gap, out of reach without nitrous | Spend the tank on the straights, or save it |

The yard is on the inside of a right-hand bend, so it is shorter. In scripted test runs a clean cut gains about a tenth of a second, 1,500 points and 30% nitrous. Clipping a container costs about three quarters of a second.

In Pursuit, each roadblock can also be passed on the shoulder, without a jump, for 750 points.

## Assists

Both modes run the same course, police and 120 Hz step. The differences are in `src/game/joyride/rules.ts`.

| | Arcade | Expert |
| --- | --- | --- |
| Brakes | Anti-lock | Wheels lock when the pedal is held near the floor. Ease off to steer again. |
| Stability | Limits the slide, straightens take-offs | None. Nitrous in a turn kicks the tail out. |
| Grip lost in full rain / standing water / yard gravel | 14 / 24 / 12% | 24 / 42 / 24% |
| Warning before a ram | 0.95 s | 0.68 s |

## The patrol in Pursuit

One cruiser at a time makes a move. It flashes amber, a tone sounds, and the HUD shows solid wedges on the side it comes from and open arrows on the way out. Only a signalled move can throw the car.

- **Ram.** A cruiser holds beside you, then swings in. Brake, or move away from it.
- **Box.** One cruiser brakes in front while another holds your side. Take the open side, or break through with nitrous.
- **Cut.** An interceptor waits on the shoulder ahead and crosses your lane. Go the other way.

The patrol makes no moves in the run-up to a ramp, in the yard, or for 2.6 seconds after a crash. It chooses from the state of the race alone, with no random numbers, so the same inputs give the same run.

## Air One

A fictional police helicopter joins the chase and fires missiles at the road. It is on by default. Turn it off under **Air support**. The two versions keep separate records, medals and ghosts.

1. **Lock.** The HUD says where the helicopter is, a tone quickens and a red marker follows your car.
2. **Launch.** The marker keeps following until shortly before impact, then stops where it is. That is the moment to leave it. The HUD points to the side with more road.
3. **Impact.** Dodging pays 400 points. A near miss pushes the car away, harder the closer it is. A direct hit costs a large share of the bodywork, and three wreck the car.
4. **The hole.** Every missile that reaches the road leaves a crater for the rest of the run. Slow down or go round it.

The helicopter and the patrol take turns, so you never have to answer both at once. No missile is aimed at a ramp, a landing or the works yard. Like the patrol, it uses no random numbers.

### Missiles, craters and springs

All of this runs in the 120 Hz simulation. The code is in `airstrike.ts`, `craters.ts` and `ride.ts` under `src/game/joyride/`.

- A missile has thrust, drag, gravity and a limited turning rate. It hits what it reaches, not what it was aimed at.
- A faster impact digs a wider, deeper hole with a raised rim. Holes that overlap add up.
- One height function serves the tyres, the hole cut in the road and the mesh inside it, so you drive over what you see.
- Each wheel has its own spring, damper and bump stop. A wheel drops into a hole and strikes the far side. That kicks up its corner of the car, takes grip from the other tyres and costs speed.
- Thrown lumps are rigid boxes that bounce, slide, roll and settle in the hole. They are scenery and do not touch the car.

The springs and the lumps use methods from [Jolt Physics](https://github.com/jrouwe/JoltPhysics): soft constraints solved implicitly, accumulated impulses that can only push, no bounce below a set speed, and sleep. The engine itself is not included.

## Graphics

**Options → Rendering → WebGPU auto** enables a WebGPU compositor when a compatible adapter is available. Three.js draws the geometry, shadows, reflections and lighting with WebGL 2 on both paths. WebGL 2 is required. WebGPU requires a secure context such as HTTPS or localhost.

The scene pass encodes view depth in the alpha channel. The GPU copies that surface, simulates up to 4,096 fragments on Light or 16,384 on Full in WGSL, compacts the visible particles and draws them indirectly. Glass, wood chips, sparks, gravel and tyre spray pass behind cars and scenery. Bright impacts light nearby surfaces. The compositor also resolves the image at the display size. If the adapter or device fails, the WebGL scene stays playable. Select **WebGL 2** to bypass the extra passes.

At startup, the compositor draws a known colour into a tiny test surface. If the browser cannot display it, Joyride copies the WebGPU result to a visible canvas asynchronously, one frame at a time. Otherwise it presents directly. Photos and movies read the rendered texture before the browser releases it, including on devices where capturing the visible canvas would give a blank image.

**Options → Graphics** chooses the scene quality. **Auto** picks for the device.

| | Full | Light |
| --- | --- | --- |
| Sky | Photographed storm HDRI or a procedural clear sky, also used to light the cars | The same, with fewer strands in the high cloud |
| Desert | Wind-sorted sand with ripples and swells, loose stones, dry brush, and a long shadow behind every low plant | Wind-sorted sand with ripples |
| Road | Procedural noise, normal, roughness and wear maps, craters | The same |
| Reflections in the road | A mirrored view of the scene and the cars, smeared towards you as a wet surface does | Signs, lamps and tail lights only |
| Reflections in the paint | Sky, street lamps, neon signs, tunnel ribs, rail and road | Sky only |
| Cockpit mirrors | One 832 × 208 view at up to 30 Hz | One 384 × 96 view at up to 18 Hz |
| Sun shadows | Soft, wider the further they fall | A simple shape under each vehicle |
| Tyre marks | Tread pressed into the surface | Flat |
| Radomes, leaves and skin | Light passes through | Plain |
| Depth of field | In the garage and the takedown camera | No |
| Traffic and wrecks | Clear coat, road film, folded metal | Plain paint, folded metal |
| Ambient occlusion, light shafts, bloom, film grain | Yes | No |
| Motion blur | Follows the camera and each vehicle, longer with speed | A radial blur that grows with speed and leaves your car sharp |
| Colour fringing at the edge of the picture | At speed and on nitrous | No |
| Smoke, fire and debris | Yes | Fewer |
| Color grade | Yes | The same |

In dry weather the renderer skips the road mirror pass, and the cars reflect the clear sky. Both paths also include the following details.

- **Sand.** The ground is worked out per pixel from the course's one noise tile. Pale sand gathers in drifts along the wind, ripples stand across it, and a darker red crust shows between them. Rain turns all of it dark. The relief is only drawn: the ground is as flat as before to a wheel.
- **Air.** The ground, the plants and the buildings fade into the same dust at the same distance.
- **Smoke.** Each puff is shaded by the thicker smoke between it and the sun.

- **Contact with the road.** The wheels stay on the ground while the body moves on its springs, drop into holes, and hang in the air. A dark patch worked out from the car's floor and tyres lies under each vehicle.
- **Dirt.** Spray builds up low on the body and behind each wheel, cut by rain runs. It is made of round drops in three sizes, computed per pixel, so it holds up close and fades to a tint from afar.
- **Nitrous.** The flames are shaded as gas with a bright core and shock diamonds. They grow with speed and light the road behind the car in their own colour. Off the nitrous, the exhausts spit orange on an upshift.
- **Air at speed.** Rain draws out into longer streaks. In the wet, two cones of mist stand behind the rear tyres. In the dry, grit streams past close to the road.

The lamps, signs and tunnel ribs in the paint are calculated from their positions in `STREET` (`course.ts`), which also places the real ones. No extra view of the scene is drawn for them.

**Camera motion: Reduced** turns motion blur and fringing off, thins the mist and holds the nitrous flames still. If a device cannot keep up, Full drops ambient occlusion and light shafts first, then sharpness.

## What only listens

Sound, sparks, smoke, debris, slow motion, camera, rumble, the HUD and the ghost read the simulation and never write to it. `tests/joyride-kit.test.ts` runs a chase with and without them and compares the results, and `tests/joyride-director.test.ts` does the same for slow motion. `tests/joyride-speed.test.ts` does it for the camera at speed.

- The Mustang’s body follows the moving frame. The colour and shadow shaders on the other wrecks read the same chassis, hub and tyre displacements from a texture. Two local creases add detail to the bent panels.
- The ghost is your fastest escape in this browser, stored as ten poses a second (about 11 kB). It is one draw call.
- Lightning strikes at seven fixed points of the last act. **Flashing lights** off keeps the distant bolt and leaves the light on the road steady.

## Sound and verification

Start with **Options → Spatial sound → Headphones** and use **Test sound** to listen to a drive-by, siren and overhead rotor. Turn off extra virtual surround and try the three head sizes. You can also [load your own ear measurements](JOYRIDE_AUDIO.md#personal-ear-measurements) for the current tab. The [audio guide](JOYRIDE_AUDIO.md) explains the per-source ear filters, supported sample rates, fallbacks and reproducible listening tests.

Press **F** in a run, then pause to check the actual graphics and audio paths, source count and frame intervals. With `bun run dev` on port 5173 and Playwright Chromium installed, the checks below exercise the real browser APIs. Use the port printed by Vite. The GPU check needs a WebGPU adapter.

```sh
node scripts/verify-joyride-audio.mjs http://localhost:5173
node scripts/verify-joyride-gpu.mjs http://localhost:5173
node scripts/verify-joyride-replay.mjs http://localhost:5173
WEBGPU=1 node scripts/verify-joyride-clip.mjs http://localhost:5173
EVENT=duel WEBGPU=1 BINAURAL=1 node scripts/perf-joyride.mjs http://localhost:5173
```

### Browsers

`verify-joyride-replay.mjs` plays the daily run, challenge links, thumb steering, practice and the film inspection. `ENGINE` picks the browser and `FRIEND` the one that opens the challenge. Install both with `bunx playwright install`.

```sh
ENGINE=firefox FRIEND=webkit node scripts/verify-joyride-replay.mjs http://localhost:5173
```

[The workflow](../.github/workflows/joyride-browsers.yml) runs it for each pull request that touches Joyride: in Chromium, Firefox and WebKit on Linux, and in WebKit on macOS. Each Linux browser sends its link to another one. The recorded drives must finish in the same time in all of them.

These are desktop builds on machines without a touch screen, so read the results as follows.

| Checked | How | What it leaves out |
| --- | --- | --- |
| Daily run, challenge, practice, storage | The real game, with recorded or typed input | Nothing about speed: the runners may draw in software |
| Copying the link | The browser's own clipboard, pasted back with the keyboard | A phone's permission prompts |
| Copying by hand | A refused clipboard, then the keyboard | |
| Share sheet | A stand-in for `navigator.share` that accepts, closes and fails | The sheet itself |
| One finger tapping, or a mouse dragging the pad | The browser's own input | Finger size and palm rejection |
| Two fingers | Chromium: its own touch input. Firefox and WebKit: pointer events made in the page | In those two, the browser's own touch handling and gestures |

Playwright's WebKit is not Safari, and no result here was measured on a phone or tablet. On one, check that a thumb holds full lock past the pad while another holds **Drift**, that lifting a thumb as a race ends presses nothing, and that **Challenge a friend** opens the share sheet.

## Controllers

Any pad the browser reports with the [standard mapping](https://w3c.github.io/gamepad/#remapping) works in the race and in the menus. Unplugging it pauses the run. Some browsers will not start sound from a controller button alone. Press any key or tap once.
