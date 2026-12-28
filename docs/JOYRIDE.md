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

## What only listens

Sound, sparks, dents, camera, rumble, the HUD and the ghost read the simulation and never write to it. `tests/joyride-kit.test.ts` runs a chase with and without them and compares the results.

- Dents move the body's own vertices when a blow lands. They add no draw calls and no shader work.
- The ghost is your fastest escape in this browser, stored as ten poses a second (about 11 kB). It is one draw call.
- Lightning strikes at seven fixed points of the last act. **Flashing lights** off keeps the distant bolt and leaves the light on the road steady.

## Controllers

Any pad the browser reports with the [standard mapping](https://w3c.github.io/gamepad/#remapping) works in the race and in the menus. Unplugging it pauses the run. Some browsers will not start sound from a controller button alone. Press any key or tap once.

### Optional aerial finale

Choose **Aerial chase** on the starting screen for an unranked variation of the
last act. It uses a decorative fictional helicopter, amber scene cues, smoke,
and persistent raised, fractured pavement. Slow down or use the clear lane:
the fixed-step game samples the authored road profile, reduces grip and adds
rolling drag on damaged pavement, and sends contact feedback to the existing
suspension. The effects are scripted scenery, not a real weapon, blast or
aircraft simulation. Classic challenges, ghosts and stored records are not
changed by this variation. Reduced motion and flashing-light preferences
suppress fast effects. Select Classic to return to the original course.
