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

const VERSION = 7; // the newest generator version
// Version history (each one keeps building its old towns exactly):
// 1 (2026-12-20): first release.
// 2 (2026-12-20): varied details for Where, Lives on, Held by and Magic (DETAILS tables, MAGIC lists).
// 3 (2026-12-20): 30 Where lines per location, geography only, naming the place by its size (HMA_WHERE_V3);
//   the People rows add up to the population exactly, and the notes drop "about".
// 4 (2026-12-20): Size, Location and Economy take several picks ('village-smalltown'), one chosen at random; a
//   location or economy that does not fit is allowed (o.unique) instead of being moved.
// 5 (2026-12-20): unique places get their own Where, Lives on, Held by and Magic (HMA_UNIQUE).
// 6 (2026-12-21): the Early Middle Ages style (ema), with ages (Settlement, Conversion, Viking and burh), Norse places
//   and the fens. High Middle Ages towns build as in version 5.
// 7 (2026-12-23): the Late Middle Ages style (lma), with ages (Famine, Plague, Recovery). Older styles build as in 6.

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

// ================================================================================================================
// Style: Early Middle Ages (version 6 on)
// ================================================================================================================
// Brief: docs/styles/early-middle-ages.md (approved by Nick 2026-12-21). Tables from the review sheets in project files
// (town/ema-*-drafts.csv), approved 2026-12-21. Every entry may carry `ages`: the ages it belongs to (all when left out).
const EMA_AGES = {
  settlement: { label: 'Settlement age', years: 'c. 475 to 600', weight: 25, text: 'Pagan settlers among the Roman ruins: hamlets of halls and sunken huts, no churches, no coins.' },
  conversion: { label: 'Conversion age', years: 'c. 600 to 800', weight: 35, text: 'Minsters and royal halls, trading places on the coasts, the first silver coins.' },
  viking: { label: 'Viking and burh age', years: 'c. 800 to 1000', weight: 40, text: 'Viking raids and Norse settlers, walled burhs with mints and markets, the first villages and open fields.' }
};
const EMA_ECONOMY_TEXT = {
  farming: ["Barley, oats and rye from the infields, and cattle on the common.", "Every family grows grain, keeps a cow and fattens a pig; there is little to sell and little need to.", "The harvest feeds the {size} and the lord's food rent, with a little left over in a good year.", "The plough oxen are the {size}'s greatest treasure, shared between neighbors at ploughing time."],
  herding: ["Cattle and sheep graze the uplands in summer and come down to the byres in winter.", "Wealth here is counted in cattle, and a feud over a stolen heifer can last a generation.", "Herders drive the flocks to the high pastures each spring and live in shielings until autumn."],
  fishing: ["Fish weirs and eel traps; some rents are paid in eels by the thousand.", "The boats go out at dawn and the catch is smoked over the hearth.", "Herring in season, eels all year, and seals and wildfowl when the fish fail."],
  woodland: ["Timber, charcoal, honey and wax, and pigs fattened on the acorns.", "Pigs by the hundred root in the woods, and the lord counts the woods by how many pigs the woods can feed.", "Woodcutters and charcoal burners work the woods, and carts of timber go to the halls and the burhs."],
  iron: ["Bog ore dug from the marshes and smelted in clay furnaces in the woods.", "The smiths of the {size} are famous, and lords send for their blades.", "Slag heaps grow beside the bloomeries, and the charcoal burners can hardly keep up."],
  salt: ["Brine boiled in lead pans over wood fires; the salt pays the rent.", "Salt goes out by pack-horse on the saltways to every hall within a week's ride.", "The brine spring belongs to the king, who leases the right to boil the salt."],
  trade: ["Ships from Frisia and the Rhineland bring wine, pots and quernstones, and leave with wool, hides and tin.", "Merchants come from across the sea and pay the king's toll on every cargo.", "Furs, walrus ivory and amber from the north are traded here for silver and fine cloth.", "Silver pennies change hands at the market, and the moneyer is the richest man in the {size}."],
  rents: ["Food rents from every farm for miles around come here: bread, ale, cheese, honey, cattle and pigs.", "The king's household arrives each winter and eats the year's food rent in a month.", "Tribute flows in to the hall from a dozen hamlets, and the lord feeds a hundred spearmen on the tribute."],
  raiding: ["The boats go raiding each summer, and come back with silver, cattle and captives to ransom.", "Neighbors pay tribute to be left alone, and the {size} grows rich on the payments.", "Half the men are away on the whale-road every summer, and the women run the farms."],
};
const EMA_LORDSHIP_TEXT = {
  warband: ["{lord} and a band of sworn spearmen hold the {size} by the sword, and the farmers feed the hall in return for protection.", "{lord} led the first boats up the river two generations ago; the household still tells the tale at every feast.", "{lord} is a petty king in all but name, and takes tribute from every farm within a day's ride."],
  thegn: ["{lord} holds the {size} as a thegn of the king, by a charter written in a book.", "{lord} rose from a ceorl's son to a thegn, and built the bell-house and gate to prove the rank.", "{lord} holds five hides here and rides to the king's hall each Easter to sit in council."],
  king: ["The {size} belongs to the king. A reeve gathers the food rent, and the king's household eats the food rent on the spot when the court passes through.", "The king stays at the hall for a few weeks each year; the rest of the year the reeve rules.", "The king's reeve runs the {size} and answers for every cow and every sheaf."],
  minster: ["The {size} was given to the minster of {saint} by a dying king, and the minster's reeve collects the rents.", "The abbess of {saint}'s minster holds the {size}; the abbess is the king's kinswoman, and nobody crosses her.", "The clergy of {saint} hold the {size} and are gentler landlords than most, but strict about tithes."],
  ealdorman: ["The {size} is one of many estates of the ealdorman, who rules the shire for the king and is never seen here; the reeve runs the {size}.", "The ealdorman's steward rides in twice a year to count the herds.", "The ealdorman holds the {size} and lends the hall to whichever thegn pleases the ealdorman most."],
  jarl: ["{lord}, a Norse hold, took the {size} by the sword and shares out the land among the crew.", "{lord} is a jarl who settled here with the army and now farms like everyone else, under the law of the Danes.", "The {size} answers to {lord} and the wapentake court; English and Norse neighbors marry and quarrel in equal measure."],
  wic: ["A king's reeve keeps the peace on the beach and takes a toll on every ship that lands.", "The wic belongs to the king, who protects foreign traders in return for a share of every sale.", "The wic sits on the edge of two kingdoms, and both kings' reeves claim the toll."],
  burh: ["The king built the burh to hold back the raiders. A port-reeve rules the streets, and the landholders of the shire owe men for the walls.", "The burh was a Roman town once; the king had the old walls patched and the streets laid out again.", "Æthelflæd raised the burh in a single summer, and the burh has stood every attack since."],
  norse_burh: ["One of the boroughs of the Danes: the army's jarls rule the {size}, and lawmen keep the law of the Danes.", "The {size} changed hands three times in a lifetime, between English kings and Norse jarls; the coins carry whichever name is in power.", "Norse kings rule the {size} and mint their own pennies, with a raven on one side and a cross on the other."],
};
const EMA_LORDSHIP_LABELS = {"warband": "A war-leader's household", "thegn": "A thegn's estate", "king": "The king's estate", "minster": "The minster's land", "ealdorman": "An ealdorman's estate", "jarl": "A Norse jarl or hold", "wic": "A king's trading place", "burh": "A king's burh", "norse_burh": "A Norse borough"};
const EMA_LOW_MAGIC = [
  {text: "Elves are blamed for every sudden pain, and the {size}'s charm-book has a cure for elf-shot."},
  {text: "The barrows on the hill belong to the old kings, and nobody walks on the barrows after dark."},
  {text: "Folk say giants built the stone ruins nearby, and that the giants are only sleeping."},
  {text: "A cunning woman reads the weather and the harvest in the flight of birds, and is right more often than not."},
  {text: "The old gods are close here: offerings hang in the sacred grove, and some say the offerings are taken.", ages: ["settlement"]},
  {text: "A wandering singer tells of a dragon in the north, and two of the young men have gone to look for the dragon.", ages: ["settlement"]},
  {text: "The minster's priests drive out spirits with holy water and Latin; the cunning folk do the same with charms, and the two sides do not speak.", ages: ["conversion", "viking"]},
  {text: "A saint's bones work a true healing now and then, and pilgrims come from three kingdoms.", ages: ["conversion", "viking"]},
  {text: "The Norse settlers cast runes before every voyage, and the runes are seldom wrong.", ages: ["viking"]},
  {text: "A seeress came with the Norse ships; the jarl will not raid without her word.", ages: ["viking"]},
  {text: "Something walks the burh walls on winter nights, and the watch will not go up alone.", ages: ["viking"], only: "big"},
];
const EMA_NAMES = {"prefixes": ["Ash", "Oak", "Elm", "Thorn", "Brom", "Cold", "Wal", "Ald", "Stan", "Ox", "Wolf", "Hart", "Raven", "Fern", "Hazel", "Whit", "Black", "Red", "Lang", "Mid", "North", "South", "East", "West", "Kirk", "Cran", "Alder", "Dun", "Rush", "Lea", "Sedge", "Bur", "Eofor", "Æsc", "Wudu", "Ceaster", "Gos", "Swin", "Hwit", "Beo"], "suffixes": {"any": ["tun", "ham", "ingas", "ingham", "leah", "worth", "stede", "feld", "cot", "burna", "dun", "hop", "hyrst", "holt", "wudu"], "river": ["ford", "ey", "burna", "wic", "mere"], "coast": ["mutha", "wic", "sæ", "strand", "næss"], "fens": ["ey", "mere", "fen", "holm"], "burh": ["burh", "byrig", "ceaster"], "wic": ["wic"], "norse": ["by", "thorpe", "thwaite", "toft", "howe", "holm", "kirk"]}, "lords": ["Æthelred", "Æthelstan", "Æthelwulf", "Wulfstan", "Wulfric", "Eadric", "Eadmund", "Leofric", "Leofwine", "Godwine", "Byrhtnoth", "Ceolwulf", "Oswy", "Penda", "Ælfgifu", "Æthelflæd", "Eadgyth", "Wynflæd", "Hild", "Ælfwynn"], "norseLords": ["Thorkell", "Ulf", "Guthrum", "Halfdan", "Sigurd", "Ivar", "Ketil", "Grim", "Orm", "Toki", "Gunnhild", "Ragnhild", "Thora", "Ingrid", "Astrid"], "saints": ["St Cuthbert", "St Aidan", "St Chad", "St Edmund", "St Guthlac", "St Æthelthryth", "St Wilfrid", "St Oswald", "St Hild", "St Alban", "St Columba", "St Peter", "St Mary", "St Andrew", "St Martin"], "halls": ["{lord}'s hall", "the hall by the ash", "the high hall", "the gold hall", "the hall of the hart", "the old hall", "the river hall"]};

