/*
 * Town Builder engine: the settlement tables and the build rules, with no page.
 * Browser: <script src="town.js"></script>, then window.Town. Node: const Town = require("./town.js").
 * index.html uses this file, so a build here and a build on the page with the same code are the same town.
 *
 * Two choices shape a town:
 * - Style: the time and place. It sets the sizes a settlement can be, where it sits, who holds it, what it lives on,
 *   and the buildings and trades it can have. For now: High Middle Ages (c. 1000 to 1300).
 * - Theme: how much of the fantastic there is. It adds its own places and sets the tone. For now: Low Fantasy.
 *
 * Seeds and versions (so a shared town never changes):
 * - Every town has a code like T1.hma.low.any.k3x9pq: generator version, style, theme, size, seed. The page link
 *   carries the same parts. Typing a plain word as the seed builds with the newest version.
 * - The generator keeps every old version working. When a table or rule changes, raise VERSION and put the change
 *   behind it: give new table entries `since: N`, retire old ones with `until: N`, and branch rules on ctx.v. Never
 *   edit or reorder what an older version reads. tests/pinned-towns.json holds towns from every version, and the
 *   tests fail if any of them changes.
 * - Each decision draws from its own named stream (seed + ':' + key), so one table growing does not shift the dice
 *   for every other part of the town.
 */
