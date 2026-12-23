// The town rules, and the promise that a shared town never changes.
//   node tests/town.test.js          check everything
//   node tests/town.test.js --pin    add pinned towns for a new VERSION (never rewrites an older version's towns)
const fs = require('fs');
const path = require('path');
const Town = require('../town.js');
let failures = 0;
const fail = (msg) => { failures++; if (failures < 30) console.log('  FAIL ' + msg); };

// the tables
for (const [sk, style] of Object.entries(Town.STYLES)) {
  const sizes = Object.keys(style.sizes).length;
  for (const [tk, theme] of Object.entries(Town.THEMES)) {
    const all = [...style.buildings, ...((theme.byStyle || {})[sk] || theme).buildings]; // a theme can have its own places for a style
    const ids = all.map((b) => b.id);
    if (new Set(ids).size !== ids.length) fail(`${sk}+${tk}: building ids repeat`);
    for (const b of all) {
      if (!Town.GROUPS[b.group]) fail(`${b.id}: unknown group ${b.group}`);
      if (b.at && b.at.length !== sizes) fail(`${b.id}: at needs one value per size (${sizes})`);
      if (!b.at && !b.sv) fail(`${b.id}: has neither at nor sv, so it never appears`);
      if ((b.since || 1) > Town.version) fail(`${b.id}: since ${b.since} is newer than VERSION ${Town.version}`);
      for (const id of [...(b.with || []), ...(b.unless ? [b.unless] : [])]) {
        const at = ids.indexOf(id);
        if (at < 0) fail(`${b.id}: depends on unknown ${id}`);
        else if (at > ids.indexOf(b.id)) fail(`${b.id}: depends on ${id}, which is built after it`);
      }
    }
  }
}

