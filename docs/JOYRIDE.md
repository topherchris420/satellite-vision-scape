# Joyride

A fictional stunt course. It is independent of the site survey and says nothing about the real site.

## The run

| Act | From | Stunt | Choice |
| --- | --- | --- | --- |
| Radome perimeter | 0 m | Slide 40 m around the domes, then the first gap | A safe line, or the slide for 1,500 points |
| Maintenance yard | 830 m | The offset second gap | The road, or a narrow yard between two containers |
| Storm front | 1,660 m | The longest gap, out of reach without nitrous | Spend the tank on the straights, or save it |

The yard is on the inside of a right-hand bend, so it is shorter. In scripted test runs a clean cut gains about a tenth of a second, 1,500 points and 30% nitrous. Clipping a container costs about three quarters of a second.

Each roadblock can also be passed on the shoulder, without a jump, for 750 points.

## Assists

Both modes run the same course, police and 120 Hz step. The differences are in `src/game/joyride/rules.ts`.

| | Arcade | Expert |
| --- | --- | --- |
| Lockdown | 72 s | 64 s |
| Brakes | Anti-lock | Wheels lock when the pedal is held near the floor. Ease off to steer again. |
| Stability | Limits the slide, straightens take-offs | None. Nitrous in a turn kicks the tail out. |
| Grip lost in full rain / standing water / yard gravel | 14 / 24 / 12% | 24 / 42 / 24% |
| Warning before a ram | 0.95 s | 0.68 s |

## The patrol

One cruiser at a time makes a move. It flashes amber, a tone sounds, and the HUD shows solid wedges on the side it comes from and open arrows on the way out. Only a signalled move can throw the car.

- **Ram.** A cruiser holds beside you, then swings in. Brake, or move away from it.
- **Box.** One cruiser brakes in front while another holds your side. Take the open side, or break through with nitrous.
- **Cut.** An interceptor waits on the shoulder ahead and crosses your lane. Go the other way.

The patrol makes no moves in the run-up to a ramp, in the yard, or for 2.6 seconds after a crash. It chooses from the state of the race alone, with no random numbers, so the same inputs give the same run.

## Air One

A fictional police helicopter joins the chase and fires missiles at the road. It is on by default. Choose **Classic** under **Air support** to leave it out. The two versions keep separate records, medals and ghosts.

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
| Reflections in the road | A mirrored view of the scene and the cars, blurred by roughness | Signs, lamps and tail lights only |
| Reflections in the paint | Sky, street lamps, neon signs, tunnel ribs, rail and road | Sky only |
| Sun shadows | Soft, wider the further they fall | A simple shape under each vehicle |
| Tyre marks | Tread pressed into the surface | Flat |
| Radomes and skin | Light passes through | Plain |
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

Sound, sparks, smoke, debris, dents, camera, rumble, the HUD and the ghost read the simulation and never write to it. `tests/joyride-kit.test.ts` runs a chase with and without them and compares the results.

- Dents move the body's own vertices when a blow lands. They add no draw calls and no shader work.
- The ghost is your fastest escape in this browser, stored as ten poses a second (about 11 kB). It is one draw call.
- Lightning strikes at seven fixed points of the last act. **Flashing lights** off keeps the distant bolt and leaves the light on the road steady.

## Controllers

Any pad the browser reports with the [standard mapping](https://w3c.github.io/gamepad/#remapping) works in the race and in the menus. Unplugging it pauses the run. Some browsers will not start sound from a controller button alone. Press any key or tap once.