const ALL_AGES = Object.keys(EMA_AGES);
const EMA_SIZES = {
  hamlet: { word: 'hamlet', label: 'Hamlet', pop: [15, 120], weight: 40, ages: ALL_AGES, text: 'A few farms or one household and its dependents, round a hall-house or two.' },
  village: { word: 'village', label: 'Village', pop: [120, 400], weight: 25, ages: ['viking'], text: 'A new village of the 900s: a lord\'s hall, a timber church, a mill and open fields.' },
  estate: { word: 'village', label: 'Estate center', pop: [150, 600], weight: 18, ages: ALL_AGES, text: 'A lord\'s or king\'s hall where the food rents of the country round about come in.' },
  wic: { word: 'wic', label: 'Wic', pop: [600, 3000], weight: 8, ages: ['conversion'], locations: ['coast', 'river'], text: 'An unwalled trading town on a beach or riverbank, where ships from across the sea land.' },
  burh: { word: 'burh', label: 'Burh', pop: [600, 5000], weight: 7, ages: ['viking'], text: 'A walled town of earth and timber, with a grid of streets, a mint and a market.' },
  greatburh: { word: 'burh', label: 'Great burh', pop: [5000, 10000], weight: 2, ages: ['viking'], text: 'One of the great burhs of the land, like London, York or Winchester: many churches, a royal mint, a port.' }
};
const EMA_LOCATIONS = {
  river: { label: 'On a river', tags: ['river', 'water'] },
  coast: { label: 'On the coast', tags: ['coast', 'water'] },
  crossroads: { label: 'At a crossroads', tags: ['road', 'crossroads'] },
  hills: { label: 'In hill country', tags: ['hills'] },
  forest: { label: 'At the forest edge', tags: ['forest'] },
  farmland: { label: 'In open farmland', tags: ['plain'] },
  fens: { label: 'In the fens', tags: ['fens', 'water', 'plain'] }
};
const EMA_LOCATION_WEIGHTS = {
  small: { river: 28, farmland: 20, forest: 15, hills: 12, crossroads: 9, coast: 9, fens: 7 },
  big: { river: 40, coast: 30, crossroads: 18, hills: 4, forest: 2, farmland: 3, fens: 3 }
};
const EMA_ECONOMIES = {
  farming: { label: 'Mixed farming', tags: ['grain'], where: ['river', 'coast', 'crossroads', 'hills', 'forest', 'farmland', 'fens'] },
  herding: { label: 'Herding', tags: ['herding'], where: ['hills', 'forest', 'farmland'] },
  fishing: { label: 'Fishing and eels', tags: ['fishing'], where: ['coast', 'river', 'fens'] },
  woodland: { label: 'Woodland', tags: ['timber'], where: ['forest'] },
  iron: { label: 'Iron', tags: ['iron'], where: ['forest', 'hills'] },
  salt: { label: 'Salt', tags: ['salt'], where: ['coast', 'farmland'] },
  trade: { label: 'Trade', tags: ['trade'], where: ['coast', 'river', 'crossroads'], from: 'wic', ages: ['conversion', 'viking'] },
  rents: { label: 'Food rents', tags: ['rents'], where: ['river', 'coast', 'crossroads', 'hills', 'forest', 'farmland', 'fens'], from: 'estate' },
  raiding: { label: 'Raiding and tribute', tags: ['raiding'], where: ['coast', 'river'], ages: ['viking'], norse: true }
};
for (const [k, e] of Object.entries(EMA_ECONOMIES)) { e.text = EMA_ECONOMY_TEXT[k][0]; e.prefer = e.where[0]; }
// norse: only in Norse places (true) or never in them (false); left out, either
const EMA_LORDSHIPS = {
  warband: { sizes: ['hamlet', 'estate'], ages: ['settlement'], weight: 50, norse: false, force: ['hall'] },
  thegn: { sizes: ['hamlet', 'village', 'estate'], ages: ['conversion', 'viking'], weight: 45, norse: false, force: ['hall'] },
  king: { sizes: ['hamlet', 'village', 'estate'], weight: 18, norse: false, force: ['hall', 'reeve_house'] },
  minster: { sizes: ['hamlet', 'village', 'estate'], ages: ['conversion', 'viking'], weight: 15, norse: false, force: ['minster'], forceFrom: 'estate' },
  ealdorman: { sizes: ['village', 'estate'], ages: ['conversion', 'viking'], weight: 15, norse: false },
  jarl: { sizes: ['hamlet', 'village', 'estate', 'burh'], ages: ['viking'], weight: 50, norse: true, force: ['hall'] },
  wic: { sizes: ['wic'], ages: ['conversion'], weight: 50, norse: false, force: ['reeve_house', 'trading_beach'] },
  burh: { sizes: ['burh', 'greatburh'], ages: ['viking'], weight: 50, norse: false, force: ['burh_walls', 'mint', 'market'] },
  norse_burh: { sizes: ['burh', 'greatburh'], ages: ['viking'], weight: 50, norse: true, force: ['burh_walls', 'mint', 'market'] }
};
for (const [k, l] of Object.entries(EMA_LORDSHIPS)) { l.label = EMA_LORDSHIP_LABELS[k]; l.text = EMA_LORDSHIP_TEXT[k][0]; }

// Who lives there, by age, size and whether the place is Norse. No slaves (Nick, 2026-12-21): villeins and bound servants.
function emaPeople(ctx) {
  if (ctx.sizeKey === 'wic') return [['Craftsfolk', 34], ['Traders, boatmen and foreign merchants', 20], ['Laborers and bound servants', 25], ['The reeve\'s men', 6], ['Clergy', 5], ['Others', 10]];
  if (ctx.sizeKey === 'burh' || ctx.sizeKey === 'greatburh') return [['Craftsfolk', 32], ['Laborers and bound servants', 25], ['Traders and boatmen', 13], ['Landholders with burh plots', 10], ['The reeve\'s men and the garrison', 8], ['Clergy', 7], ['Others', 5]];
  if (ctx.age === 'settlement') return [['Free farmers and their families', 55], ['Bound servants of the hall', 15], ['Craftsfolk', 8], ['The lord\'s household and sworn spearmen', 15], ['Others', 7]];
  if (ctx.norse) return [['Sokemen: free men under the lord\'s court', 35], ['Ceorls and Norse free farmers', 20], ['Villeins: unfree tenants who owe the lord work', 15], ['Bound servants of the hall', 8], ['Craftsfolk', 8], ['The jarl\'s household and crew', 10], ['Clergy', 2], ['Others', 2]];
  return [['Ceorls: free farmers on about one hide', 40], ['Villeins: unfree tenants who owe the lord work', 20], ['Bound servants of the hall', 12], ['Craftsfolk', 8], ['The lord\'s household and armed retainers', 10], ['Clergy', 4], ['Others', 6]];
}

// Homes, counted from the households.
function emaHomes(ctx) {
  const rnd = ctx.stream('homes', 'homes');
  const h = ctx.households;
  const out = [];
  let left = h;
  if (ctx.norse) {
    const n = Math.max(1, Math.round(h * (0.3 + 0.2 * rnd())));
    out.push({ id: 'longhouses', name: 'Norse longhouses', count: n, note: 'Long houses with curved walls and a boat-shaped roof.' });
    left -= n;
  }
  if (ctx.age !== 'viking') {
    const huts = Math.max(1, Math.round(left * (0.3 + 0.25 * rnd())));
    if (left - huts > 0) out.unshift({ id: 'hall_houses', name: 'Hall-houses', count: left - huts, note: 'Rectangular timber houses, family and beasts under one thatch.' });
    out.push({ id: 'sunken_huts', name: 'Sunken huts', count: huts, note: 'Huts dug half into the ground over a cellar pit, floored with planks.' });
  } else if (left > 0) out.unshift({ id: 'hall_houses', name: 'Hall-houses', count: left, note: 'Rectangular timber houses, family and beasts under one thatch.' });
  return out;
}

// Name endings: a wic is always a -wic, a burh often a -burh, a Norse place often a -by or -thorpe.
function emaSuffix(ctx, rnd) {
  const n = ctx.names.suffixes;
  if (ctx.sizeKey === 'wic') return pick(rnd, n.wic);
  const r = rnd();
  if ((ctx.sizeKey === 'burh' || ctx.sizeKey === 'greatburh') && r < 0.5) return pick(rnd, n.burh);
  if (ctx.norse && r < 0.55) return pick(rnd, n.norse);
  const own = n[ctx.nameLocationKey] || [];
  return rnd() < 0.5 && own.length ? pick(rnd, own) : pick(rnd, n.any);
}

