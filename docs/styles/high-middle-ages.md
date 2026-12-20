# Style brief: High Middle Ages

**Status:** approved (describes the live style, `hma`, generator version 5). Written 2026-12-20 from what `town.js` builds.

## Span and setting

c. 1000 to 1300. Modeled mainly on England after the Norman Conquest, with some of northern France and the Low Countries (free cities, great cloth fairs).

Feudal Europe at its height. Most people live in villages round a church and a lord's manor, farming strips in great open fields and owing the lord work and rent. Population is rising, so new land is being cleared and new towns founded on empty fields with a charter. Stone is spreading: parish churches, castles, abbeys and cathedrals are rebuilt in stone, while houses stay timber, wattle and thatch. Towns win charters, hold weekly markets and yearly fairs, and their craftsmen form guilds. Money is everywhere, in silver pennies.

## Existed / did not exist yet

**Existed (fair to use):**
- Water mills everywhere (Domesday Book, 1086, already lists over 5,600) and fulling mills for cloth.
- Post windmills, but only from the 1180s on.
- Heavy plough, horse collar, horseshoes; two-field and three-field rotation.
- Motte-and-bailey castles (brought by the Normans after 1066), then stone keeps, then curtain walls with round towers.
- Stone parish churches, abbeys, priories and cathedrals; friars from the 1220s.
- Chartered boroughs, burgesses, weekly markets, yearly fairs, merchant and craft guilds (12th century on).
- Hospitals, almshouses, leper houses, grammar schools; universities in a few great cities.
- Silver pennies; money changers and moneylenders.
- Wheelbarrow (1170s), the magnetic compass (c. 1190), true chimneys (12th century), horizontal treadle loom (11th century), blast furnace (c. 1150, rare).
- Longbow (13th century), crossbow, mail armor; plate only as small pieces late in the period.
- Late in the span only: spinning wheel, spectacles (1280s), paper (rare, imported), the first mechanical clocks.

**Did not exist yet (never write these):**
- Gunpowder weapons of any kind (first European cannon 1324), pistols, muskets.
- Printing presses and printed books (1440s); newspapers.
- Full plate armor, rapiers, tricorne hats, powdered wigs.
- Potatoes, tomatoes, maize, tobacco, chocolate, coffee, tea (none from the Americas or the Far East trade).
- Hourglasses (first record 1338), pocket watches, public clocks striking the hours (very late at most).
- Glass windows in ordinary houses; brick houses (brick is rare outside the Low Countries).
- Police, banks in the modern sense, workhouses, factories.
- Enclosed sheep runs replacing whole villages, and fields emptied by plague (those are Late Middle Ages).

## Settlement sizes

| Size | People | Word | Always or usually has |
|---|---|---|---|
| Hamlet | 20 to 100 | hamlet | A cluster of farms, usually no church of its own (a chapel of ease at most), open fields and meadow. |
| Village | 100 to 600 | village | A parish church, the lord's manor house, a mill, a smithy, an alehouse, open fields. |
| Small town | 600 to 2,000 | town | A charter, a weekly market, its own trades, often a guildhall and tollbooth. |
| Large town | 2,000 to 8,000 | town | Several parishes, guilds, walls and gates, friaries, trade from afar. |
| City | 8,000 to 25,000 | city | Walls, a castle, many churches, often a cathedral, every trade. |

Households average 4.5 people.

## Building and materials

- **Houses:** timber frames, wattle and daub, thatch. Cottages of one or two bays; town houses built narrow on long burgage plots, shop at the front.
- **Lord's buildings:** manor houses of timber or stone, some moated or with a tower; castles from timber motte to stone keep to curtain walls.
- **Churches:** stone, with towers; the oldest building for miles in most villages.
- **Defenses:** ditch and palisade for villages that fear raids; stone walls and gates for towns.
- **Roofs:** thatch, wooden shingles, stone slates; tiles in richer towns.

## Land and farming

