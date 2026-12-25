#!/usr/bin/env node
// Headless check of the crafting engine on real data:
//   node tools/test-engine.js [Page] [ilvl] "P|stat template@tier" ...
// e.g. node tools/test-engine.js Amulets 82 "S|+# to Level of all Minion Skills@1" "P|+# to maximum Life@2"
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../site/js/engine.js');

const root = path.join(__dirname, '..', 'site', 'data');
let index, page;
global.P2C = { indexLoaded: (d) => { index = d; }, loaded: (d) => { page = d; } };
const load = (f) => new Function('P2C', fs.readFileSync(f, 'utf8'))(global.P2C);

const [pageKey = 'Amulets', ilvlArg = '82', ...specs] = process.argv.slice(2);
load(path.join(root, 'index.js'));
load(path.join(root, 'mods', pageKey + '.js'));
const info = index.pages.find((p) => p.key === pageKey);
const pool = E.preparePool(page, +ilvlArg, info);
const prices = {};
for (const [n, p] of Object.entries(index.prices)) prices[n] = p.d;

const wanted = specs.length ? specs : ['S|+# to Level of all Minion Skills@1', 'P|+# to maximum Life@2'];
const targets = wanted.map((s) => {
  const [group, tier] = s.split('@');
  if (!pool.groups.has(group)) {
    console.log('no group', group, '\navailable:', [...pool.groups.keys()].filter((k) => k.startsWith(group[0])).join('\n  '));
    process.exit(1);
  }
  return { group, minTier: tier ? +tier : null };
});
const { targets: ts, errors } = E.compileTargets(pool, targets);
if (errors.length) console.log('errors:', errors);
for (const t of ts) {
  const o = E.groupOdds(pool, t.group, t.minTier || 99, 0);
  console.log(`target ${t.g} "${t.text}" T<=${t.minTier}: per exalt ${(o.any * 100).toFixed(2)}%, side omen ${(o.side * 100).toFixed(2)}%, ess ${t.ess.map((m) => m.ess)} perfect ${t.perfect.map((m) => m.ess)}`);
}
const t0 = Date.now();
const fmt = (d) => d >= 1 ? d.toFixed(2) + ' div' : (d * index.meta.exaltedPerDivine).toFixed(1) + ' ex';
E.search(pool, ts, prices, { omens: true, greater: true, baseCost: 0.002, maxBases: +(process.env.MAXBASES || 500) }, null).then((res) => {
  console.log(`search took ${Date.now() - t0} ms, variants ${E.variants(pool, ts, prices, { omens: true, greater: true }).length}`);
  for (const r of res) {
    const v = r.v;
    console.log(`\n== ${v.start}${v.chaosOnly ? ' chaos-spam' : ''} ${v.essence || ''} keep=${v.keep} aug=${v.aug} magicTier=${v.magicTier} rareTier=${v.rareTier} sideOmens=${v.sideOmens} fix=${v.fix} cap=${v.cap}`);
    console.log(`   mean ${fmt(r.mean)}  p50 ${fmt(r.p50)}  p90 ${fmt(r.p90)}  keep ${(r.keepP * 100).toFixed(2)}%  finish/attempt ${(r.okRate * 100).toFixed(1)}%`);
    console.log('   used:', Object.entries(r.used).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${k.toFixed(1)} ${n}`).join(', '));
    console.log('   hits:', Object.entries(r.hits).map(([a, h]) => `${a} ${(h[1] / h[0] * 100).toFixed(1)}% of ${(h[0] / (r.n * r.okRate)).toFixed(1)}`).join(', '));
  }
});