// Where it sits: the High Middle Ages lines that fit the era (some edited, some only in later ages), and new ones.
const EMA_WHERE = {
  river: [
    {label: "On the bank of a river", text: "The {size} stands over the riverbank, the landing stages pushing out into the rushing water."},
    {label: "On both banks of a river", text: "The {size}'s buildings crowd both sides of a narrow, fast stretch of river: easy to cross by the bridge, hazardous by boat.", ages: ["conversion", "viking"], force: ["timber_bridge"]},
    {label: "At a river ford", text: "The {size} grew up at the one place for miles where carts can wade across the shallow crossing.", only: "small"},
    {label: "In a river bend", text: "The river loops round the {size} on three sides, a moat the {size} never had to dig."},
    {label: "Where two rivers meet", text: "The {size} sits on a tongue of land where a small river joins a greater one."},
    {label: "On a river", text: "The {size} rises on a low bluff above the water-logged meadows, safe from all but the worst floods."},
    {label: "On a river", text: "A low-lying {size} whose meadows flood every spring and leave rich silt behind."},
    {label: "On a slow river", text: "The river here is wide, brown and lazy, and boats are poled up the river to the {size}'s timber wharves.", ages: ["conversion", "viking"]},
    {label: "On a river", text: "The river drops over a run of shallow falls beside the {size}, and the water is never still."},
    {label: "At the head of the barges", text: "Boats can come up the river no farther than the {size}; above the {size} the river turns shallow and rocky.", only: "big"},
    {label: "On a river", text: "The {size} huddles behind an earthen flood bank, lower than the river in spring."},
    {label: "On a wide river", text: "The river is wide and deep here, with no bridge or ford for miles in either direction.", only: "small", ban: ["timber_bridge", "ford"]},
    {label: "On a river", text: "The houses back onto the water, and every house has steps down to a boat."},
    {label: "Below a weir", text: "A great weir spans the river above the {size}, and the water runs white below the weir.", ages: ["conversion", "viking"]},
    {label: "On a river cliff", text: "The {size} perches on a red sandstone cliff above a deep, slow pool."},
    {label: "In a river gorge", text: "The river cuts a deep gorge here, and the {size} clings to both sides of the gorge.", only: "big", ages: ["conversion", "viking"], force: ["timber_bridge"]},
    {label: "Among river islets", text: "Below the {size} the river splits around a string of willow-covered islets."},
    {label: "On a marshy river", text: "The river spreads into reed beds here, and the {size} sits on the only dry ground."},
    {label: "On a river", text: "A Roman stone bridge, half fallen and patched with timber, still carries the road over the river and into the {size}.", force: ["timber_bridge"]},
    {label: "By a river wharf", text: "The river banks below the {size} are faced with timber revetments to form a long wharf.", only: "big", ages: ["conversion", "viking"]},
    {label: "On a winding river", text: "The river winds so much near the {size} that a boat travels three miles to go one."},
    {label: "On a river", text: "Willows line the river banks, and their roots hold the soft earth together.", only: "small"},
    {label: "On a clear river", text: "The river runs fast and clear over gravel beds, cold even in summer.", only: "small"},
    {label: "At a river ford", text: "A paved ford crosses the river at low water; at high water the ford disappears completely.", only: "small", force: ["ford"]},
    {label: "On a river", text: "A steep, wooded bank rises on the far side of the river, facing the {size}."},
    {label: "On a river", text: "Mist lies on the river every morning until the sun burns the mist away at noon."},
    {label: "On a tidal river", text: "The tide reaches this far upriver, and twice a day the boats at the {size} sit on the mud."},
    {label: "On a narrow river", text: "The river narrows to a deep channel at the {size}, barely wide enough for two boats to pass.", only: "big"},
    {label: "On a braided river", text: "The river breaks into many channels across a wide gravel plain, shifting course after every flood."},
    {label: "Beside a Roman town", text: "The {size} huddles in one corner of a walled Roman town, and the rest is ruins and gardens."},
    {label: "On a river", text: "The river is the only road; the woods on both banks are too thick to cross on foot."}
  ],
  coast: [
    {label: "On the coast", text: "The {size} sits alone on the sandy shore of the sea.", only: "small"},
    {label: "On the coast", text: "The {size} sits a mile back from the shore, with paths leading down to the landing beach."},
    {label: "On the coast", text: "The {size} is nestled between sand dunes on a quiet stretch of beach.", only: "small"},
    {label: "On a sheltered bay", text: "The {size}'s harbor lies in the crook of a bay, out of the worst of the winter gales."},
    {label: "At a river mouth", text: "The {size} sits where a river meets the sea, and the strand is busy with river boats and seagoing ships alike.", tags: ["river"]},
    {label: "On the cliffs", text: "The {size} clings to the top of high cliffs, and a steep stair cut in the rock leads down to the boats."},
    {label: "In a cove", text: "The {size} is tucked into a narrow cove, with the boats drawn up on the shingle below the cottages.", only: "small"},
    {label: "On a headland", text: "The {size} stands on a windswept headland, and the church tower is a landmark for ships.", ages: ["viking"], force: ["estate_church"]},
    {label: "On the coast", text: "Every house in the {size} faces away from the sea, turning a blank wall to the wind."},
    {label: "On a shingle beach", text: "The shore is steep shingle, with no natural harbor for miles.", only: "small", ban: ["wharf"]},
    {label: "On an estuary", text: "The {size} looks out over wide mudflats that become a sea twice a day.", tags: ["river"]},
    {label: "On a tidal island", text: "At low tide a causeway joins the {size} to the mainland; at high tide the {size} is an island.", only: "small"},
    {label: "On the coast", text: "A rocky point juts out beside the {size}, with a beacon fire on the highest rock.", only: "big"},
    {label: "On a rocky shore", text: "Black rocks guard the shore, and the safe channel in is narrow and winding."},
    {label: "On the coast", text: "The landing beach silts up a little more each year, and the sea draws farther back from the old landing place.", only: "big"},
    {label: "On a salt marsh", text: "The {size} sits on a low island in the salt marsh, linked to the land by a raised track."},
    {label: "Behind sandbanks", text: "Sandbanks shift offshore with every storm, and the channel is never the same two years running."},
    {label: "On a sea loch", text: "The {size} sits at the head of a long, deep inlet that runs far inland between hills."},
    {label: "Among the dunes", text: "Sand blows in from the dunes and piles against the walls of the {size}.", only: "small"},
    {label: "On a long beach", text: "A beach of white sand runs for miles, and the {size} sits at the one place where boats can land."},
    {label: "On a deep harbor", text: "A deep natural harbor lies below the {size}, sheltered by two arms of land.", only: "big"},
    {label: "On the coast", text: "The sea is eating the cliff, and a whole street of the {size} has fallen into the sea within living memory."},
    {label: "On a lagoon", text: "A long spit of sand shelters a calm lagoon where the {size}'s boats ride at anchor."},
    {label: "On a rocky shore", text: "Tide pools and wet rocks stretch out from the {size} at low tide."},
    {label: "Below the cliffs", text: "The {size} shelters at the foot of tall cliffs, out of the wind, with the sea at the doorsteps.", only: "small"},
    {label: "On a bluff", text: "The {size} stands on a high bluff, with the sea on three sides."},
    {label: "On the coast", text: "A small stream runs down through the {size} to the beach.", only: "small", tags: ["stream"]},
    {label: "On the coast", text: "A ruined watchtower stands on the point above the {size}."},
    {label: "On a trading strand", text: "A long, gently shelving strand lets ships be run straight up onto the beach below the {size}."},
    {label: "On the coast", text: "A sheltered creek winds inland from the sea, deep enough to hide a ship from the open water."}
  ],
  crossroads: [
    {label: "At a crossroads", text: "Two old roads meet in the middle of the {size}."},
    {label: "On an old road", text: "The {size} strings out along a paved road built by a forgotten empire."},
    {label: "At a crossroads", text: "A stone cross marks where the drovers' road crosses the king's highway.", ages: ["conversion", "viking"]},
    {label: "At a crossroads", text: "Four roads meet at the {size}'s green."},
    {label: "On a pilgrim road", text: "A pilgrim road climbs through the {size} toward a distant shrine in the hills.", ages: ["conversion", "viking"]},
    {label: "On the king's highway", text: "The highway runs straight as an arrow through the {size}.", only: "big"},
    {label: "At a crossroads", text: "Five roads meet at the {size}, fanning out like the fingers of a hand."},
    {label: "On a drove road", text: "A broad drove road, churned to mud, runs through the {size}."},
    {label: "At a road fork", text: "Two roads meet at a sharp angle, leaving a wedge of land where the {size} grew up.", only: "big"},
    {label: "On a salt road", text: "An old salt road crosses a stream at the {size} by a narrow timber bridge.", ages: ["conversion", "viking"], tags: ["stream"]},
    {label: "On an old road", text: "The old paved road is broken and sunken near the {size}, the stones heaved up by tree roots.", only: "small"},
    {label: "At a crossroads", text: "The crossroads lies just outside the {size}, on a bare rise."},
    {label: "On a busy road", text: "Roads run out of the {size} in every direction across open country."},
    {label: "At a road junction", text: "A track from the coast joins the old paved road inland at the {size}.", only: "big"},
    {label: "On a hollow way", text: "The road has worn so deep near the {size} that the hedges meet overhead.", only: "small"},
    {label: "At a crossroads", text: "The roads meet in a wide open space that the {size} grew up around."},
    {label: "On a lonely road", text: "The {size} lies on a lonely stretch of road, far from any other settlement."},
    {label: "At a crossroads", text: "A ruined milestone from the old empire still gives the distance to a city that no longer exists."},
    {label: "On a ridgeway", text: "The {size} sits where a road along the ridge meets a road climbing out of the valley."},
    {label: "At a crossroads", text: "The roads meet on a broad, flat common at the edge of the {size}."},
    {label: "On a sunken road", text: "The road narrows between steep banks at each end of the {size}."},
    {label: "By a roadside spring", text: "The {size} stands at the only spring for a day's walk along the road.", only: "small", tags: ["stream"]},
    {label: "At a crossroads", text: "The crossroads outside the {size} sits in a dark hollow, overhung by old trees.", only: "small"},
    {label: "On a border road", text: "The road climbs out of the {size} toward the border hills.", only: "big"},
    {label: "At a crossroads", text: "A carved stone cross stands at the junction.", ages: ["conversion", "viking"]},
    {label: "On a busy road", text: "The road is the {size}'s main street, with houses set end-on along both sides.", only: "big"},
    {label: "At a crossroads", text: "The roads cross on a bare heath, and the {size} is the only shelter for miles."},
    {label: "On a causeway road", text: "Raised causeways carry the roads across wet ground into the {size}."},
    {label: "At a crossroads", text: "Every road out of the {size} passes through a cutting in a low ridge."},
    {label: "At a hub of roads", text: "Roads come into the {size} from every farm and village around, like the spokes of a wheel."},
    {label: "On a Roman road", text: "The {size} sits beside a Roman road, but turns away from the road, set back behind the trees."},
    {label: "At a crossroads", text: "A ridgeway older than the Romans crosses a Roman road at the {size}."}
  ],
  hills: [
    {label: "In hill country", text: "The {size} sits in a sheltered valley among hills and moorland."},
    {label: "On a hilltop", text: "The {size} crowns a steep hill and can be seen for miles."},
    {label: "On a hillside", text: "The houses climb the slope in terraces, and every street in the {size} is a stair."},
    {label: "In a high valley", text: "The {size} lies at the head of a narrow valley and is cut off when the winter snows come."},
    {label: "Below a mountain pass", text: "The {size} sits at the foot of a high mountain pass, where the road starts to climb.", tags: ["road"]},
    {label: "On a ridge", text: "The {size} strings out along a narrow ridge, with steep drops on both sides."},
    {label: "In a dale", text: "The {size} lies in a green dale, with turf banks climbing the fellsides behind."},
    {label: "Below an old hillfort", text: "The grass-grown ramparts of a hillfort older than memory loom above the {size}."},
    {label: "On the moors", text: "The {size} stands alone on the high moor, the houses low and built of grey stone against the wind.", only: "small"},
    {label: "By a hill stream", text: "A fast stream tumbles down through the middle of the {size} under a dozen little bridges.", tags: ["stream"]},
    {label: "On a spur", text: "The {size} sits on a spur of rock above two valleys, a natural fortress."},
    {label: "Below a crag", text: "A great crag hangs over the {size}, and fallen boulders lie in the fields below."},
    {label: "In hill country", text: "The fields around the {size} are small and stony, cleared by hand over a hundred years.", only: "small"},
    {label: "In a steep valley", text: "The valley is so steep that the sun leaves the {size} by midafternoon."},
    {label: "On a hill", text: "The {size} spills down a steep slope from the summit of a hill.", only: "big"},
    {label: "In the foothills", text: "The {size} lies where the farmland ends and the hills begin."},
    {label: "Below high pastures", text: "High summer pastures rise above the {size}, bare of trees.", only: "small"},
    {label: "By a hill lake", text: "The {size} sits on the shore of a cold, deep lake in the hills.", tags: ["stream"]},
    {label: "In a gorge", text: "A road squeezes through a gorge beside the {size}.", tags: ["road"]},
    {label: "In hill country", text: "Mist rolls down from the tops most mornings, and the {size} disappears in the mist."},
    {label: "On a steep slope", text: "The {size} is built on a slope so steep that the lowest roofs are level with the highest doorsteps.", only: "small"},
    {label: "In hill country", text: "Old mine shafts dot the hills around the {size}. Some are sealed, some are not."},
    {label: "By a waterfall", text: "A waterfall drops beside the {size}, and the roar of the falls is never quiet.", tags: ["stream"]},
    {label: "On a high plateau", text: "The {size} sits on a high, flat plateau where the wind never stops."},
    {label: "In hill country", text: "Stone circles and burial cairns crown the hills around the {size}."},
    {label: "In a sheltered combe", text: "The {size} hides in a deep, wooded combe, invisible from the hills above.", only: "small"},
    {label: "Under the mountains", text: "Snowy peaks rise behind the {size}, and the meltwater runs past every spring."},
    {label: "In hill country", text: "Hill farms are scattered for miles across the lower slopes around the {size}.", only: "small"},
    {label: "On a terraced hillside", text: "The slopes around the {size} are cut into terraced fields, the work of generations."},
    {label: "In hill country", text: "The {size} sits below the ramparts of an old hillfort, where folk run when raiders come."},
    {label: "In hill country", text: "A ruined Roman fort guards the valley below the {size}, the stone gateways still standing."}
  ],
  forest: [
    {label: "At the forest edge", text: "The {size}'s fields were cut from the edge of a great forest, and the forest creeps back every year."},
    {label: "In a forest clearing", text: "The {size} sits in a wide clearing, the trees pressing in on every side."},
    {label: "At the forest edge", text: "The great forest begins at the last field of the {size}."},
    {label: "Deep in the woods", text: "Old woodland walls the {size} in; the only ways out are a cart track and the charcoal burners' paths.", only: "small"},
    {label: "At the forest edge", text: "The {size} is built almost entirely of timber from the surrounding woods."},
    {label: "In an assart", text: "The newest fields are still full of stumps, cleared from the forest within living memory.", only: "small"},
    {label: "In oak woods", text: "Oak and beech woods surround the {size}, the ground thick with acorns in autumn."},
    {label: "Beside a great oak", text: "A huge old oak, older than the {size}, stands on the green.", only: "small"},
    {label: "In a forest valley", text: "A stream runs through a wooded valley, and the {size} follows the stream.", tags: ["stream"]},
    {label: "In thick woods", text: "Dense thickets of holly and bramble fill the woods around the {size}."},
    {label: "On a forest road", text: "A narrow road runs through miles of forest to reach the {size}.", tags: ["road"]},
    {label: "At the forest edge", text: "The forest edge around the {size} is ragged with scrub and young trees."},
    {label: "In a beech wood", text: "Tall beeches surround the {size}, and in autumn the whole place turns gold.", only: "small"},
    {label: "By forest glades", text: "Open glades and wide rides cut through the woods near the {size}."},
    {label: "In the greenwood", text: "The deep woods beyond the {size} are dark, tangled and trackless.", only: "small"},
    {label: "At the forest edge", text: "The forest is slowly being cleared, and every year the trees stand a little farther from the {size}.", only: "big"},
    {label: "Below a wooded ridge", text: "A wooded ridge rises behind the {size}, with a cave near the top.", only: "small"},
    {label: "At the forest edge", text: "Deer paths lead out of the woods right up to the gardens of the {size}."},
    {label: "By the wildwood", text: "Beyond the managed woods lies ancient wildwood, untouched by any axe."},
    {label: "In oak woods", text: "Oak woods surround the {size}, heavy and dark in summer.", only: "big"},
    {label: "In a pine forest", text: "Dark pines surround the {size}, and the air smells of resin."},
    {label: "In the woods", text: "Tall trees grow right up to the walls of the church.", only: "small", ages: ["conversion", "viking"], force: ["estate_church"]},
    {label: "In coppiced woods", text: "The woods around the {size} are cut in turn, each patch every dozen years, for poles and firewood."},
    {label: "At the forest edge", text: "Wolves still roam the deeper forest around the {size} in hard winters."},
    {label: "By a forest pool", text: "The {size} sits by a dark pool in the woods, said to have no bottom.", only: "small"},
    {label: "At the forest edge", text: "A broad ditch and bank separate the fields of the {size} from the forest."},
    {label: "In an old forest", text: "Huge old trees stand among the houses, left standing when the clearing was made.", only: "small"},
    {label: "Where forest streams meet", text: "Several forest streams meet at the {size}.", only: "big", tags: ["stream"]},
    {label: "In the woods", text: "Paths lead off into the woods in every direction from the {size}.", only: "small"},
    {label: "At the forest edge", text: "The forest floor around the {size} lies deep in dry needles and leaves."},
    {label: "In the wildwood", text: "The forest around the {size} has no end that anyone knows; the {size} is a small clearing in an endless wood."},
    {label: "At the forest edge", text: "The {size} stands where the old Roman fields have gone back to woodland, the field banks still showing under the trees."}
  ],
  farmland: [
    {label: "In open farmland", text: "The {size} lies in rolling, well-tilled country."},
    {label: "In open farmland", text: "The fields around the {size} run out flat to the horizon, broken only by hedges and a few lone oaks."},
    {label: "In a fertile vale", text: "The {size} lies in a broad green vale with the richest soil in the shire."},
    {label: "In open farmland", text: "The {size} sits on a low rise above the fields, the church tower the tallest thing for miles.", ages: ["viking"], force: ["estate_church"]},
    {label: "On the edge of the fens", text: "Dry fields lie on one side of the {size}, reed beds and marsh on the other."},
    {label: "In open farmland", text: "The open fields are striped with hundreds of narrow strips of plough land.", ages: ["viking"]},
    {label: "On a gentle slope", text: "The fields slope gently south, and the harvest around the {size} is always early."},
    {label: "On a windy plain", text: "Low rises dot the flat country around the {size}, each one catching the wind."},
    {label: "In open farmland", text: "Wide fields stretch away from the {size} in every direction.", only: "small"},
    {label: "On a chalk down", text: "The {size} sits under the bare chalk downs, where the sheep graze above the plough land."},
    {label: "In open farmland", text: "A wide, open common lies at the edge of the {size}.", only: "small"},
    {label: "In a wide valley", text: "The {size} lies on the floor of a wide, gentle valley, with fields running up both sides."},
    {label: "In open farmland", text: "Hedgerows divide the fields, full of blackberries and birds."},
    {label: "By a village pond", text: "A large pond lies in the middle of the green.", only: "small"},
    {label: "In open farmland", text: "The ruins of a villa from the old empire lie in a field outside the {size}."},
    {label: "On a plain", text: "The {size} sits on a wide plain, under a huge sky."},
    {label: "In rich farmland", text: "The soil around the {size} is deep, dark and heavy."},
    {label: "In open farmland", text: "A ditch and bank run along the old estate boundary beside the {size}.", only: "small"},
    {label: "On a heath edge", text: "Good fields lie on one side of the {size} and poor heathland on the other."},
    {label: "On sandy soil", text: "The light, sandy soil around the {size} drains quickly after rain.", only: "big"},
    {label: "In open farmland", text: "Larks sing over the fields that roll away from the {size}.", only: "small"},
    {label: "On a fertile plain", text: "The {size} stands at the center of a wide, fertile plain.", only: "big"},
    {label: "By a spring", text: "The {size} grew up around a spring that never runs dry, even in the worst summers.", tags: ["stream"]},
    {label: "In open farmland", text: "The fields come right up to the houses, and there is mud on every doorstep.", only: "small"},
    {label: "In a broad vale", text: "A slow stream winds through water meadows below the {size}.", tags: ["stream"]},
    {label: "In open farmland", text: "Orchards cover the sheltered south side of the {size}."},
    {label: "In open farmland", text: "Old burial mounds dot the fields, ploughed around for a thousand years."},
    {label: "On a rise", text: "The {size} sits on a low hill in flat country, and the floods have never reached the church.", ages: ["conversion", "viking"], force: ["estate_church"]},
    {label: "Among low hills", text: "Low, rolling hills break up the fields around the {size}."},
    {label: "In a hollow", text: "The {size} sits in a shallow hollow, sheltered from the wind.", only: "small"},
    {label: "In open farmland", text: "The {size} sits among the fields of an old Roman villa, the villa walls now only a bank of rubble."},
    {label: "In open farmland", text: "Scattered farms dot the land around the {size}, each in a ditched yard of the farmer's own."}
  ],
  fens: [
    {label: "In the fens", text: "The {size} sits on a low island of dry ground in the fens, reached by boat or by a hidden causeway."},
    {label: "In the fens", text: "Reed beds stretch to the horizon in every direction, broken by meres and slow channels."},
    {label: "On a fen island", text: "The {size} crowns a gravel island in the marsh, the only dry ground for miles."},
    {label: "In the fens", text: "Narrow water lanes run between the houses, and every family keeps a flat-bottomed boat."},
    {label: "On a causeway", text: "A timber causeway on piles runs a mile across the marsh to the {size}."},
    {label: "On the edge of the fens", text: "Dry fields lie on one side of the {size}, and on the other the fen runs out of sight."},
    {label: "On a mere", text: "The {size} sits on the shore of a wide, shallow mere, alive with wildfowl."},
    {label: "In the fens", text: "In winter the fen floods, and the {size} becomes an island for months at a time."},
    {label: "In the fens", text: "Mist rises off the marsh every evening and hides the {size} from the world."},
    {label: "In the fens", text: "The ground around the {size} quakes underfoot, and strangers who leave the paths sink."},
    {label: "In the fens", text: "Peat banks are cut into the drier ground around the {size}."},
    {label: "On a fen river", text: "A slow fen river winds past the {size} on the way to the sea, carrying boats inland."},
    {label: "In the fens", text: "Willow and alder carr grow thick around the {size}, dripping and dark."},
    {label: "In the fens", text: "Old ditches cut by the Romans cross the marsh around the {size}, half silted now."},
    {label: "In the fens", text: "Eels teem in every ditch around the {size}, and the reeds whisper all night."}
  ]
};

