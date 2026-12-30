# Joyride: Takedown

Status: approved in conversation, with the garage. This records what was agreed.

## Why

Today the police can hurt the player and the player cannot hurt them. Crashes cost speed and leave
small dents, and a roadblock that is hit disappears. The aim is a chase worth replaying: aggressive
driving, takedowns and big crashes, in the spirit of Burnout, with a car you build up, in the spirit
of Need for Speed Underground 2. It does not try to match those games on cars or map size.

## What was agreed

1. **A new Takedown mode, and it is the default.** Today's chase stays exactly as it is, with its own
   records, medals and ghosts.
2. **Takedowns.** Slam cruisers into rails, traffic, roadblocks or each other, land on them, or lure a
   missile onto them. Each one refills nitrous and builds a chain.
3. **Wrecks.** Cars flip, roll, shed parts and burn. They stay on the road as obstacles.
4. **Your crashes.** A big hit sends the Mustang tumbling in slow motion. Steer the wreck into cruisers
   for a revenge takedown. Then you are back on the road, with time lost.
5. **Traffic.** Near misses and driving into oncoming cars earn nitrous.
6. **Police.** Tougher and more aggressive as the stars rise.
7. **Feel.** Higher top speed, impact cameras, heavier sound and new medals. Reduced motion turns off
   slow motion and camera cuts.
8. **A small garage.** Takedowns earn engine, nitrous, armour and ram-bar upgrades, plus paint and
   neon. Upgraded runs keep their own records.

## Added while it was being built

9. **A deep garage.** Asked for with the detail of Night-Runners: 19 kinds of looks, stance, a number
   plate and three free tuning dials beside the four upgrades. Looks never change how the car drives.
10. **The real layout of Pine Gap.** The surveyed domes and dishes and the approximate buildings stand
    beside the road at true size, as seen from outside. The road stays fiction. No interiors, and
    nothing about access or operations.
11. **A picture in the spirit of Need for Speed Heat.** Teal night, black wet road with long streaks,
    clear air, saturated paint, depth of field, and event boards with this game's own marks. A
    browser game does not carry a studio's assets, so the work went into light, water, paint and grade.

## Rules that hold

- The same inputs give the same run, wrecks included. No clock and no random number in the simulation.
- Camera, slow motion, sound, debris and HUD read the simulation and never write to it.
- The classic chase gives the same result, to the last digit, as before this change.
- No new dependency, and no names, art or sound from the games that inspired this.

## Approaches

| Way | Trade-off |
| --- | --- |
| **A mode beside the chase (picked)** | Old records stay valid. Two sets of police rules to keep. |
| Rework the chase itself | One set of rules, but every saved time, ghost and medal is void. |
| Bring in a physics engine | Real car-to-car contact, but a large download and results that can differ between machines, which breaks replays. |

## My calls

- The course and its length stay the same. One run is still about a minute.
- Wrecks use the rigid-box solver the thrown road already uses.
- Light traffic going your way can be knocked ahead into cruisers. Trucks and oncoming cars cannot.
- Boosting through a roadblock breaks it. Hitting one without nitrous is a crash.
- Each crash costs bodywork, and half of the damage is beaten out when you are put back. When the
  bodywork is gone, the run is over. Armour slows that.
- Money is paid at the end of every run, also when you are caught. Looks do not count as an upgrade,
  so they do not move you to the other record board. Tuning does.
