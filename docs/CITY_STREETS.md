# San Fierro streets

Daily Bread and Christopher's San Fierro story share a live city: traffic,
a crowd, police, pickups, side jobs and a wallet that persists. It is an
original district built on the same engine as Pine Gap. It uses
street-crime sandbox mechanics but none of another game's names, characters,
music, maps or screen text.

## The city

San Fierro covers 224 × 592 m, about five times the original avenue, in 88
blocks. North is up on the radar and the pause-menu map. Facing north, −X is
on your right, so −X is east and the bay, at +X, is to the west.

| Part | What is there |
| --- | --- |
| **Harbor Avenue** | The original 28 m avenue and its twenty blocks, with the lab, Dawn Bread, the clinic, the precinct, the outfitters, Quick Coat and Harbor Table. It now runs on past both plazas. One-way service alleys run behind the blocks, and narrow cross alleys between them. |
| **Bayview Avenue** | A 20 m avenue on the bay side (west), through the docks and freight yards. Bayview Hall, Bayside Fish Co, Seaward Freight and Pier 14 Stores. |
| **Market Avenue** | A 20 m avenue inland (east), through low-rise flats and shops. The Market Motel, Hillcrest Flats and Mission Auto Parts. |
| **Downtown** | North of the north plaza: office towers with ribbon windows, Pacific Trust, the Harbor Lights cinema, the Union Hotel and the Grand Arcade, crossed by Pacific Street. |
| **Warehouses** | South of the south plaza: low sheds with loading doors, crossed by Mission Street. |
| **The edges** | An edge road inland, wide streets at the north and south ends where the avenues' traffic turns, and a promenade with benches, lamps and a seawall on the bay. |

Outside the core, blocks have a sidewalk on every side and full 14 m cross
streets every 50 m. The pause menu shows the whole city, with the current
destination, the clinic, precinct, respray, outfitters, the Morning Rounds
van and any police cruisers.

## What you can do

| | |
| --- | --- |
| **Take any car** | Press E at any car's door. Parked cars and the precinct's own cruisers can be taken. Traffic must be stopped first: step out in front of a car and it stops a metre short of you. The driver is pulled out and runs. Your own cars (the field wagon, anything you have already taken) win when two doors are in reach. |
| **Wanted level** | Six stars span one continuous meter. Crimes raise it, more when someone sees them: a punch, a shot, a hit pedestrian, a stolen car, a rammed cruiser. A witnessed crime is phoned in, so the stars hold for ten seconds. After that they hold only while an officer or a cruiser can see you. The stars blink once the police have lost sight. Out of sight long enough, the meter drains. |
| **Police** | At one star and up, cruisers come in from a street you cannot see (any avenue lane or alley 60–150 m away), light bars and sirens on, and chase along the street grid. From two stars they ram. Their crews get out close to you. At one or two stars they run in to make an arrest; from three they keep their distance and shoot. Two officers also walk Harbor Avenue on foot. |
| **Arrested or knocked out** | You are released at Pier 9 Precinct or patched up at Harbor Clinic. Either costs $100 and the sidearm's ammunition, and the stars reset. A mission objective that was running fails, and you retry from its checkpoint. |
| **Fight** | G switches between fists and the field sidearm. Z punches or fires. Hip fire turns to the nearest person in front of you; hold Q (or the right mouse button) to aim over the shoulder. Punches knock people down and are an assault. |
| **Health and armour** | Crashes, falls, bullets, bumpers and explosions hurt. Body armour soaks damage first. Pickups in the alleys and plazas restore health and armour, and give cash and ammunition. They come back after 90 seconds. |
| **Spend money** | Harbor Outfitters sells 24 rounds for $60 and body armour for $150. A respray at Quick Coat costs $100. It repairs the car and clears the stars, but only once the police can no longer see you. |
| **Wrecks** | A car with no health left burns. A few seconds later it explodes, hurting people and damaging cars nearby. Get out. |
| **Stunt ramps** | Four kickers: on the medians of Harbor, Bayview and Market avenues, and one in the north plaza. The landing pays a bonus for distance, height and time in the air. |
| **Morning Rounds** | Dawn Bread's second van is parked outside the bakery. Get in and press R. You get five levels of timed deliveries to 24 named addresses across the city, each stop marked by a gold beacon 45–260 m away. Each order adds time for its distance, and the allowance tightens level by level. Each order pays, each level pays a bonus, and finishing all five pays once more. Leaving the van, wrecking it or running out of time ends the round. |
| **Lost receipts** | Twenty kitchen receipts are hidden around the city, each worth $100: in the alleys, the plaza corners and the far corners of the edge streets. Find all twenty for a further $1,500 and a full set of armour. |

Daily Bread pays a $250 case fee once, when the report is filed. Close the
report with **Keep exploring San Fierro** to stay in the city. You can read
the report again at the lab. A police chase near the delivery van calls off
the morning run.

`?streets=quiet` (for example `/?chapter=san-fierro&mission=bakery&streets=quiet`)
plays the original empty street. The real-time playtest script uses it.

## How it works

`src/game/city/` holds the street, separate from the missions:

- `buildCityWorld.ts` lays out the streets and generates the blocks, with
  a collider for each. The twenty core blocks keep their indices, so the
  story's signs and coordinates are unchanged.
- `streets.ts` is the street plan. It holds the lanes, kerbside parking,
  sidewalk strolls and crossings, named places, pickups, receipts and
  delivery drops. It defines six keep-right traffic loops that never cross:
  two on Harbor Avenue's core with its service alleys, one on each outer
  avenue, and one on each of Harbor Avenue's extensions. Each loop runs up one
  lane and back down the other, round a 7 m turning circle in open road. It
  also has a street-grid router (133 junctions, with a 10 m spatial index for
  the block tests) for police on foot and in cars.
- `CityTraffic.ts` drives 35 ambient cars with the Free Roam driver around
  the loops. Each loop is laid out three times end to end so a driver never
  reaches the end of its road. Drivers slow for anyone stepping towards the
  lane and stop short of anyone in it. They pull round anything else that
  stays stopped, and speed off when shots are fired nearby. Cars more than
  300 m from the player wait where they are and drive on when the player
  comes back.
- `CityPolice.ts` handles officers on foot (Free Roam walkers) and the
  pursuit cruisers, which are pooled off the map until they are dispatched.
- `CityLife.ts` is the layer that ties them together. It owns the wanted
  meter (Free Roam's `Attention`), health and armour, weapons, the wallet
  (`99sure.city.life.v1` in browser storage), pickups, the respray, the
  counter, fires, stunts and Morning Rounds.
- `CityLifeVisuals.ts` and the HUD only read that state: the instanced
  crowd, pickup and beacon meshes, far-vehicle silhouettes, radar blips,
  the city map and banners. Sirens and gunfire reuse Free Roam's audio
  through the same event names.

Drawing cost is kept down three ways:

- Vehicles beyond 70 m are drawn as painted instanced silhouettes, and
  beyond 190 m not at all.
- Vehicles of one shape (model, rear body, roof, livery band) share their
  merged body geometry, so 62 vehicles hold about 1.5 million vertices
  rather than 10 million.
- The block scenery is merged per material, which comes to about 175,000
  vertices for the whole city.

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