// Buildings. at: chance per size (hamlet, village, estate center, wic, burh, great burh), as in HMA_BUILDINGS.
const EMA_BUILDINGS = [
  {id: "minster", name: "Minster", group: "religion", ages: ["conversion", "viking"], at: [0, 0.1, 0.7, 0.8, [1, 1, 2], [1, 2, 5]], notes: ["A mother church served by a community of priests, who walk out to preach in the hamlets for miles around.", "A double house of monks and nuns ruled by an abbess of royal blood.", "Timber church, stone altar, and a guest house where travelers sleep on the floor."], named: "church"},
  {id: "estate_church", name: "Estate church", group: "religion", ages: ["viking"], at: [0.1, 0.85, 0.5, 0, [1, 2, 5], [1, 6, 15]], notes: ["The thegn's own wooden church, built beside the hall; the priest is one of the thegn's household.", "A small stone church of reused Roman brick, the pride of the {size}."], named: "church"},
  {id: "standing_cross", name: "Standing cross", group: "religion", ages: ["conversion", "viking"], at: [0.3, 0.4, 0.6, 0.3, 0.4, [1, 1, 3]], notes: ["A tall carved stone cross with vines and beasts on the shaft, where the priest preaches before there is a church.", "A cross at the meeting place of the hundred."]},
  {id: "holy_well", name: "Holy well", group: "religion", ages: ["conversion", "viking"], at: [0.2, 0.25, 0.3, 0.1, 0.15, 0.2], notes: ["A spring blessed by a saint; the water is said to cure sore eyes."]},
  {id: "saints_shrine", name: "Saint's shrine", group: "religion", ages: ["conversion", "viking"], at: [0, 0.05, 0.3, 0.2, 0.4, [1, 1, 3]], with: ["minster", "estate_church"], notes: ["The bones of a local saint in a painted wooden chest; pilgrims bring candles and leave coins."]},
  {id: "heathen_temple", name: "Heathen temple", group: "religion", ages: ["settlement"], at: [0.15, 0, 0.3, 0, 0, 0], notes: ["A timber house of the gods with an idol and an altar for the autumn slaughter."]},
  {id: "sacred_grove", name: "Sacred grove", group: "religion", ages: ["settlement"], at: [0.3, 0, 0.3, 0, 0, 0], notes: ["An old stand of oaks where offerings hang from the branches and no one cuts wood."]},
  {id: "burial_ground", name: "Burial ground", group: "religion", ages: ["settlement", "conversion", "viking"], at: [0.6, 0.8, 0.8, 0.6, 0.5, 0.5], notesByAge: {settlement: ["Urns of burned bones, and graves with spears, brooches and beads."], conversion: ["Graves laid east to west round the church, with no goods."], viking: ["Graves laid east to west round the church, with no goods."]}},
  {id: "royal_burial_mounds", name: "Royal burial mounds", group: "religion", ages: ["settlement", "conversion"], at: [0.03, 0, 0.15, 0, 0, 0], notes: ["Great mounds where kings were buried with their ships and treasure."]},
  {id: "hall", name: "Hall", group: "lord", ages: ["settlement", "conversion", "viking"], at: [[1, 1, 1], [1, 1, 1], [1, 1, 1], 0.2, 0.5, 0.5], notes: ["A long timber hall with a central hearth and benches along the walls; the lord feasts the household here.", "A great hall with carved door posts and gilded beasts on the gable ends."], named: "hall"},
  {id: "bower", name: "Bower", group: "lord", ages: ["settlement", "conversion", "viking"], at: [0.2, 0.6, 0.9, 0, 0.3, 0.4], with: ["hall"], notes: ["A smaller building beside the hall where the lord's family sleeps."]},
  {id: "bell_house", name: "Bell-house", group: "lord", ages: ["viking"], at: [0, 0.3, 0.4, 0, 0.3, 0.3], with: ["hall"], notes: ["A timber tower by the hall gate; the bell calls the household and the {size} to arms."]},
  {id: "hall_enclosure", name: "Hall enclosure", group: "lord", ages: ["settlement", "conversion", "viking"], at: [0.3, 0.6, 0.9, 0, 0, 0], noCount: true, notes: ["A ditch and fence round the hall and the lord's buildings, entered by a guarded gate."]},
  {id: "burh_walls", name: "Burh walls", group: "lord", ages: ["viking"], at: [0, 0, 0, 0, 1, 1], noCount: true, notes: ["An earth bank and ditch topped with a timber palisade.", "Old Roman walls, patched with timber where the stone has fallen.", "A rampart new-faced with stone, with four gates on the main streets."]},
  {id: "old_hillfort", name: "Old hillfort", group: "lord", ages: ["settlement", "conversion", "viking"], at: [0.05, 0.05, 0.1, 0, 0.1, 0], needs: ["hills"], notes: ["The ramparts of an old hillfort on the hill above, used as a refuge when raiders come."]},
  {id: "meeting_place", name: "Meeting place", group: "lord", ages: ["settlement", "conversion", "viking"], at: [0.1, 0.2, 0.5, 0.3, 0.6, 1], noCount: true, notes: ["A mound where the hundred court meets each month under the open sky.", {text: "A thing-mound where the wapentake meets and the lawspeaker recites the law.", norse: true}]},
  {id: "mint", name: "Mint", group: "lord", ages: ["viking"], at: [0, 0, 0, 0, [0.8, 1, 1], [1, 1, 3]], notes: ["A moneyer strikes silver pennies with the king's head, under the king's reeve's eye."]},
  {id: "reeve_house", name: "Reeve's house", group: "lord", ages: ["conversion", "viking"], at: [0.1, 0.5, 0.8, 0.7, 1, 1], notes: ["The reeve collects the food rents and keeps the tallies.", "The port-reeve watches the market and takes the king's toll."]},
  {id: "armory", name: "Armory", group: "lord", ages: ["viking"], at: [0, 0, 0.2, 0, 0.7, 1], notes: ["Spears, shields and helmets for the fyrd, kept by the reeve."]},
  {id: "watch_beacon", name: "Watch beacon", group: "lord", ages: ["conversion", "viking"], at: [0.05, 0.05, 0.1, 0.2, 0.3, 0.3], needs: ["coast", "hills"], notes: ["A beacon ready to be lit when the raiders' ships are seen."]},
  {id: "infields", name: "Infields", group: "land", ages: ["settlement", "conversion"], at: [1, 0, 1, 0, 0, 0], noCount: true, notes: ["Small fields round the houses, dunged every year and never left fallow."]},
  {id: "open_fields", name: "Open fields", group: "land", ages: ["viking"], at: [0.5, 1, 1, 0, 0.6, 0.3], noCount: true, notes: ["Two great fields in strips, newly laid out; one lies fallow each year."]},
  {id: "common_pasture_and_woods", name: "Common pasture and woods", group: "land", ages: ["settlement", "conversion", "viking"], at: [1, 1, 1, 0.3, 0.5, 0.2], noCount: true, notes: ["Cattle graze the wastes and pigs root in the woods; the woods are wide and the lord takes a share of the pigs."]},
  {id: "byres", name: "Byres", group: "land", ages: ["settlement", "conversion", "viking"], at: [[1, 2, 6], [1, 4, 10], [1, 6, 15], 0.3, 0.3, 0.2], notes: ["Cattle are wealth here, and the byre is built as carefully as the house."]},
  {id: "water_mill", name: "Water mill", group: "land", ages: ["conversion", "viking"], at: [0.05, 0.6, 0.7, 0.3, [1, 1, 3], [1, 2, 6]], needs: ["river", "stream"], notes: ["A small horizontal-wheeled mill on a leat, grinding for the lord."]},
  {id: "granary", name: "Granary", group: "land", ages: ["settlement", "conversion", "viking"], at: [0.4, 0.8, [1, 1, 3], 0.5, [1, 2, 4], [1, 3, 8]], notes: ["Raised on posts against the damp and the rats."]},
  {id: "bee_garths", name: "Bee garths", group: "land", ages: ["settlement", "conversion", "viking"], at: [0.5, 0.6, 0.8, 0, 0.3, 0.2], noCount: true, notes: ["Skeps of bees for honey, wax for candles and mead for the hall."]},
  {id: "fish_weirs", name: "Fish weirs", group: "land", ages: ["settlement", "conversion", "viking"], at: [0.4, 0.5, 0.6, 0.3, 0.4, 0.3], needs: ["river", "coast"], notes: ["Wattle fences across the stream trap eels; some rents are paid in eels."]},
  {id: "salt_boiling_hearths", name: "Salt boiling hearths", group: "land", ages: ["settlement", "conversion", "viking"], at: [[0.5, 1, 3], [0.8, 2, 5], [0.8, 2, 6], [0.6, 2, 6], [0.5, 2, 6], 0], needs: ["salt"], notes: ["Brine boiled in lead pans over wood fires; the salt pays the rent."]},
  {id: "bloomeries", name: "Bloomeries", group: "land", ages: ["settlement", "conversion", "viking"], at: [0.4, 0.5, 0.6, 0, 0.2, 0], needs: ["iron"], notes: ["Clay furnaces where bog ore is smelted into spongy iron, hammered out at the forge."]},
  {id: "charcoal_burners_huts", name: "Charcoal burners' huts", group: "land", ages: ["settlement", "conversion", "viking"], at: [0.4, 0.4, 0.3, 0, 0, 0], needs: ["forest"]},
  {id: "fishing_boats", name: "Fishing boats", group: "land", ages: ["settlement", "conversion", "viking"], at: [[1, 1, 3], [1, 2, 6], [1, 2, 6], [1, 4, 12], [1, 4, 12], [1, 8, 25]], needs: ["fishing"]},
  {id: "mead_hall", name: "Mead hall", group: "food", ages: ["settlement", "conversion", "viking"], at: [0, 0, 0.6, 0.3, 0.5, 0.5], with: ["hall"], notes: ["The lord's hall doubles as the only place to drink; the lord pours, and the bench remembers."]},
  {id: "alehouse", name: "Alehouse", group: "food", ages: ["conversion", "viking"], at: [0.2, 0.6, 0.5, [1, 1, 3], [1, 1, 4], [1, 3, 10]], notes: ["A house where the brewster sells ale; a pole over the door says the ale is ready."]},
  {id: "guest_house", name: "Guest house", group: "food", ages: ["conversion", "viking"], at: [0, 0, 0.5, 0.3, 0.6, [1, 1, 3]], with: ["minster"], notes: ["Kept by the minster: a floor to sleep on, bread and ale, and a blessing."]},
  {id: "bakehouse", name: "Bakehouse", group: "food", ages: ["viking"], at: [0, 0.2, 0.5, 0, 0.5, [1, 1, 3]], notes: ["The lord's oven; the household bread is baked here every few days."]},
  {id: "smokehouse", name: "Smokehouse", group: "food", ages: ["settlement", "conversion", "viking"], at: [0.3, 0.4, 0.4, 0.4, 0.3, 0.3], notes: ["Fish and pork hung in the smoke for the winter."]},
  {id: "smithy", name: "Smithy", group: "craft", ages: ["settlement", "conversion", "viking"], at: [0.3, 0.9, 1, [1, 2, 5], [1, 2, 6], [1, 4, 12]], notes: ["The smith is half a wizard to the {size}: makes plough shares, knives and, for the lord, pattern-welded swords."]},
  {id: "weaving_huts", name: "Weaving huts", group: "craft", ages: ["settlement", "conversion", "viking"], at: [[1, 1, 3], [1, 2, 5], [1, 3, 8], [1, 5, 15], [1, 5, 15], [1, 10, 30]], notes: ["Sunken huts where the upright looms stand, warm and damp so the thread does not snap."]},
  {id: "potter", name: "Potter", group: "craft", ages: ["settlement", "conversion", "viking"], at: [0.1, 0.2, 0.3, [1, 2, 5], [1, 1, 4], [1, 3, 8]], notes: ["Handmade pots fired in a pit; only the wic potters use a wheel."]},
  {id: "bone_and_antler_workshop", name: "Bone and antler workshop", group: "craft", ages: ["settlement", "conversion", "viking"], at: [0.1, 0.2, 0.4, [1, 2, 6], [1, 2, 6], [1, 4, 12]], notes: ["Combs, pins and needles cut from red deer antler; the floor is ankle-deep in shavings."]},
  {id: "jeweler", name: "Jeweler", group: "craft", ages: ["conversion", "viking"], at: [0, 0, 0.4, [1, 1, 3], [0.8, 1, 3], [1, 2, 6]], notes: ["Brooches of gilt bronze and garnet for the lord's gifts."]},
  {id: "leatherworker", name: "Leatherworker", group: "craft", ages: ["settlement", "conversion", "viking"], at: [0.1, 0.3, 0.5, [1, 1, 4], [1, 1, 4], [1, 3, 10]], notes: ["Shoes, belts, scabbards and shields' leather facing."]},
  {id: "glass_bead_maker", name: "Glass bead maker", group: "craft", ages: ["conversion"], at: [0, 0, 0, 0.6, 0, 0], notes: ["Beads melted from broken Roman glass and sold by the string."]},
  {id: "shipwright", name: "Shipwright", group: "craft", ages: ["conversion", "viking"], at: [0, 0, 0, [0.8, 1, 3], [0.5, 1, 2], [1, 1, 4]], needs: ["coast", "river"], notes: ["Clinker-built boats of overlapping oak planks, riveted with iron."]},
  {id: "cooper", name: "Cooper", group: "craft", ages: ["conversion", "viking"], at: [0, 0, 0.2, [0.6, 1, 2], [0.5, 1, 2], [1, 1, 4]]},
  {id: "woodworker", name: "Woodworker", group: "craft", ages: ["settlement", "conversion", "viking"], at: [0.3, 0.6, 0.8, [1, 1, 3], [1, 2, 4], [1, 3, 8]], notes: ["Bowls and cups turned on a pole-lathe, and the timber frames of new houses."]},
  {id: "trading_beach", name: "Trading beach", group: "trade", ages: ["conversion"], at: [0, 0, 0, [1, 1, 1], 0, 0], needs: ["coast", "river"], noCount: true, notes: ["Ships are run up onto the strand and goods sold straight from the hulls."]},
  {id: "market", name: "Market", group: "trade", ages: ["viking"], at: [0, 0.1, 0.3, 0, [1, 1, 1], [1, 1, 3]], noCount: true, notes: ["A market within the walls, where the port-reeve takes the king's toll and witnesses every sale."]},
  {id: "wharf", name: "Wharf", group: "trade", ages: ["conversion", "viking"], at: [0, 0, 0, 0.5, 0.4, [1, 1, 2]], needs: ["coast", "river"], notes: ["Timber revetments along the bank, filled in behind with brush and rubbish."]},
  {id: "timber_bridge", name: "Timber bridge", group: "trade", ages: ["conversion", "viking"], at: [0.05, 0.2, 0.3, 0.2, 0.6, [1, 1, 2]], needs: ["river"], notes: ["A timber bridge on piles; every free man owes work on the bridge."]},
  {id: "ford", name: "Ford or ferry", group: "trade", ages: ["settlement", "conversion", "viking"], at: [0.8, 0.8, 0.7, 0.5, 0.4, 0.2], needs: ["river"], noCount: true, unless: "timber_bridge"},
  {id: "roman_road", name: "Roman road", group: "trade", ages: ["settlement", "conversion", "viking"], at: [0.2, 0.2, 0.3, 0.2, 0.5, 0.6], needs: ["crossroads"], noCount: true, notes: ["The old paved road, broken now, but still the straightest way."]},
  {id: "traders_booths", name: "Traders' booths", group: "trade", ages: ["conversion", "viking"], at: [0, 0, 0.2, [1, 3, 10], [1, 2, 8], [1, 8, 30]], notes: ["Frisian cloth, Rhineland pots and wine, quernstones and whetstones.", "Furs, walrus ivory and amber from the Norse lands."]}
];


