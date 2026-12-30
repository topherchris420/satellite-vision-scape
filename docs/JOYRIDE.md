# Joyride

A race on a fictional road beside the reconstruction of Pine Gap.

## The place

**What is real.** The 19 domes and 9 uncovered dishes stand where the [public 2016 survey](PINE_GAP_REFERENCE.md) puts them, at their surveyed sizes. Buildings, tanks, car parks, internal roads and the fence line are the project's approximate exteriors. All of it is moved and turned as one piece, so every distance inside the site is kept (`facility.ts`).

**What is not.** The road, its works yard, ramps and lamps are fiction, and so are the patrol, the helicopter and everything that happens. The ranges on the horizon are the reconstruction's synthetic relief, not a survey. There are no interiors, and nothing here describes access, security or operations. The boards and flags at the start and finish belong to the race.

**What you see.** Red sand, spinifex, mulga and ghost gums for the first kilometre, with the domes on the horizon. The road reaches the site at about 1.4 km and passes within 25 m of a dome.

## The events

| | Takedown | Pursuit |
| --- | --- | --- |
| Lockdown, Arcade / Expert | 84 / 70 s | 72 / 64 s |
| Traffic | Yes | No |
| Patrol | Can be wrecked, and is replaced | Can only be dodged |
| Hitting something solid | Your car is thrown, and you can steer the wreck | Costs speed and bodywork |
| Garage upgrades and tuning | Yes, on their own boards | None. Looks only |
| Medals | Its own six | The six it always had |

Pursuit gives the same result, to the last digit, as before Takedown was added. `tests/joyride-classic.test.ts` holds it to that, so old records, medals and ghosts stay fair.

Records are kept apart by event, by driving mode, with and without the helicopter, and in Takedown for a stock and a changed car: twelve boards.

## Takedown

A cruiser is finished when it is slammed into the rail, hit hard from the side or from behind, sent into traffic, a roadblock, a ramp or another wreck, landed on, or caught by a missile meant for you.

- **Pay.** A takedown fills the nitrous and pays $150 and 1,000 points. Another within 8 seconds makes a chain, and each link adds $50, up to $400. One you cause with your own wreck pays double. One that only follows from another pays half. An escape adds $500. Money is paid at the end of every run, also when you are caught.
- **Wrecks.** They are rigid boxes in the 120 Hz step. They flip, slide, roll and burn, take others with them, and stay on the road as obstacles.
- **Your crash.** For up to 2.5 seconds (2.9 in Expert) you steer the tumbling car instead of driving it. Then half the damage is beaten out and you are back on clear road, rolling, and shielded for 2.2 seconds. What a crash costs is time. When the bodywork is gone, the run is over.
- **Nerve.** A near miss pays 200 points and a tenth of a tank. The wrong side of the road at speed pays 5 points a metre and fills the tank as you go.
- **Traffic.** Sedans and vans going your way can be knocked ahead into cruisers. Trucks and oncoming cars stop you.
- **Roadblocks.** Hit one on nitrous and it bursts. Without nitrous, it is a crash.
- **Stars.** More heat brings more cruisers, up to four, and lets more of them attack at once. From four stars, half of them are heavier and take more to finish. A wrecked one is replaced after about 2.4 seconds.

Traffic is laid out once from a fixed seed. There is no clock and no other random number in it, so the same inputs give the same run, wrecks included.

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

A big takedown leaves the car for about a second and shows the hit in slow motion. Your own crash slows down too, and holding nitrous slows it further. Both change only how fast you see the simulation, never what happens in it. **Takedown camera** off keeps you in your seat. **Camera motion: Reduced** removes slow motion and cuts altogether.

## The course

| Act | From | Stunt | Choice |
| --- | --- | --- | --- |
| Open country | 0 m | Slide 40 m through the first bend, then the first gap | A safe line, or the slide for 1,500 points |
| Maintenance yard | 830 m | The offset second gap | The road, or a narrow yard between two containers |
| Storm front | 1,660 m | The longest gap, out of reach without nitrous | Spend the tank on the straights, or save it |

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

**Options → Graphics** chooses the path. **Auto** picks for the device.

| | Full | Light |
| --- | --- | --- |
| Sky | Photographed HDRI, also used to light the cars | The same |
| Road | Procedural noise, normal, roughness and wear maps, craters | The same |
| Reflections in the road | A mirrored view of the scene and the cars, smeared towards you as a wet surface does | Signs, lamps and tail lights only |
| Reflections in the paint | Sky, street lamps, neon signs, tunnel ribs, rail and road | Sky only |
| Sun shadows | Soft, wider the further they fall | A simple shape under each vehicle |
| Tyre marks | Tread pressed into the surface | Flat |
| Radomes, leaves and skin | Light passes through | Plain |
| Depth of field | In the garage and the takedown camera | No |
| Traffic and wrecks | Clear coat, road film, folded metal | Plain paint, folded metal |
| Ambient occlusion, light shafts, bloom, film grain | Yes | No |
| Motion blur | Follows the camera and each vehicle | A slight radial blur at speed |
| Smoke, fire and debris | Yes | Fewer |
| Color grade | Yes | The same |

On both paths:

- **Contact with the road.** The wheels stay on the ground while the body moves on its springs, drop into holes, and hang in the air. A dark patch worked out from the car's floor and tyres lies under each vehicle.
- **Dirt.** Spray builds up low on the body and behind each wheel, cut by rain runs. It is made of round drops in three sizes, computed per pixel, so it holds up close and fades to a tint from afar.
- **Nitrous.** The flames are shaded as gas with a bright core and shock diamonds.

The lamps, signs and tunnel ribs in the paint are calculated from their positions in `STREET` (`course.ts`), which also places the real ones. No extra view of the scene is drawn for them.

**Camera motion: Reduced** turns motion blur off and holds the nitrous flames still. If a device cannot keep up, Full drops ambient occlusion and light shafts first, then sharpness.

## What only listens

Sound, sparks, smoke, debris, dents, slow motion, camera, rumble, the HUD and the ghost read the simulation and never write to it. `tests/joyride-kit.test.ts` runs a chase with and without them and compares the results, and `tests/joyride-director.test.ts` does the same for slow motion.

- Dents move the body's own vertices when a blow lands. They add no draw calls and no shader work.
- The ghost is your fastest escape in this browser, stored as ten poses a second (about 11 kB). It is one draw call.
- Lightning strikes at seven fixed points of the last act. **Flashing lights** off keeps the distant bolt and leaves the light on the road steady.

## Controllers

Any pad the browser reports with the [standard mapping](https://w3c.github.io/gamepad/#remapping) works in the race and in the menus. Unplugging it pauses the run. Some browsers will not start sound from a controller button alone. Press any key or tap once.