Open fields in strips, two or three great fields with one lying fallow. Common meadow for hay, common pasture, common woods for fallen wood and pigs (the deer are the lord's). The lord's mill, oven and dovecote are monopolies. Pinfolds for strays, barns and granaries, a tithe barn for the church's tenth.

## Church and religion

Parish churches, chapels of ease, wayside crosses, priories and abbeys (black monks, canons, nuns), friaries in towns from the 1220s, cathedrals in bishops' cities. Hospitals and almshouses run by religious orders, leper houses outside the houses. Tithes, relics, pilgrimages, fast days (hence the fishponds and the eel rents).

## Lordship, law and offices

- **Who holds a place** (`HMA_LORDSHIPS`): a knight holding a manor of his fee; an absent baron (steward and reeve run it); an abbey (its bailiff collects the rents); the crown (a royal bailiff or the sheriff); a lord's borough with a charter; a royal borough; a cathedral city; a self-governing city.
- **Offices:** lord, steward, bailiff, reeve (a villein chosen yearly), hayward, sheriff, mayor, burgesses, town council, guild wardens, the night watch.
- **Law:** manor court, borough court in the guildhall, stocks and pillory, the tollbooth and gaol, gallows at the crossroads.

## People and ranks

Village shares (`HMA_PEOPLE.rural`): villeins 45, cottars 33, freeholders 9, craftsfolk 7, the lord's household 4, clergy 2.

Town shares (`HMA_PEOPLE.town`): craftsfolk with journeymen and apprentices 34, laborers, carters and servants 28, burgesses 14, the poor 10, merchants 6, clergy 5, nobles and knights 3.

Ranks, top to bottom: king, barons and earls, bishops and abbots, knights, freeholders and burgesses, villeins (unfree, owe labor), cottars and bordars (little land), servants and the poor. Slavery has all but ended by 1100.

## What a place lives on

From `HMA_ECONOMIES` (economy: locations it fits; smallest size):

- **Grain:** any location.
- **Wool:** farmland, hills, crossroads.
- **Fishing:** coast, river.
- **Timber and charcoal:** forest.
- **Mining** (tin, lead and silver, iron, copper, coal): hills.
- **Salt** (pans boiling seawater): coast.
- **Cloth** (weaving, fulling, dyeing): river, farmland, crossroads, hills; small town and up.
- **Trade** (merchants, carters, tolls, fairs): river, coast, crossroads; small town and up.

An economy in a location it does not fit makes a **unique** place (`HMA_UNIQUE`), whose text may be more fantastical than the rest.

## Trades and services

Small places: smithy, carpenter, wheelwright, potter, weaver, tanner, shoemaker, mason, thatcher, alehouse. Towns add by support value (one per so many people): baker, butcher, fishmonger, tailor, cooper, chandler, dyer, bowyer and fletcher, barber-surgeon, apothecary, tavern, inn, mercer. Large towns and cities add cookshops, poulterers, wine sellers, saddlers, cutlers, locksmiths, glovers, hatters, furriers, goldsmiths, armorers, ropemakers, woodcarvers, scribes, spicers, money changers, physicians, bathhouses; cities add bookbinders and illuminators.

## Era words

**Spelling only** (this style's spelling; other styles may swap): gaol, harbor, armorer, plough.

**Era terms** (belong to this era; check before using them in another style): villein, cottar, bordar, burgess, borough, charter, reeve, bailiff, steward, sheriff, guild, guildhall, tollbooth, manor, knight's fee, tithe, friary, chapel of ease, pinfold, burgage plot, fair.

## Names

Place names from Old English parts (`HMA_NAMES`): Ash-, Oak-, Thorn-, Wal- plus -ton, -ham, -by, -ley, -worth, -ford, -mouth, -combe, -hurst, -gate. Lords: Sir Hugh, Sir Walter, Lady Matilda (Norman French names). Saints: St Mary, St Peter, St Botolph, St Swithun. Inns: The Red Lion, The White Hart, The Woolpack.

## Low Fantasy fit

Magic is rare, feared and half-believed; the church preaches against sorcery. Cunning folk, relics that sometimes work, alchemists in towns, a rare hedge wizard, standing stones and barrows from before the faith, haunted ruins, witch-finders with a bishop's license, a few dwarf or elf households in big towns.

## In the generator

`STYLES.hma` in `town.js`: `HMA_SIZES`, `HMA_LOCATIONS` and `HMA_LOCATION_WEIGHTS`, `HMA_ECONOMIES`, `HMA_DETAILS` (v2 texts), `HMA_WHERE_V3` (Where lines, v3 on), `HMA_UNIQUE` (misfit pairs, v5 on), `HMA_LORDSHIPS`, `HMA_BUILDINGS`, `HMA_NAMES`, `HMA_PEOPLE`.

**Watch list** (live content that sits at the edge of the span; fine as is, but do not lean on it): windmills (only from the 1180s), friaries (from the 1220s), craft guild halls (mostly 13th century), spectacles and clocks (not in the tables; keep it that way).

## Sources

- Medieval technology, dates of first appearance: https://en.wikipedia.org/wiki/Medieval_technology
- Domesday Book (5,624 mills, 28,000 slaves among 268,984 households): https://en.wikipedia.org/wiki/Domesday
- State and Society in the High Middle Ages (1000 to 1300): https://facstaff.bloomu.edu/mhickey/state_and_society_in_the_high_mi.htm
- Changes in medieval commerce and production (towns, charters, guilds, fairs): https://www.dbu.edu/mitchell/medieval-resources/economicchangesmedieval.html
- Motte-and-bailey castles and the Norman Conquest: https://historicengland.org.uk/images-books/publications/iha-earthwork-castles/heag202-earthwork-and-timber-castles
- Support values for trades follow the method of S. John Ross, "Medieval Demographics Made Easy", as used in `HMA_BUILDINGS`.