// ================================================================================================================
// Style: Late Middle Ages (version 7 on)
// ================================================================================================================
// Brief: docs/styles/late-middle-ages.md (approved by Nick 2026-12-23). Tables from the review sheets in project files
// (town/lma-*-drafts.csv), approved 2026-12-23. Built on the High Middle Ages tables: every HMA building, Where line and
// name stays, with the changes and additions below. Entries may carry `ages` (all when left out).
const LMA_AGES = {
  famine: { label: 'Famine age', years: 'c. 1300 to 1348', weight: 30, text: 'England at its most crowded: every field ploughed, the Great Famine, villeins still bound to the manor.' },
  plague: { label: 'Plague age', years: 'c. 1348 to 1400', weight: 30, text: 'The Black Death and its returns: empty holdings, plague pits, high wages, the Peasants\' Revolt, the first guns.' },
  recovery: { label: 'Recovery age', years: 'c. 1400 to 1500', weight: 40, text: 'Fewer, richer people: sheep runs and lost villages, cloth towns, wool churches, brick and chimneys.' }
};
const LMA_ALL = Object.keys(LMA_AGES);
const LMA_POP = { // population by age: crowded before the plague, smaller after
  hamlet: { famine: [20, 120], plague: [10, 80], recovery: [10, 80] },
  village: { famine: [120, 700], plague: [80, 450], recovery: [80, 450] },
  smalltown: { famine: [700, 2500], plague: [500, 1800], recovery: [500, 1800] },
  largetown: { famine: [2500, 10000], plague: [1800, 7000], recovery: [1800, 7000] },
  city: { famine: [10000, 30000], plague: [7000, 25000], recovery: [7000, 25000] }
};
const LMA_SIZES = {};
for (const [k, z] of Object.entries(HMA_SIZES)) {
  const pa = LMA_POP[k];
  LMA_SIZES[k] = Object.assign({}, z, { ages: LMA_ALL, popAge: pa, pop: [Math.min(...Object.values(pa).map((x) => x[0])), Math.max(...Object.values(pa).map((x) => x[1]))] });
}
LMA_SIZES.smalltown.text = 'A market town with a guildhall, an inn and a few guilds.';
LMA_SIZES.largetown.text = 'A walled town of several parishes and many guilds, perhaps with guns on the walls.';

const LMA_ECONOMIES = {
  grain: Object.assign({}, HMA_ECONOMIES.grain),
  wool: Object.assign({}, HMA_ECONOMIES.wool),
  cloth: Object.assign({}, HMA_ECONOMIES.cloth),
  fishing: Object.assign({}, HMA_ECONOMIES.fishing),
  timber: Object.assign({}, HMA_ECONOMIES.timber),
  mining: Object.assign({}, HMA_ECONOMIES.mining),
  salt: Object.assign({}, HMA_ECONOMIES.salt),
  trade: Object.assign({}, HMA_ECONOMIES.trade),
  pilgrims: { label: 'Pilgrims', tags: ['pilgrims'], prefer: 'crossroads', where: ['river', 'coast', 'crossroads', 'hills', 'forest', 'farmland'], from: 'smalltown' }
};
const LMA_ECONOMY_TEXT = {
  grain: ['Wheat, barley and oats from the open fields.', { text: 'Wheat, barley and oats from the open fields; in the famine years the harvest failed three times running.', ages: ['famine'] }, { text: 'Barley for the brewers and wheat for the towns; the fields that are left are better tended than before the plague.', ages: ['plague', 'recovery'] }, { text: 'Grain still, though every year another field goes down to grass.', ages: ['plague', 'recovery'] }],
  wool: ['Great flocks of sheep; the wool goes to the staple at Calais, taxed heavily for the war.', { text: 'Sheep have taken the place of people: the fleeces pay better than the ploughing ever did.', ages: ['plague', 'recovery'] }, 'Wool merchants ride in each summer to buy the clip, and the best fleeces go across the sea.', { text: 'The sheepwalks run for miles, and the {size} is smaller than in grandfather\'s day.', ages: ['plague', 'recovery'] }],
  cloth: ['Broadcloth woven in every cottage and finished in the {size}: the clothiers grow rich.', 'Weaving, fulling and dyeing; the cloth goes to London and on to Antwerp.', { text: 'The cloth trade rebuilt the church and pays for half the {size}\'s chantries.', ages: ['plague', 'recovery'] }, 'Flemish weavers taught the {size} the finer cloths, and the {size} has not looked back.'],
  fishing: ['Herring in season, salted in barrels for the fast days.', 'The boats go out to the far fishing grounds and come back with salt cod.', 'Eels and fish from weirs and traps, sold to the abbeys for fast days.'],
  timber: ['Oak for ships, beams and barrels, carted or floated to the towns.', 'Charcoal for the iron forges and the town bakers.', 'The woods are coppiced in turn, and every part of the tree is sold.'],
  mining: ['Tin from the stannaries, stamped and taxed in the coinage town.', 'Lead and coal dug from pits, and the miners keep their own courts.', 'Iron worked in bloomeries in the hills, carted down to the smiths.'],
  salt: ['Salt boiled from seawater in pans along the shore.', { text: 'Bay salt from France is cheaper now, and the salt pans are failing.', ages: ['recovery'] }, 'The salt goes to the fishing towns for the herring barrels.'],
  trade: ['Wool, cloth and tin go out; wine, spices and silks come in.', 'Hanse merchants bring timber, furs and wax from the Baltic, and pay their own tolls.', 'The {size}\'s merchants trade with Flanders and Gascony, and lend money to the king for the war.', 'Merchants, carters and boats: goods pass through and pay toll.'],
  pilgrims: ['Pilgrims come by the thousand to a famous shrine, and every second house sells badges, candles or beds.', 'The holy well draws the sick from every shire, and the innkeepers bless the saint daily.', 'The shrine\'s pilgrims fill the inns at Easter and Whitsun, and the rest of the year the {size} waits.']
};
for (const [k, e] of Object.entries(LMA_ECONOMIES)) e.text = LMA_ECONOMY_TEXT[k][0];