// the builds
let n = 0;
for (const style of Object.keys(Town.STYLES)) for (const theme of Object.keys(Town.THEMES)) {
  for (const size of ['any', ...Object.keys(Town.STYLES[style].sizes)]) for (let i = 0; i < 60; i++) {
    const o = Town.build({ style, theme, size, seed: `t${i}` }); n++;
    const text = Town.markdown(o, 'https://x/');
    const id = o.code;
    if (size !== 'any' && o.size.key !== size) fail(`${id}: picked size not used`);
    if (/[{}]/.test(text)) fail(`${id}: a slot was left unfilled`);
    if (/\u2014|\u2013/.test(text)) fail(`${id}: em or en dash (house rule)`);
    if (/undefined|NaN/.test(text)) fail(`${id}: undefined or NaN in the text`);
    const [lo, hi] = Town.STYLES[style].sizes[o.size.key].pop;
    if (o.population < lo || o.population > hi) fail(`${id}: population ${o.population} outside ${lo} to ${hi}`);
    const homes = o.groups.find((g) => g.key === 'homes');
    if (!homes) fail(`${id}: no homes`);
    for (const g of o.groups) for (const it of g.items) if (!(it.count > 0)) fail(`${id}: ${it.id} has count ${it.count}`);
    if (style !== 'ema' && o.size.key !== 'hamlet' && !o.groups.some((g) => g.items.some((it) => /church|chapel|cathedral/i.test(it.name)))) fail(`${id}: a ${o.size.key} with no church`);
    if (['smalltown', 'largetown', 'city'].includes(o.size.key) && !o.groups.some((g) => g.items.some((it) => it.id === 'market'))) fail(`${id}: a town with no market`);
    // a Where line that names a church, a harbor or a bridge gets one, and one that rules them out has none
    const has = (re) => o.groups.some((g) => g.items.some((it) => re.test(it.id)));
    const where = o.location.text;
    if (/\bchurch\b/.test(where) && !has(/church|chapel|cathedral/)) fail(`${id}: Where names a church the town lacks`);
    if (style !== 'ema' && /harbor/.test(where) && !/no natural harbor/.test(where) && !has(/harbor/)) fail(`${id}: Where names a harbor the town lacks`);
    if (/no natural harbor/.test(where) && has(/harbor/)) fail(`${id}: Where rules out a harbor the town has`);
    if (/by the bridge|stone bridges|stone bridge older|Roman stone bridge|timber bridge/.test(where) && !has(/bridge/)) fail(`${id}: Where names a bridge the town lacks`);
    if (/no bridge or ford/.test(where) && has(/bridge|ford/)) fail(`${id}: Where rules out a bridge the town has`);
    if (o.age && style === 'lma') { // Late Middle Ages: nothing from outside the town's age (docs/styles/late-middle-ages.md)
      const ids = o.groups.flatMap((g) => g.items.map((it) => it.id));
      if (o.age.key === 'famine' && ids.some((x) => /gun|plague|ruined_crofts|enclosed|chantry|printer|clockmaker|brick|beer|market_hall/.test(x))) fail(`${id}: a Famine age place with something from after 1348`);
      if (o.age.key === 'famine' && /plague|pestilence|chantr|yeom|enclos/i.test(text)) fail(`${id}: a Famine age text from after 1348`);
      if (o.age.key !== 'recovery' && ids.some((x) => /printer|brick|market_hall|enclosed/.test(x))) fail(`${id}: a Recovery age place too early`);
      if (/musket|pistol|flintlock|potato|tobacco|maize|Protestant|Tudor|Elizabethan|coffee/i.test(text)) fail(`${id}: a word from a later age`);
      if (o.age.key !== 'famine' && /Villein/.test(text)) fail(`${id}: villeins after 1348`);
      const [lo, hi] = Town.STYLES.lma.sizes[o.size.key].popAge[o.age.key];
      if (o.population < lo || o.population > hi) fail(`${id}: population outside the ${o.age.key} range`);
    }
    if (o.age && style === 'ema') { // Early Middle Ages: nothing from outside the town's age (docs/styles/early-middle-ages.md)
      const ids = o.groups.flatMap((g) => g.items.map((it) => it.id));
      if (o.age.key === 'settlement' && ids.some((x) => /minster|church|mint|market|burh_walls|water_mill|cross|shrine/.test(x))) fail(`${id}: a Settlement age place with a church, mint, market or mill`);
      if (o.age.key !== 'settlement' && ids.some((x) => /heathen_temple|sacred_grove/.test(x))) fail(`${id}: a heathen temple after the Settlement age`);
      if (!Town.STYLES.ema.sizes[o.size.key].ages.includes(o.age.key)) fail(`${id}: a ${o.size.key} in the ${o.age.key} age`);
      if (/castle|knight|guild|windmill|friar|slave|gunpowder|tavern|\binn\b|mayor|burgess/i.test(text)) fail(`${id}: a word from a later age`);
      if (o.norse !== /Norse|jarl/.test(o.lordship.label)) fail(`${id}: Norse place and lordship do not agree`);
      if (o.size.key === 'wic' && !['coast', 'river'].includes(o.location.key)) fail(`${id}: a wic away from the water`);
    }
    if (o.version >= 3 && o.people.reduce((t, x) => t + x.count, 0) !== o.population) fail(`${id}: People rows do not add up to the population`);
    // the same code builds the same town, by code and by link
    if (Town.markdown(Town.build(Town.parseCode(o.code))) !== Town.markdown(o)) fail(`${id}: the code does not rebuild the town`);
    if (Town.markdown(Town.build(Town.parseLink(o.link))) !== Town.markdown(o)) fail(`${id}: the link does not rebuild the town`);
  }
}
// rerolls: one part changes, the other groups stay, and the code and link rebuild the rerolled town
for (let i = 0; i < 40; i++) {
  const o = Town.build({ seed: 'rr' + i });
  for (const part of Town.PARTS) {
    const r = Town.reroll(Town.reroll(o, part), part);
    if (Town.markdown(Town.build(Town.parseCode(r.code))) !== Town.markdown(r)) fail(`${r.code}: a reroll code does not rebuild`);
    if (Town.markdown(Town.build(Town.parseLink(r.link))) !== Town.markdown(r)) fail(`${r.link}: a reroll link does not rebuild`);
    if (part === 'name' && r.population !== o.population) fail(`${r.code}: rerolling the name changed the town`);
    if (part !== 'name' && r.name !== o.name) fail(`${r.code}: rerolling ${part} changed the name`);
    if (Town.GROUPS[part]) {
      // groups that do not hang on this one stay the same
      const deps = { lord: ['land', 'uncanny'], religion: ['land', 'uncanny'], craft: [] }[part] || [];
      for (const g of o.groups) if (g.key !== part && !deps.includes(g.key)) {
        const same = r.groups.find((x) => x.key === g.key);
        if (JSON.stringify(same) !== JSON.stringify(g)) fail(`${r.code}: rerolling ${part} changed ${g.key}`);
      }
    }
  }
}
// picked location and economy, versions 1 to 3: a misfit moves to the economy's preferred place or smallest size
{
  const S = Town.STYLES.hma, order = Object.keys(S.sizes);
  for (const loc of ['any', ...Object.keys(S.locations)]) for (const econ of ['any', ...Object.keys(S.economies)]) for (const size of ['any', ...order]) {
    const o = Town.build({ version: 3, seed: 'pk', location: loc, economy: econ, size });
    const e = econ === 'any' ? null : S.economies[econ];
    const wantLoc = loc === 'any' ? null : (e && !e.where.includes(loc) ? e.prefer : loc);
    if (wantLoc && o.location.key !== wantLoc) fail(`${o.code}: location ${o.location.key}, wanted ${wantLoc}`);
    if (!S.economies[o.economy.key].where.includes(o.location.key)) fail(`${o.code}: ${o.economy.key} does not fit ${o.location.key}`);
    if (Town.markdown(Town.build(Town.parseCode(o.code))) !== Town.markdown(o)) fail(`${o.code}: the code does not rebuild`);
  }
  for (const [k, e] of Object.entries(S.economies)) if (!e.where.includes(e.prefer)) fail(`${k}: its preferred location is not one it fits`);
}
// version 4: several picks each, one chosen at random; a fitting mix when the picks allow one, else a unique misfit
{
  const S = Town.STYLES.hma, order = Object.keys(S.sizes), locs = Object.keys(S.locations), econs = Object.keys(S.economies);
  const fits = (e, l, z) => S.economies[e].where.includes(l) && (!S.economies[e].from || order.indexOf(z) >= order.indexOf(S.economies[e].from));
  for (let i = 0; i < 400; i++) {
    const r = (list, n) => list.filter((_, k) => ((i * 7 + k * 13) % list.length) < n);
    const size = r(order, 1 + (i % 3)), location = r(locs, 1 + (i % 4)), economy = r(econs, 1 + (i % 5));
    const o = Town.build({ seed: 'm' + i, size, location, economy });
    if (o.version !== Town.version) fail(`${o.code}: not the newest version`);
    if (!size.includes(o.size.key) || !location.includes(o.location.key) || !economy.includes(o.economy.key)) fail(`${o.code}: a pick outside the choices`);
    const possible = size.some((z) => location.some((l) => economy.some((e) => fits(e, l, z))));
    const fit = S.economies[o.economy.key].where.includes(o.location.key); // version 5: only the place makes it unique
    if (o.unique && !o.uniqueLines) fail(`${o.code}: a unique place without its own lines`);
    if (o.unique && /\{size\}|\[settlement/.test(Town.markdown(o))) fail(`${o.code}: a size slot left unfilled`);
    if (o.unique === fit) fail(`${o.code}: unique is ${o.unique} but the mix ${fit ? 'fits' : 'does not fit'}`);
    if (possible && !fit && size.length === 1 && location.length === 1) fail(`${o.code}: a misfit when a fitting economy was picked`);
    if (Town.markdown(Town.build(Town.parseCode(o.code))) !== Town.markdown(o)) fail(`${o.code}: the code does not rebuild`);
    if (Town.markdown(Town.build(Town.parseLink(o.link))) !== Town.markdown(o)) fail(`${o.link}: the link does not rebuild`);
  }
  // every misfit pair has its own lines
  for (const e of econs) for (const l of locs) if (!S.economies[e].where.includes(l) && !(S.unique[e] && S.unique[e][l])) fail(`no unique lines for ${e} with ${l}`);
  const all = Town.build({ seed: 'a', size: order, location: locs, economy: econs });
  if (all.code !== Town.build({ seed: 'a' }).code) fail('every chip on should read as Any');
}

// version 6: Early Middle Ages ages are picked like sizes; the picks travel in the code and link
{
  for (const st of ['ema', 'lma']) {
  const ages = Object.keys(Town.STYLES[st].ages);
  for (let i = 0; i < 300; i++) {
    const age = ages.filter((_, k) => ((i + k * 5) % 3) <= (i % 2));
    const o = Town.build({ style: st, age, seed: 'ag' + i });
    if (!age.includes(o.age.key)) fail(`${o.code}: age ${o.age.key} outside the picks ${age}`);
    if (Town.markdown(Town.build(Town.parseCode(o.code))) !== Town.markdown(o)) fail(`${o.code}: the code does not rebuild`);
    if (Town.markdown(Town.build(Town.parseLink(o.link))) !== Town.markdown(o)) fail(`${o.link}: the link does not rebuild`);
    for (const part of Town.PARTS) {
      const r = Town.reroll(o, part);
      if (r.age.key !== o.age.key || r.norse !== o.norse) fail(`${r.code}: rerolling ${part} changed the age`);
      if (Town.markdown(Town.build(Town.parseCode(r.code))) !== Town.markdown(r)) fail(`${r.code}: a reroll code does not rebuild`);
    }
  }
  }
  if (Town.build({ style: 'lma', version: 6, seed: 'x' }).version !== 7) fail('a Late Middle Ages town must be version 7 or later');
  if (Town.build({ style: 'ema', version: 5, seed: 'x' }).version !== 6) fail('an Early Middle Ages town must be version 6 or later');
  if (Town.build({ style: 'ema', size: 'wic', age: 'viking', seed: 'x' }).age.key !== 'viking') fail('the age pick should win over a size it cannot have');
}

const tilde = Town.build({ seed: 'a~b1' });
if (Town.markdown(Town.build(Town.parseCode(tilde.code))) !== Town.markdown(tilde)) fail('a seed with a ~ did not survive the code');

// codes: seeds with dots and spaces survive, unknown parts fall back, plain seeds build with the newest version
const odd = Town.build({ seed: 'old mill.road 7' });
if (Town.parseCode(odd.code).seed !== 'old mill.road 7') fail('a seed with a dot or space did not survive the code');
if (Town.markdown(Town.build(Town.parseLink(odd.link))) !== Town.markdown(odd)) fail('a seed with a dot or space did not survive the link');
if (!Town.build({ seed: 'Riverford' }).code.startsWith(`T${Town.version}.`)) fail('a plain seed should build with the newest version');
if (!Town.parseCode(`T${Town.version + 1}.hma.low.any.abc`).tooNew) fail('a code from a newer version should say so');
if (Town.parseCode('just a word')) fail('a plain word is not a code');

// pinned towns: every version's towns must build the same forever
const pinFile = path.join(__dirname, 'pinned-towns.json');
const pinned = fs.existsSync(pinFile) ? JSON.parse(fs.readFileSync(pinFile, 'utf8')) : { versions: {} };
const sample = (v) => Array.from({ length: 40 }, (_, i) => {
  const sizes = ['any', ...Object.keys(Town.STYLES.hma.sizes)];
  const multi = v >= 4 && i % 4 === 3 ? { location: ['hills', 'coast'].slice(0, 1 + (i % 2)), economy: ['fishing', 'mining', 'trade'].slice(0, 1 + (i % 3)) } : {};
  if (v >= 7 && i % 4 === 1) { // version 7 on: a quarter of the pins are Late Middle Ages towns
    const ages = ['any', 'famine', 'plague', 'recovery', 'plague-recovery'];
    const o = Town.build({ version: v, style: 'lma', age: ages[(i >> 2) % ages.length], seed: 'pin' + i });
    return { code: o.code, text: Town.markdown(o) };
  }
  if (v >= 6 && i % 2 === 1) { // version 6 on: half the pins (a quarter from 7 on) are Early Middle Ages towns
    const ages = ['any', 'settlement', 'conversion', 'viking', 'conversion-viking'];
    const o = Town.build({ version: v, style: 'ema', age: ages[i % ages.length], seed: 'pin' + i });
    return { code: o.code, text: Town.markdown(o) };
  }
  const o = Town.build(Object.assign({ version: v, seed: 'pin' + i, size: sizes[i % sizes.length] }, multi));
  return { code: o.code, text: Town.markdown(o) };
});
let added = false;
for (let v = 1; v <= Town.version; v++) {
  if (!pinned.versions[v]) {
    if (process.argv.includes('--pin')) { pinned.versions[v] = sample(v); added = true; console.log(`  (pinned version ${v})`); }
    else fail(`no pinned towns for version ${v}: run node tests/town.test.js --pin`);
    continue;
  }
  for (const t of pinned.versions[v]) if (Town.markdown(Town.build(Town.parseCode(t.code))) !== t.text) fail(`pinned ${t.code} changed: put the change behind a new VERSION`);
}
if (added) fs.writeFileSync(pinFile, JSON.stringify(pinned, null, 1) + '\n');

console.log(failures ? `${failures} FAILURE(S)` : `towns: all checks passed (${n} builds)`);
process.exit(failures ? 1 : 0);
