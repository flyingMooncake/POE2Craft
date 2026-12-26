/* POE2Craft crafting engine: mod pools, odds, and Monte Carlo recipe search.
 * Works in the browser (window.P2CEngine) and in node (module.exports) for tests. */
(function (root) {
  'use strict';

  // ---------- currency ----------
  const TIER_NAMES = {
    transmute: ['Orb of Transmutation', 'Greater Orb of Transmutation', 'Perfect Orb of Transmutation'],
    augment: ['Orb of Augmentation', 'Greater Orb of Augmentation', 'Perfect Orb of Augmentation'],
    regal: ['Regal Orb', 'Greater Regal Orb', 'Perfect Regal Orb'],
    exalt: ['Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb'],
    chaos: ['Chaos Orb', 'Greater Chaos Orb', 'Perfect Chaos Orb'],
  };
  // "Minimum Modifier Level" of the Greater / Perfect versions (poe2db currency page).
  const TIER_MIN_LV = {
    transmute: [0, 44, 70], augment: [0, 44, 70],
    regal: [0, 35, 50], exalt: [0, 35, 50], chaos: [0, 35, 50],
  };
  const OMEN = {
    exalt: { P: 'Omen of Sinistral Exaltation', S: 'Omen of Dextral Exaltation' },
    annul: { P: 'Omen of Sinistral Annulment', S: 'Omen of Dextral Annulment' },
    erase: { P: 'Omen of Sinistral Erasure', S: 'Omen of Dextral Erasure' },
    regal: { P: 'Omen of Sinistral Coronation', S: 'Omen of Dextral Coronation' },
    alch: { P: 'Omen of Sinistral Alchemy', S: 'Omen of Dextral Alchemy' },
    cryst: { P: 'Omen of Sinistral Crystallisation', S: 'Omen of Dextral Crystallisation' },
    necro: { P: 'Omen of Sinistral Necromancy', S: 'Omen of Dextral Necromancy' },
    light: 'Omen of Light',
    whittle: 'Omen of Whittling',
    echoes: 'Omen of Abyssal Echoes',
    faction: { Ulaman: 'Omen of the Sovereign', Amanamu: 'Omen of the Liege', Kurgal: 'Omen of the Blackblooded' },
  };
  const ALCH = 'Orb of Alchemy';
  const ANNUL = 'Orb of Annulment';
  const BASE = 'base';
  const ITEM = 'item'; // the user's own item (owned starts)
  const FRACTURE = 'Fracturing Orb';
  // 1.0: these essences add their mod fractured (Chaos and Annulment can't take it)
  const FRAC_ESSENCES = new Set(['Essence of the Breach']);
  const SIDE_NAME = { P: 'prefix', S: 'suffix' };
  const OTHER = { P: 'S', S: 'P' };

  // Bones by item group. Gnawed: item level 64 or lower. Ancient: minimum modifier level 40.
  function bonesFor(pageKey, group) {
    let kind = null;
    if (group === 'Jewellery') kind = 'Collarbone';
    else if (group === 'Jewels') kind = 'Cranium';
    else if (group === 'Weapons' || pageKey === 'Quivers') kind = 'Jawbone';
    else if (group === 'Armour' || group === 'Off-hand') kind = 'Rib';
    if (!kind) return [];
    const out = [{ name: 'Preserved ' + kind, minLv: 0, maxIlvl: 999 }];
    if (kind !== 'Cranium') {
      out.unshift({ name: 'Gnawed ' + kind, minLv: 0, maxIlvl: 64 });
      out.push({ name: 'Ancient ' + kind, minLv: 40, maxIlvl: 999 });
    }
    return out;
  }

  // ---------- helpers ----------
  function firstValue(text) {
    const r = /\((-?[\d.]+)-(-?[\d.]+)\)/.exec(text);
    if (r) return Math.min(parseFloat(r[1]), parseFloat(r[2]));
    const n = /-?\d+(\.\d+)?/.exec(text);
    return n ? parseFloat(n[0]) : 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- pool ----------
  /** Index a poe2db mod page for one base at one item level. */
  function preparePool(page, ilvl, pageInfo, base) {
    const famIdx = new Map();
    // poe2db lists weight 1 for mods whose real weight it doesn't know (mostly ones new or changed in 1.0):
    // on a page that has real weights, those are flagged instead of trusted.
    const realWeights = page.mods.some((m) => m.src === 'normal' && m.w > 1);
    const famOf = (f) => {
      if (!famIdx.has(f)) famIdx.set(f, famIdx.size);
      return famIdx.get(f);
    };
    const mods = page.mods.map((m, i) => Object.assign({}, m, {
      i, fi: (m.f || []).map(famOf), val: firstValue(m.t),
      unknownW: realWeights && m.src === 'normal' && m.w === 1,
    }));

    // Groups: tiers of one normal mod (same side + same stat text), plus the special mods that give it.
    const groups = new Map();
    const groupFor = (key, m) => {
      if (!groups.has(key)) {
        groups.set(key, { key, g: m.g, text: m.k, tiers: [], ess: [], perfect: [], desec: [], other: [], fams: m.f.join('|') });
      }
      return groups.get(key);
    };
    for (const m of mods) {
      if (m.src === 'normal' && (m.g === 'P' || m.g === 'S') && m.w > 0) groupFor(m.g + '|' + m.k, m).tiers.push(m);
    }
    const byFam = new Map();
    for (const g of groups.values()) {
      const k = g.g + '|' + g.fams;
      if (!byFam.has(k)) byFam.set(k, g);
    }
    // Special mods join the normal group with the same stat text. An essence whose mods match no text
    // here (e.g. "+# to Strength, Dexterity or Intelligence") joins by mod family instead.
    const special = mods.filter((m) => m.src !== 'normal' && (m.g === 'P' || m.g === 'S'));
    const exactByEss = new Set(), fitsHere = new Set(), seenEss = new Set();
    for (const m of special) if (m.ess && groups.has(m.g + '|' + m.k)) exactByEss.add(m.ess);
    for (const m of special) {
      m._g = groups.get(m.g + '|' + m.k) || (m.ess && exactByEss.has(m.ess) ? null : byFam.get(m.g + '|' + m.f.join('|')));
      if (m._g && m.ess) fitsHere.add(m.ess);
    }
    for (const m of special) {
      const list = m.src === 'essence' ? 'ess' : m.src === 'perfect_essence' ? 'perfect' : m.src === 'desecrated' ? 'desec' : 'other';
      let g = m._g;
      delete m._g;
      if (!g) {
        // an essence that fits a mod of this base doesn't also add its other-base variants
        if (m.ess && fitsHere.has(m.ess)) { m.offBase = true; continue; }
        g = groupFor((list === 'desec' ? 'D|' : 'X|') + m.g + '|' + m.k, m);
      }
      if (m.ess) {
        // poe2db repeats some essences once per defence type: keep one per group
        const sig = m.ess + '>' + g.key;
        if (seenEss.has(sig)) { m.offBase = true; continue; }
        seenEss.add(sig);
      }
      g[list].push(m);
      m.group = g.key;
    }
    for (const g of groups.values()) {
      g.tiers.sort((a, b) => b.lv - a.lv || b.val - a.val);
      g.tiers.forEach((m, n) => { m.tier = n + 1; m.group = g.key; });
      g.weight = g.tiers.reduce((s, m) => s + (m.lv <= ilvl ? m.w : 0), 0);
      g.maxLv = g.tiers.length ? g.tiers[0].lv : 0;
      g.unknownW = g.tiers.some((m) => m.unknownW);
    }

    // Roll lists per side: normal mods available at this item level, highest level first.
    const side = { P: [], S: [] };
    for (const m of mods) {
      if (m.src === 'normal' && m.w > 0 && m.lv <= ilvl && (m.g === 'P' || m.g === 'S')) side[m.g].push(m.i);
    }
    side.P.sort((a, b) => mods[b].lv - mods[a].lv);
    side.S.sort((a, b) => mods[b].lv - mods[a].lv);
    // flat copies for the hot roll loop: index, weight, level, up to 3 families (-1 = none)
    const flat = {};
    for (const s of ['P', 'S']) {
      const n = side[s].length;
      const f = { idx: new Int32Array(n), w: new Float64Array(n), lv: new Int32Array(n),
        f0: new Int32Array(n).fill(-1), f1: new Int32Array(n).fill(-1), f2: new Int32Array(n).fill(-1) };
      side[s].forEach((i, k) => {
        const m = mods[i];
        f.idx[k] = i; f.w[k] = m.w; f.lv[k] = m.lv;
        if (m.fi.length > 0) f.f0[k] = m.fi[0];
        if (m.fi.length > 1) f.f1[k] = m.fi[1];
        if (m.fi.length > 2) f.f2[k] = m.fi[2];
      });
      flat[s] = f;
    }
    const sideWeight = (s, minLv) => side[s].reduce((t, i) => t + (mods[i].lv >= (minLv || 0) ? mods[i].w : 0), 0);

    // Desecrated mods available at this item level.
    const desec = { P: [], S: [] };
    for (const m of mods) {
      if (m.src === 'desecrated' && m.lv <= ilvl && (m.g === 'P' || m.g === 'S')) desec[m.g].push(m.i);
    }

    // Essences: name -> mods it can add on this page.
    const essences = new Map();
    for (const m of mods) {
      if ((m.src === 'essence' || m.src === 'perfect_essence') && m.ess && (m.g === 'P' || m.g === 'S')) {
        if (!essences.has(m.ess)) essences.set(m.ess, { name: m.ess, perfect: m.src === 'perfect_essence', mods: [] });
        if (!m.offBase) essences.get(m.ess).mods.push(m.i);
      }
    }

    // Jewels: 2 prefixes + 2 suffixes. Flasks and charms: magic only.
    const grp = (pageInfo || {}).group;
    const rareCap = grp === 'Jewels' ? 2 : grp === 'Flasks & charms' ? 0 : 3;
    const caps = affixCaps(base, rareCap);
    return {
      page, info: pageInfo || {}, ilvl, mods, groups, side, flat, sideWeight, desec, essences, rareCap, caps,
      famCount: famIdx.size,
    };
  }

  /** Prefixes / suffixes a rare of this base can have: some implicits change it (Tenebrous Ring 1 + 5...). */
  function affixCaps(base, rareCap) {
    const caps = { P: rareCap, S: rareCap };
    if (base && rareCap) {
      const re = /([+-]\d+) (Prefix|Suffix) Modifiers? allowed/g;
      let m;
      while ((m = re.exec((base.imp || []).join('\n')))) caps[m[2] === 'Prefix' ? 'P' : 'S'] += parseInt(m[1], 10);
      caps.P = Math.max(0, caps.P); caps.S = Math.max(0, caps.S);
    }
    return caps;
  }

  /** Chance that one added mod lands in `group` at `minTier` or better. */
  function groupOdds(pool, group, minTier, minLv) {
    const g = pool.groups.get(group);
    if (!g) return { any: 0, side: 0 };
    let w = 0;
    for (const m of g.tiers) if (m.tier <= minTier && m.lv <= pool.ilvl && m.lv >= (minLv || 0)) w += m.w;
    const ws = pool.sideWeight(g.g, minLv), wo = pool.sideWeight(OTHER[g.g], minLv);
    return { any: ws + wo ? w / (ws + wo) : 0, side: ws ? w / ws : 0 };
  }

  /**
   * Quick odds on any mod page without building a pool: for each wanted mod {group, minVal}, the chance one
   * Exalt with a side omen hits it at item level `ilvl` (families ignored), and the item level it needs.
   * For comparing bases and item levels. null = that mod doesn't roll on this page.
   */
  function quickOdds(page, specs, ilvl) {
    const tot = { P: 0, S: 0 };
    for (const m of page.mods) if (m.src === 'normal' && m.w > 0 && m.lv <= ilvl && (m.g === 'P' || m.g === 'S')) tot[m.g] += m.w;
    return specs.map((sp) => {
      const cut = sp.group.indexOf('|');
      const side = sp.group.slice(0, cut), text = sp.group.slice(cut + 1);
      if (side !== 'P' && side !== 'S') return null;
      const acc = page.mods.filter((m) => m.src === 'normal' && m.g === side && m.k === text && m.w > 0 && firstValue(m.t) >= sp.minVal);
      if (!acc.length) return null;
      let w = 0, need = Infinity;
      for (const m of acc) { need = Math.min(need, m.lv); if (m.lv <= ilvl) w += m.w; }
      return { p: tot[side] ? w / tot[side] : 0, need };
    });
  }

  // ---------- targets ----------
  /**
   * targets: [{group, minTier}] (minTier null = any tier / any special mod of the group).
   * Returns compiled targets with an acceptance table over pool.mods.
   */
  function compileTargets(pool, targets) {
    const out = [];
    const errors = [], warnings = [];
    const sideCount = { P: 0, S: 0 };
    targets.forEach((t, id) => {
      const g = pool.groups.get(t.group);
      if (!g) { errors.push('Unknown mod: ' + t.group); return; }
      const accept = new Uint8Array(pool.mods.length);
      let threshold = -Infinity;
      if (g.tiers.length && t.minTier) {
        const ref = g.tiers[Math.min(t.minTier, g.tiers.length) - 1];
        threshold = ref.val;
        for (const m of g.tiers) if (m.tier <= t.minTier) accept[m.i] = 1;
      } else {
        for (const m of g.tiers) accept[m.i] = 1;
      }
      const special = [];
      for (const list of ['ess', 'perfect', 'desec']) {
        for (const m of g[list]) {
          if (m.val >= threshold || !g.tiers.length) { accept[m.i] = 1; special.push(m.i); }
        }
      }
      const rollable = g.tiers.filter((m) => accept[m.i] && m.lv <= pool.ilvl);
      const desec = g.desec.filter((m) => accept[m.i] && m.lv <= pool.ilvl);
      const perfect = g.perfect.filter((m) => accept[m.i]);
      const ess = g.ess.filter((m) => accept[m.i]);
      if (!rollable.length && !desec.length && !perfect.length && !ess.length) {
        errors.push(`"${g.text}" can't roll at item level ${pool.ilvl}` +
          (g.tiers.length ? ` (needs ${Math.min(...g.tiers.filter((m) => accept[m.i]).map((m) => m.lv))})` : ''));
      }
      sideCount[g.g]++;
      if (g.unknownW && !t.have) {
        warnings.push(`poe2db has no real weight for "${g.text}" (it lists 1, as for most mods new or changed in 1.0): ` +
          'the odds of rolling it are unknown, and the recipes treat it as almost impossible to roll.');
      }
      // the mod placed on an owned item: the lowest tier asked for (or the first special one)
      const ref = g.tiers.length ? g.tiers.filter((m) => accept[m.i]).sort((a, b) => b.tier - a.tier)[0] : null;
      const ownedMod = ref ? ref.i : special[0];
      out.push({
        have: t.have === 'frac' || t.have === 'have' ? t.have : null, ownedMod,
        ownedDes: !ref && g.desec.some((m) => m.i === ownedMod),
        id, group: g.key, g: g.g, text: g.text, minTier: t.minTier, accept,
        canRoll: rollable.length > 0, desec, perfect, ess,
        minLv: rollable.length ? Math.min(...rollable.map((m) => m.lv)) : 0,
        maxLv: rollable.length ? Math.max(...rollable.map((m) => m.lv)) : 0,
        needIlvl: rollable.length ? Math.min(...rollable.map((m) => m.lv)) : 0,
        fams: new Set(g.tiers.concat(g.desec, g.perfect, g.ess).flatMap((m) => m.fi)),
      });
    });
    const what = pool.rareCap === 0 ? ' (flasks and charms are magic only)' : '';
    const most = (s) => (pool.rareCap ? pool.caps[s] : 1);
    if (sideCount.P > most('P')) errors.push(`More than ${most('P')} prefix${most('P') !== 1 ? 'es' : ''} picked${what}`);
    if (sideCount.S > most('S')) errors.push(`More than ${most('S')} suffix${most('S') !== 1 ? 'es' : ''} picked${what}`);
    for (let a = 0; a < out.length; a++) {
      for (let b = a + 1; b < out.length; b++) {
        const shared = [...out[a].fams].some((f) => out[b].fams.has(f));
        if (shared && out[a].group !== out[b].group) errors.push(`"${out[a].text}" and "${out[b].text}" can't be on one item`);
      }
    }
    if (out.length && out.every((t) => t.have)) errors.push('Every mod is already on your item: nothing to craft');
    return { targets: out, errors, warnings };
  }

  // ---------- item ----------
  class Item {
    constructor(pool) {
      this.pool = pool;
      this.mods = []; // pool mod indices
      this.des = []; // parallel: 1 = desecrated
      this.frac = []; // parallel: 1 = fractured (can't be removed)
      this.src = []; // parallel: what added it ('magic', 'essence', 'exalt', 'chaos', ...)
      this.rarity = 0; // 0 normal, 1 magic, 2 rare
      this.fam = new Uint8Array(pool.famCount);
      this.n = { P: 0, S: 0 };
    }
    clone() {
      const c = new Item(this.pool);
      c.mods = this.mods.slice(); c.des = this.des.slice(); c.frac = this.frac.slice(); c.src = this.src.slice(); c.rarity = this.rarity;
      c.fam.set(this.fam); c.n = { P: this.n.P, S: this.n.S };
      return c;
    }
    open(s) { return (this.rarity === 1 ? 1 : this.pool.caps[s]) - this.n[s]; }
    blocked(m) {
      for (const f of m.fi) if (this.fam[f]) return true;
      return false;
    }
    add(i, des, frac, src) {
      const m = this.pool.mods[i];
      this.mods.push(i); this.des.push(des ? 1 : 0); this.frac.push(frac ? 1 : 0); this.src.push(src || 'other');
      for (const f of m.fi) this.fam[f]++;
      this.n[m.g]++;
    }
    removeAt(k) {
      const m = this.pool.mods[this.mods[k]];
      for (const f of m.fi) this.fam[f]--;
      this.n[m.g]--;
      this.mods.splice(k, 1); this.des.splice(k, 1); this.frac.splice(k, 1); this.src.splice(k, 1);
    }
    count() { return this.mods.length; }
    /** Mods that can be removed (not fractured). */
    free() { let n = 0; for (const f of this.frac) if (!f) n++; return n; }
  }

  /** Weighted pick of a normal mod on the open sides allowed by `sides` (array). -1 if none. */
  function rollMod(item, sides, minLv, rng) {
    const flat = item.pool.flat, fam = item.fam;
    let total = 0;
    for (let si = 0; si < sides.length; si++) {
      const s = sides[si];
      if (item.open(s) <= 0) continue;
      const f = flat[s], n = f.idx.length;
      for (let k = 0; k < n; k++) {
        if (f.lv[k] < minLv) break;
        if (fam[f.f0[k]] || (f.f1[k] >= 0 && fam[f.f1[k]]) || (f.f2[k] >= 0 && fam[f.f2[k]])) continue;
        total += f.w[k];
      }
    }
    if (total <= 0) return -1;
    let r = rng() * total, last = -1;
    for (let si = 0; si < sides.length; si++) {
      const s = sides[si];
      if (item.open(s) <= 0) continue;
      const f = flat[s], n = f.idx.length;
      for (let k = 0; k < n; k++) {
        if (f.lv[k] < minLv) break;
        if (fam[f.f0[k]] || (f.f1[k] >= 0 && fam[f.f1[k]]) || (f.f2[k] >= 0 && fam[f.f2[k]])) continue;
        last = f.idx[k];
        r -= f.w[k];
        if (r <= 0) return last;
      }
    }
    return last; // float rounding
  }

  // ---------- simulation ----------
  const BOTH = ['P', 'S'];

  class Sim {
    constructor(pool, targets, v, rng) {
      this.pool = pool; this.t = targets; this.v = v; this.rng = rng;
      this.used = Object.create(null);
      this.hits = Object.create(null); // action -> [uses, target hits]
      this.targetOf = targetTable(pool, targets);
      // bit masks over target ids: which side, and how each target is obtained
      this.full = (1 << targets.length) - 1;
      this.rollP = 0; this.rollS = 0; this.perfMask = 0; this.desMask = 0; this.fracPerf = 0;
      for (const t of targets) {
        const how = special(v, t), bit = 1 << t.id;
        if (how === 'perfect') {
          this.perfMask |= bit;
          if (FRAC_ESSENCES.has(essenceFor(v, t))) this.fracPerf |= bit;
        }
        else if (how === 'desec') this.desMask |= bit;
        else if (t.canRoll) { if (t.g === 'P') this.rollP |= bit; else this.rollS |= bit; }
      }
      this.jP = 0; this.jS = 0;
    }
    use(name, n) { this.used[name] = (this.used[name] || 0) + (n === undefined ? 1 : n); }
    hit(action, gotTarget) {
      const h = this.hits[action] || (this.hits[action] = [0, 0]);
      h[0]++; if (gotTarget) h[1]++;
    }
    isTarget(i) { return this.targetOf[i] >= 0; }
    /** Targets present (bit mask); counts junk mods per side into jP/jS. */
    scan(item) {
      let have = 0, jP = 0, jS = 0;
      const mods = this.pool.mods;
      for (const i of item.mods) {
        const id = this.targetOf[i];
        if (id >= 0) have |= 1 << id;
        else if (mods[i].g === 'P') jP++;
        else jS++;
      }
      this.jP = jP; this.jS = jS;
      return have;
    }
    junk(s) { return s === 'P' ? this.jP : this.jS; }

    addRandom(item, sides, minLv, action) {
      const i = rollMod(item, sides, minLv, this.rng);
      if (i < 0) return false;
      item.add(i, false, false, action === 'transmute' || action === 'augment' ? 'magic' : action);
      this.hit(action, this.isTarget(i));
      return true;
    }

    /** Remove a random mod: only from `side` if given, only desecrated ones if `desOnly`. */
    removeRandom(item, side, desOnly) {
      let n = 0;
      const mods = this.pool.mods;
      for (let k = 0; k < item.mods.length; k++) {
        if (item.frac[k] || (side && mods[item.mods[k]].g !== side) || (desOnly && !item.des[k])) continue;
        n++;
      }
      if (!n) return false;
      let r = Math.floor(this.rng() * n);
      for (let k = 0; k < item.mods.length; k++) {
        if (item.frac[k] || (side && mods[item.mods[k]].g !== side) || (desOnly && !item.des[k])) continue;
        if (r-- === 0) { item.removeAt(k); return true; }
      }
      return false;
    }

    // --- start: base -> magic (or alchemy -> rare) ---
    startAttempt() {
      const v = this.v, item = new Item(this.pool);
      this.use(BASE);
      if (v.start === 'alch') {
        this.use(ALCH);
        item.rarity = 2;
        if (v.alchOmen) {
          this.use(OMEN.alch[v.alchOmen]);
          const one = [v.alchOmen];
          for (let k = 0; k < 3; k++) this.addRandom(item, one, 0, 'alch');
          this.addRandom(item, [OTHER[v.alchOmen]], 0, 'alch');
        } else {
          for (let k = 0; k < 4; k++) this.addRandom(item, BOTH, 0, 'alch');
        }
        return item;
      }
      item.rarity = 1;
      this.use(TIER_NAMES.transmute[v.magicTier]);
      this.addRandom(item, BOTH, TIER_MIN_LV.transmute[v.magicTier], 'transmute');
      if (v.aug) {
        this.use(TIER_NAMES.augment[v.magicTier]);
        this.addRandom(item, BOTH, TIER_MIN_LV.augment[v.magicTier], 'augment');
      }
      return item;
    }

    keep(item) {
      const v = this.v;
      let hits = 0;
      for (const i of item.mods) if (this.targetOf[i] >= 0) hits++;
      if (hits < v.keep) return false;
      if (v.fracTarget != null && !item.mods.some((i) => this.targetOf[i] === v.fracTarget)) return false;
      if (v.need != null && !item.mods.some((i) => this.targetOf[i] === v.need)) return false;
      if (v.start === 'essence') {
        // the essence's mod has to fit (its family not on the item yet)
        const ess = this.pool.essences.get(v.essence);
        return ess.mods.some((i) => !item.blocked(this.pool.mods[i]));
      }
      return true;
    }

    upgrade(item) {
      const v = this.v;
      if (v.start === 'alch' || v.start === 'owned') return true;
      item.rarity = 2;
      if (v.start === 'essence') {
        const ess = this.pool.essences.get(v.essence);
        const ok = ess.mods.filter((i) => !item.blocked(this.pool.mods[i]));
        this.use(v.essence);
        if (!ok.length) return false;
        item.add(ok[Math.floor(this.rng() * ok.length)], false, false, 'essence');
        return true;
      }
      // regal, with a coronation omen towards the one side that still needs mods
      let sides = BOTH;
      if (v.regalOmen) {
        const miss = this.full & ~this.scan(item);
        const nP = miss & this.rollP, nS = miss & this.rollS;
        if (!nP !== !nS) {
          const s = nP ? 'P' : 'S';
          this.use(OMEN.regal[s]);
          sides = s === 'P' ? ONLY_P : ONLY_S;
        }
      }
      this.use(TIER_NAMES.regal[v.rareTier]);
      this.addRandom(item, sides, TIER_MIN_LV.regal[v.rareTier], 'regal');
      return true;
    }

    // --- rare stage ---
    rareStage(item) {
      const v = this.v;
      for (let step = 0; step < v.cap; step++) {
        const miss = this.full & ~this.scan(item);
        if (!miss) return true;
        const nP = miss & this.rollP, nS = miss & this.rollS;

        // A perfect essence swaps a random mod for its own: use it while there is junk to lose.
        const pm = miss & this.perfMask;
        if (pm && (this.jP + this.jS > 0 || !(nP | nS))) {
          if (!this.perfectEssence(item, this.t[lowBit(pm)])) return false;
          continue;
        }

        if (nP || nS) {
          if (v.chaosOnly) {
            this.chaos(item, nP && nS ? null : nP ? 'P' : 'S');
            continue;
          }
          const canP = nP && item.open('P') > 0, canS = nS && item.open('S') > 0;
          if (canP || canS) {
            // Exalt; a side omen only matters when one side needs mods and the other has room too.
            let sides = BOTH;
            if (v.sideOmens && !(nP && nS)) {
              const s = canP ? 'P' : 'S';
              if (item.open(OTHER[s]) > 0) {
                this.use(OMEN.exalt[s]);
                sides = s === 'P' ? ONLY_P : ONLY_S;
              }
            }
            this.use(TIER_NAMES.exalt[v.rareTier]);
            this.addRandom(item, sides, TIER_MIN_LV.exalt[v.rareTier], 'exalt');
            continue;
          }
          this.fix(item, nP ? 'P' : 'S');
          continue;
        }

        const dm = miss & this.desMask;
        if (dm) {
          if (!this.desecrate(item, this.t[lowBit(dm)])) return false;
          continue;
        }
        return false; // nothing can give what's missing
      }
      return false;
    }

    chaos(item, side) {
      const v = this.v;
      if (side && v.fix === 'chaosSide') this.use(OMEN.erase[side]);
      else side = null;
      this.use(TIER_NAMES.chaos[v.rareTier]);
      if (!this.removeRandom(item, side, false)) return;
      this.addRandom(item, BOTH, TIER_MIN_LV.chaos[v.rareTier], 'chaos');
    }

    /** The side that needs a mod is full: make room. */
    fix(item, side) {
      const v = this.v;
      if (v.fix === 'chaos' || v.fix === 'chaosSide') { this.chaos(item, side); return; }
      if (v.fix === 'smart') { this.smartFix(item, side); return; }
      if (v.fix === 'whittle') {
        // only worth it when the mod it would take is junk; else a plain Annulment
        const k = this.lowest(item);
        if (k >= 0 && !this.isTarget(item.mods[k])) { this.whittle(item, k); return; }
      }
      if (v.fix === 'annulSide') {
        this.use(OMEN.annul[side]);
        this.use(ANNUL);
        this.removeRandom(item, side, false);
        return;
      }
      this.use(ANNUL);
      this.removeRandom(item, null, false);
    }

    /**
     * Make room on `side` the way a careful crafter would: a plain Annulment when nothing you want is at risk,
     * a side Annulment omen when it keeps a valuable mod on the other side safe. Expected loss = chance the
     * removal takes a wanted mod x what getting it back costs (v.smart.values).
     */
    smartFix(item, side) {
      const sm = this.v.smart, mods = this.pool.mods;
      let n = 0, ns = 0, lossAll = 0, lossSide = 0;
      for (let k = 0; k < item.mods.length; k++) {
        if (item.frac[k]) continue;
        const id = this.targetOf[item.mods[k]], onSide = mods[item.mods[k]].g === side;
        n++; if (onSide) ns++;
        if (id >= 0) { lossAll += sm.values[id]; if (onSide) lossSide += sm.values[id]; }
      }
      if (!n) return;
      const plain = sm.annul + lossAll / n;
      const guarded = ns ? sm.annulSide[side] + lossSide / ns : Infinity;
      const useOmen = guarded < plain;
      this.hit('smartOmen', useOmen);
      if (useOmen) this.use(OMEN.annul[side]);
      this.use(ANNUL);
      this.removeRandom(item, useOmen ? side : null, false);
    }

    /** Index of the lowest-level mod a Chaos can take (ties: random), -1 if none. */
    lowest(item) {
      const mods = this.pool.mods;
      let best = -1, lv = Infinity, ties = 0;
      for (let k = 0; k < item.mods.length; k++) {
        if (item.frac[k]) continue;
        const l = mods[item.mods[k]].lv;
        if (l < lv) { lv = l; best = k; ties = 1; } else if (l === lv && this.rng() * ++ties < 1) best = k;
      }
      return best;
    }

    /** Chaos Orb with Omen of Whittling: takes the lowest-level mod, adds a random one. */
    whittle(item, k) {
      const v = this.v;
      this.use(OMEN.whittle);
      this.use(TIER_NAMES.chaos[v.rareTier]);
      item.removeAt(k);
      this.addRandom(item, BOTH, TIER_MIN_LV.chaos[v.rareTier], 'chaos');
    }


    perfectEssence(item, t) {
      const v = this.v, pool = this.pool;
      const ess = pool.essences.get(essenceFor(v, t));
      if (!ess) return false;
      const s = t.g, o = OTHER[s];
      const js = this.junk(s), jo = this.junk(o);
      let removeSide = null;
      if (item.open(s) <= 0) {
        // its side is full: the removal has to come from that side, or there's no room for it
        if (js === 0 || !v.crystOmens) { this.fix(item, s); return true; }
        removeSide = s;
      } else if (v.crystOmens && js + jo > 0) {
        // remove from the side where a random pick is most likely junk
        const fs = item.n[s] ? js / item.n[s] : -1, fo = item.n[o] ? jo / item.n[o] : -1;
        removeSide = fs >= fo ? s : o;
      }
      if (removeSide) this.use(OMEN.cryst[removeSide]);
      this.use(ess.name);
      this.removeRandom(item, removeSide, false);
      const ok = ess.mods.filter((i) => !item.blocked(pool.mods[i]));
      if (!ok.length || item.open(s) <= 0) return true;
      const i = ok[Math.floor(this.rng() * ok.length)];
      item.add(i, false, FRAC_ESSENCES.has(ess.name), 'perfect');
      this.hit('perfect', this.isTarget(i));
      return true;
    }

    desecrate(item, t) {
      const v = this.v, pool = this.pool, s = t.g, o = OTHER[s];
      if (item.open(s) <= 0) {
        // junk desecrated mod on that side? Omen of Light makes the annul take only desecrated mods.
        let junkDes = false;
        item.mods.forEach((i, k) => { if (item.des[k] && pool.mods[i].g === s && !this.isTarget(i)) junkDes = true; });
        if (junkDes && v.light) {
          this.use(OMEN.light); this.use(ANNUL);
          this.removeRandom(item, null, true);
        } else {
          this.fix(item, s);
        }
        return true;
      }
      const bone = v.bone;
      // which side the unrevealed mod takes: Necromancy omen, else either open side
      let side = s;
      if (item.open(o) > 0) {
        if (v.necro) this.use(OMEN.necro[s]);
        else {
          const wS = pool.desec[s].length, wO = pool.desec[o].length;
          side = this.rng() * (wS + wO) < wS ? s : o;
        }
      }
      this.use(bone.name);
      const fac = v.faction ? t.desec[0].fac : null;
      if (fac) this.use(OMEN.faction[fac]);
      const cands = pool.desec[side].filter((i) => {
        const m = pool.mods[i];
        return m.lv >= bone.minLv && !item.blocked(m) && (!fac || m.fac === fac);
      });
      if (!cands.length) return false;
      const options = () => {
        const c = cands.slice(), out = [];
        for (let k = 0; k < 3 && c.length; k++) out.push(c.splice(Math.floor(this.rng() * c.length), 1)[0]);
        return out;
      };
      let opts = options();
      let pick = opts.find((i) => this.isTarget(i));
      if (pick === undefined && v.echoes) {
        this.use(OMEN.echoes);
        opts = options();
        pick = opts.find((i) => this.isTarget(i));
      }
      this.hit('desecrate', pick !== undefined);
      item.add(pick !== undefined ? pick : opts[0], true, false, 'desecrate');
      return true;
    }

    /**
     * Exalt up to 4 mods, then a Fracturing Orb: it fractures one random mod. Kept only if that's a wanted one
     * (the attempt fails otherwise: new base).
     */
    fractureStage(item) {
      const v = this.v;
      // 1.0: it needs 4 fracturable mods (desecrated ones don't count), and never works on an item that
      // already has a fractured mod
      if (item.frac.some((f) => f)) return false;
      const fracturable = () => item.des.reduce((n, d) => n + (d ? 0 : 1), 0);
      for (let guard = 0; fracturable() < 4 && guard < 6; guard++) {
        this.use(TIER_NAMES.exalt[0]);
        if (!this.addRandom(item, BOTH, 0, 'exalt')) return false;
      }
      if (fracturable() < 4) return false;
      this.use(FRACTURE);
      let r = Math.floor(this.rng() * fracturable()), k = 0;
      for (; k < item.mods.length; k++) if (!item.des[k] && r-- === 0) break;
      const ok = this.targetOf[item.mods[k]] === v.fracTarget;
      this.hit('fracture', ok);
      if (!ok) return false;
      item.frac[k] = 1;
      return true;
    }

    /**
     * Keep `slots` removable mods next to the fractured ones (Annul the extra, Exalt the missing),
     * then Chaos until everything is there: each Chaos swaps one of the removable mods.
     */
    reroll(item) {
      const v = this.v;
      // a fractured essence mod (Essence of the Breach) first: the Chaos can't take it afterwards
      for (let guard = 0; guard < 8; guard++) {
        const pm = this.full & ~this.scan(item) & this.fracPerf;
        if (!pm) break;
        const t = this.t[lowBit(pm)];
        if (item.open(t.g) <= 0 && !(v.crystOmens && this.junk(t.g) > 0)) {
          this.use(ANNUL);
          if (!this.removeRandom(item, null, false)) return false;
          continue;
        }
        if (!this.perfectEssence(item, t)) return false;
      }
      for (let guard = 0; item.free() > v.slots && guard < 12; guard++) {
        if (!(this.full & ~this.scan(item))) return true;
        this.use(ANNUL);
        this.removeRandom(item, null, false);
      }
      for (let guard = 0; item.free() < v.slots && guard < 12; guard++) {
        if (!(this.full & ~this.scan(item))) return true;
        this.use(TIER_NAMES.exalt[0]);
        if (!this.addRandom(item, BOTH, 0, 'exalt')) break;
      }
      for (let step = 0; step < v.cap; step++) {
        if (!(this.full & ~this.scan(item))) return true;
        this.use(TIER_NAMES.chaos[v.rareTier]);
        if (!this.removeRandom(item, null, false)) return false;
        this.addRandom(item, BOTH, TIER_MIN_LV.chaos[v.rareTier], 'chaos');
      }
      return false;
    }

    /** One attempt from a prepared start: true if the item got finished. */
    cycle(start) {
      const v = this.v;
      const n = geometric(start.p, this.rng);
      for (const name in start.perAttempt) this.use(name, start.perAttempt[name] * n);
      const item = start.draw(this.rng);
      this.item = item;
      if (!(this.full & ~this.scan(item))) { this.doneEarly = true; return true; }
      if (!this.upgrade(item)) return false;
      if (v.fracTarget != null && !this.fractureStage(item)) return false;
      return v.finish === 'reroll' ? this.reroll(item) : this.rareStage(item);
    }
  }

  const ONLY_P = ['P'], ONLY_S = ['S'];
  const lowBit = (m) => 31 - Math.clz32(m & -m);

  function essenceFor(v, t) {
    if (v.viaPerfect && v.viaPerfect.target === t.id) return v.viaPerfect.essence;
    return t.perfect.length ? t.perfect[0].ess : null;
  }

  /** How a target is obtained when not by a normal roll: 'perfect', 'desec' or null. */
  function special(v, t) {
    if (v.viaPerfect && v.viaPerfect.target === t.id) return 'perfect';
    if (!t.canRoll && t.perfect.length) return 'perfect';
    if (!t.canRoll && t.desec.length) return 'desec';
    return null;
  }

  function targetTable(pool, targets) {
    if (targets._table) return targets._table;
    const tab = new Int16Array(pool.mods.length).fill(-1);
    for (const t of targets) for (let i = 0; i < t.accept.length; i++) if (t.accept[i]) tab[i] = t.id;
    Object.defineProperty(targets, '_table', { value: tab, enumerable: false });
    return tab;
  }

  function geometric(p, rng) {
    if (p >= 1) return 1;
    return Math.max(1, Math.ceil(Math.log(1 - rng()) / Math.log(1 - p)));
  }

  /**
   * The start of a craft, once per variant family: chance an attempt is kept, the currency one attempt uses,
   * and a way to draw a kept item. Magic starts (1-2 mods) are enumerated exactly; alchemy is sampled.
   */
  function sampleStart(pool, targets, v, rng, budget) {
    const sim = new Sim(pool, targets, v, rng);
    if (v.start === 'owned') return ownedStart(pool, targets, v, sim);
    if (v.start !== 'alch') return enumerateMagic(pool, sim, v);
    const items = [];
    let tries = 0;
    const maxTries = budget || 60000;
    while (tries < maxTries && (items.length < 300 || tries < 3000)) {
      tries++;
      if (tries === 15000 && items.length < 3) break; // hopeless start: don't burn time on it
      const it = sim.startAttempt();
      if (sim.keep(it)) items.push(it);
      if (items.length >= 1500) break;
    }
    const perAttempt = {};
    for (const k in sim.used) perAttempt[k] = sim.used[k] / tries;
    return {
      p: items.length / tries, perAttempt, hits: sim.hits, count: items.length,
      draw: (r) => items[Math.floor(r() * items.length)].clone(),
    };
  }

  /** The user's rare: the mods they have (fractured or not) plus `junk` random other mods. */
  function ownedStart(pool, targets, v, sim) {
    const blank = new Item(pool);
    blank.rarity = 2;
    for (const t of targets) if (t.have) blank.add(t.ownedMod, t.ownedDes, t.have === 'frac', 'owned');
    return {
      p: 1, perAttempt: { [ITEM]: 1 }, hits: {}, count: 1,
      draw: (r) => {
        const it = blank.clone();
        for (let k = 0; k < (v.junk || 0); k++) {
          for (let tries = 0; tries < 20; tries++) {
            const i = rollMod(it, BOTH, 0, r);
            if (i < 0) break;
            if (sim.targetOf[i] >= 0) continue; // the other mods aren't ones you want
            it.add(i, false, false, 'owned');
            break;
          }
        }
        return it;
      },
    };
  }

  function candidates(item, sides, minLv) {
    const out = [];
    let total = 0;
    for (const s of sides) {
      if (item.open(s) <= 0) continue;
      for (const i of item.pool.side[s]) {
        const m = item.pool.mods[i];
        if (m.lv < minLv) break;
        if (!item.blocked(m)) { out.push(m); total += m.w; }
      }
    }
    return { list: out, total };
  }

  function enumerateMagic(pool, sim, v) {
    const blank = new Item(pool);
    blank.rarity = 1;
    const first = candidates(blank, BOTH, TIER_MIN_LV.transmute[v.magicTier]);
    const kept = [];
    let p = 0;
    const consider = (mods, prob) => {
      let hits = 0;
      for (const m of mods) if (sim.targetOf[m.i] >= 0) hits++;
      if (hits < v.keep) return;
      const it = blank.clone();
      for (const m of mods) it.add(m.i, false, false, 'magic');
      if (!sim.keep(it)) return;
      p += prob;
      kept.push({ mods: mods.map((m) => m.i), cum: p });
    };
    for (const m1 of first.list) {
      const p1 = m1.w / first.total;
      if (!v.aug) { consider([m1], p1); continue; }
      const it = blank.clone();
      it.add(m1.i);
      const second = candidates(it, BOTH, TIER_MIN_LV.augment[v.magicTier]);
      if (!second.total) { consider([m1], p1); continue; }
      for (const m2 of second.list) consider([m1, m2], p1 * m2.w / second.total);
    }
    const perAttempt = { [BASE]: 1, [TIER_NAMES.transmute[v.magicTier]]: 1 };
    if (v.aug) perAttempt[TIER_NAMES.augment[v.magicTier]] = 1;
    return {
      p, perAttempt, hits: {}, count: kept.length,
      draw: (r) => {
        const x = r() * p;
        let lo = 0, hi = kept.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (kept[mid].cum < x) lo = mid + 1; else hi = mid; }
        const it = blank.clone();
        for (const i of kept[lo].mods) it.add(i, false, false, 'magic');
        return it;
      },
    };
  }

  // ---------- recipe search ----------
  function priceOf(prices, name, baseCost, itemCost) {
    if (name === BASE) return baseCost;
    if (name === ITEM) return itemCost || 0;
    const p = prices[name];
    return p == null ? null : p;
  }

  /**
   * The search space: the ways to start a craft, and the settings of the rare stage (each a list of values,
   * first = default). Recipes are a start plus one value per setting.
   */
  function space(pool, targets, prices, opts) {
    const has = (n) => prices[n] != null;
    const om = opts.omens;
    const normal = targets.filter((t) => t.canRoll);
    const maxLv = normal.length ? Math.max(...normal.map((t) => t.maxLv)) : 0;
    const tiersOk = (kind) => [0, 1, 2].filter((k) => TIER_MIN_LV[kind][k] <= maxLv && has(TIER_NAMES[kind][k]) &&
      (opts.greater || k === 0));
    const sides = { P: normal.filter((t) => t.g === 'P').length, S: normal.filter((t) => t.g === 'S').length };
    const magicOnly = pool.rareCap === 0;

    // --- starts ---
    const starts = [];
    const owned = targets.some((t) => t.have);
    const missing = targets.filter((t) => !t.have);
    const missingLv = Math.max(0, ...missing.filter((t) => t.canRoll).map((t) => t.maxLv));
    const chaosTiers = [0, 1, 2].filter((k) => TIER_MIN_LV.chaos[k] <= missingLv && has(TIER_NAMES.chaos[k]) && (opts.greater || k === 0));
    // Chaos rerolls next to fractured mods: only for mods a Chaos can roll, or that an essence adds fractured
    const fracEss = (t) => !t.canRoll && t.perfect.length > 0 && FRAC_ESSENCES.has(t.perfect[0].ess) && has(t.perfect[0].ess);
    const rerollOk = !magicOnly && chaosTiers.length && has(ANNUL) && missing.some((t) => t.canRoll) &&
      missing.every((t) => t.canRoll || fracEss(t));
    const nFrac = targets.filter((t) => t.have === 'frac').length;
    const rerollDims = [
      ['slots', [1, 2, 3, 4, 5].filter((k) => k <= pool.caps.P + pool.caps.S - 1)],
      ['rareTier', chaosTiers],
      // your own item: you keep rolling until it hits; from white bases a new base is cheaper past a point
      ['cap', [owned ? 20000 : 4000]],
    ];
    if (owned) {
      const base = { start: 'owned', keep: 0, junk: Math.max(0, Math.min(6, opts.ownedJunk | 0)) };
      starts.push(Object.assign({}, base, { finish: 'exalt' }));
      if (rerollOk && nFrac) starts.push(Object.assign({}, base, { finish: 'reroll' }));
      // a wanted mod that isn't fractured yet: Fracturing Orb on your item (it's lost if it takes another mod)
      // (1.0: not on an item that already has a fractured mod)
      if (has(FRACTURE) && pool.rareCap > 1 && !nFrac) {
        for (const t of targets) {
          if (t.have !== 'have') continue;
          starts.push(Object.assign({}, base, { finish: 'exalt', fracTarget: t.id }));
          if (rerollOk) starts.push(Object.assign({}, base, { finish: 'reroll', fracTarget: t.id }));
        }
      }
    }
    for (const mt of owned ? [] : tiersOk('transmute')) {
      for (let keep = 0; keep <= Math.min(2, normal.length); keep++) {
        for (const aug of [false, true]) {
          if ((keep === 2 && !aug) || (keep === 0 && aug)) continue;
          if (keep === 0 && normal.length > 1) continue; // a regal on any magic item: rarely good
          if (magicOnly && keep < targets.length) continue;
          starts.push({ start: 'regal', magicTier: mt, keep, aug });
        }
      }
    }
    if (!magicOnly && !owned) {
      for (const t of targets) {
        for (const m of t.ess) {
          if (!has(m.ess) || starts.some((s) => s.essence === m.ess)) continue;
          const others = normal.filter((o) => o.id !== t.id).length;
          for (let keep = 0; keep <= Math.min(2, others); keep++) {
            for (const aug of keep === 2 ? [true] : keep === 0 ? [false] : [false, true]) {
              starts.push({ start: 'essence', essence: m.ess, essTarget: t.id, magicTier: 0, keep, aug });
            }
          }
        }
      }
      if (has(ALCH)) {
        for (let keep = 0; keep <= Math.min(3, normal.length); keep++) {
          starts.push({ start: 'alch', keep, alchOmen: null });
          if (om && sides.P > sides.S && has(OMEN.alch.P)) starts.push({ start: 'alch', keep, alchOmen: 'P' });
          if (om && sides.S > sides.P && has(OMEN.alch.S)) starts.push({ start: 'alch', keep, alchOmen: 'S' });
        }
      }
    }

    // --- rare-stage settings ---
    const fixes = ['annul', 'chaos'].filter((f) => has(f === 'annul' ? ANNUL : TIER_NAMES.chaos[0]));
    if (om && has(OMEN.annul.P) && has(OMEN.annul.S)) fixes.push('annulSide');
    if (om && has(OMEN.erase.P) && has(OMEN.erase.S)) fixes.push('chaosSide');
    if (om && has(OMEN.whittle) && has(TIER_NAMES.chaos[0])) fixes.push('whittle');
    // what losing each wanted mod costs: the cheapest exalt tier's cost per hit with a side omen
    const pr = (n) => (prices[n] == null ? Infinity : prices[n]);
    const values = targets.map((t) => {
      if (t.have === 'frac') return 0;
      if (!t.canRoll) return t.perfect.length ? pr(t.perfect[0].ess) : 50; // desecrated: a few bones
      let best = Infinity;
      for (let k = 0; k < 3; k++) {
        const p = groupOdds(pool, t.group, t.minTier || 99, TIER_MIN_LV.exalt[k]).side;
        const c = pr(TIER_NAMES.exalt[k]) + (om ? pr(OMEN.exalt[t.g]) : 0) + pr(ANNUL);
        if (p > 0 && isFinite(c)) best = Math.min(best, c / p);
      }
      return isFinite(best) ? best : 1000;
    });
    const smartOk = has(ANNUL) && om && has(OMEN.annul.P) && has(OMEN.annul.S);
    if (smartOk) fixes.unshift('smart');
    const desT = targets.find((t) => !t.canRoll && t.desec.length);
    let bones = [null], des = [{}];
    if (desT) {
      const side = desT.g;
      const lowest = Math.min(...pool.desec[side].map((i) => pool.mods[i].lv));
      bones = bonesFor(pool.page.page, pool.info.group).filter((b) => b.maxIlvl >= pool.ilvl && has(b.name) &&
        desT.desec.some((m) => m.lv >= b.minLv) && (b.minLv === 0 || lowest < b.minLv));
      if (!bones.length) return null;
      // faction omens: weapons and jewellery only (their text says so); cheap, so always on when they apply
      const fac = desT.desec[0].fac;
      const facOk = om && !!fac && has(OMEN.faction[fac]) && (pool.info.group === 'Weapons' || pool.info.group === 'Jewellery');
      const flags = (name) => (om && (Array.isArray(name) ? name.every(has) : has(name)) ? [false, true] : [false]);
      des = [];
      for (const light of flags(OMEN.light)) for (const echoes of flags(OMEN.echoes)) for (const necro of flags([OMEN.necro.P, OMEN.necro.S])) {
        des.push({ light, echoes, necro, faction: facOk });
      }
    }
    const perfect = [null];
    for (const t of targets) {
      if (t.canRoll && t.perfect.length && has(t.perfect[0].ess)) perfect.push({ target: t.id, essence: t.perfect[0].ess });
    }
    const omensOk = om && has(OMEN.exalt.P) && has(OMEN.exalt.S);
    const dims = [
      ['fix', fixes],
      ['sideOmens', omensOk ? [true, false] : [false]],
      ['rareTier', tiersOk('exalt')],
      ['cap', [150, 40]],
      ['bone', bones],
      ['des', des],
      ['viaPerfect', perfect],
    ].filter(([, vals]) => vals.length);
    if (!dims.find(([k]) => k === 'rareTier')) dims.push(['rareTier', [0]]);
    const fixed = {
      regalOmen: om && has(OMEN.regal.P) && has(OMEN.regal.S),
      crystOmens: om && has(OMEN.cryst.P) && has(OMEN.cryst.S),
      smart: { values, annul: pr(ANNUL), annulSide: { P: pr(ANNUL) + pr(OMEN.annul.P), S: pr(ANNUL) + pr(OMEN.annul.S) } },
    };

    const odds = (t) => groupOdds(pool, t.group, t.minTier || 99, 0).any;
    const hard = normal.slice().sort((a, b) => odds(a) - odds(b)).slice(0, 2);
    // Hunt the hardest mod first on cheap magic bases (or Alchemy rolls), then go rare with it
    if (!owned && !magicOnly && normal.length > 1) {
      const t = hard[0];
      for (const mt of tiersOk('transmute').slice(0, 2)) {
        for (const aug of [false, true]) starts.push({ start: 'regal', magicTier: mt, keep: 1, aug, need: t.id });
      }
      if (has(ALCH)) starts.push({ start: 'alch', keep: 1, alchOmen: null, need: t.id });
    }

    // Fracturing: make a rare with the hardest wanted mod, fracture it (1 in 4), then finish
    if (!owned && !magicOnly && has(FRACTURE) && targets.length > 1) {
      for (const t of hard) {
        const others = targets.filter((o) => o.id !== t.id);
        // Chaos rerolls only chase one mod well: with two or more left the Chaos keeps taking the first one back
        // (a mod an essence adds fractured doesn't count: it's done before the Chaos)
        const rolled = others.filter((o) => !fracEss(o));
        const finishes = ['exalt'].concat(rolled.length === 1 && rolled[0].canRoll && others.every((o) => o.canRoll || fracEss(o)) &&
          chaosTiers.length && has(ANNUL) ? ['reroll'] : []);
        for (const finish of finishes) {
          if (has(ALCH)) starts.push({ start: 'alch', keep: 1, alchOmen: null, fracTarget: t.id, finish });
          for (const mt of tiersOk('transmute').slice(0, 2)) {
            for (const aug of [false, true]) starts.push({ start: 'regal', magicTier: mt, keep: 1, aug, fracTarget: t.id, finish });
          }
        }
      }
    }

    // chaos spam from an alchemy base: its own kind of recipe
    const chaosStarts = [];
    if (!desT && !magicOnly && !owned && has(TIER_NAMES.chaos[0])) {
      for (const s of starts) {
        if (s.start === 'alch' && s.keep <= 1 && s.fracTarget == null && s.need == null) chaosStarts.push(Object.assign({}, s, { chaosOnly: true }));
      }
    }
    const chaosDims = [['fix', ['chaos'].concat(fixes.includes('chaosSide') ? ['chaosSide'] : [])], ['cap', [300]],
      ['sideOmens', [false]], ['rareTier', [0]], ['bone', [null]], ['des', [{}]], ['viaPerfect', [null]]];
    // your own item: keep going instead of starting over
    const ownedDims = dims.map(([k, vals]) => (k === 'cap' ? [k, [5000]] : [k, vals]));
    return { starts, chaosStarts, dims, chaosDims, rerollDims, ownedDims, fixed };
  }

  function build(start, set, fixed) {
    const v = Object.assign({ chaosOnly: false }, start, fixed, set);
    Object.assign(v, v.des || {});
    v.set = set;
    return v;
  }
  function defaults(dims) {
    const set = {};
    for (const [k, vals] of dims) set[k] = vals[0];
    return set;
  }

  /** Every recipe the search could build (for counting / tests). */
  function variants(pool, targets, prices, opts) {
    const sp = space(pool, targets, prices, opts);
    if (!sp) return [];
    const out = [];
    const expand = (starts, dims) => {
      for (const st of starts) {
        let sets = [{}];
        for (const [k, vals] of dims) sets = sets.flatMap((s) => vals.map((x) => Object.assign({}, s, { [k]: x })));
        for (const s of sets) out.push(build(st, s, sp.fixed));
      }
    };
    expand(sp.starts.filter((s) => s.finish !== 'reroll' && s.start !== 'owned'), sp.dims);
    expand(sp.starts.filter((s) => s.finish !== 'reroll' && s.start === 'owned'), sp.ownedDims);
    expand(sp.starts.filter((s) => s.finish === 'reroll'), sp.rerollDims);
    expand(sp.chaosStarts, sp.chaosDims);
    return out;
  }

  function startKey(v) {
    return [v.start, v.magicTier, v.keep, v.aug, v.essence, v.alchOmen, v.fracTarget, v.junk, v.need].join('/');
  }

  /** Simulate `n` attempts of variant v. Cost per finished item = total spent / items finished. */
  function evaluate(ctx, v, n, bound) {
    const { pool, targets } = ctx;
    let rng = ctx.rng;
    const key = startKey(v);
    let start = ctx.starts.get(key);
    if (!start) {
      start = sampleStart(pool, targets, v, rng, ctx.opts.startBudget);
      ctx.starts.set(key, start);
    }
    if (!start.count || start.p <= 0) return null;
    rng = mulberry32(ctx.opts.seed || 12345); // same random stream for every variant: fair comparison
    const costs = new Float64Array(n), oks = new Uint8Array(n);
    const usedSum = Object.create(null), hits = Object.create(null);
    const got = targets.map(() => Object.create(null)); // target id -> how it got on finished items
    let succ = 0, spent = 0;
    for (let c = 0; c < n; c++) {
      const sim = new Sim(pool, targets, v, rng);
      const ok = sim.cycle(start);
      const cost = ctx.costOf(sim.used);
      if (!isFinite(cost)) return null;
      costs[c] = cost; oks[c] = ok ? 1 : 0;
      spent += cost;
      if (ok) {
        succ++;
        const it = sim.item;
        if (it) for (let k = 0; k < it.mods.length; k++) {
          const id = sim.targetOf[it.mods[k]];
          if (id >= 0) got[id][it.src[k]] = (got[id][it.src[k]] || 0) + 1;
        }
      }
      // clearly worse than the best so far: stop early
      if (bound && c >= 30 && spent / Math.max(succ, 0.5) > bound * 2.5) return { v, mean: Infinity, okRate: succ / (c + 1), keepP: start.p, n: c + 1 };
      for (const k in sim.used) usedSum[k] = (usedSum[k] || 0) + sim.used[k];
      for (const k in sim.hits) {
        const h = hits[k] || (hits[k] = [0, 0]);
        h[0] += sim.hits[k][0]; h[1] += sim.hits[k][1];
      }
    }
    if (!succ) return { v, mean: Infinity, okRate: 0, keepP: start.p, n };
    const used = {};
    for (const k in usedSum) used[k] = usedSum[k] / succ;
    // too many bases to go through by hand: not a recipe anyone would follow
    if (ctx.opts.maxBases && (used[BASE] || 0) > ctx.opts.maxBases) {
      const r = { v, mean: Infinity, okRate: succ / n, keepP: start.p, n, tooManyBases: used[BASE], overMean: spent / succ };
      // remember the cheapest of these: the page offers to allow more bases
      if (!ctx.over || r.overMean < ctx.over.overMean) ctx.over = r;
      return r;
    }
    // spread: resample whole crafts (attempts until one finishes)
    const crafts = [];
    for (let r = 0; r < 600; r++) {
      let t = 0;
      for (let guard = 0; guard < 20000; guard++) {
        const c = Math.floor(rng() * n);
        t += costs[c];
        if (oks[c]) break;
      }
      crafts.push(t);
    }
    crafts.sort((x, y) => x - y);
    return {
      v, mean: spent / succ, p50: crafts[300], p90: crafts[540], used, hits,
      got: got.map((g) => { const o = {}; for (const k in g) o[k] = g[k] / succ; return o; }),
      keepP: start.p, startHits: start.hits, okRate: succ / n, n,
      crafts: Float64Array.from(crafts), // sorted cost of 600 resampled whole crafts (profit odds)
    };
  }

  // recipes of one kind differ only in settings; results show the best of each kind
  const kindOf = (v) => v.start + (v.chaosOnly ? '-chaos' : '') + (v.fracTarget != null ? '-frac' + v.fracTarget : '') +
    (v.need != null ? '-need' + v.need : '') +
    (v.finish === 'reroll' ? '-reroll' : '') + '-k' + v.keep + (v.essence ? '-' + v.essence : '');

  /**
   * Find the cheapest recipes. Async (yields to the UI); onProgress(fraction 0..1).
   * Returns evaluations, best first: {v, mean, p50, p90, used, hits, keepP, okRate}.
   */
  async function search(pool, targets, prices, opts, onProgress) {
    const rng = mulberry32(opts.seed || 12345);
    const baseCost = opts.baseCost || 0;
    const ctx = {
      pool, targets, rng, opts, starts: new Map(),
      costOf(used) {
        let c = 0;
        for (const k in used) {
          const p = priceOf(prices, k, baseCost, opts.itemCost);
          if (p == null) return Infinity;
          c += p * used[k];
        }
        return c;
      },
    };
    const sp = space(pool, targets, prices, opts);
    if (!sp) return [];
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const screenN = opts.screenRuns || 120;
    const t0 = Date.now(), budgetMs = opts.budgetMs || 5000;
    const dimsOf = (s) => (s.finish === 'reroll' ? sp.rerollDims : s.start === 'owned' ? sp.ownedDims : sp.dims);
    const entries = sp.starts.map((s) => ({ s, dims: dimsOf(s) }))
      .concat(sp.chaosStarts.map((s) => ({ s, dims: sp.chaosDims })));
    const dimEvals = sp.dims.reduce((n, [, vals]) => n + vals.length - 1, 0);
    let steps = entries.length + 6 * dimEvals * 2 + 6, done = 0;
    const progress = async () => {
      done++;
      if (done % 3 === 0) { onProgress && onProgress(Math.min(0.99, Math.max(done / steps, (Date.now() - t0) / (budgetMs * 1.6)))); await tick(); }
    };

    // A: every start with default settings
    let first = [];
    const runA = async (n) => {
      first = [];
      for (const e of entries) {
        const set = defaults(e.dims);
        const r = evaluate(ctx, build(e.s, set, sp.fixed), n);
        if (r) first.push(Object.assign(r, { entry: e }));
        await progress();
      }
    };
    await runA(screenN);
    if (!first.some((r) => isFinite(r.mean))) await runA(screenN * 8); // hard craft: look harder
    first.sort((a, b) => a.mean - b.mean);
    const best = [];
    for (const r of first) {
      if (!isFinite(r.mean)) break;
      if (best.some((x) => kindOf(x.v) === kindOf(r.v))) continue;
      best.push(r);
      if (best.length >= 6) break;
    }

    // B: tune the settings of each good start, one setting at a time (two passes), on its own time budget.
    // The best start first, all its settings; then the others take turns, a setting each, so a slow machine
    // still tunes all of them.
    const tuned = [];
    const tB = Date.now();
    const maxDims = Math.max(0, ...best.map((x) => x.entry.dims.length));
    const order = [];
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 0) for (let d = 0; d < maxDims; d++) order.push([0, d]);
      for (let d = 0; d < maxDims; d++) for (let k = pass === 0 ? 1 : 0; k < best.length; k++) order.push([k, d]);
    }
    for (const [k, d] of order) {
      if (Date.now() - tB > budgetMs) break;
      let cur = best[k];
      const dd = cur.entry.dims[d];
      if (!dd) continue;
      const [dim, vals] = dd;
      for (const val of vals) {
        if (Date.now() - tB > budgetMs) break;
        if (val === cur.v.set[dim]) continue;
        const set = Object.assign({}, cur.v.set, { [dim]: val });
        const r = evaluate(ctx, build(cur.entry.s, set, sp.fixed), screenN, cur.mean);
        if (r && r.mean < cur.mean) cur = Object.assign(r, { entry: cur.entry });
        await progress();
      }
      best[k] = cur;
    }
    tuned.push(...best);
    tuned.sort((a, b) => a.mean - b.mean);

    // C: the best of each kind, with many more attempts
    const out = [];
    for (const r of tuned.slice(0, 5)) {
      // long crafts (thousands of Chaos each): fewer attempts, about the same simulated work
      const work = Object.values(r.used || {}).reduce((a, b) => a + b, 0);
      const runs = Math.max(500, Math.min(opts.finalRuns || 3000, Math.round(1.2e6 / Math.max(1, work))));
      const f = evaluate(ctx, r.v, runs);
      if (f && isFinite(f.mean)) out.push(f);
      await progress();
    }
    out.sort((a, b) => a.mean - b.mean);
    // a recipe over the base limit that costs far less: worth knowing about
    if (ctx.over && (!out.length || ctx.over.overMean < out[0].mean * 0.5)) {
      out.over = { bases: ctx.over.tooManyBases, mean: ctx.over.overMean, v: ctx.over.v };
    }
    onProgress && onProgress(1);
    return out;
  }

  const api = {
    TIER_NAMES, TIER_MIN_LV, OMEN, ALCH, ANNUL, BASE, ITEM, FRACTURE, SIDE_NAME, OTHER,
    preparePool, compileTargets, groupOdds, quickOdds, affixCaps, search, FRAC_ESSENCES, evaluate, variants, space, sampleStart, Sim, Item, mulberry32, bonesFor, firstValue,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.P2CEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