const LMA_LORDSHIPS = {
  knight: Object.assign({}, HMA_LORDSHIPS.knight, { label: 'A gentleman\'s manor' }),
  baron: Object.assign({}, HMA_LORDSHIPS.baron),
  abbey: Object.assign({}, HMA_LORDSHIPS.abbey),
  crown: Object.assign({}, HMA_LORDSHIPS.crown),
  borough: Object.assign({}, HMA_LORDSHIPS.borough),
  royal_borough: Object.assign({}, HMA_LORDSHIPS.royal_borough),
  cathedral_city: Object.assign({}, HMA_LORDSHIPS.cathedral_city),
  county_city: { label: 'A city and county', sizes: ['city'], ages: ['plague', 'recovery'], weight: 20 },
  leased: { label: 'A leased manor', sizes: ['hamlet', 'village'], ages: ['plague', 'recovery'], weight: 25, force: ['demesne_farm'], names: 'yeomen' },
  sheep_lord: { label: 'An enclosing lord', sizes: ['hamlet', 'village'], ages: ['recovery'], weight: 15, force: ['enclosed_sheep_pastures'] }
};
const LMA_LORDSHIP_TEXT = {
  knight: ['{lord} holds the {size} and lives in the manor house, and keeps a careful account book.', '{lord} is a gentleman of the county and a justice of the peace, and rides to the sessions four times a year.', '{lord} has fought in France and come home rich on ransoms, and is rebuilding the manor house.'],
  baron: ['The {size} is one of many manors of a great lord who lives elsewhere; the steward rides in for the courts.', 'A great lord holds the {size} and sends retainers in the lord\'s livery to keep the tenants in line.', { text: 'The {size} passed to a duke after the last heir died of plague, and the duke has never seen the place.', ages: ['plague', 'recovery'] }],
  abbey: ['The {size} belongs to the abbey of {saint}, whose bailiff collects the rents.', { text: 'The monks of {saint} hold the {size}; there are fewer monks since the plague, but the rents are the same.', ages: ['plague', 'recovery'] }, 'The abbey of {saint} and the townsfolk have been at law over the market for a hundred years.'],
  crown: ['The {size} is the king\'s own land, run by a royal bailiff.', 'The {size} is crown land, granted for life to a royal favorite who squeezes every penny.', 'The king\'s bailiff runs the {size}, and the king\'s purveyors take carts and grain for the French war.'],
  borough: ['{lord} granted the burgesses a charter, and the burgesses run their own market and court.', { text: 'The burgesses bought out {lord}\'s rights after the plague, and now choose a bailiff each year.', ages: ['plague', 'recovery'] }],
  royal_borough: ['The {size} holds a royal charter, and a mayor and council of the richest burgesses rule.', 'The guilds and the mayor quarrel over who rules the {size}, and the king sides with whoever pays.'],
  cathedral_city: ['The bishop rules the cathedral close and the mayor rules the streets, and the two are always at law.', 'The bishop\'s city: the cathedral chapter owns half the houses and collects half the rents.'],
  county_city: ['The king made the city a county in the city\'s own right, with a sheriff of the city\'s own, and the shire\'s sheriff may not enter.', 'A mayor, aldermen and a sheriff of the city\'s own, under a royal charter the merchants paid dearly for.'],
  leased: ['The lord leased the whole manor to {lord}, a yeoman, for a money rent, and lives in town.', '{lord}, a yeoman, farms the old demesne on a long lease and employs half the {size} for wages.'],
  sheep_lord: ['{lord} turned the tenants out and the fields into sheep pasture; a shepherd and dogs do the work now.', '{lord} is buying up the holdings one by one and hedging the fields for sheep, and the {size} shrinks every year.']
};
for (const [k, l] of Object.entries(LMA_LORDSHIPS)) l.text = LMA_LORDSHIP_TEXT[k][0];

// Buildings: the High Middle Ages list with a few changes, then the new ones. A note may be { text, ages }.
const LMA_CHANGED = {
  parish_church: { notes: ['Rebuilt tall and bright with wool money, with a great west tower.', 'Stone, with a squat old tower and new wide windows.', { text: 'Half empty since the plague; the north aisle is shut up.', ages: ['plague', 'recovery'] }] },
  leper_house: { ages: ['famine', 'plague'], notes: ['A little way outside the houses, with a chapel for the lepers; fewer lepers come each year.'] },
  castle: { notes: ['An old stone keep, half in ruin, used now as the gaol and the court.', 'Curtain walls and round towers, kept up by the crown.', { text: 'A stone castle with new gunports cut low in the gatehouse.', ages: ['plague', 'recovery'] }] },
  manor_house: { notes: ['A moated manor house with a gatehouse.', { text: 'A timber-framed hall with a new brick chimney and glass in the parlor windows.', ages: ['recovery'] }, { text: 'An old hall, leased now to a yeoman farmer; the lord lives elsewhere.', ages: ['recovery'], notWith: ['knight'] }, 'A stone hall with a fortified tower.'] },
  reeve_house: { ages: ['famine', 'plague'], notes: ['The reeve is chosen by the manor court each year to oversee the fields.'] },
  fields: { notes: ['Three great fields in strips: winter grain, spring grain and fallow.', { text: 'Open fields still, but half the strips have been swapped and hedged into closes.', ages: ['recovery'] }] }
};
const LMA_NEW_BUILDINGS = [
  {id: "chantry_chapel", name: "Chantry chapel", group: "religion", ages: ["plague", "recovery"], at: [0, 0.15, 0.4, [0.8, 1, 3], [1, 2, 8]], notes: ["A side chapel where a priest is paid to say Mass for a dead merchant's soul, forever.", "A small stone chapel in the churchyard, endowed by a widow after the plague."]},
  {id: "guild_chapel", name: "Guild chapel", group: "religion", at: [0, 0, 0.3, 0.6, [1, 1, 4]], notes: ["The chapel of the fraternity of the Holy Trinity: candles, feasts and decent burials for the members."]},
  {id: "rood_screen_and_doom_painting", name: "Rood screen and Doom painting", group: "religion", at: [0, 0.5, 0.7, 0.8, 0.9], noCount: true, with: ["parish_church"], notes: ["A painted screen carved with saints, and over the chancel arch the Last Judgment, demons dragging the damned to hell."]},
  {id: "plague_pit", name: "Plague pit", group: "religion", ages: ["plague", "recovery"], at: [0.1, 0.3, 0.4, 0.6, [0.9, 1, 3]], notes: ["A long trench outside the churchyard where the dead of 1349 were laid in rows.", "A field no one ploughs; folk say a hundred lie under the grass."]},
  {id: "anchorites_cell", name: "Anchorite's cell", group: "religion", at: [0, 0.03, 0.08, 0.15, 0.3], with: ["parish_church"], notes: ["A holy woman walled into a cell against the church wall, who gives counsel through a small window."]},
  {id: "hermitage", name: "Hermitage", group: "religion", at: [0.05, 0.05, 0.05, 0.05, 0.05], notes: ["A hermit keeps the bridge chapel and begs tolls for the upkeep.", "A hermit lives in a cave above the fields and is said to have visions."]},
  {id: "archery_butts", name: "Archery butts", group: "lord", at: [0.2, 0.7, 1, 1, [1, 1, 3]], noCount: true, notes: ["By law every man must practice the longbow on Sundays and holy days."]},
  {id: "gun_tower", name: "Gun tower", group: "lord", ages: ["plague", "recovery"], at: [0, 0, 0, 0.2, 0.5], with: ["walls"], notes: ["A squat tower with gunports for the town guns, built after the French raids.", "A round tower at the harbor mouth with gunports at the waterline."]},
  {id: "town_gunners_house", name: "Town gunner's house", group: "lord", ages: ["plague", "recovery"], at: [0, 0, 0, 0.1, 0.4], with: ["gun_tower"], notes: ["The town gunner keeps the powder dry and is paid more than any other town officer."]},
  {id: "constables_house", name: "Constable's house", group: "lord", ages: ["plague", "recovery"], at: [0.1, 0.5, 0.4, 0, 0], notes: ["The parish constable keeps the peace and takes vagrants to the justices."]},
  {id: "sessions_hall", name: "Sessions hall", group: "lord", ages: ["plague", "recovery"], at: [0, 0, 0.2, 0.6, [1, 1, 1]], notes: ["The justices of the peace sit here four times a year; laborers asking high wages are fined."]},
  {id: "enclosed_sheep_pastures", name: "Enclosed sheep pastures", group: "land", ages: ["recovery"], at: [0.4, 0.4, 0.2, 0, 0], needs: ["wool"], noCount: true, notes: ["The old strips are hedged into great pastures, and one shepherd does the work of twenty ploughmen."]},
  {id: "ruined_crofts", name: "Ruined crofts", group: "land", ages: ["plague", "recovery"], at: [0.4, 0.5, 0.2, 0, 0], noCount: true, notes: ["Empty house plots since the plague, the walls fallen and nettles growing in the hearths.", "A whole row of cottages gone, the grassed-over earthworks still showing the old lanes."]},
  {id: "deer_park", name: "Deer park", group: "land", at: [0.1, 0.3, 0.2, 0.1, 0], noCount: true, with: ["manor_house", "castle"], notes: ["A park pale of oak palings round the lord's deer; poaching is the great local sport."]},
  {id: "rabbit_warren", name: "Rabbit warren", group: "land", at: [0.15, 0.25, 0.15, 0, 0], notes: ["Long pillow mounds for the lord's coneys, watched by a warrener from a lodge."]},
  {id: "demesne_farm", name: "Demesne farm", group: "land", ages: ["plague", "recovery"], at: [0.1, 0.4, 0.2, 0, 0], notes: ["The lord's own fields, leased now to a yeoman for a money rent."]},
  {id: "brick_kiln", name: "Brick kiln", group: "land", ages: ["recovery"], at: [0, 0.05, 0.2, 0.3, [0.5, 1, 3]], notes: ["Flemish brickmakers fire clay from the river bank; the new gatehouse is all brick."]},
  {id: "tenter_grounds", name: "Tenter grounds", group: "land", at: [0, 0.1, 0.6, 0.8, [1, 1, 3]], needs: ["cloth"], noCount: true, notes: ["Rows of wooden frames where the wet cloth is stretched on hooks to dry."]},
  {id: "beer_brewer", name: "Beer brewer", group: "food", ages: ["recovery"], at: [0, 0, 0, 0.2, [0.6, 1, 3]], notes: ["Flemish brewers make beer with hops; the alewives say the beer is foreign muck."]},
  {id: "clothier", name: "Clothier", group: "craft", ages: ["plague", "recovery"], sv: 600, svFrom: "smalltown", boost: {cloth: 2}, notes: ["Buys the wool, puts the spinning and weaving out to cottages, and sells the finished cloth: the richest man in the {size}."]},
  {id: "shearman", name: "Shearman", group: "craft", sv: 1500, svFrom: "smalltown", boost: {cloth: 2}, notes: ["Raises the nap and shears the cloth smooth with great shears."]},
  {id: "flemish_weavers", name: "Flemish weavers", group: "craft", ages: ["plague", "recovery"], at: [0, 0, 0.1, 0.25, 0.4], needs: ["cloth"], notes: ["A few households of weavers from Flanders, invited by the king; the local weavers resent them."]},
  {id: "pewterer", name: "Pewterer", group: "craft", sv: 2500, svFrom: "largetown"},
  {id: "hosier", name: "Hosier", group: "craft", sv: 2000, svFrom: "largetown"},
  {id: "clockmaker", name: "Clockmaker", group: "craft", ages: ["recovery"], at: [0, 0, 0, 0.05, 0.3], notes: ["Keeps the church clock going and makes a few chamber clocks for the rich."]},
  {id: "spectacle_maker", name: "Spectacle maker", group: "craft", ages: ["recovery"], at: [0, 0, 0, 0, 0.2]},
  {id: "gunpowder_maker", name: "Gunpowder maker", group: "craft", ages: ["plague", "recovery"], at: [0, 0, 0, 0.05, 0.2], notes: ["Saltpeter, sulphur and charcoal ground in a shed well away from the houses."]},
  {id: "printer", name: "Printer", group: "craft", ages: ["recovery"], at: [0, 0, 0, 0, 0.03], notes: ["One of the new presses from Flanders: books of hours, almanacs and pardons, printed by the hundred."]},
  {id: "wool_hall", name: "Wool hall", group: "trade", at: [0, 0, 0.3, 0.5, [0.8, 1, 2]], needs: ["wool", "cloth"], notes: ["Where the wool is weighed and sealed for the staple at Calais.", "A covered hall where cloth is sold on market days."]},
  {id: "hanse_merchants_yard", name: "Hanse merchants' yard", group: "trade", at: [0, 0, 0, 0.1, 0.3], needs: ["coast", "river"], needsAll: ["trade"], notes: ["A walled yard of warehouses and lodgings for the German merchants of the Hanse, who keep their own laws."]},
  {id: "scrivener", name: "Scrivener", group: "trade", sv: 1500, svFrom: "smalltown", notes: ["Writes letters, wills and bonds for those who cannot."]},
  {id: "market_hall", name: "Market hall", group: "trade", ages: ["recovery"], at: [0, 0, 0.3, 0.6, [1, 1, 2]], notes: ["A timber hall on posts: the market under the hall, the town court above."]},
  {id: "stationer", name: "Stationer", group: "trade", ages: ["recovery"], at: [0, 0, 0, 0.1, 0.6], notes: ["Paper, ink and copied books for students and clerks."]}
];
const LMA_NEW_LOW_BUILDINGS = [
  {id: "plague_doctor", name: "Plague doctor", group: "uncanny", ages: ["plague", "recovery"], at: [0, 0.05, 0.2, 0.4, 0.6], notes: ["A wandering doctor in a long coat sells vinegar sponges and charms; a few of his patients live."]},
  {id: "flagellants", name: "Flagellants", group: "uncanny", ages: ["plague"], at: [0, 0.05, 0.1, 0.2, 0.3], notes: ["A band of penitents whip themselves through the streets to turn God's anger; the bishop wants them gone."]},
  {id: "bell_that_rings_alone", name: "Bell that rings alone", group: "uncanny", ages: ["plague", "recovery"], at: [0.02, 0.05, 0.05, 0.05, 0.05], with: ["parish_church"], notes: ["The church bell tolls by itself before a death in the parish."]},
  {id: "shunned_plague_pit", name: "Shunned plague pit", group: "uncanny", ages: ["plague", "recovery"], at: [0.05, 0.1, 0.1, 0.1, 0.1], notes: ["Cattle will not graze over the plague pit, and on still nights the grass moves."]},
  {id: "lollard_preacher", name: "Lollard preacher", group: "uncanny", ages: ["plague", "recovery"], at: [0, 0.05, 0.1, 0.2, 0.3], notes: ["Preaches the Bible in English in a barn; the church says the preacher's books are sorcery, and half the books may be."]}
];
const LMA_BUILDINGS = [...HMA_BUILDINGS.filter((b) => !b.until).map((b) => (LMA_CHANGED[b.id] ? Object.assign({}, b, LMA_CHANGED[b.id]) : b)), ...LMA_NEW_BUILDINGS];

