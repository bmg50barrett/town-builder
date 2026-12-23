# Town Builder

A one-page random settlement builder for D&D. Live at https://town.duckweed.dev/, or open `index.html` in a browser. The tables and build rules are in `town.js`, which the page loads; keep the two files side by side.

The page is in the house style of Duckweed's D&D Tools, shared with [Dungeon Drafter](https://github.com/bmg50barrett/Dungeon-Maker), the [Encounter Roller](https://github.com/bmg50barrett/duckweeds-encounter-roller), the [Loot Generator](https://github.com/bmg50barrett/Loot-Generator) and the [Puzzle Maker](https://github.com/bmg50barrett/puzzle-generator). `aeldara.css`, `aeldara.js` and `fonts/` are copies of Dungeon-Maker's originals; change them there and copy them here.

## What it makes

Pick a **Style** and a **Theme**, and turn chips on or off for **Size**, **Economy** and **Location** (all on to start, with All / None links, as in the other tools). With several on, the seed picks one of each, preferring an economy and location that fit each other. If none of the economies on fits any location on (Fishing with only Hills, say), the town is a **unique** place built on that misfit. A group with nothing on greys out the Build buttons. Each town has:

- **A name, size and population**, with households.
- **Where it sits** (river, coast, crossroads, hills, forest edge, open farmland), **what it lives on** (grain, wool, fishing, timber, mining, salt, cloth, trade) and **who holds it** (a knight, an absent baron, an abbey, the crown, a chartered borough, a bishop...). These feed the building rules: a river town gets water mills and a bridge, a wool town gets sheepcotes, weavers and fulling mills, an abbey's town gets its priory.
- **Varied details:** each of those lines, and the **Magic** line, is picked from several versions (On the bank of a river, In a river bend, On both banks of a river...), and some bring something with them: a town on both banks always has a bridge, a river mouth counts as a river too.
- **People:** who lives there, by rank and work.
- **Every building and trade**, grouped: church, lord and law, the land, food and drink, crafts, trade and travel, homes. Small places get the archetypal set (church, manor, mill, smithy, alehouse, open fields, cottages); towns add trades by "support value" (one baker for every 800 or so people, one shoemaker per 150, and so on). Churches, inns, taverns and alehouses get names.
- **The theme's touches**, listed in their own group.

**Reroll** beside the name, each line of the summary and each group rolls just that part again; the rest of the town stays. Parts that hang on it follow: a new place to sit can bring a bridge or a harbor (and a new trade), a new lord can bring or take away the manor house and its dovecote, a new set of churches can change the relic. The name never changes unless you reroll it.

Visuals (maps, pictures) are planned for later.

### Styles and themes

- **High Middle Ages** (c. 1000 to 1300): five sizes, from hamlet (20 to 100 people) to city (8,000 to 25,000).
- **Early Middle Ages** (c. 475 to 1000), from version 6: an extra **Age** chip group (Settlement, Conversion, Viking and burh; several on = one at random) decides what can appear. Six sizes: hamlet, village (Viking age only), estate center, wic (an unwalled trading town of the Conversion age, always on the water), burh and great burh (Viking age). A seventh location, the fens. Some Viking age places are Norse, with jarls, longhouses, Norse names and raiding. Timber halls, minsters, mints, food rents; no castles, knights, guilds or slaves.
- **Late Middle Ages** (c. 1300 to 1500), from version 7: Age chips for the Famine (to 1348), Plague (1348 to 1400) and Recovery (1400 to 1500) ages. Built on the High Middle Ages tables, with smaller places after the plague, yeomen, copyholders and wage laborers in place of villeins, chantries, plague pits, ruined crofts, enclosed sheep runs, cloth towns, Flemish weavers, Hanse merchants, rare guns and gunners, a Pilgrims economy and new lords (leased manors, enclosing lords, cities that are counties).
- **Low Fantasy**: magic real but rare and feared, the odd true miracle, rare non-humans. Adds cunning folk, relics, alchemists, hedge wizards, standing stones, barrows, haunted ruins and the like.

Each style has a brief in [`docs/styles/`](docs/styles/) listing what existed in its era, what did not, and its words and ranks; new content is checked against it. A style is one entry in `STYLES` in `town.js` (sizes, locations, economies, lordships, buildings, names, people); a theme is one entry in `THEMES` (its text and its own buildings). Add more of either the same way.

## Seeds, codes and links

Every town has a **town code** like `T1.hma.low.any.k3x9pq`: generator version, style, theme, size, seed. Picked ages join the style (`T6.ema-conversion-viking.low.any.k3x9pq`; plain `ema` is any age). A picked location or economy joins the size, several picks joined by `-` (`T4.hma.low.village-smalltown+coast+fishing.k3x9pq`). Rerolled parts follow a `~` (`T1.hma.low.any.k3x9pq~food2,name1`). The page address holds the same, so "Copy town link" and "Copy town code" both rebuild the town exactly. You can also type any word as a seed: it builds with the settings on the page and the newest version.

**Shared towns never change.** The code carries the version it was made with, and the generator keeps every old version working:

- When a table or rule changes, raise `VERSION` in `town.js`. Give new table entries `since: N`, retire old ones with `until: N`, and branch rule changes on `ctx.v`. Never edit or reorder what an older version reads.
- Each part of the town rolls from its own named stream of the seed, so a new building type does not reshuffle everything else.
- `tests/pinned-towns.json` holds 40 towns from every version. The tests fail if any of them changes. After raising `VERSION`, run `node tests/town.test.js --pin` to add the new version's towns; it never rewrites an older version's.

Versions so far: 1, the first release; 2, varied details for Where, Lives on, Held by and Magic; 3, thirty geography-only Where lines per location that name the place by its size ("The village sits..."), and People rows that add up to the population exactly; 4, several picks per choice and unique misfit places; 5, unique places get their own Where, Lives on, Held by and Magic (27 pairs); 6, the Early Middle Ages style (High Middle Ages towns build as in 5); 7, the Late Middle Ages style (older styles build as in 6). Older codes still show their old texts.

## Headless use

```js
const Town = require('./town.js');            // or <script src="town.js"></script> for window.Town
const o = Town.build({ style: 'hma', theme: 'low', size: 'village', seed: 'riverford' });
o.name; o.population; o.groups;               // groups: [{ key, label, items: [{ id, name, count, names, note }] }]
Town.build(Town.parseCode('T1.hma.low.any.k3x9pq'));  // rebuild from a code
Town.reroll(o, 'food');                       // one part again: name, where, economy, lordship, people, magic, or a group key
Town.markdown(o);                             // the town as notes
```

## Tests

```
node tests/town.test.js      # table checks, builds of every style, theme and size, codes and links, pinned towns
node tests/style.test.js     # the house style copies have not drifted (with a Dungeon-Maker folder beside this one)
```
