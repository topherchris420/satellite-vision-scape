# San Fierro streets

Daily Bread and Christopher's San Fierro story share a live city: traffic,
a crowd, police, pickups, side jobs and a wallet that persists. It is an
original district built on the same engine as Pine Gap. It uses
street-crime sandbox mechanics but none of another game's names, characters,
music, maps or screen text.

## What you can do

| | |
| --- | --- |
| **Take any car** | Press E at any car's door. Parked cars and the precinct's own cruisers can be taken. Traffic must be stopped first: step out in front of a car and it stops a metre short of you. The driver is pulled out and runs. Your own cars (the field wagon, anything you have already taken) win when two doors are in reach. |
| **Wanted level** | Six stars span one continuous meter. Crimes raise it, more when someone sees them: a punch, a shot, a hit pedestrian, a stolen car, a rammed cruiser. A witnessed crime is phoned in, so the stars hold for ten seconds. After that they hold only while an officer or a cruiser can see you. The stars blink once the police have lost sight. Out of sight long enough, the meter drains. |
| **Police** | At one star and up, cruisers come in from a street you cannot see, light bars and sirens on, and chase along the street grid. From two stars they ram. Their crews get out close to you. At one or two stars they run in to make an arrest; from three they keep their distance and shoot. Two officers also walk the avenue on foot. |
| **Arrested or knocked out** | You are released at Pier 9 Precinct or patched up at Harbor Clinic. Either costs $100 and the sidearm's ammunition, and the stars reset. A mission objective that was running fails, and you retry from its checkpoint. |
| **Fight** | G switches between fists and the field sidearm. Z punches or fires. Hip fire turns to the nearest person in front of you; hold Q (or the right mouse button) to aim over the shoulder. Punches knock people down and are an assault. |
| **Health and armour** | Crashes, falls, bullets, bumpers and explosions hurt. Body armour soaks damage first. Pickups in the alleys and plazas restore health and armour, and give cash and ammunition. They come back after 90 seconds. |
| **Spend money** | Harbor Outfitters sells 24 rounds for $60 and body armour for $150. A respray at Quick Coat costs $100. It repairs the car and clears the stars, but only once the police can no longer see you. |
| **Wrecks** | A car with no health left burns. A few seconds later it explodes, hurting people and damaging cars nearby. Get out. |
| **Stunt ramps** | There is a kicker on the avenue median and one in the north plaza. The landing pays a bonus for distance, height and time in the air. |
| **Morning Rounds** | Dawn Bread's second van is parked outside the bakery. Get in and press R. You get five levels of timed deliveries to named addresses, each stop marked by a gold beacon. Each order pays and adds time, each level pays a bonus, and finishing all five pays once more. Leaving the van, wrecking it or running out of time ends the round. |
| **Lost receipts** | Twelve kitchen receipts are hidden around the district, each worth $100. Find all twelve for a further $1,500 and a full set of armour. |

Daily Bread pays a $250 case fee once, when the report is filed. Close the
report with **Keep exploring San Fierro** to stay in the city. You can read
the report again at the lab. A police chase near the delivery van calls off
the morning run.

`?streets=quiet` (for example `/?chapter=san-fierro&mission=bakery&streets=quiet`)
plays the original empty street. The real-time playtest script uses it.

## How it works

`src/game/city/` holds the street, separate from the missions:

- `streets.ts` is the street plan. It has the lanes and two keep-right
  traffic loops that never cross, kerbside parking, sidewalk strolls and
  crossings, named places, pickups, receipts, delivery drops, and a
  street-grid router for police on foot and in cars.
- `CityTraffic.ts` drives ambient cars with the Free Roam driver around the
  loops. Each loop is laid out three times end to end so a driver never
  reaches the end of its road. Drivers slow for anyone stepping towards the
  lane and stop short of anyone in it. They pull round anything else that
  stays stopped, and speed off when shots are fired nearby.
- `CityPolice.ts` handles officers on foot (Free Roam walkers) and the
  pursuit cruisers, which are pooled off the map until they are dispatched.
- `CityLife.ts` is the layer that ties them together. It owns the wanted
  meter (Free Roam's `Attention`), health and armour, weapons, the wallet
  (`99sure.city.life.v1` in browser storage), pickups, the respray, the
  counter, fires, stunts and Morning Rounds.
- `CityLifeVisuals.ts` and the HUD only read that state: the instanced
  crowd, pickup and beacon meshes, far-vehicle silhouettes, radar blips and
  banners. Sirens and gunfire reuse Free Roam's audio through the same
  event names.

`CityStoryLayer` (Daily Bread) and `CityCampaignLayer` (the full story) take
an optional `CityLife`. Without one, Daily Bread keeps a quiet street of its
own, which the existing mission tests exercise. Their scripted vehicles keep
right with the traffic and are locked against theft.

Like Free Roam, the street is deterministic. Nothing in it reads the clock or
`Math.random`, so the same inputs in the same frames make the same street
(`tests/city-life.test.ts`). The crowd, gunfire, explosions, punches and
blips are drawn from that state and never feed back into it.

Pine Gap's own traffic keeps left. San Fierro's keeps right. The city's
cars are the site fleet's chassis in city paint, and they remain right-hand
drive, so the driver's door is on the kerb side.