// Where it sits: every High Middle Ages line, and new ones about plague, enclosure and the crowded years.
const LMA_WHERE_NEW = {
  river: [{ label: 'On a river', text: 'Hedged closes run down to the river where the open fields used to be.', ages: ['recovery'] },
    { label: 'On a river', text: 'The river has moved away from the old wharves, and the {size} has followed the river down the valley.' }],
  coast: [{ label: 'On the coast', text: 'The harbor mouth is guarded by two stone towers, with a chain slung between the towers at night.', ages: ['plague', 'recovery'], force: ['harbor'] },
    { label: 'On the coast', text: 'Sand has buried the lower streets of the {size}, and the old quay stands in the dunes.' }],
  crossroads: [{ label: 'At a crossroads', text: 'The old road through the {size} has sunk between high banks, worn down by centuries of carts.' },
    { label: 'At a crossroads', text: 'The crossroads lie at the {size}\'s market cross, under a new timber market hall.', ages: ['recovery'], only: 'big' }],
  hills: [{ label: 'In hill country', text: 'Empty crofts climb the hillside above the {size}, abandoned since the plague.', ages: ['plague', 'recovery'] },
    { label: 'In hill country', text: 'Stone walls run across the high pastures, dividing the sheepwalks.', ages: ['recovery'] }],
  forest: [{ label: 'At the forest edge', text: 'Old fields cut from the forest are going back to scrub and birch, unworked since the plague.', ages: ['plague', 'recovery'] },
    { label: 'At the forest edge', text: 'The deer park pale runs along the forest edge for miles, beside the {size}.' }],
  farmland: [{ label: 'In open farmland', text: 'The grassed-over earthworks of a lost village lie in the next field, the old lanes still showing.', ages: ['recovery'] },
    { label: 'In open farmland', text: 'Thick new hedges cut the old open fields into green closes around the {size}.', ages: ['recovery'] },
    { label: 'In open farmland', text: 'Every scrap of land around the {size} is ploughed, right up to the hilltops and the marsh edge.', ages: ['famine'] }]
};
const LMA_WHERE = {};
for (const k of Object.keys(HMA_WHERE_V3)) LMA_WHERE[k] = [...HMA_WHERE_V3[k], ...(LMA_WHERE_NEW[k] || [])];

const LMA_NAMES = Object.assign({}, HMA_NAMES, {
  extras: { smalltown: ['Market ', 'Chipping ', 'Long ', 'Much '], small: ['Great ', 'Little ', 'Upper ', 'Nether ', 'Kings ', 'Abbots ', 'Bishops '] },
  manorTags: ['Mandeville', 'Lucy', 'Mallet', 'Poges', 'Gifford', 'Basset', 'Beauchamp', 'Courtenay', 'Percy', 'Neville', 'Peverel', 'Hastings'],
  lords: ['Sir John', 'Sir Thomas', 'Sir Henry', 'Sir Edmund', 'Sir Richard', 'Sir William', 'Sir Robert', 'Sir Ralph', 'Sir Humphrey', 'Sir Nicholas',
    'Dame Margery', 'Dame Joan', 'Dame Alice', 'Lady Cecily', 'Lady Eleanor', 'Lady Elizabeth'],
  yeomen: ['John Paston', 'Thomas Stonor', 'Richard Cely', 'William Bowyer', 'Robert Clerk', 'Henry Smyth', 'Agnes Bakere', 'Walter Thatcher', 'John Fuller', 'Margaret Webbe'],
  saints: [...HMA_NAMES.saints, 'St George', 'St Anne', 'St Erasmus', 'Our Lady of Walsingham', 'St Thomas Becket', 'St Christopher'],
  plagueSaints: ['St Roch', 'St Sebastian'],
  inns: [...HMA_NAMES.inns, 'The George', 'The Crown', 'The Rose', 'The White Swan', 'The Bull', 'The Tabard', 'The Chequer', 'The Lion', 'The Bell and Dragon']
});
// plague saints only after the plague came
function lmaNames(age) { return age === 'famine' ? LMA_NAMES : Object.assign({}, LMA_NAMES, { saints: [...LMA_NAMES.saints, ...LMA_NAMES.plagueSaints] }); }
// the extra word or manor tag on a name: Chipping Norton, Little Ashby, Stoke Poges
function lmaNameExtra(ctx, rnd, name, extra) {
  const n = ctx.names;
  if (ctx.sizeKey === 'smalltown' && extra < 0.2) return pick(rnd, n.extras.smalltown) + name;
  if (ctx.sizeIndex <= 1 && extra < 0.1) return pick(rnd, n.extras.small) + name;
  if (ctx.sizeIndex <= 1 && extra < 0.22) return name + ' ' + pick(rnd, n.manorTags);
  return name;
}

function lmaPeople(ctx) {
  if (ctx.sizeIndex >= 2) return [['Craftsfolk, their journeymen and apprentices', 35], ['Laborers, carters and servants', 25], ['Burgesses: freemen who hold a town plot', 12],
    ['Merchants and master craftsmen', 10], ['The poor and beggars', 10], ['Clergy, monks and friars', 5], ['Gentry and their households', 3]];
  if (ctx.age === 'famine') return HMA_PEOPLE.rural;
  return [['Yeomen and husbandmen: free farmers on bigger holdings', 30], ['Copyholders: tenants who hold land by the manor roll', 25], ['Laborers and servants working for wages', 25],
    ['Craftsfolk', 10], ['The lord\'s household and servants', 5], ['Clergy', 2], ['The poor', 3]];
}
// homes: as High Middle Ages, with new names after the plague and timber-framed town houses
function lmaHomes(ctx) {
  const out = hmaHomes(ctx);
  for (const h of out) {
    if (ctx.age !== 'famine' && h.id === 'farmhouses') Object.assign(h, { name: 'Yeomen\'s and husbandmen\'s farmhouses', note: 'Timber-framed farmhouses, some with a new chimney stack.' });
    if (ctx.age !== 'famine' && h.id === 'cottages') Object.assign(h, { name: 'Laborers\' cottages', note: 'One-room cottages with a garden plot, rented for money.' });
    if (h.id === 'burgage') h.note = 'Timber-framed houses on narrow plots, jettied over the street: shop in front, home above.';
    if (ctx.age === 'recovery' && h.id === 'stone_houses') Object.assign(h, { name: 'Merchants\' brick and stone houses', note: 'Undercrofts for goods, the hall above, glass in the windows.' });
  }
  return out;
}