(function (root) {
'use strict';

const VERSION = 5; // the newest generator version
// Version history (each one keeps building its old towns exactly):
// 1 (2026-12-20): first release.
// 2 (2026-12-20): varied details for Where, Lives on, Held by and Magic (DETAILS tables, MAGIC lists).
// 3 (2026-12-20): 30 Where lines per location, geography only, naming the place by its size (HMA_WHERE_V3);
//   the People rows add up to the population exactly, and the notes drop "about".
// 4 (2026-12-20): Size, Location and Economy take several picks ('village-smalltown'), one chosen at random; a
//   location or economy that does not fit is allowed (o.unique) instead of being moved.
// 5 (2026-12-20): unique places get their own Where, Lives on, Held by and Magic (HMA_UNIQUE).

// ---------- seeded randomness ----------
function hashStr(str) { // string -> 32-bit seed (xmur3)
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909);
  return (h ^= h >>> 16) >>> 0;
}
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const stream = (seed, key) => mulberry32(hashStr(seed + ':' + key));
const newSeed = () => Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('');
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const between = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
function weighted(rnd, entries) { // [[value, weight], ...]
  const total = entries.reduce((t, e) => t + e[1], 0);
  let x = rnd() * total;
  for (const [v, w] of entries) { if ((x -= w) < 0) return v; }
  return entries[entries.length - 1][0];
}
function shuffle(rnd, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const inVersion = (e, v) => (e.since || 1) <= v && !(e.until && v >= e.until);

// ---------- the groups a town's places are listed under ----------
const GROUPS = {
  religion: 'Church and religion',
  lord: 'Lord, law and defense',
  land: 'Farming and the land',
  food: 'Food and drink',
  craft: 'Crafts and workshops',
  trade: 'Trade, travel and services',
  homes: 'Homes',
  uncanny: 'Touches of the uncanny'
};

// ================================================================================================================
// Style: High Middle Ages
// ================================================================================================================
// Sizes, smallest first. A building's `at` lists one value per size in this order (see `count` below).
const HMA_SIZES = {
  hamlet: { word: 'hamlet', label: 'Hamlet', pop: [20, 100], weight: 20, text: 'A cluster of farms with no church of its own.' },
  village: { word: 'village', label: 'Village', pop: [100, 600], weight: 35, text: 'A farming village round its church and the lord\'s manor.' },
  smalltown: { word: 'town', label: 'Small town', pop: [600, 2000], weight: 25, text: 'A market town with a charter, a weekly market and its own trades.' },
  largetown: { word: 'town', label: 'Large town', pop: [2000, 8000], weight: 13, text: 'A busy borough with guilds, several parishes and trade from afar.' },
  city: { word: 'city', label: 'City', pop: [8000, 25000], weight: 7, text: 'One of the great towns of the realm: walls, a castle, many churches and every trade.' }
};

// Where the settlement sits. tags feed the building rules (needs / not).
const HMA_LOCATIONS = {
  river: { label: 'On a river', tags: ['river', 'water'], text: 'It grew up where a river can be crossed.' },
  coast: { label: 'On the coast', tags: ['coast', 'water'], text: 'It sits on a sheltered bay or estuary.' },
  crossroads: { label: 'At a crossroads', tags: ['road'], text: 'Two old roads meet here.' },
  hills: { label: 'In hill country', tags: ['hills'], text: 'It sits in a valley among hills and moorland.' },
  forest: { label: 'At the forest edge', tags: ['forest'], text: 'Its fields were cut from the edge of a great forest.' },
  farmland: { label: 'In open farmland', tags: ['plain'], text: 'It lies in rolling, well-tilled country.' }
};
const HMA_LOCATION_WEIGHTS = { // small places can be anywhere; big ones grew on rivers, coasts and roads
  small: { river: 30, farmland: 22, crossroads: 14, forest: 13, hills: 12, coast: 9 },
  big: { river: 40, coast: 25, crossroads: 20, hills: 8, forest: 4, farmland: 3 }
};

// What it lives on. `where` lists the locations it fits, `prefer` is where it goes when the page's location does not
// fit; `from` is the smallest size it fits.
const HMA_ECONOMIES = {
  grain: { label: 'Grain', tags: ['grain'], prefer: 'farmland', where: ['river', 'farmland', 'crossroads', 'hills', 'forest', 'coast'], text: 'Wheat, barley and oats from the open fields.' },
  wool: { label: 'Wool', tags: ['wool'], prefer: 'hills', where: ['farmland', 'hills', 'crossroads'], text: 'Great flocks of sheep; the wool goes to the cloth towns.' },
  fishing: { label: 'Fishing', tags: ['fishing'], prefer: 'coast', where: ['coast', 'river'], text: 'Its boats bring in fish, salted and smoked for the markets inland.' },
  timber: { label: 'Timber and charcoal', tags: ['timber'], prefer: 'forest', where: ['forest'], text: 'Wood, charcoal, bark for the tanners, and pigs fattened on acorns.' },
  mining: { label: 'Mining', tags: ['mining'], prefer: 'hills', where: ['hills'], text: 'Mines in the hills, worked under the lord\'s license.' },
  salt: { label: 'Salt', tags: ['salt'], prefer: 'coast', where: ['coast'], text: 'Salt boiled from seawater in pans along the shore.' },
  cloth: { label: 'Cloth', tags: ['cloth', 'wool'], prefer: 'river', where: ['river', 'farmland', 'crossroads', 'hills'], from: 'smalltown', text: 'Weaving, fulling and dyeing; its cloth sells far away.' },
  trade: { label: 'Trade', tags: ['trade'], prefer: 'crossroads', where: ['river', 'coast', 'crossroads'], from: 'smalltown', text: 'Merchants, carters and boats: goods pass through and pay toll.' }
};

// Varied details for the summary lines, from version 2 on (version 1 towns use each entry's one `text`).
// A detail may carry its own label, `only: 'small'` (hamlet, village) or `only: 'big'` (towns and cities), extra
// location tags and buildings it makes certain (force).
const HMA_DETAILS = {
  where: {
    river: [
      { label: 'On the bank of a river', text: 'It stands over the riverbank, its docks pushing out into the rushing water.' },
      { label: 'On both banks of a river', text: 'Its buildings crowd both sides of a narrow, fast stretch of river: easy to cross by the bridge, hazardous by boat.', force: ['bridge'] },
      { label: 'At a river ford', text: 'It grew up at the one place for miles where carts can wade across.', only: 'small' },
      { label: 'In a river bend', text: 'The river loops round it on three sides, a moat it never had to dig.' },
      { label: 'Where two rivers meet', text: 'It sits on the tongue of land where a small river joins a greater one.' },
      { label: 'On a river', text: 'It rises on a low bluff above the water meadows, safe from all but the worst floods.' }
    ],
    coast: [
      { label: 'On the coast', text: 'It sits alone on the sandy shore of the sea.', only: 'small' },
      { label: 'On the coast', text: 'It sits a mile back from the shore, with paths leading down to the docks.' },
      { label: 'On the coast', text: 'It is nestled between sand dunes on a quiet stretch of beach.', only: 'small' },
      { label: 'On a sheltered bay', text: 'Its harbor lies in the crook of a bay, out of the worst of the winter gales.' },
      { label: 'At a river mouth', text: 'It sits where a river meets the sea, its quays busy with river barges and seagoing ships alike.', tags: ['river'] },
      { label: 'On the cliffs', text: 'It clings to the top of high cliffs; a steep stair cut in the rock leads down to the boats.' }
    ],
    crossroads: [
      { label: 'At a crossroads', text: 'Two old roads meet in its market place, and carters stop for the night.' },
      { label: 'On an old road', text: 'It strings out along a paved road built by a forgotten empire.' },
      { label: 'At a crossroads', text: 'A stone cross marks where the drovers\' road crosses the king\'s highway.' },
      { label: 'At a crossroads', text: 'Four roads meet at its green, and the gallows stand at the junction as a warning.' }
    ],
    hills: [
      { label: 'In hill country', text: 'It sits in a sheltered valley among hills and moorland.' },
      { label: 'On a hilltop', text: 'It crowns a steep hill and can be seen for miles.' },
      { label: 'On a hillside', text: 'Its houses climb the slope in terraces, and every street is a stair.' },
      { label: 'In a high valley', text: 'It lies at the head of a narrow valley, cut off when the winter snows come.' },
      { label: 'Below a mountain pass', text: 'It is the last place to buy bread before the pass, and the first after it.', tags: ['road'] }
    ],
    forest: [
      { label: 'At the forest edge', text: 'Its fields were cut from the edge of a great forest, which creeps back every year.' },
      { label: 'In a forest clearing', text: 'It sits in a wide clearing, the trees pressing in on every side.' },
      { label: 'At the forest edge', text: 'The king\'s forest begins at the last field, and poaching there is a hanging matter.' },
      { label: 'Deep in the woods', text: 'Old woodland walls it in; the only ways out are a cart track and the charcoal burners\' paths.', only: 'small' }
    ],
    farmland: [
      { label: 'In open farmland', text: 'It lies in rolling, well-tilled country.' },
      { label: 'In open farmland', text: 'Its fields run out flat to the horizon, broken only by hedges and a few lone oaks.' },
      { label: 'In a fertile vale', text: 'It lies in a broad green vale with the richest soil in the shire.' },
      { label: 'In open farmland', text: 'It sits on a low rise above the fields, its church tower the tallest thing for miles.' },
      { label: 'On the edge of the fens', text: 'Dry fields on one side, reed beds and marsh on the other; some rents are paid in eels.' }
    ]
  },
  economy: {
    grain: ['Wheat, barley and oats from the open fields.', 'Its fields yield good wheat, and the surplus goes to market by cart.',
      'Barley for ale and oats for the horses; a bad harvest means a hungry spring.', 'Rich harvests most years; the tithe barn is the biggest building after the church.'],
    wool: ['Great flocks of sheep; the wool goes to the cloth towns.', 'Flocks graze the uplands, and wool merchants come each summer to buy the clip.',
      'The best fleeces go across the sea, and its wool men are richer than some knights.', 'Sheep outnumber people ten to one, and every family keeps a few.'],
    fishing: ['Its boats bring in fish, salted and smoked for the markets inland.', 'Herring in season, salted in barrels; the whole place smells of it.',
      'The boats go out before dawn, and the catch is sold on the shore before noon.', 'Eels and fish from weirs and traps, sold to the abbeys for fast days.'],
    timber: ['Wood, charcoal, bark for the tanners, and pigs fattened on acorns.', 'Woodcutters, charcoal burners and swineherds: the forest feeds it.',
      'Oak for ships and beams, carted or floated to the towns.', 'The lord\'s foresters sell licenses to cut; poachers do the rest.'],
    mining: ['Mines in the hills, worked under the lord\'s license.', 'The miners keep their own court and customs, and the lord takes a share of every load.',
      'The hills are riddled with old workings, and a new seam turns up every few years.', 'Ore is carted down to the smelters by the stream, which runs rust red.'],
    salt: ['Salt boiled from seawater in pans along the shore.', 'Brine boils in great lead pans over peat fires, day and night.',
      'Its salt goes to the fishing towns for the herring barrels, and inland at a good price.'],
    cloth: ['Weaving, fulling and dyeing; its cloth sells far away.', 'Weavers, fullers and dyers; its cloth carries the town\'s seal at the great fairs.',
      'Its scarlet cloth is famous, and the dyers\' guild runs the town in all but name.', 'Spinning in every cottage and weaving in every street.'],
    trade: ['Merchants, carters and boats: goods pass through and pay toll.', 'Its summer fair draws merchants from three kingdoms.',
      'Wine, wool and salt change hands here, and the tolls make its lord rich.', 'Its warehouses hold goods from distant lands, and its merchants lend money to the king.']
  },
  lordship: {
    knight: ['{lord} holds it as one manor of a knight\'s fee and lives in the manor house.', '{lord} holds it for forty days\' knight service a year, and is seldom home.',
      '{lord} holds it: a hard landlord who knows every tenant\'s debts.', '{lord} has just come into it, after the old lord died without a son.'],
    baron: ['It is one of many manors of a baron who lives elsewhere; the steward and the reeve run it.',
      'A great baron holds it among forty manors and has never seen it; the steward rides in twice a year.',
      'Its baron is away on crusade, and the steward does as he pleases.'],
    abbey: ['It belongs to the abbey of {saint}, whose bailiff collects the rents and tithes.', 'The monks of {saint} hold it: fair landlords, but strict about tithes.',
      'A dying lord gave it to the abbey of {saint} to pay for prayers for his soul.'],
    crown: ['It is the king\'s own land, run by a royal bailiff.', 'The king\'s bailiff runs it, and a royal hunting lodge stands nearby.',
      'It is royal land: the sheriff collects its rents and tries its crimes.'],
    borough: ['{lord} granted its burgesses a charter: they hold their plots for a money rent and run their own market.',
      '{lord} founded it on an empty field two generations ago and sold the plots to settlers.'],
    royal_borough: ['It holds a royal charter. Its burgesses elect a reeve or mayor and answer to the king\'s sheriff.',
      'It bought its charter from the king for a great sum, and guards its rights jealously.'],
    cathedral_city: ['The bishop\'s seat. Bishop, cathedral chapter and a royal castle share its rule, and quarrel over it.',
      'The bishop rules the cathedral close and the burgesses rule the streets; they are always at law with each other.'],
    free_city: ['It bought its freedom: a mayor and council of the leading merchants rule it, under the king.',
      'Its council of merchants answers to no lord but the king, and the king needs their loans.']
  }
};

// Where it sits, version 3 on: 30 lines per location, reviewed by Nick (2026-12-20). Only the land, water and layout of the
// place. {size} is the settlement word (hamlet, village, town, city); a line's first letter is always a capital.
const HMA_WHERE_V3 = {
  river: [
    { label: "On the bank of a river", text: "The {size} stands over the riverbank, the docks pushing out into the rushing water." },
    { label: "On both banks of a river", text: "The {size}'s buildings crowd both sides of a narrow, fast stretch of river: easy to cross by the bridge, hazardous by boat.", force: ["bridge"] },
    { label: "At a river ford", text: "The {size} grew up at the one place for miles where carts can wade across the shallow crossing.", only: "small" },
    { label: "In a river bend", text: "The river loops round the {size} on three sides, a moat the {size} never had to dig." },
    { label: "Where two rivers meet", text: "The {size} sits on a tongue of land where a small river joins a greater one." },
    { label: "On a river", text: "The {size} rises on a low bluff above the water-logged meadows, safe from all but the worst floods." },
    { label: "On a river island", text: "The {size}'s oldest streets lead to ancient stone bridges that join the island to both banks.", only: "big", force: ["bridge"] },
    { label: "On a river", text: "A low-lying {size} whose meadows flood every spring and leave rich silt behind." },
    { label: "On a slow river", text: "The river here is wide, brown and lazy, and barges are poled up the river to the {size}'s wharves." },
    { label: "On a river", text: "The river drops over a run of shallow falls beside the {size}, and the water is never still." },
    { label: "At the head of the barges", text: "Boats can come up the river no farther than the {size}; above the {size} the river turns shallow and rocky.", only: "big" },
    { label: "On a river", text: "The {size} huddles behind an earthen flood bank, lower than the river in spring." },
    { label: "On a wide river", text: "The river is wide and deep here, with no bridge or ford for miles in either direction.", only: "small", ban: ["bridge", "ford"] },
    { label: "On a river", text: "The houses back onto the water, and every house has steps down to a boat." },
    { label: "Below a weir", text: "A great weir spans the river above the {size}, and the water runs white below the weir." },
    { label: "On a river cliff", text: "The {size} perches on a red sandstone cliff above a deep, slow pool." },
    { label: "In a river gorge", text: "The river cuts a deep gorge here, and the {size} clings to both sides of the gorge.", only: "big", force: ["bridge"] },
    { label: "Among river islets", text: "Below the {size} the river splits around a string of willow-covered islets." },
    { label: "On a marshy river", text: "The river spreads into reed beds here, and the {size} sits on the only dry ground." },
    { label: "On a river", text: "A stone bridge older than anyone can remember carries the road over the river and into the {size}.", force: ["bridge"] },
    { label: "By a river wharf", text: "The river banks below the {size} are faced with stone to form a long wharf.", only: "big" },
    { label: "On a winding river", text: "The river winds so much near the {size} that a boat travels three miles to go one." },
    { label: "On a river", text: "Willows line the river banks, and their roots hold the soft earth together.", only: "small" },
    { label: "On a clear river", text: "The river runs fast and clear over gravel beds, cold even in summer.", only: "small" },
    { label: "At a river ford", text: "A paved ford crosses the river at low water; at high water the ford disappears completely.", only: "small", force: ["ford"] },
    { label: "On a river", text: "A steep, wooded bank rises on the far side of the river, facing the {size}." },
    { label: "On a river", text: "Mist lies on the river every morning until the sun burns the mist away at noon." },
    { label: "On a tidal river", text: "The tide reaches this far upriver, and twice a day the boats at the {size} sit on the mud." },
    { label: "On a narrow river", text: "The river narrows to a deep channel at the {size}, barely wide enough for two boats to pass.", only: "big" },
    { label: "On a braided river", text: "The river breaks into many channels across a wide gravel plain, shifting course after every flood." }
  ],
  coast: [
    { label: "On the coast", text: "The {size} sits alone on the sandy shore of the sea.", only: "small" },
    { label: "On the coast", text: "The {size} sits a mile back from the shore, with paths leading down to the docks." },
    { label: "On the coast", text: "The {size} is nestled between sand dunes on a quiet stretch of beach.", only: "small" },
    { label: "On a sheltered bay", text: "The {size}'s harbor lies in the crook of a bay, out of the worst of the winter gales.", force: ["harbor"] },
    { label: "At a river mouth", text: "The {size} sits where a river meets the sea, and the quays are busy with river barges and seagoing ships alike.", tags: ["river"] },
    { label: "On the cliffs", text: "The {size} clings to the top of high cliffs, and a steep stair cut in the rock leads down to the boats." },
    { label: "In a cove", text: "The {size} is tucked into a narrow cove, with the boats drawn up on the shingle below the cottages.", only: "small" },
    { label: "On a headland", text: "The {size} stands on a windswept headland, and the church tower is a landmark for ships.", force: ["chapel"] },
    { label: "On a harbor", text: "A curved stone harbor wall shelters the quays from the open sea.", only: "big", force: ["harbor"] },
    { label: "On the coast", text: "Every house in the {size} faces away from the sea, turning a blank wall to the wind." },
    { label: "On a shingle beach", text: "The shore is steep shingle, with no natural harbor for miles.", only: "small", ban: ["harbor"] },
    { label: "On an estuary", text: "The {size} looks out over wide mudflats that become a sea twice a day.", tags: ["river"] },
    { label: "On a tidal island", text: "At low tide a causeway joins the {size} to the mainland; at high tide the {size} is an island.", only: "small" },
    { label: "On the coast", text: "A rocky point juts out beside the {size}, with a beacon fire on the highest rock.", only: "big" },
    { label: "On a rocky shore", text: "Black rocks guard the shore, and the safe channel in is narrow and winding." },
    { label: "On the coast", text: "The harbor silts up a little more each year, and the sea draws farther back from the quays.", only: "big", force: ["harbor"] },
    { label: "On a salt marsh", text: "The {size} sits on a low island in the salt marsh, linked to the land by a raised track." },
    { label: "Behind sandbanks", text: "Sandbanks shift offshore with every storm, and the channel is never the same two years running." },
    { label: "On a sea loch", text: "The {size} sits at the head of a long, deep inlet that runs far inland between hills." },
    { label: "Among the dunes", text: "Sand blows in from the dunes and piles against the walls of the {size}.", only: "small" },
    { label: "On a long beach", text: "A beach of white sand runs for miles, and the {size} sits at the one place where boats can land." },
    { label: "On a deep harbor", text: "A deep natural harbor lies below the {size}, sheltered by two arms of land.", only: "big", force: ["harbor"] },
    { label: "On the coast", text: "The sea is eating the cliff, and a whole street of the {size} has fallen into the sea within living memory." },
    { label: "On a lagoon", text: "A long spit of sand shelters a calm lagoon where the {size}'s boats ride at anchor." },
    { label: "On a rocky shore", text: "Tide pools and wet rocks stretch out from the {size} at low tide." },
    { label: "Below the cliffs", text: "The {size} shelters at the foot of tall cliffs, out of the wind, with the sea at the doorsteps.", only: "small" },
    { label: "On a walled harbor", text: "The {size}'s walls run right down into the sea, and a chain can be drawn across the harbor mouth.", only: "big", force: ["harbor", "walls"] },
    { label: "On a bluff", text: "The {size} stands on a high bluff, with the sea on three sides." },
    { label: "On the coast", text: "A small stream runs down through the {size} to the beach.", only: "small", tags: ["stream"] },
    { label: "On the coast", text: "A ruined watchtower stands on the point above the {size}." }
  ],
  crossroads: [
    { label: "At a crossroads", text: "Two old roads meet in the middle of the {size}." },
    { label: "On an old road", text: "The {size} strings out along a paved road built by a forgotten empire." },
    { label: "At a crossroads", text: "A stone cross marks where the drovers' road crosses the king's highway." },
    { label: "At a crossroads", text: "Four roads meet at the {size}'s green." },
    { label: "On a pilgrim road", text: "A pilgrim road climbs through the {size} toward a distant shrine in the hills." },
    { label: "On the king's highway", text: "The highway runs straight as an arrow through the {size}.", only: "big" },
    { label: "At a crossroads", text: "Five roads meet at the {size}, fanning out like the fingers of a hand." },
    { label: "On a drove road", text: "A broad drove road, churned to mud, runs through the {size}." },
    { label: "At a road fork", text: "Two roads meet at a sharp angle, leaving a wedge of land where the {size} grew up.", only: "big" },
    { label: "On a salt road", text: "An old salt road crosses a stream at the {size} by a narrow stone bridge.", tags: ["stream"] },
    { label: "On an old road", text: "The old paved road is broken and sunken near the {size}, the stones heaved up by tree roots.", only: "small" },
    { label: "At a crossroads", text: "The crossroads lies just outside the {size}, on a bare rise." },
    { label: "On a busy road", text: "Roads run out of the {size} in every direction across open country." },
    { label: "At a road junction", text: "A road from the coast joins the great road to the capital at the {size}.", only: "big" },
    { label: "On a hollow way", text: "The road has worn so deep near the {size} that the hedges meet overhead.", only: "small" },
    { label: "At a crossroads", text: "The roads meet in a wide open space that the {size} grew up around." },
    { label: "On a lonely road", text: "The {size} lies on a lonely stretch of road, far from any other settlement." },
    { label: "At a crossroads", text: "A ruined milestone from the old empire still gives the distance to a city that no longer exists." },
    { label: "On a ridgeway", text: "The {size} sits where a road along the ridge meets a road climbing out of the valley." },
    { label: "At a crossroads", text: "The roads meet on a broad, flat common at the edge of the {size}." },
    { label: "On a sunken road", text: "The road narrows between steep banks at each end of the {size}." },
    { label: "By a roadside spring", text: "The {size} stands at the only spring for a day's walk along the road.", only: "small", tags: ["stream"] },
    { label: "At a crossroads", text: "The crossroads outside the {size} sits in a dark hollow, overhung by old trees.", only: "small" },
    { label: "On a border road", text: "The road climbs out of the {size} toward the border hills.", only: "big" },
    { label: "At a crossroads", text: "A small wayside chapel stands at the junction." },
    { label: "On a busy road", text: "The road is the {size}'s main street, and the houses lean over the road so close they nearly touch.", only: "big" },
    { label: "At a crossroads", text: "The roads cross on a bare heath, and the {size} is the only shelter for miles." },
    { label: "On a causeway road", text: "Raised causeways carry the roads across wet ground into the {size}." },
    { label: "At a crossroads", text: "Every road out of the {size} passes through a cutting in a low ridge." },
    { label: "At a hub of roads", text: "Roads come into the {size} from every farm and village around, like the spokes of a wheel." }
  ],
  hills: [
    { label: "In hill country", text: "The {size} sits in a sheltered valley among hills and moorland." },
    { label: "On a hilltop", text: "The {size} crowns a steep hill and can be seen for miles." },
    { label: "On a hillside", text: "The houses climb the slope in terraces, and every street in the {size} is a stair." },
    { label: "In a high valley", text: "The {size} lies at the head of a narrow valley and is cut off when the winter snows come." },
    { label: "Below a mountain pass", text: "The {size} sits at the foot of a high mountain pass, where the road starts to climb.", tags: ["road"] },
    { label: "On a ridge", text: "The {size} strings out along a narrow ridge, with steep drops on both sides." },
    { label: "In a dale", text: "The {size} lies in a green dale, with stone walls climbing the fellsides behind." },
    { label: "Below an old hillfort", text: "The grass-grown ramparts of a hillfort older than memory loom above the {size}." },
    { label: "On the moors", text: "The {size} stands alone on the high moor, the houses low and built of grey stone against the wind.", only: "small" },
    { label: "By a hill stream", text: "A fast stream tumbles down through the middle of the {size} under a dozen little bridges.", tags: ["stream"] },
    { label: "In hill country", text: "Quarried stone is everywhere in the {size}: in the walls, the roofs, even the field boundaries." },
    { label: "On a spur", text: "The {size} sits on a spur of rock above two valleys, a natural fortress." },
    { label: "Below a crag", text: "A great crag hangs over the {size}, and fallen boulders lie in the fields below." },
    { label: "In hill country", text: "The fields around the {size} are small and stony, cleared by hand over a hundred years.", only: "small" },
    { label: "In a steep valley", text: "The valley is so steep that the sun leaves the {size} by midafternoon." },
    { label: "On a hill", text: "The {size} spills down a steep slope from the summit of a hill.", only: "big" },
    { label: "In the foothills", text: "The {size} lies where the farmland ends and the hills begin." },
    { label: "Below high pastures", text: "High summer pastures rise above the {size}, bare of trees.", only: "small" },
    { label: "By a hill lake", text: "The {size} sits on the shore of a cold, deep lake in the hills.", tags: ["stream"] },
    { label: "In a gorge", text: "A road squeezes through a gorge beside the {size}.", tags: ["road"] },
    { label: "In hill country", text: "Mist rolls down from the tops most mornings, and the {size} disappears in the mist." },
    { label: "On a steep slope", text: "The {size} is built on a slope so steep that the lowest roofs are level with the highest doorsteps.", only: "small" },
    { label: "In hill country", text: "Old mine shafts dot the hills around the {size}. Some are sealed, some are not." },
    { label: "By a waterfall", text: "A waterfall drops beside the {size}, and the roar of the falls is never quiet.", tags: ["stream"] },
    { label: "On a high plateau", text: "The {size} sits on a high, flat plateau where the wind never stops." },
    { label: "In hill country", text: "Stone circles and burial cairns crown the hills around the {size}." },
    { label: "In a sheltered combe", text: "The {size} hides in a deep, wooded combe, invisible from the hills above.", only: "small" },
    { label: "Under the mountains", text: "Snowy peaks rise behind the {size}, and the meltwater runs past every spring." },
    { label: "In hill country", text: "Hill farms are scattered for miles across the lower slopes around the {size}.", only: "small" },
    { label: "On a terraced hillside", text: "The slopes around the {size} are cut into terraced fields, the work of generations." }
  ],
  forest: [
    { label: "At the forest edge", text: "The {size}'s fields were cut from the edge of a great forest, and the forest creeps back every year." },
    { label: "In a forest clearing", text: "The {size} sits in a wide clearing, the trees pressing in on every side." },
    { label: "At the forest edge", text: "The great forest begins at the last field of the {size}." },
    { label: "Deep in the woods", text: "Old woodland walls the {size} in; the only ways out are a cart track and the charcoal burners' paths.", only: "small" },
    { label: "At the forest edge", text: "The {size} is built almost entirely of timber from the surrounding woods." },
    { label: "In an assart", text: "The newest fields are still full of stumps, cleared from the forest within living memory.", only: "small" },
    { label: "In oak woods", text: "Oak and beech woods surround the {size}, the ground thick with acorns in autumn." },
    { label: "Beside a great oak", text: "A huge old oak, older than the {size}, stands on the green.", only: "small" },
    { label: "In a forest valley", text: "A stream runs through a wooded valley, and the {size} follows the stream.", tags: ["stream"] },
    { label: "In thick woods", text: "Dense thickets of holly and bramble fill the woods around the {size}." },
    { label: "On a forest road", text: "A narrow road runs through miles of forest to reach the {size}.", tags: ["road"] },
    { label: "At the forest edge", text: "The forest edge around the {size} is ragged with scrub and young trees." },
    { label: "In a beech wood", text: "Tall beeches surround the {size}, and in autumn the whole place turns gold.", only: "small" },
    { label: "By forest glades", text: "Open glades and wide rides cut through the woods near the {size}." },
    { label: "In the greenwood", text: "The deep woods beyond the {size} are dark, tangled and trackless.", only: "small" },
    { label: "At the forest edge", text: "The forest is slowly being cleared, and every year the trees stand a little farther from the {size}.", only: "big" },
    { label: "Below a wooded ridge", text: "A wooded ridge rises behind the {size}, with a cave near the top.", only: "small" },
    { label: "At the forest edge", text: "Deer paths lead out of the woods right up to the gardens of the {size}." },
    { label: "By the wildwood", text: "Beyond the managed woods lies ancient wildwood, untouched by any axe." },
    { label: "In oak woods", text: "Oak woods surround the {size}, heavy and dark in summer.", only: "big" },
    { label: "In a pine forest", text: "Dark pines surround the {size}, and the air smells of resin." },
    { label: "In the woods", text: "Tall trees grow right up to the walls of the church.", only: "small", force: ["chapel"] },
    { label: "In coppiced woods", text: "The woods around the {size} are cut in turn, each patch every dozen years, for poles and firewood." },
    { label: "At the forest edge", text: "Wolves still roam the deeper forest around the {size} in hard winters." },
    { label: "By a forest pool", text: "The {size} sits by a dark pool in the woods, said to have no bottom.", only: "small" },
    { label: "At the forest edge", text: "A broad ditch and bank separate the fields of the {size} from the forest." },
    { label: "In an old forest", text: "Huge old trees stand among the houses, left standing when the clearing was made.", only: "small" },
    { label: "Where forest streams meet", text: "Several forest streams meet at the {size}.", only: "big", tags: ["stream"] },
    { label: "In the woods", text: "Paths lead off into the woods in every direction from the {size}.", only: "small" },
    { label: "At the forest edge", text: "The forest floor around the {size} lies deep in dry needles and leaves." }
  ],
  farmland: [
    { label: "In open farmland", text: "The {size} lies in rolling, well-tilled country." },
    { label: "In open farmland", text: "The fields around the {size} run out flat to the horizon, broken only by hedges and a few lone oaks." },
    { label: "In a fertile vale", text: "The {size} lies in a broad green vale with the richest soil in the shire." },
    { label: "In open farmland", text: "The {size} sits on a low rise above the fields, the church tower the tallest thing for miles.", force: ["chapel"] },
    { label: "On the edge of the fens", text: "Dry fields lie on one side of the {size}, reed beds and marsh on the other." },
    { label: "In open farmland", text: "The open fields are striped with hundreds of narrow strips of plough land." },
    { label: "On a gentle slope", text: "The fields slope gently south, and the harvest around the {size} is always early." },
    { label: "On a windy plain", text: "Low rises dot the flat country around the {size}, each one catching the wind." },
    { label: "In open farmland", text: "Wide fields stretch away from the {size} in every direction.", only: "small" },
    { label: "On a chalk down", text: "The {size} sits under the bare chalk downs, where the sheep graze above the plough land." },
    { label: "In open farmland", text: "A wide, open common lies at the edge of the {size}.", only: "small" },
    { label: "In a wide valley", text: "The {size} lies on the floor of a wide, gentle valley, with fields running up both sides." },
    { label: "In open farmland", text: "Hedgerows divide the fields, full of blackberries and birds." },
    { label: "By a village pond", text: "A large pond lies in the middle of the green.", only: "small" },
    { label: "In open farmland", text: "The ruins of a villa from the old empire lie in a field outside the {size}." },
    { label: "On a plain", text: "The {size} sits on a wide plain, under a huge sky." },
    { label: "In rich farmland", text: "The soil around the {size} is deep, dark and heavy." },
    { label: "In open farmland", text: "A ditch and bank run along the parish boundary beside the {size}.", only: "small" },
    { label: "On a heath edge", text: "Good fields lie on one side of the {size} and poor heathland on the other." },
    { label: "On sandy soil", text: "The light, sandy soil around the {size} drains quickly after rain.", only: "big" },
    { label: "In open farmland", text: "Larks sing over the fields that roll away from the {size}.", only: "small" },
    { label: "On a fertile plain", text: "The {size} stands at the center of a wide, fertile plain.", only: "big" },
    { label: "By a spring", text: "The {size} grew up around a spring that never runs dry, even in the worst summers.", tags: ["stream"] },
    { label: "In open farmland", text: "The fields come right up to the houses, and there is mud on every doorstep.", only: "small" },
    { label: "In a broad vale", text: "A slow stream winds through water meadows below the {size}.", tags: ["stream"] },
    { label: "In open farmland", text: "Orchards cover the sheltered south side of the {size}." },
    { label: "In open farmland", text: "Old burial mounds dot the fields, ploughed around for a thousand years." },
    { label: "On a rise", text: "The {size} sits on a low hill in flat country, and the floods have never reached the church.", force: ["chapel"] },
    { label: "Among low hills", text: "Low, rolling hills break up the fields around the {size}." },
    { label: "In a hollow", text: "The {size} sits in a shallow hollow, sheltered from the wind.", only: "small" }
  ]
};

// Unique places, version 5 on: when the economy does not fit where the place sits (fishing in the hills), these lines
// replace Where, Lives on, Held by and Magic. Reviewed by Nick (2026-12-20); {size} is the settlement word.
const HMA_UNIQUE = {
  wool: {
    river: {
      where: { label: "On a river island", text: "The {size} covers a long grassy island in the middle of a broad river, reached only by boat." },
      economy: "Sheep graze the island and the water meadows; the fleeces are washed in the river and floated downstream on rafts.",
      lordship: { label: "The river guild", text: "A guild of boatmen and wool merchants holds the island by an old grant, and elects a warden each spring." },
      magic: "The island sheep never drown, even in the great floods. Folk say the river owes the island a debt."
    },
    coast: {
      where: { label: "On sea cliffs", text: "The {size} sits on high, treeless sea cliffs where salt grass grows thick." },
      economy: "Hardy sheep graze the cliff tops, and the salt-tanged wool is prized by weavers across the sea.",
      lordship: { label: "A sea lord", text: "The lord of a nearby castle holds the cliffs, mostly for the sheep and the lookout over the sea." },
      magic: "Sheep sometimes walk off the cliffs in fog without a sound. The shepherds say something calls them."
    },
    forest: {
      where: { label: "In forest meadows", text: "The {size} lies among a chain of open meadows deep in the forest, linked by grassy rides." },
      economy: "Flocks graze the forest meadows, guarded by great dogs against wolves; the wool is carted out once a year.",
      lordship: { label: "The forest wardens", text: "The king's forest wardens hold the meadows and rent the grazing to the shepherds." },
      magic: "A shepherd's horn is never blown after dark here, for fear of what might answer from the trees."
    }
  },
  fishing: {
    crossroads: {
      where: { label: "At a lake crossroads", text: "The {size} stands where two roads meet on a causeway between a chain of fish ponds and meres." },
      economy: "Carp, pike and eels from the meres, sold fresh to every traveler who passes.",
      lordship: { label: "An abbey", text: "A distant abbey dug the ponds long ago and still takes the best of the catch for fast days." },
      magic: "One of the meres has no bottom, the carters say, and a great pike lives in that mere, older than the abbey."
    },
    hills: {
      where: { label: "On a mountain lake", text: "The {size} lies on the steep banks of a secluded and deep mountain lake." },
      economy: "Fish caught with long lines in the deepest reaches of the lake and in the nearby cave rivers.",
      lordship: { label: "The people", text: "Originally a noble's mountain ch\u00e2tel, the {size} has long passed into the hands of those who live there." },
      magic: "There are rumors of magical forces deep underground, and some claim to have found ruins somewhere in the mountain's caves."
    },
    forest: {
      where: { label: "On a forest lake", text: "The {size} sits on the shore of a dark lake hidden deep in the forest, ringed by tall trees." },
      economy: "Pike, perch and eels from the black water, smoked over the forest fires.",
      lordship: { label: "The lake keepers", text: "A family of hereditary lake keepers holds the fishing rights by a charter no one has seen in a century." },
      magic: "Fishermen leave the first fish of the season on a stone at the water's edge. By morning the fish is always gone."
    },
    farmland: {
      where: { label: "By the fens", text: "The {size} stands on a low island of dry land in the middle of wide, flat fens and meres." },
      economy: "Eels, pike and wildfowl from the fens; some rents are paid in eels by the thousand.",
      lordship: { label: "A fen abbey", text: "The abbey on the next island holds the fens and every fishing right on them." },
      magic: "Will-o'-the-wisps dance over the fens at night, and the fen folk never follow them."
    }
  },
  timber: {
    river: {
      where: { label: "On a timber river", text: "The {size} sits on a river bend where logs float down from the forests upstream and pile against the banks." },
      economy: "Logs are caught, sawn and rafted on downriver; the sawpits never stop.",
      lordship: { label: "The log masters", text: "The guild of log masters holds the river bend and takes a toll on every trunk that passes." },
      magic: "Some logs that come down the river are carved with marks no one can read. The log masters burn those."
    },
    coast: {
      where: { label: "On a shipwright's shore", text: "The {size} sits on a sheltered shore backed by a narrow belt of tall coastal pines." },
      economy: "Ship timber and pitch from the coastal pines; half-built hulls stand on the slipways.",
      lordship: { label: "The king's shipwrights", text: "The crown holds the shore for the royal shipyards, and a master shipwright rules the {size}." },
      magic: "Every new ship gets a carved figure at the bow, and the old shipwrights say the figures keep the ships alive."
    },
    crossroads: {
      where: { label: "At a woodland crossroads", text: "The {size} stands where the roads cross in a wide clearing, with woods on every side." },
      economy: "Timber, poles and charcoal, carted out along all four roads.",
      lordship: { label: "A forest lord", text: "A baron holds the woods around the crossroads and sells the timber rights." },
      magic: "The four roads meet under an oak so old that travelers touch the bark for luck."
    },
    hills: {
      where: { label: "On wooded slopes", text: "The {size} clings to steep slopes covered in old pine and fir forest." },
      economy: "Logs are slid down timber chutes cut into the hillside and carted away from the valley floor.",
      lordship: { label: "The people", text: "The woodcutters cleared the slopes themselves and pay rent to no lord but a token to the crown." },
      magic: "Logging stops on the high slopes where the trees grow in rings. No one will cut there."
    },
    farmland: {
      where: { label: "In a managed wood", text: "The {size} sits among fields with a large, carefully managed wood at the heart of the parish." },
      economy: "Coppiced poles, hurdles and firewood from the wood, cut in turn every dozen years.",
      lordship: { label: "The lord of the wood", text: "The lord keeps the wood as a precious private holding and guards every tree." },
      magic: "The oldest tree in the wood is said to have been planted by a saint, and the leaves of that tree cure fevers."
    }
  },
  mining: {
    river: {
      where: { label: "On a river of gold", text: "The {size} lines both banks of a fast river whose gravel beds shine with flecks of gold." },
      economy: "Gold is panned from the river gravels and dug from the banks.",
      lordship: { label: "The crown", text: "The king claims all the gold; royal officers weigh every grain and take a share." },
      magic: "Some say the gold comes from a sunken hall upriver, and that the river carries the gold down on purpose."
    },
    coast: {
      where: { label: "On mining cliffs", text: "The {size} perches above sea cliffs riddled with tunnels that run out under the waves." },
      economy: "Tin and copper dug from tunnels beneath the sea floor; the miners hear the waves above them.",
      lordship: { label: "The miners' court", text: "The miners hold the cliffs under an old charter and keep their own court and laws." },
      magic: "Knocking is heard in the deepest tunnels where no one is working. Miners leave a crust of bread for whatever knocks."
    },
    crossroads: {
      where: { label: "At a quarry crossroads", text: "The {size} stands where roads meet beside a great open pit cut deep into the ground." },
      economy: "Stone and ore from the great pit, carted out along every road.",
      lordship: { label: "A mining lord", text: "A lord holds the pit and the roads alike, and grows rich on both." },
      magic: "The pit floor drops away a little deeper every year, more than the digging explains."
    },
    forest: {
      where: { label: "Over a forest mine", text: "The {size} hides in deep forest over the mouth of an old mine, the spoil heaps grown over with trees." },
      economy: "Iron ore from the old mine, smelted on the spot with forest charcoal.",
      lordship: { label: "The people", text: "The miners and charcoal burners have run the {size} for generations; no lord has found a reason to come." },
      magic: "The oldest shafts were dug by someone long before the first miners came, and the miners do not go into them."
    },
    farmland: {
      where: { label: "Over a peat bog", text: "The {size} sits on the edge of a great bog in flat farmland, with cuttings scarring the land." },
      economy: "Peat cut from the bog for fuel, and bog iron dug from beneath the peat.",
      lordship: { label: "An abbey", text: "The abbey owns the bog and sells the cutting rights by the yard." },
      magic: "Bodies have been found in the bog cuttings, perfectly preserved and centuries old."
    }
  },
  salt: {
    river: {
      where: { label: "At salt springs", text: "The {size} stands by a river where brine springs well up from the ground along the banks." },
      economy: "Brine from the springs is boiled in lead pans to make salt, sold by the cartload.",
      lordship: { label: "The salt lords", text: "A family of salt lords holds the springs and has done for longer than the king's line." },
      magic: "The springs are said to be the tears of a giant buried under the hills."
    },
    crossroads: {
      where: { label: "On a salt road", text: "The {size} sits at a crossroads beside a white, crusted salt flat." },
      economy: "Salt raked from the flat and loaded onto packhorses heading down every road.",
      lordship: { label: "The crown", text: "Salt is a royal monopoly here, and the king's salters watch every sack." },
      magic: "Nothing grows on the salt flat, and nothing living crosses the flat at night."
    },
    hills: {
      where: { label: "On a salt mountain", text: "The {size} clings to the side of a mountain of rock salt, the tunnels glittering white." },
      economy: "Rock salt hewn from deep galleries inside the mountain.",
      lordship: { label: "The people", text: "The salt miners hold the mountain together by an ancient custom and answer to no lord." },
      magic: "Deep in the salt galleries is a chapel carved entirely from salt, and the miners say prayers there are always answered."
    },
    forest: {
      where: { label: "By a forest brine spring", text: "The {size} sits in a clearing round a brine spring in the middle of the forest." },
      economy: "Brine boiled over forest wood fires; the clearing grows wider every year as the trees are burned.",
      lordship: { label: "A forest lord", text: "A baron holds both the spring and the forest, and charges for the wood the salt boilers burn." },
      magic: "Deer come to lick the salt at dusk, and the hunters may not touch them in the clearing by an old law."
    },
    farmland: {
      where: { label: "By salt marshes", text: "The {size} sits at the edge of flat farmland where the fields give way to salt pans and marsh." },
      economy: "Salt from the shallow pans, made by flooding them and letting the sun do the work.",
      lordship: { label: "An abbey", text: "The abbey holds the salt pans and the marsh, and the salters pay their rent in salt." },
      magic: "Some summers the pans turn red as blood. The salters call the red a warning and stop work for a week."
    }
  },
  cloth: {
    coast: {
      where: { label: "On a dyers' shore", text: "The {size} lines a sheltered shore where streams run down to the sea." },
      economy: "Cloth woven from imported wool and dyed with purple from sea snails gathered on the rocks.",
      lordship: { label: "The guild of dyers", text: "The dyers' guild holds the shore and runs the {size} in all but name." },
      magic: "The purple dye comes out a different shade for each dyer, and some say the shade shows the dyer's soul."
    },
    forest: {
      where: { label: "In a forest weaving village", text: "The {size} sits in a forest clearing by a clear stream." },
      economy: "Linen from flax grown in forest clearings, and cloth dyed with bark, berries and moss.",
      lordship: { label: "The people", text: "The weavers fled a lord's tax long ago and settled here; the {size} has kept quiet ever since." },
      magic: "The best weaver's cloth is said to turn arrows, and lords send for that cloth in secret before a war."
    }
  },
  trade: {
    hills: {
      where: { label: "At a mountain pass", text: "The {size} guards the high pass, the only way through the mountains for a hundred miles." },
      economy: "Every caravan crossing the mountains rests, trades and pays toll here.",
      lordship: { label: "The pass wardens", text: "A company of wardens holds the pass by charter from the crown, and takes a share of every toll." },
      magic: "Travelers who cross the pass alone at night tell of a lantern bearer who walks beside them and vanishes at dawn."
    },
    forest: {
      where: { label: "At a forest fair", text: "The {size} stands in a great clearing where forest tracks from every direction meet." },
      economy: "A great fair is held in the clearing each year, and merchants trade furs, honey and wax with the forest folk.",
      lordship: { label: "The fair court", text: "A court of merchants keeps the peace during the fair; the rest of the year, the forest folk govern themselves." },
      magic: "Strange merchants come to the fair who are seen at no other market, and their coins are never quite the same weight twice."
    },
    farmland: {
      where: { label: "At a great fair ground", text: "The {size} sits beside a vast open field in the middle of rich farmland." },
      economy: "The great annual fair draws merchants from far and wide to the field outside the {size}.",
      lordship: { label: "A fair lord", text: "A lord holds the fair charter and grows rich on the stall fees." },
      magic: "Fairy rings appear in the fair field each spring, and no merchant will set a stall inside one."
    }
  }
};

// Who holds it. `sizes` lists where it can come up; `force` makes buildings certain.
const HMA_LORDSHIPS = {
  knight: { label: 'A knight\'s manor', sizes: ['hamlet', 'village'], weight: 50, force: ['manor_house'],
    text: '{lord} holds it as one manor of his fee and lives in the manor house.' },
  baron: { label: 'An absent lord', sizes: ['hamlet', 'village', 'smalltown'], weight: 20,
    text: 'It is one of many manors of a baron who lives elsewhere; his steward and the reeve run it.' },
  abbey: { label: 'An abbey', sizes: ['hamlet', 'village', 'smalltown', 'largetown'], weight: 15, force: ['priory'], forceFrom: 'smalltown',
    text: 'It belongs to the abbey of {saint}, whose bailiff collects the rents and tithes.' },
  crown: { label: 'Royal land', sizes: ['hamlet', 'village', 'smalltown', 'largetown', 'city'], weight: 12,
    text: 'It is the king\'s own land, run by a royal bailiff.' },
  borough: { label: 'A lord\'s borough', sizes: ['smalltown', 'largetown'], weight: 40,
    text: '{lord} granted its burgesses a charter: they hold their plots for a money rent and run their own market.' },
  royal_borough: { label: 'A royal borough', sizes: ['smalltown', 'largetown', 'city'], weight: 30,
    text: 'It holds a royal charter. Its burgesses elect a reeve or mayor and answer to the king\'s sheriff.' },
  cathedral_city: { label: 'A cathedral city', sizes: ['city'], weight: 35, force: ['cathedral'],
    text: 'The bishop\'s seat. Bishop, cathedral chapter and a royal castle share its rule, and quarrel over it.' },
  free_city: { label: 'A self-governing city', sizes: ['city'], weight: 25,
    text: 'It bought its freedom: a mayor and council of the leading merchants rule it, under the king.' }
};

// at: chance per size (hamlet, village, small town, large town, city). A number is the chance of one; [chance, lo, hi]
//     is the chance of lo to hi. sv ("support value"): one for every sv people, from the size svFrom on (default small
//     town). The count is the larger of the two. needs/not: location or economy tags. with: built only if one of these
//     is there. unless: not built if this is there. boost: { tag: factor } on the sv count. named: give names from a
//     list. notes: one is picked. noCount: show without a number.
const HMA_BUILDINGS = [
  // church and religion
  { id: 'parish_church', name: 'Parish church', group: 'religion', at: [0.08, 0.92, [1, 1, 2], [1, 2, 4], 0], sv: 700, svFrom: 'largetown', named: 'church',
    notes: ['Stone, with a squat tower and a churchyard.', 'Timber nave with a new stone chancel.', 'Stone, the oldest building for miles.'] },
  { id: 'chapel', name: 'Chapel of ease', plural: 'Chapels of ease', group: 'religion', at: [0.45, 1, 0, 0, 0], unless: 'parish_church',
    notes: ['A small chapel; for burials and feast days folk walk to the parish church.'] },
  { id: 'wayside_cross', name: 'Wayside cross', group: 'religion', at: [0.4, 0.5, 0.3, 0, 0], notes: ['A stone cross where the roads meet; travelers pray here.'] },
  { id: 'priory', name: 'Priory or abbey', plural: 'Priories or abbeys', group: 'religion', at: [0.02, 0.06, 0.3, 0.55, [0.9, 1, 3]],
    notes: ['Black monks, with their own fields, mill and guest house.', 'A house of canons who serve the parish too.', 'A small priory of nuns, with a school for gentlemen\'s daughters.'] },
  { id: 'friary', name: 'Friary', group: 'religion', at: [0, 0, 0.1, 0.5, [0.95, 1, 4]], notes: ['Begging friars who preach in the market place and live on alms.'] },
  { id: 'cathedral', name: 'Cathedral', group: 'religion', at: [0, 0, 0, 0, 0.35], notes: ['The bishop\'s church, half rebuilt, with masons\' lodges round it.', 'A great stone church with twin towers, seen for miles.'] },
  { id: 'hospital', name: 'Hospital or almshouse', plural: 'Hospitals or almshouses', group: 'religion', at: [0, 0.03, 0.3, 0.75, [1, 2, 5]], notes: ['Run by brothers of a religious order for the old, the sick and poor travelers.'] },
  { id: 'leper_house', name: 'Leper house', group: 'religion', at: [0, 0, 0.15, 0.4, 0.8], notes: ['A little way outside the houses, with its own chapel.'] },
  { id: 'tithe_barn', name: 'Tithe barn', group: 'religion', at: [0.05, 0.45, 0.4, 0.2, 0.1], notes: ['Holds the church\'s tenth of every harvest.'] },
  { id: 'school', name: 'Grammar school', group: 'religion', at: [0, 0, 0.2, 0.5, [1, 1, 3]], notes: ['A priest teaches Latin to the sons of burgesses.'] },

  // lord, law and defense
  { id: 'manor_house', name: 'Manor house', group: 'lord', at: [0.15, 0.7, 0.3, 0.2, 0.1],
    notes: ['A timber hall inside a ditch and palisade.', 'A stone hall with a fortified tower.', 'A moated manor house with a gatehouse.', 'An old hall with a walled yard and stables.'] },
  { id: 'castle', name: 'Castle', group: 'lord', at: [0, 0.04, 0.3, 0.6, 0.9],
    notes: ['A motte and bailey; the keep is still timber.', 'A square stone keep inside a walled bailey.', 'Curtain walls and round towers, the newest work in stone.'] },
  { id: 'palisade', name: 'Ditch and palisade', group: 'lord', at: [0, 0.06, 0, 0, 0], noCount: true, notes: ['Dug after a raid in living memory.'] },
  { id: 'walls', name: 'Town walls and gates', group: 'lord', at: [0, 0, 0.3, 0.75, 0.97], noCount: true, gates: true },
  { id: 'reeve_house', name: 'Reeve\'s house', group: 'lord', at: [0.15, 0.6, 0, 0, 0], notes: ['The reeve is a villein chosen each year to oversee the work of the fields.'] },
  { id: 'moot_hall', name: 'Guildhall', group: 'lord', at: [0, 0, 0.5, 0.95, 1], notes: ['Where the town court sits and the burgesses meet.'] },
  { id: 'guild_halls', name: 'Craft guild halls', plural: 'Craft guild halls', group: 'lord', at: [0, 0, 0, 0.4, [1, 2, 8]], notes: ['Each rich guild has its own hall, chapel and feast day.'] },
  { id: 'tollbooth', name: 'Tollbooth and gaol', plural: 'Tollbooths and gaols', group: 'lord', at: [0, 0, 0.5, 0.9, [1, 1, 2]], notes: ['Tolls on market goods are paid here; the cells are below.'] },
  { id: 'stocks', name: 'Stocks and pillory', plural: 'Stocks and pillories', group: 'lord', at: [0.1, 0.6, 1, 1, [1, 1, 3]], notes: ['For cheating bakers, drunks and scolds.'] },
  { id: 'watch_house', name: 'Watch house', group: 'lord', at: [0, 0, 0, 0.5, [1, 1, 3]], notes: ['The night watch meets here before the curfew bell.'] },

  // farming and the land
  { id: 'fields', name: 'Open fields', group: 'land', at: [1, 1, 1, 0.7, 0.3], noCount: true,
    notes: ['Two great fields in strips; one lies fallow each year.', 'Three great fields in strips: winter grain, spring grain and fallow.'] },
  { id: 'meadow', name: 'Common meadow and pasture', group: 'land', at: [1, 1, 0.8, 0.5, 0.2], noCount: true, notes: ['Hay is shared out by lot each summer.'] },
  { id: 'woods', name: 'Common woods', group: 'land', at: [0.5, 0.5, 0.3, 0, 0], needs: ['forest', 'timber'], noCount: true, notes: ['Villagers may take fallen wood and run pigs here; the deer are the lord\'s.'] },
  { id: 'water_mill', name: 'Water mill', group: 'land', at: [0.2, 0.9, [1, 1, 2], [1, 2, 4], [1, 3, 8]], needs: ['river', 'stream'],
    notes: ['The lord\'s mill: all must grind their grain here and pay the miller a share.', 'The miller takes his share of every sack, and nobody trusts him.'] },
  { id: 'windmill', name: 'Windmill', group: 'land', at: [0.1, 0.75, [1, 1, 2], [1, 1, 3], [1, 2, 5]], unless: 'water_mill',
    notes: ['A post mill on a mound; the whole body turns to face the wind.', 'The miller takes his share of every sack, and nobody trusts him.'] },
  { id: 'common_oven', name: 'Common oven', group: 'land', at: [0.1, 0.55, 0, 0, 0], notes: ['The lord\'s oven, used for a fee.'] },
  { id: 'barns', name: 'Barns and granaries', plural: 'Barns and granaries', group: 'land', at: [0.5, [1, 1, 3], [1, 2, 5], 0.5, 0.3] },
  { id: 'dovecote', name: 'Dovecote', group: 'land', at: [0, 0.5, 0.2, 0.1, 0], with: ['manor_house', 'priory'], notes: ['Only the lord may keep doves; they eat the peasants\' grain.'] },
  { id: 'fishponds', name: 'Fishponds', group: 'land', at: [0, 0.35, 0.3, 0.2, 0], with: ['manor_house', 'priory'], notes: ['Stocked with carp and bream for fast days.'] },
  { id: 'pinfold', name: 'Pinfold', group: 'land', at: [0.3, 0.6, 0.3, 0, 0], notes: ['A walled pen for stray beasts, released for a fine.'] },
  { id: 'orchards', name: 'Orchards', group: 'land', at: [0.3, 0.5, 0.4, 0.2, 0], noCount: true },
  { id: 'sheepcotes', name: 'Sheepcotes and shearing sheds', group: 'land', at: [0.8, 1, 1, 0.5, 0], needs: ['wool'], noCount: true },
  { id: 'mine', name: 'Mine', group: 'land', at: [0.6, [0.9, 1, 2], [1, 1, 3], [1, 2, 4], [0.5, 1, 3]], needs: ['mining'],
    notes: ['Tin.', 'Lead, with a little silver.', 'Iron, smelted in bloomeries nearby.', 'Copper.', 'Coal dug from pits.'] },
  { id: 'quarry', name: 'Quarry', group: 'land', at: [0.2, 0.3, 0.4, 0.4, 0.3], needs: ['hills'], notes: ['Good building stone, carted to the abbeys and castles.'] },
  { id: 'salt_pans', name: 'Salt pans', group: 'land', at: [[0.6, 1, 3], [1, 2, 6], [1, 4, 10], [1, 6, 15], [0.5, 4, 10]], needs: ['salt'] },
  { id: 'boats', name: 'Fishing boats', group: 'land', at: [[1, 2, 4], [1, 4, 10], [1, 8, 20], [1, 15, 40], [1, 30, 80]], needs: ['fishing'] },
  { id: 'charcoal', name: 'Charcoal burners\' huts', group: 'land', at: [0.4, [0.6, 1, 3], [0.4, 1, 3], 0, 0], needs: ['forest'] },

  // food and drink
  { id: 'alehouse', name: 'Alehouse', group: 'food', at: [0.35, [0.95, 1, 2], 0, 0, 0], named: 'inn', notes: ['A cottage where the alewife sells her brew; a bush over the door says there is ale.'] },
  { id: 'tavern', name: 'Tavern', group: 'food', sv: 400, named: 'inn' },
  { id: 'inn', name: 'Inn', group: 'food', at: [0, 0.3, 1, 1, 1], sv: 2000, needs: ['road', 'river', 'coast'], named: 'inn', notes: ['Beds, stabling and a yard for carts.'] },
  { id: 'baker', name: 'Baker', group: 'food', sv: 800 },
  { id: 'butcher', name: 'Butcher', group: 'food', sv: 1200 },
  { id: 'fishmonger', name: 'Fishmonger', group: 'food', sv: 1200, boost: { water: 1.5 } },
  { id: 'cookshop', name: 'Cookshop', group: 'food', sv: 900, svFrom: 'largetown', notes: ['Pies, roast meats and pottage for those with no hearth of their own.'] },
  { id: 'poulterer', name: 'Poulterer', group: 'food', sv: 1000, svFrom: 'largetown' },
  { id: 'wine_seller', name: 'Wine seller', group: 'food', sv: 900, svFrom: 'largetown' },
  { id: 'brewhouse', name: 'Brewhouse', group: 'food', at: [0, 0, 0.3, 0.6, [1, 1, 4]] },

  // crafts and workshops
  { id: 'smithy', name: 'Smithy', group: 'craft', at: [0.3, 0.95, 1, 0, 0], sv: 1500 },
  { id: 'carpenter', name: 'Carpenter', group: 'craft', at: [0.1, 0.6, 0, 0, 0], sv: 550 },
  { id: 'wheelwright', name: 'Wheelwright', group: 'craft', at: [0, 0.3, 0.6, 0, 0], sv: 2000 },
  { id: 'potter', name: 'Potter', group: 'craft', at: [0, 0.2, 0, 0, 0], sv: 1500 },
  { id: 'weaver', name: 'Weaver', group: 'craft', at: [0.2, 0.5, 0, 0, 0], sv: 600, boost: { cloth: 2, wool: 1.5 } },
  { id: 'fulling_mill', name: 'Fulling mill', group: 'craft', at: [0, 0.2, 0.6, 0.9, [1, 1, 3]], needs: ['river', 'stream'], with: ['weaver'],
    notes: ['Water-driven hammers beat the new cloth to thicken it.'] },
  { id: 'dyer', name: 'Dyer', group: 'craft', sv: 1500, boost: { cloth: 2 }, notes: ['Vats of woad and madder; the stream below runs blue and red.'] },
  { id: 'tanner', name: 'Tanner', group: 'craft', at: [0, 0.15, 0, 0, 0], sv: 2000, notes: ['Downwind and downstream: it stinks.'] },
  { id: 'shoemaker', name: 'Shoemaker', group: 'craft', at: [0, 0.2, 0, 0, 0], sv: 150 },
  { id: 'tailor', name: 'Tailor', group: 'craft', sv: 250 },
  { id: 'cooper', name: 'Cooper', group: 'craft', sv: 700, boost: { fishing: 1.5 } },
  { id: 'mason', name: 'Mason', group: 'craft', at: [0, 0.1, 0, 0, 0], sv: 500 },
  { id: 'thatcher', name: 'Thatcher', group: 'craft', at: [0, 0.3, 0, 0, 0], sv: 1800 },
  { id: 'chandler', name: 'Chandler', group: 'craft', sv: 700, notes: ['Tallow candles for most, beeswax for the church and the rich.'] },
  { id: 'bowyer', name: 'Bowyer and fletcher', plural: 'Bowyers and fletchers', group: 'craft', sv: 2000 },
  { id: 'saddler', name: 'Saddler', group: 'craft', sv: 1000, svFrom: 'largetown' },
  { id: 'cutler', name: 'Cutler', group: 'craft', sv: 2300, svFrom: 'largetown' },
  { id: 'locksmith', name: 'Locksmith', group: 'craft', sv: 1900, svFrom: 'largetown' },
  { id: 'glover', name: 'Glover', group: 'craft', sv: 2400, svFrom: 'largetown' },
  { id: 'hatter', name: 'Hatter', group: 'craft', sv: 950, svFrom: 'largetown' },
  { id: 'furrier', name: 'Furrier', group: 'craft', sv: 600, svFrom: 'largetown' },
  { id: 'goldsmith', name: 'Goldsmith', group: 'craft', sv: 1500, svFrom: 'largetown' },
  { id: 'armorer', name: 'Armorer', group: 'craft', sv: 2500, svFrom: 'largetown' },
  { id: 'ropemaker', name: 'Ropemaker', group: 'craft', sv: 1900, svFrom: 'largetown', boost: { coast: 2 } },
  { id: 'woodcarver', name: 'Woodcarver', group: 'craft', sv: 2400, svFrom: 'largetown' },
  { id: 'scribe', name: 'Scribe', group: 'craft', sv: 2000, svFrom: 'largetown' },
  { id: 'bookbinder', name: 'Bookbinder', group: 'craft', sv: 3000, svFrom: 'city' },
  { id: 'illuminator', name: 'Illuminator', group: 'craft', sv: 3900, svFrom: 'city' },

  // trade, travel and services
  { id: 'market', name: 'Market place and cross', plural: 'Market places and crosses', group: 'trade', at: [0, 0.12, 1, 1, [1, 2, 4]],
    notes: ['A weekly market by charter.', 'A weekly market, and a fair each year on the patron saint\'s day.'] },
  { id: 'bridge', name: 'Bridge', group: 'trade', at: [0.15, 0.5, 0.8, 1, [1, 1, 3]], needs: ['river'],
    notes: ['Stone, with a chapel on it where travelers leave alms for its upkeep.', 'Timber on stone piers; a toll is paid to cross.'] },
  { id: 'ford', name: 'Ford or ferry', group: 'trade', at: [0.8, 0.6, 0.3, 0, 0], needs: ['river'], unless: 'bridge', noCount: true },
  { id: 'harbor', name: 'Quay and harbor', group: 'trade', at: [0.3, 0.7, 1, 1, 1], needs: ['coast'], noCount: true },
  { id: 'warehouses', name: 'Merchants\' warehouses', group: 'trade', at: [0, 0, [0.5, 1, 3], [1, 2, 6], [1, 6, 20]], needs: ['trade', 'coast'] },
  { id: 'mercer', name: 'Mercer', group: 'trade', at: [0, 0, 0.5, 0, 0], sv: 700, svFrom: 'largetown', notes: ['Fine cloth, silk and small luxuries.'] },
  { id: 'spicer', name: 'Spicer', group: 'trade', sv: 1400, svFrom: 'largetown' },
  { id: 'moneylender', name: 'Money changer', group: 'trade', sv: 2500, svFrom: 'largetown', notes: ['Foreign coin changed, and loans at an interest the church condemns.'] },
  { id: 'barber', name: 'Barber-surgeon', group: 'trade', sv: 350, notes: ['Shaving, pulling teeth, letting blood and setting bones.'] },
  { id: 'physician', name: 'Physician', group: 'trade', sv: 1700, svFrom: 'largetown' },
  { id: 'apothecary', name: 'Apothecary', group: 'trade', sv: 2500 },
  { id: 'bathhouse', name: 'Bathhouse', group: 'trade', sv: 1900, svFrom: 'largetown', notes: ['Hot baths, and a bad name.'] },
  { id: 'livery', name: 'Livery stable', group: 'trade', sv: 3000, needs: ['road', 'trade'] },
  { id: 'woodseller', name: 'Wood and hay seller', group: 'trade', sv: 2400, svFrom: 'largetown' },

  // homes (counted from the households; see homes())
];

// Names for the places that get them, and for the settlement and its lord.
const HMA_NAMES = {
  prefixes: ['Ash', 'Oak', 'Elm', 'Thorn', 'Bram', 'Brad', 'Brom', 'Cold', 'Wal', 'Ald', 'Stan', 'Ox', 'Bar', 'Mar', 'Wolf',
    'Hart', 'Raven', 'Fern', 'Hazel', 'Whit', 'Black', 'Red', 'Green', 'Lang', 'Mid', 'North', 'South', 'East', 'West', 'High',
    'Shep', 'Kirk', 'Cran', 'Alder', 'Wil', 'Har', 'Hol', 'Wyn', 'Dun', 'Rush', 'Lea', 'Sedge', 'Bur', 'Chal', 'Hen', 'Cot'],
  suffixes: {
    any: ['ton', 'ham', 'by', 'ley', 'worth', 'stead', 'field', 'thorpe', 'cote', 'bury'],
    river: ['ford', 'bridge', 'wick', 'ey', 'bourne'], coast: ['mouth', 'haven', 'wick', 'sea', 'strand'],
    hills: ['don', 'combe', 'hope', 'ridge', 'low'], forest: ['hurst', 'wood', 'holt', 'den', 'shaw'],
    crossroads: ['gate', 'stow', 'well', 'cross'], farmland: ['field', 'ham', 'thorpe', 'well']
  },
  saints: ['St Mary', 'St Peter', 'St Michael', 'St Andrew', 'St Nicholas', 'St Margaret', 'St Lawrence', 'All Saints', 'Holy Trinity',
    'St Giles', 'St Botolph', 'St Martin', 'St John the Baptist', 'St Helen', 'St Leonard', 'St Bartholomew', 'St Edmund', 'St Swithun'],
  lords: ['Sir Hugh', 'Sir Walter', 'Sir Robert', 'Sir Geoffrey', 'Sir Ralph', 'Sir Roger', 'Sir William', 'Sir Richard', 'Sir Gilbert',
    'Sir Simon', 'Sir Baldwin', 'Sir Alan', 'Lady Matilda', 'Lady Isabel', 'Lady Alice', 'Sir Payn', 'Sir Bertram', 'Sir Osbert'],
  inns: ['The Red Lion', 'The White Hart', 'The Green Man', 'The Bell', 'The Plough', 'The Wheatsheaf', 'The Black Bull', 'The Swan',
    'The Rose and Crown', 'The Cock', 'The Star', 'The Saracen\'s Head', 'The Chequers', 'The Bear', 'The Angel', 'The Mitre',
    'The Three Tuns', 'The Pilgrim', 'The Boar\'s Head', 'The Crossed Keys', 'The Ship', 'The Hart and Hounds', 'The Lamb', 'The Woolpack',
    'The Fleece', 'The Sun', 'The Half Moon', 'The Eagle', 'The Falcon', 'The Old Oak']
};

// Who lives there, as shares of the people. Shares wobble a little from town to town.
const HMA_PEOPLE = {
  rural: [['Villeins: unfree tenants who hold land and owe the lord work', 45], ['Cottars: cottagers with little or no land, who hire out', 33],
    ['Freeholders', 9], ['Craftsfolk', 7], ['The lord\'s household and servants', 4], ['Clergy', 2]],
  town: [['Craftsfolk, their journeymen and apprentices', 34], ['Laborers, carters and servants', 28], ['Burgesses: freemen who hold a town plot', 14],
    ['The poor and beggars', 10], ['Merchants and their households', 6], ['Clergy, monks and friars', 5], ['Nobles, knights and their households', 3]]
};

const STYLES = {
  hma: {
    label: 'High Middle Ages', years: 'c. 1000 to 1300',
    text: 'Feudal Europe at its height: manors and open fields, new chartered towns, stone castles and churches, guilds and fairs.',
    sizes: HMA_SIZES, locations: HMA_LOCATIONS, locationWeights: HMA_LOCATION_WEIGHTS, economies: HMA_ECONOMIES, lordships: HMA_LORDSHIPS,
    buildings: HMA_BUILDINGS, names: HMA_NAMES, details: HMA_DETAILS, whereV3: HMA_WHERE_V3, unique: HMA_UNIQUE, people: HMA_PEOPLE, household: 4.5
  }
};

// ================================================================================================================
// Theme: Low Fantasy
// ================================================================================================================
const LOW_BUILDINGS = [
  { id: 'cunning_folk', name: 'Cunning folk', plural: 'Cunning folk', group: 'uncanny', at: [0.25, 0.45, 0.5, [0.6, 1, 2], [0.8, 2, 4]],
    notes: ['A cunning woman sells charms, love philtres and herb cures. Most do nothing; a few truly work.',
      'An old man finds lost things and lifts curses, for a price. The priest preaches against him; half the parish visits him anyway.',
      'A herb wife who birthed half the village. Some say she can turn a fever or call one down.'] },
  { id: 'relic', name: 'Wonder-working relic', group: 'uncanny', at: [0.05, 0.12, 0.25, 0.35, 0.6], with: ['parish_church', 'chapel', 'priory', 'cathedral'],
    notes: ['A saint\'s finger bone in a silver case. Pilgrims come to be healed, and now and then one is.',
      'A statue of the Virgin said to weep before a death in the parish.',
      'A spring in the churchyard whose water is said to cure blindness. Once in a long while, it does.'] },
  { id: 'alchemist', name: 'Alchemist', group: 'uncanny', at: [0, 0, 0.15, 0.45, [0.9, 1, 2]],
    notes: ['Mostly fumes and debts, but a handful of his tinctures really heal.', 'Works for a rich patron on the secret of gold; sells true potions on the side.'] },
  { id: 'hedge_wizard', name: 'Hedge wizard', group: 'uncanny', at: [0, 0.02, 0.08, 0.2, [0.5, 1, 2]],
    notes: ['One of the few in the realm who can cast true spells. Feared, courted and watched by the church.',
      'A scholar of the old arts with a real spellbook, living quietly under a lord\'s protection.'] },
  { id: 'standing_stones', name: 'Standing stones', group: 'uncanny', at: [0.2, 0.2, 0.08, 0, 0], noCount: true,
    notes: ['An old ring of stones in the fields. Folk leave offerings there and will not cross it after dark.'] },
  { id: 'barrow', name: 'Old barrow', group: 'uncanny', at: [0.15, 0.15, 0.1, 0.05, 0],
    notes: ['A grassy burial mound from before the faith came. Lights are seen on it on certain nights.'] },
  { id: 'haunted_ruin', name: 'Haunted ruin', group: 'uncanny', at: [0.05, 0.1, 0.15, 0.2, 0.3],
    notes: ['A burned house where a family died; no one will build on the plot.', 'An old chapel left to rot after a murder at its altar.', 'A ruined tower older than the town. Its owner is long dead, or should be.'] },
  { id: 'bounty', name: 'Bounty notices', group: 'uncanny', at: [0, 0.1, 0.3, 0.4, 0.5], noCount: true,
    notes: ['The bailiff pays for wolves\' heads, and lately for stranger things.'] },
  { id: 'old_shrine', name: 'Shrine of the old gods', plural: 'Shrines of the old gods', group: 'uncanny', at: [0.1, 0.1, 0.05, 0.1, 0.15],
    notes: ['Hidden in the woods and still visited in secret, especially by women in childbirth.'] },
  { id: 'strangers', name: 'Strangers\' houses', group: 'uncanny', at: [0, 0, 0, 0.1, 0.35],
    notes: ['A few households of dwarves, rare folk here, who keep to themselves and their forges.', 'An elf trader and her kin. Children follow them in the street.'] },
  { id: 'witch_finders', name: 'Witch-finders\' house', group: 'uncanny', at: [0, 0, 0, 0.05, 0.2], notes: ['Hunters of sorcery with a bishop\'s license, more feared than the sorcerers.'] }
];

// What magic is like in this town (version 2 on; version 1 towns show the theme's text).
const LOW_MAGIC = [
  'Magic is rare here and spoken of in whispers. Most folk have never seen a true spell.',
  'The priest is said to have healed a dying child with a prayer. Nobody has seen him do it since.',
  'Folk hang iron over their doors and salt their thresholds. Whether it works, nobody knows, but nobody stops.',
  'A wizard passed through a generation ago. The old folk still argue about what he did.',
  'Strange lights are seen out in the wild some nights, and sensible people stay indoors.',
  'The church preaches that sorcery is the devil\'s work, and a woman was tried as a witch last year.',
  'Charms and blessings are everywhere; true magic is not. A wandering astrologer is the nearest thing to a mage most have met.',
  'Monsters are tales for children here, until every few winters someone is found torn apart in the fields.'
];

const THEMES = {
  low: {
    label: 'Low Fantasy',
    text: 'The world is mostly as history had it. Magic is real but rare, feared and half-believed; most folk never see a true spell. ' +
      'Miracles happen now and then. Non-humans are rare and treated as strangers. Monsters live in the wild places, not on the roads.',
    buildings: LOW_BUILDINGS, magic: LOW_MAGIC
  }
};

// ================================================================================================================
// Building a town
// ================================================================================================================
// The parts of a town that can be rolled again on their own. A reroll of a part draws that part's streams with a
// counter added (key~1, key~2...), so a town with no rerolls rolls exactly as before.
const PARTS = ['name', 'where', 'economy', 'lordship', 'people', ...Object.keys(GROUPS), 'magic']; // add new parts at the end
const NAME_PART = { inn: 'food', church: 'religion', saint: 'lordship' }; // which part's reroll gives new names of each kind
function cleanRerolls(r) {
  const out = {};
  if (typeof r === 'string') r = Object.fromEntries(r.split(',').map((x) => /^([a-z]+)(\d+)$/.exec(x)).filter(Boolean).map((m) => [m[1], m[2]]));
  for (const part of PARTS) { const n = parseInt(r && r[part], 10); if (n > 0) out[part] = n; }
  return out;
}
const rerollText = (r) => PARTS.filter((k) => r[k]).map((k) => k + r[k]).join(',');

function toParams(opts = {}) {
  const v = Math.max(1, Math.min(VERSION, parseInt(opts.version, 10) || VERSION));
  const style = STYLES[opts.style] ? opts.style : 'hma';
  const theme = THEMES[opts.theme] ? opts.theme : 'low';
  const S = STYLES[style];
  // a choice is 'any' or one or more keys joined by '-' in table order ('village-smalltown'); all of them is 'any'
  const choice = (val, table) => {
    if (!val || val === 'any') return 'any';
    const list = Array.isArray(val) ? val : String(val).split('-');
    const keys = Object.keys(table).filter((k) => list.includes(k));
    return !keys.length || keys.length === Object.keys(table).length ? 'any' : keys.join('-');
  };
  let size = choice(opts.size, S.sizes);
  let location = choice(opts.location, S.locations);
  const economy = choice(opts.economy, S.economies);
  // several picks in one choice came with version 4
  if (v < 4 && [size, location, economy].some((x) => x.includes('-'))) return toParams(Object.assign({}, opts, { version: 4 }));
  // versions 1 to 3: a picked economy wins, and a location or size it does not fit moves to one it does.
  // Version 4 on lets any mix through (see build).
  if (v < 4 && economy !== 'any') {
    const e = S.economies[economy];
    if (location !== 'any' && !e.where.includes(location)) location = e.prefer;
    const order = Object.keys(S.sizes);
    if (e.from && size !== 'any' && order.indexOf(size) < order.indexOf(e.from)) size = e.from;
  }
  const seed = String(opts.seed || '').trim() || newSeed();
  return { v, style, theme, size, location, economy, seed, rerolls: cleanRerolls(opts.rerolls) };
}

// How many of a building, from its `at` and `sv` rules.
function count(b, ctx) {
  if (b.needs && !b.needs.some((t) => ctx.tags.has(t))) return 0;
  if (b.not && b.not.some((t) => ctx.tags.has(t))) return 0;
  if (b.with && !b.with.some((id) => ctx.built[id])) return 0;
  if (b.unless && ctx.built[b.unless]) return 0;
  if (ctx.ban.has(b.id)) return 0;
  const rnd = ctx.stream('b:' + b.id, b.group);
  let n = 0;
  const a = b.at && b.at[ctx.sizeIndex];
  if (a) {
    const [chance, lo, hi] = Array.isArray(a) ? a : [a, 1, 1];
    if (rnd() < chance) n = between(rnd, lo, hi);
  }
  if (b.sv && ctx.sizeIndex >= ctx.sizeOrder.indexOf(b.svFrom || 'smalltown')) {
    let boost = 1;
    for (const [tag, f] of Object.entries(b.boost || {})) if (ctx.tags.has(tag)) boost *= f;
    const want = ctx.population / b.sv * boost * (0.75 + 0.5 * rnd());
    let k = Math.floor(want);
    if (rnd() < want - k) k++;
    n = Math.max(n, k);
  }
  if (ctx.force.has(b.id)) n = Math.max(n, 1);
  return n;
}

// "Water mill" -> "Water mills"; names already plural ("Salt pans") stay as they are
function plural(b) {
  if (b.plural) return b.plural;
  const n = b.name;
  if (/s$/.test(n)) return n;
  if (/(ch|sh|x)$/.test(n)) return n + 'es';
  if (/[^aeiou]y$/.test(n)) return n.slice(0, -1) + 'ies';
  return n + 's';
}

function describe(b, n, ctx) {
  const rnd = ctx.stream('n:' + b.id, b.group);
  const item = { id: b.id, name: n === 1 || b.noCount ? b.name : plural(b), count: n, noCount: !!b.noCount };
  if (b.gates) {
    const gates = { smalltown: [2, 3], largetown: [3, 5], city: [4, 8] }[ctx.sizeKey] || [2, 3];
    const stone = ctx.sizeKey !== 'smalltown' || rnd() < 0.4;
    item.note = `${stone ? 'Stone walls' : 'A ditch, bank and timber palisade'} with ${between(rnd, gates[0], gates[1])} gates, shut at curfew.`;
  } else if (b.notes) item.note = pick(rnd, b.notes);
  if (b.named) {
    const list = b.named === 'church' ? ctx.names.saints.map((s) => s + '\'s') : ctx.names.inns;
    const shown = Math.min(n, 6);
    item.names = [];
    for (let i = 0; i < shown; i++) item.names.push(ctx.takeName(b.named, list));
  }
  if (b.group === 'uncanny') item.uncanny = true;
  // in a unique town, the places that come from the misfit economy (fishing boats in the hills) are marked
  if (ctx.unique && b.needs && b.needs.some((t) => ctx.economyTags.includes(t) && !ctx.locationTags.includes(t))) item.unique = true;
  return item;
}

function homes(ctx) {
  const rnd = ctx.stream('homes', 'homes');
  const h = ctx.households;
  if (ctx.sizeIndex <= 1) {
    const villeins = Math.round(h * (0.45 + 0.15 * rnd()));
    return [
      { id: 'farmhouses', name: 'Villein farmhouses', count: villeins, note: 'Longhouses with a croft and toft behind; strips in the open fields.' },
      { id: 'cottages', name: 'Cottars\' cottages', count: Math.max(1, h - villeins), note: 'One-room cottages with a garden plot.' }
    ];
  }
  const burgage = Math.round(h * (0.5 + 0.15 * rnd()));
  const out = [{ id: 'burgage', name: 'Burgage houses', count: burgage, note: 'Narrow plots on the streets: shop in front, home above, yard behind.' }];
  if (ctx.sizeIndex >= 3) {
    const stone = Math.max(1, Math.round(ctx.population / (700 + 300 * rnd())));
    out.push({ id: 'stone_houses', name: 'Merchants\' stone houses', count: stone, note: 'Stone undercrofts for goods, the hall above.' });
  }
  out.push({ id: 'tenements', name: 'Cottages and rented rooms', count: Math.max(1, h - burgage), note: 'Laborers and the poor, in back lanes and outside the gates.' });
  return out;
}

function people(ctx) {
  const rnd = ctx.stream('people', 'people');
  const table = ctx.sizeIndex <= 1 ? ctx.style.people.rural : ctx.style.people.town;
  const shares = table.map(([label, w]) => [label, w * (0.8 + 0.4 * rnd())]);
  const total = shares.reduce((t, s) => t + s[1], 0);
  if (ctx.v < 3) return shares.map(([label, w]) => ({ label, count: Math.round(ctx.population * w / total) })).filter((x) => x.count > 0);
  // version 3 on: the rows add up to the population exactly (largest remainders get the leftover people)
  const exact = shares.map(([label, w]) => ({ label, x: ctx.population * w / total }));
  const rows = exact.map((e) => ({ label: e.label, count: Math.floor(e.x) }));
  let left = ctx.population - rows.reduce((t, x) => t + x.count, 0);
  const order = exact.map((e, i) => [e.x - Math.floor(e.x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k++, left--) rows[order[k % order.length][1]].count++;
  return rows.filter((x) => x.count > 0);
}

function townName(ctx) {
  const rnd = ctx.stream('name', 'name');
  const n = ctx.names;
  const own = n.suffixes[ctx.nameLocationKey] || [];
  const suffix = rnd() < 0.5 && own.length ? pick(rnd, own) : pick(rnd, n.suffixes.any);
  let prefix = pick(rnd, n.prefixes);
  if (prefix.toLowerCase().endsWith(suffix[0])) prefix = prefix.slice(0, -1); // Ashham -> Asham
  let name = prefix + suffix;
  const extra = rnd();
  if (ctx.sizeKey === 'smalltown' && extra < 0.15) name = 'Market ' + name;
  else if (ctx.sizeIndex <= 1 && extra < 0.1) name = pick(rnd, ['Great ', 'Little ', 'Upper ', 'Nether ']) + name;
  return name;
}

function build(opts = {}) {
  const p = toParams(opts);
  const style = STYLES[p.style];
  const theme = THEMES[p.theme];
  const sizeOrder = Object.keys(style.sizes);
  const v4 = p.v >= 4;
  const among = (val, keys) => (val === 'any' ? keys : keys.filter((k) => val.split('-').includes(k)));
  const econPicks = among(p.economy, Object.keys(style.economies));
  const econFits = (k, loc, si) => { const e = style.economies[k]; return (!loc || e.where.includes(loc)) && (!e.from || si >= sizeOrder.indexOf(e.from)); };
  const pickedEconomy = !v4 && p.economy !== 'any' ? style.economies[p.economy] : null;
  const fromSize = pickedEconomy && pickedEconomy.from ? sizeOrder.indexOf(pickedEconomy.from) : 0;
  let sizeKey;
  if (v4) { // version 4: a random size among those picked, preferring ones some picked economy fits
    const picked = among(p.size, sizeOrder);
    const fit = picked.filter((k) => econPicks.some((e) => econFits(e, null, sizeOrder.indexOf(k))));
    sizeKey = weighted(stream(p.seed, 'size'), (fit.length ? fit : picked).map((k) => [k, style.sizes[k].weight]));
  } else {
    sizeKey = p.size !== 'any' ? p.size
      : weighted(stream(p.seed, 'size'), sizeOrder.filter((k, i) => i >= fromSize).map((k) => [k, style.sizes[k].weight]));
  }
  const size = style.sizes[sizeKey];
  const sizeIndex = sizeOrder.indexOf(sizeKey);
  const big = sizeIndex >= 2;

  // population: anywhere in the size's range, leaning to the small end, as real towns did
  const pr = stream(p.seed, 'population');
  const population = Math.round(size.pop[0] + (size.pop[1] - size.pop[0]) * Math.pow(pr(), 1.6));
  const households = Math.max(3, Math.round(population / style.household));

  // where it sits
  const part = (key, name) => (p.rerolls[name] ? key + '~' + p.rerolls[name] : key);
  const lr = stream(p.seed, part('location', 'where'));
  const lw = style.locationWeights[big ? 'big' : 'small'];
  let fits, locationKey;
  if (v4) { // version 4: a random location among those picked, preferring ones some picked economy fits
    const picked = among(p.location, Object.keys(lw));
    const fit = picked.filter((k) => econPicks.some((e) => econFits(e, k, sizeIndex)));
    fits = (fit.length ? fit : picked).map((k) => [k, lw[k]]);
    locationKey = weighted(lr, fits);
  } else {
    fits = Object.keys(lw).filter((k) => !pickedEconomy || pickedEconomy.where.includes(k)).map((k) => [k, lw[k]]);
    const rolledLocation = weighted(lr, fits); // drawn even when the page picks one, so the rest of the dice stay in step
    locationKey = p.location !== 'any' ? p.location : rolledLocation;
  }
  const location = style.locations[locationKey];
  // the name keeps the ending of the place it was first given, so rerolling where it sits does not rename it
  const nameLocationKey = p.rerolls.where && (v4 ? fits.length > 1 : p.location === 'any') ? weighted(stream(p.seed, 'location'), fits) : locationKey;
  const tags = new Set(location.tags);
  // version 2 on: a varied detail for where it sits (from its own stream, so the dice above stay as they were)
  const detail = (key, list) => {
    const ok = (list || []).filter((d) => !d.only || d.only === (big ? 'big' : 'small'));
    return p.v >= 2 && ok.length ? pick(stream(p.seed, part('detail:' + key, key)), ok) : null;
  };
  const whereList = p.v >= 3 && style.whereV3 ? style.whereV3[locationKey] : style.details && style.details.where[locationKey];
  let whereDetail = detail('where', whereList) || { label: location.label, text: location.text };
  if (whereDetail.text.includes('{size}')) { // name the place by its size: "The village sits..."
    const t = whereDetail.text.split('{size}').join(size.word || size.label.toLowerCase());
    whereDetail = Object.assign({}, whereDetail, { text: t[0].toUpperCase() + t.slice(1) });
  }
  for (const t of whereDetail.tags || []) tags.add(t);
  if (big || lr() < 0.4) tags.add('road');
  if (!tags.has('river') && lr() < 0.5) tags.add('stream');

  // what it lives on
  const er = stream(p.seed, part('economy', 'economy'));
  const economies = Object.keys(style.economies).filter((k) => {
    const e = style.economies[k];
    return e.where.includes(locationKey) && (!e.from || sizeIndex >= sizeOrder.indexOf(e.from));
  });
  let economyKey, unique = false;
  if (v4) { // version 4: a random economy among those picked that fits; if none fits, the misfit stands (a unique place)
    const fit = econPicks.filter((k) => econFits(k, locationKey, sizeIndex));
    if (p.v >= 5) {
      // version 5: an economy too big for the place's size (cloth in a hamlet) is fine as it is; only one that does not
      // fit where the place sits makes it unique
      const near = econPicks.filter((k) => style.economies[k].where.includes(locationKey));
      economyKey = pick(er, fit.length ? fit : near.length ? near : econPicks);
      unique = !style.economies[economyKey].where.includes(locationKey);
    } else {
      unique = !fit.length;
      economyKey = pick(er, fit.length ? fit : econPicks);
    }
  } else {
    const rolledEconomy = pick(er, economies);
    economyKey = p.economy !== 'any' ? p.economy : rolledEconomy;
  }
  const economy = style.economies[economyKey];
  for (const t of economy.tags) tags.add(t);
  // version 5 on: a unique place has its own lines for the four summary parts, in place of the usual ones
  const uniqueLines = p.v >= 5 && unique && style.unique && style.unique[economyKey] ? style.unique[economyKey][locationKey] : null;
  const sizeWord = (t) => { const x = t.split('{size}').join(size.word || size.label.toLowerCase()); return x[0].toUpperCase() + x.slice(1); };
  if (uniqueLines) {
    for (const t of whereDetail.tags || []) if (!location.tags.includes(t)) tags.delete(t);
    whereDetail = { label: uniqueLines.where.label, text: sizeWord(uniqueLines.where.text) };
  }

  const ctx = {
    v: p.v, seed: p.seed, style, sizeKey, sizeIndex, sizeOrder, population, households, locationKey, nameLocationKey, tags,
    unique, uniqueLines: !!uniqueLines, economyTags: economy.tags, locationTags: location.tags,
    names: style.names, built: {}, force: new Set(whereDetail.force || []), ban: new Set(whereDetail.ban || []), stream: (key, name) => stream(p.seed, part(key, name))
  };
  const used = {};
  ctx.takeName = (kind, list) => { // a fresh name each time, until the list runs out
    used[kind] = used[kind] || shuffle(stream(p.seed, part('names:' + kind, NAME_PART[kind])), list);
    return used[kind].shift() || pick(stream(p.seed, part('names:' + kind + ':more', NAME_PART[kind])), list);
  };

  // who holds it
  const hr = stream(p.seed, part('lordship', 'lordship'));
  const lordships = Object.keys(style.lordships).filter((k) => style.lordships[k].sizes.includes(sizeKey));
  const lordshipKey = weighted(hr, lordships.map((k) => [k, style.lordships[k].weight]));
  const lordship = style.lordships[lordshipKey];
  if (!uniqueLines && lordship.force && (!lordship.forceFrom || sizeIndex >= sizeOrder.indexOf(lordship.forceFrom))) for (const id of lordship.force) ctx.force.add(id);
  const name = townName(ctx);
  const lord = pick(hr, style.names.lords) + ' of ' + name;
  const lordSaint = ctx.takeName('saint', style.names.saints);
  const lordshipLine = detail('lordship', style.details && style.details.lordship[lordshipKey]) || lordship.text;
  const lordshipText = uniqueLines ? sizeWord(uniqueLines.lordship.text) : lordshipLine.replace('{lord}', lord).replace('{saint}', lordSaint);
  const lordshipLabel = uniqueLines ? uniqueLines.lordship.label : lordship.label;
  const economyText = uniqueLines ? sizeWord(uniqueLines.economy) : detail('economy', style.details && style.details.economy[economyKey]) || economy.text;
  const magic = uniqueLines ? sizeWord(uniqueLines.magic) : detail('magic', theme.magic) || theme.text;

  // the places, style first, then theme
  const groups = {};
  for (const g of Object.keys(GROUPS)) groups[g] = [];
  for (const b of [...style.buildings, ...theme.buildings]) {
    if (!inVersion(b, p.v)) continue;
    const n = count(b, ctx);
    if (!n) continue;
    ctx.built[b.id] = n;
    groups[b.group].push(describe(b, n, ctx));
  }
  groups.homes = homes(ctx);

  const o = {
    version: p.v, seed: p.seed, p, style: p.style, styleLabel: style.label, theme: p.theme, themeLabel: theme.label,
    name, size: { key: sizeKey, label: size.label, text: size.text }, population, households,
    location: { key: locationKey, label: whereDetail.label, text: whereDetail.text },
    economy: { key: economyKey, label: economy.label, text: economyText }, unique,
    lordship: { key: lordshipKey, label: lordshipLabel, text: lordshipText }, uniqueLines: !!uniqueLines,
    magic,
    people: people(ctx),
    groups: Object.keys(GROUPS).filter((g) => groups[g].length).map((g) => ({ key: g, label: GROUPS[g], items: groups[g] }))
  };
  o.places = o.groups.reduce((t, g) => t + g.items.filter((i) => g.key !== 'homes').length, 0);
  o.code = code(o.p);
  o.link = linkHash(o.p);
  return o;
}

// ---------- codes and links ----------
// A town code: T<version>.<style>.<theme>.<size>.<seed>. The seed is everything after the fourth dot.
// Rerolled parts follow the seed after a ~ (T1.hma.low.any.k3x9pq~food2,name1). A seed that holds a ~ itself gets a
// closing ~ even with no rerolls, so the code always reads back the same.
// A picked location or economy joins the size part: T1.hma.low.any+coast+fishing.k3x9pq.
function code(p) {
  const r = rerollText(p.rerolls || {});
  const where = (p.location && p.location !== 'any') || (p.economy && p.economy !== 'any') ? `+${p.location || 'any'}+${p.economy || 'any'}` : '';
  return `T${p.v}.${p.style}.${p.theme}.${p.size}${where}.${p.seed}` + (r || p.seed.includes('~') ? '~' + r : '');
}
function parseCode(text) {
  const m = /^T(\d+)\.([a-z]+)\.([a-z]+)\.([a-z-]+)(?:\+([a-z-]+)\+([a-z-]+))?\.(.+)$/.exec(String(text || '').trim());
  if (!m) return null;
  const v = parseInt(m[1], 10);
  if (v < 1 || v > VERSION) return { tooNew: true, version: v };
  let seed = m[7], rerolls = {};
  const cut = seed.lastIndexOf('~');
  if (cut >= 0 && /^([a-z]+\d+(,[a-z]+\d+)*)?$/.test(seed.slice(cut + 1))) { rerolls = cleanRerolls(seed.slice(cut + 1)); seed = seed.slice(0, cut); }
  return { version: v, style: m[2], theme: m[3], size: m[4], location: m[5] || 'any', economy: m[6] || 'any', seed, rerolls };
}
function linkHash(p) {
  const q = { v: p.v, style: p.style, theme: p.theme, size: p.size };
  if (p.location && p.location !== 'any') q.loc = p.location;
  if (p.economy && p.economy !== 'any') q.econ = p.economy;
  q.s = p.seed;
  const r = rerollText(p.rerolls || {});
  if (r) q.r = r;
  return '#' + new URLSearchParams(q).toString();
}
function parseLink(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (!q.get('s')) return null;
  const v = parseInt(q.get('v'), 10) || 1;
  if (v > VERSION) return { tooNew: true, version: v };
  return { version: v, style: q.get('style'), theme: q.get('theme'), size: q.get('size'), location: q.get('loc') || 'any', economy: q.get('econ') || 'any', seed: q.get('s'), rerolls: q.get('r') || {} };
}

// Roll one part of a town again; the rest stays as it was. Parts that hang on it follow it: a new place to sit can
// bring a bridge or a harbor, and a new lord can bring or take away a manor house.
function reroll(o, part) {
  if (!PARTS.includes(part)) throw new Error('Unknown part: ' + part);
  const rerolls = Object.assign({}, o.p.rerolls);
  rerolls[part] = (rerolls[part] || 0) + 1;
  return build(Object.assign({}, o.p, { version: o.p.v, rerolls }));
}

// ---------- the town as notes ----------
function markdown(o, url) {
  const about = o.version >= 3 ? '' : 'about ';
  const lines = [`# ${o.name}`, '', `*${o.size.label} of ${about}${o.population.toLocaleString('en-US')} people (${o.households.toLocaleString('en-US')} households). ${o.styleLabel}, ${o.themeLabel}.*`, ''];
  lines.push(`- **Where:** ${o.location.label}. ${o.location.text}`);
  lines.push(`- **Lives on:** ${o.economy.label}. ${o.economy.text}`);
  lines.push(`- **Held by:** ${o.lordship.label}. ${o.lordship.text}`);
  lines.push(`- **Magic:** ${o.magic}`, '');
  lines.push('## People', '');
  for (const x of o.people) lines.push(`- ${x.label}: ${about}${x.count.toLocaleString('en-US')}`);
  for (const g of o.groups) {
    lines.push('', `## ${g.label}`, '');
    for (const i of g.items) {
      let line = `- ${i.name}${i.noCount ? '' : ` (${i.count.toLocaleString('en-US')})`}`;
      const bits = [];
      if (i.names && i.names.length) bits.push(i.names.join(', ') + (i.count > i.names.length ? ' and others.' : '.'));
      if (i.note) bits.push(i.note);
      if (bits.length) line += ': ' + bits.join(' ');
      lines.push(line);
    }
  }
  lines.push('', `Town ${o.code}${url ? ` (${url})` : ''}`);
  return lines.join('\n');
}

const api = { version: VERSION, STYLES, THEMES, GROUPS, PARTS, build, reroll, code, parseCode, linkHash, parseLink, markdown, toParams, newSeed };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Town = api;
})(typeof window !== 'undefined' ? window : this);