const STYLES = {
  hma: {
    label: 'High Middle Ages', years: 'c. 1000 to 1300',
    text: 'Feudal Europe at its height: manors and open fields, new chartered towns, stone castles and churches, guilds and fairs.',
    sizes: HMA_SIZES, locations: HMA_LOCATIONS, locationWeights: HMA_LOCATION_WEIGHTS, economies: HMA_ECONOMIES, lordships: HMA_LORDSHIPS,
    buildings: HMA_BUILDINGS, names: HMA_NAMES, details: HMA_DETAILS, whereV3: HMA_WHERE_V3, unique: HMA_UNIQUE, people: HMA_PEOPLE, household: 4.5
  },
  ema: {
    since: 6, label: 'Early Middle Ages', years: 'c. 475 to 1000',
    text: 'From the first Anglo-Saxon settlers among the Roman ruins to the walled burhs of the Viking age: timber halls, minsters, thegns and Norse jarls.',
    ages: EMA_AGES, sizes: EMA_SIZES, bigFrom: 'wic', locations: EMA_LOCATIONS, locationWeights: EMA_LOCATION_WEIGHTS, economies: EMA_ECONOMIES,
    lordships: EMA_LORDSHIPS, buildings: EMA_BUILDINGS, names: EMA_NAMES, whereV3: EMA_WHERE,
    details: { economy: EMA_ECONOMY_TEXT, lordship: EMA_LORDSHIP_TEXT }, peopleFor: emaPeople, homes: emaHomes, suffix: emaSuffix, household: 5
  },
  lma: {
    since: 7, label: 'Late Middle Ages', years: 'c. 1300 to 1500',
    text: 'The Great Famine, the Black Death and the long recovery: empty villages and sheep runs, cloth towns and wool churches, chantries, guilds and the first guns.',
    ages: LMA_AGES, sizes: LMA_SIZES, locations: HMA_LOCATIONS, locationWeights: HMA_LOCATION_WEIGHTS, economies: LMA_ECONOMIES, lordships: LMA_LORDSHIPS,
    buildings: LMA_BUILDINGS, names: LMA_NAMES, namesFor: lmaNames, nameExtra: lmaNameExtra, whereV3: LMA_WHERE,
    details: { economy: LMA_ECONOMY_TEXT, lordship: LMA_LORDSHIP_TEXT }, peopleFor: lmaPeople, homes: lmaHomes,
    household: 4, householdAge: { famine: 4.5 }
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

// The Low Fantasy theme's places in this era (they replace LOW_BUILDINGS for this style).
const EMA_LOW_BUILDINGS = [
  {id: "cunning_folk", name: "Cunning folk", group: "uncanny", ages: ["settlement", "conversion", "viking"], at: [0.3, 0.4, 0.5, 0.5, [0.6, 1, 2], [0.8, 2, 4]], notes: ["An old woman with a book of charms against elf-shot, the dwarf-fever and wens.", "A rune-reader who casts lots before a voyage or a feud.", {text: "A Norse seeress who sits on the high seat and speaks the fate of the year.", norse: true}]},
  {id: "barrow_of_an_old_king", name: "Barrow of an old king", group: "uncanny", ages: ["settlement", "conversion", "viking"], at: [0.15, 0.15, 0.2, 0, 0.1, 0], notes: ["Folk say a dragon sleeps on the hoard inside; nobody who dug there came back whole."]},
  {id: "giants_work", name: "Giants' work", group: "uncanny", ages: ["settlement", "conversion", "viking"], at: [0.1, 0.15, 0.2, 0.3, 0.4, 0.6], notes: ["Roman ruins no one can explain; the stones move a little each winter.", "A broken bathhouse where hot water still rises, and voices with the steam."]},
  {id: "haunted_hall", name: "Haunted hall", group: "uncanny", ages: ["settlement", "conversion", "viking"], at: [0.03, 0.05, 0.1, 0, 0.1, 0.2], notes: ["A burned hall where a lord was slain at his own feast; the benches are heard creaking at night."]},
  {id: "elf_haunted_wood", name: "Elf-haunted wood", group: "uncanny", ages: ["settlement", "conversion", "viking"], at: [0.2, 0.2, 0.15, 0, 0, 0], needs: ["forest"], notes: ["Cattle that stray into the wood come back lame, struck by elf-shot."]},
  {id: "wonder_working_relic", name: "Wonder-working relic", group: "uncanny", ages: ["conversion", "viking"], at: [0, 0.05, 0.2, 0.2, 0.3, 0.5], with: ["minster", "estate_church"], notes: ["A saint's tooth in a silver box; the sick sleep beside the box and some wake well."]},
  {id: "strangers_houses", name: "Strangers' houses", group: "uncanny", ages: ["conversion", "viking"], at: [0, 0, 0, 0.15, 0.1, 0.3], notes: ["A dwarf smith from the hills who works only at night.", "An elf trader who sells cloth that never wears out, and never comes twice."]}
];

// The Low Fantasy theme in the Late Middle Ages: every High Middle Ages place and line, and some of the plague years.
const LMA_LOW_BUILDINGS = [...LOW_BUILDINGS, ...LMA_NEW_LOW_BUILDINGS];
const LMA_LOW_MAGIC = [...LOW_MAGIC,
  'Magic is rare and feared; the church preaches against sorcery, and the cunning folk keep their heads down.',
  'An alchemist in the {size} holds a royal license to seek the secret of gold, and the alchemist\'s furnaces burn all night.',
  'Folk say the lord\'s family is cursed: every heir dies before thirty.',
  { text: 'In the famine years a wise woman fed half the {size} from a basket that never emptied, or so the survivors say.', ages: ['famine'] },
  { text: 'When the plague came, the priest saw a pale lady walk the lanes, and every house the lady passed lost a soul.', ages: ['plague', 'recovery'] },
  { text: 'Charms against the pestilence hang on every door; one family that wore a saint\'s ring all lived.', ages: ['plague', 'recovery'] },
  { text: 'The plague doctors are frauds, all but one, whose patients sometimes rise from their beds.', ages: ['plague', 'recovery'] },
  { text: 'A dancing sickness swept through the {size} last summer; the dancers could not stop for days.', ages: ['plague'] },
  { text: 'The new guns frighten folk more than any witch: a gunner who never misses is said to have sold his soul.', ages: ['recovery'] },
  { text: 'A Lollard\'s English Bible sits hidden in a cottage, and the readers say the words glow in the dark.', ages: ['recovery'] }
];

const THEMES = {
  low: {
    byStyle: { ema: { buildings: EMA_LOW_BUILDINGS, magic: EMA_LOW_MAGIC }, lma: { buildings: LMA_LOW_BUILDINGS, magic: LMA_LOW_MAGIC } },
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
  let style = String(opts.style || '');
  let ageText = opts.age;
  if (style.includes('-')) { ageText = style.slice(style.indexOf('-') + 1); style = style.slice(0, style.indexOf('-')); } // 'ema-conversion'
  if (!STYLES[style]) style = 'hma';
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
  // a style can be newer than the version asked for (Early Middle Ages came with version 6)
  if (v < (S.since || 1)) return toParams(Object.assign({}, opts, { version: S.since }));
  const seed = String(opts.seed || '').trim() || newSeed();
  const p = { v, style, theme, size, location, economy, seed, rerolls: cleanRerolls(opts.rerolls) };
  if (S.ages) p.age = choice(ageText, S.ages); // only styles with ages carry one, so older towns' params stay the same
  return p;
}

// How many of a building, from its `at` and `sv` rules.
function count(b, ctx) {
  if (b.needs && !b.needs.some((t) => ctx.tags.has(t))) return 0;
  if (b.needsAll && !b.needsAll.every((t) => ctx.tags.has(t))) return 0;
  if (b.not && b.not.some((t) => ctx.tags.has(t))) return 0;
  if (b.with && !b.with.some((id) => ctx.built[id])) return 0;
  if (b.unless && ctx.built[b.unless]) return 0;
  if (ctx.ban.has(b.id)) return 0;
  if (b.ages && !b.ages.includes(ctx.age)) return 0;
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
  } else if (b.notesByAge) item.note = pick(rnd, b.notesByAge[ctx.age]);
  else if (b.notes) { // a note can be for Norse places only ({ text, norse: true })
    const notes = b.notes.filter((x) => typeof x === 'string' || ((!x.norse || ctx.norse) && (!x.ages || x.ages.includes(ctx.age)) && (!x.notWith || !x.notWith.includes(ctx.lordshipKey))));
    const x = pick(rnd, notes);
    item.note = typeof x === 'string' ? x : x.text;
  }
  if (item.note && item.note.includes('{size}')) item.note = ctx.sizeWord(item.note);
  if (b.named) {
    const list = b.named === 'church' ? ctx.names.saints.map((s) => s + '\'s')
      : b.named === 'hall' ? ctx.names.halls.map((h) => { const t = h.replace('{lord}', ctx.lordName); return t[0].toUpperCase() + t.slice(1); }) : ctx.names.inns;
    const shown = Math.min(n, 6);
    item.names = [];
    for (let i = 0; i < shown; i++) item.names.push(ctx.takeName(b.named, list));
  }
  if (b.group === 'uncanny') item.uncanny = true;
  // in a unique town, the places that come from the misfit economy (fishing boats in the hills) are marked
  if (ctx.unique && b.needs && b.needs.some((t) => ctx.economyTags.includes(t) && !ctx.locationTags.includes(t))) item.unique = true;
  return item;
}

function homes(ctx) { return ctx.style.homes ? ctx.style.homes(ctx) : hmaHomes(ctx); }
function hmaHomes(ctx) {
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
  const table = ctx.style.peopleFor ? ctx.style.peopleFor(ctx) : ctx.sizeIndex <= 1 ? ctx.style.people.rural : ctx.style.people.town;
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
  const suffix = ctx.style.suffix ? ctx.style.suffix(ctx, rnd) : rnd() < 0.5 && own.length ? pick(rnd, own) : pick(rnd, n.suffixes.any);
  let prefix = pick(rnd, n.prefixes);
  if (ctx.style.suffix && prefix.toLowerCase() === suffix) prefix = n.prefixes[0]; // no Ceasterceaster
  if (prefix.toLowerCase().endsWith(suffix[0])) prefix = prefix.slice(0, -1); // Ashham -> Asham
  let name = prefix + suffix;
  const extra = rnd();
  if (ctx.style.nameExtra) name = ctx.style.nameExtra(ctx, rnd, name, extra);
  else if (ctx.sizeKey === 'smalltown' && extra < 0.15) name = 'Market ' + name;
  else if (ctx.sizeIndex <= 1 && extra < 0.1) name = pick(rnd, ['Great ', 'Little ', 'Upper ', 'Nether ']) + name;
  return name;
}

function build(opts = {}) {
  const p = toParams(opts);
  const style = STYLES[p.style];
  const theme = Object.assign({}, THEMES[p.theme], (THEMES[p.theme].byStyle || {})[p.style]); // a theme can have its own places for a style
  const sizeOrder = Object.keys(style.sizes);
  const v4 = p.v >= 4;
  const among = (val, keys) => (val === 'any' ? keys : keys.filter((k) => val.split('-').includes(k)));
  // version 6 on, styles with ages (Early Middle Ages): one age among those picked, then a Norse place or not; sizes,
  // economies, lordships, buildings and lines that do not belong to that age (or to that kind of place) drop out.
  // Older styles have no ages, so none of this touches them.
  let age = null, norse = false, inAge = () => true;
  if (style.ages) {
    const agePicks = among(p.age || 'any', Object.keys(style.ages));
    const sizePicks = among(p.size, sizeOrder);
    const ageFit = agePicks.filter((a) => sizePicks.some((z) => style.sizes[z].ages.includes(a)));
    age = weighted(stream(p.seed, 'age'), (ageFit.length ? ageFit : agePicks).map((a) => [a, style.ages[a].weight]));
    inAge = (e) => !e.ages || e.ages.includes(age);
    const okEcon = Object.keys(style.economies).filter((k) => inAge(style.economies[k]));
    const picked = among(p.economy, okEcon);
    norse = age === 'viking' && ((picked.length > 0 && picked.every((k) => style.economies[k].norse)) || stream(p.seed, 'norse')() < 0.3);
  }
  const econOk = (k) => inAge(style.economies[k]) && (style.economies[k].norse === undefined || style.economies[k].norse === norse);
  let econPicks = among(p.economy, Object.keys(style.economies));
  if (style.ages) { const ok = econPicks.filter(econOk); econPicks = ok.length ? ok : Object.keys(style.economies).filter(econOk); }
  const econFits = (k, loc, si) => { const e = style.economies[k]; return (!loc || e.where.includes(loc)) && (!e.from || si >= sizeOrder.indexOf(e.from)); };
  const pickedEconomy = !v4 && p.economy !== 'any' ? style.economies[p.economy] : null;
  const fromSize = pickedEconomy && pickedEconomy.from ? sizeOrder.indexOf(pickedEconomy.from) : 0;
  let sizeKey;
  if (v4) { // version 4: a random size among those picked, preferring ones some picked economy fits
    let picked = among(p.size, sizeOrder);
    if (style.ages) { const ok = picked.filter((k) => inAge(style.sizes[k])); picked = ok.length ? ok : sizeOrder.filter((k) => inAge(style.sizes[k])); }
    const fit = picked.filter((k) => econPicks.some((e) => econFits(e, null, sizeOrder.indexOf(k))));
    sizeKey = weighted(stream(p.seed, 'size'), (fit.length ? fit : picked).map((k) => [k, style.sizes[k].weight]));
  } else {
    sizeKey = p.size !== 'any' ? p.size
      : weighted(stream(p.seed, 'size'), sizeOrder.filter((k, i) => i >= fromSize).map((k) => [k, style.sizes[k].weight]));
  }
  const size = style.sizes[sizeKey];
  const sizeIndex = sizeOrder.indexOf(sizeKey);
  const big = sizeIndex >= (style.bigFrom ? sizeOrder.indexOf(style.bigFrom) : 2);

  // population: anywhere in the size's range, leaning to the small end, as real towns did
  const pr = stream(p.seed, 'population');
  const popRange = size.popAge && age ? size.popAge[age] : size.pop; // Late Middle Ages: smaller after the plague
  const population = Math.round(popRange[0] + (popRange[1] - popRange[0]) * Math.pow(pr(), 1.6));
  const households = Math.max(3, Math.round(population / ((style.householdAge && style.householdAge[age]) || style.household)));

  // where it sits
  const part = (key, name) => (p.rerolls[name] ? key + '~' + p.rerolls[name] : key);
  const lr = stream(p.seed, part('location', 'where'));
  const lw = style.locationWeights[big ? 'big' : 'small'];
  let fits, locationKey;
  if (v4) { // version 4: a random location among those picked, preferring ones some picked economy fits
    let picked = among(p.location, Object.keys(lw));
    if (size.locations) { const ok = picked.filter((k) => size.locations.includes(k)); picked = ok.length ? ok : size.locations; } // a wic is on the water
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
    const ok = (list || []).filter((d) => (!d.only || d.only === (big ? 'big' : 'small')) && (typeof d === 'string' || inAge(d)));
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
    return e.where.includes(locationKey) && (!e.from || sizeIndex >= sizeOrder.indexOf(e.from)) && (!style.ages || econOk(k));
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

  if (norse) tags.add('norse');
  const ctx = {
    v: p.v, seed: p.seed, style, age, norse, sizeWord, sizeKey, sizeIndex, sizeOrder, population, households, locationKey, nameLocationKey, tags,
    unique, uniqueLines: !!uniqueLines, economyTags: economy.tags, locationTags: location.tags,
    names: style.namesFor ? style.namesFor(age) : style.names, built: {}, force: new Set(whereDetail.force || []), ban: new Set(whereDetail.ban || []), stream: (key, name) => stream(p.seed, part(key, name))
  };
  const used = {};
  ctx.takeName = (kind, list) => { // a fresh name each time, until the list runs out
    used[kind] = used[kind] || shuffle(stream(p.seed, part('names:' + kind, NAME_PART[kind])), list);
    return used[kind].shift() || pick(stream(p.seed, part('names:' + kind + ':more', NAME_PART[kind])), list);
  };

  // who holds it
  const hr = stream(p.seed, part('lordship', 'lordship'));
  const lordships = Object.keys(style.lordships).filter((k) => { const l = style.lordships[k];
    return l.sizes.includes(sizeKey) && inAge(l) && (!style.ages || l.norse === undefined || l.norse === norse); });
  const lordshipKey = weighted(hr, lordships.map((k) => [k, style.lordships[k].weight]));
  const lordship = style.lordships[lordshipKey];
  ctx.lordshipKey = lordshipKey;
  if (!uniqueLines && lordship.force && (!lordship.forceFrom || sizeIndex >= sizeOrder.indexOf(lordship.forceFrom))) for (const id of lordship.force) ctx.force.add(id);
  const name = townName(ctx);
  const lordGiven = pick(hr, lordship.names ? ctx.names[lordship.names] : norse && style.names.norseLords ? style.names.norseLords : style.names.lords);
  const lord = lordGiven + ' of ' + name;
  ctx.lordName = lordGiven;
  const lordSaint = ctx.takeName('saint', ctx.names.saints);
  let lordshipLine = detail('lordship', style.details && style.details.lordship[lordshipKey]) || lordship.text;
  if (typeof lordshipLine !== 'string') lordshipLine = lordshipLine.text; // lines with ages are { text, ages }
  let lordshipText = uniqueLines ? sizeWord(uniqueLines.lordship.text) : lordshipLine.replace('{lord}', lord).replace('{saint}', lordSaint);
  if (lordshipText.includes('{size}')) lordshipText = sizeWord(lordshipText);
  const lordshipLabel = uniqueLines ? uniqueLines.lordship.label : lordship.label;
  let economyText = uniqueLines ? sizeWord(uniqueLines.economy) : detail('economy', style.details && style.details.economy[economyKey]) || economy.text;
  if (typeof economyText !== 'string') economyText = economyText.text;
  if (economyText.includes('{size}')) economyText = sizeWord(economyText);
  let magic = uniqueLines ? sizeWord(uniqueLines.magic) : detail('magic', theme.magic) || theme.text;
  if (typeof magic !== 'string') magic = magic.text; // lines with ages are { text, ages }
  if (magic.includes('{size}')) magic = sizeWord(magic);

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
    ...(age ? { age: { key: age, label: style.ages[age].label, years: style.ages[age].years }, norse } : {}),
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
  const style = p.age && p.age !== 'any' ? `${p.style}-${p.age}` : p.style; // ages picked join the style: ema-conversion-viking
  return `T${p.v}.${style}.${p.theme}.${p.size}${where}.${p.seed}` + (r || p.seed.includes('~') ? '~' + r : '');
}
function parseCode(text) {
  const m = /^T(\d+)\.([a-z]+(?:-[a-z]+)*)\.([a-z]+)\.([a-z-]+)(?:\+([a-z-]+)\+([a-z-]+))?\.(.+)$/.exec(String(text || '').trim());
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
  if (p.age && p.age !== 'any') q.age = p.age;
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
  return { version: v, style: q.get('style'), age: q.get('age') || 'any', theme: q.get('theme'), size: q.get('size'), location: q.get('loc') || 'any', economy: q.get('econ') || 'any', seed: q.get('s'), rerolls: q.get('r') || {} };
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
  const era = o.age ? `${o.styleLabel} (${o.age.label}${o.norse ? ', a Norse place' : ''})` : o.styleLabel;
  const lines = [`# ${o.name}`, '', `*${o.size.label} of ${about}${o.population.toLocaleString('en-US')} people (${o.households.toLocaleString('en-US')} households). ${era}, ${o.themeLabel}.*`, ''];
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
