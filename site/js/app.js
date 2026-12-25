/* POE2Craft UI. Data files call P2C.indexLoaded(...) / P2C.loaded(...), so this file loads before them. */
(function () {
  'use strict';
  const E = window.P2CEngine;

  // ---------- data loading (script tags, so the site also works from file://) ----------
  const P2C = (window.P2C = {
    index: null,
    pages: new Map(),
    waiting: new Map(),
    indexLoaded(d) { this.index = d; if (document.readyState !== 'loading') init(); },
    loaded(d) {
      this.pages.set(d.page, d);
      const w = this.waiting.get(d.page);
      if (w) { this.waiting.delete(d.page); w.resolve(d); }
    },
    loadPage(key) {
      if (this.pages.has(key)) return Promise.resolve(this.pages.get(key));
      if (this.waiting.has(key)) return this.waiting.get(key).promise;
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      this.waiting.set(key, { promise, resolve, reject });
      const s = document.createElement('script');
      s.src = 'data/mods/' + encodeURIComponent(key) + '.js';
      s.onerror = () => { this.waiting.delete(key); reject(new Error('Could not load mods for ' + key)); };
      document.head.appendChild(s);
      return promise;
    },
  });

  const CLASS_ORDER = [
    ['Jewellery', ['Amulets', 'Rings', 'Belts']],
    ['Armour', ['Body_Armours', 'Helmets', 'Gloves', 'Boots']],
    ['Off-hand', ['Quivers', 'Foci', 'Bucklers', 'Targes', 'Crest_Shields', 'Tower_Shields']],
    ['One-handed', ['Wands', 'Sceptres', 'One_Hand_Maces', 'One_Hand_Swords', 'One_Hand_Axes', 'Daggers', 'Claws', 'Spears', 'Flails']],
    ['Two-handed', ['Bows', 'Crossbows', 'Staves', 'Quarterstaves', 'Two_Hand_Maces', 'Two_Hand_Swords', 'Two_Hand_Axes', 'Talismans', 'Traps']],
    ['Jewels', ['Jewels']],
    ['Flasks & charms', ['Life_Flasks', 'Mana_Flasks', 'Charms']],
  ];

  // ---------- state ----------
  const S = {
    cls: 'Amulets', base: null, ilvl: 82, basePriceEx: 1,
    pool: null, page: null, pageInfo: null,
    targets: [], // {group, minTier}
    tab: 'P', filter: '', baseFilter: '', open: new Set(),
    opts: { omens: true, greater: true, maxBases: 500 },
    results: null, running: false, runId: 0,
  };

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'text') el.textContent = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
    return el;
  }
  const exPerDiv = () => (P2C.index.meta.exaltedPerDivine || 300);
  function money(div) {
    if (!isFinite(div)) return '—';
    if (div >= 1) return (div >= 100 ? Math.round(div).toLocaleString('en') : div.toFixed(div >= 10 ? 1 : 2)) + ' div';
    const ex = div * exPerDiv();
    return (ex >= 10 ? Math.round(ex) : ex.toFixed(1)) + ' ex';
  }
  function count(n) {
    if (n >= 100000) return Math.round(n / 1000) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    if (n >= 10) return Math.round(n).toString();
    return n.toFixed(1).replace(/\.0$/, '');
  }
  const pct = (p) => (p >= 0.1 ? (p * 100).toFixed(1) : p >= 0.001 ? (p * 100).toFixed(2) : (p * 100).toPrecision(2)) + '%';
  const oneIn = (p) => (p > 0 ? '1 in ' + count(1 / p) : 'never');
  const pretty = (cls) => cls.replace(/_/g, ' ');
  const sideOf = (key) => (key.startsWith('D|') ? 'D' : key.split('|')[key.startsWith('X|') ? 1 : 0]);
  const modSide = (key) => { const p = key.split('|'); return p[0] === 'D' || p[0] === 'X' ? p[1] : p[0]; };

  function prices() {
    const out = {};
    for (const [n, p] of Object.entries(P2C.index.prices)) out[n] = p.d;
    return out;
  }

  // ---------- persistence: URL hash (shareable) + localStorage ----------
  function saveState() {
    const t = S.targets.map((x) => x.group + '@' + (x.minTier || '')).join(';;');
    const hash = new URLSearchParams({ b: S.base ? S.base.href : '', i: S.ilvl, t });
    history.replaceState(null, '', '#' + hash.toString());
    try {
      localStorage.setItem('p2c', JSON.stringify({ basePriceEx: S.basePriceEx, opts: S.opts, hash: hash.toString() }));
    } catch (_) { /* private mode */ }
  }
  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('p2c') || '{}'); } catch (_) { saved = {}; }
    if (saved.basePriceEx != null) S.basePriceEx = saved.basePriceEx;
    if (saved.opts) Object.assign(S.opts, saved.opts);
    const q = new URLSearchParams((location.hash || '').slice(1) || saved.hash || '');
    const b = q.get('b');
    const base = b && P2C.index.bases.find((x) => x.href === b);
    if (base) { S.base = base; S.cls = base.cls; }
    S.autoRun = q.get('run') === '1';
    if (q.get('i')) S.ilvl = Math.max(1, Math.min(100, parseInt(q.get('i'), 10) || 82));
    const t = q.get('t');
    if (t && base) S.targets = t.split(';;').filter(Boolean).map((x) => {
      const at = x.lastIndexOf('@');
      return { group: x.slice(0, at), minTier: x.slice(at + 1) ? parseInt(x.slice(at + 1), 10) : null };
    });
  }

  // ---------- init ----------
  let started = false;
  function init() {
    if (started || !P2C.index) return;
    started = true;
    const m = P2C.index.meta;
    const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '?');
    $('meta').append(
      h('div', null, 'League ', h('b', null, m.league), ' · 1 div = ', h('b', null, Math.round(m.exaltedPerDivine) + ' ex'), ' = ', h('b', null, (m.chaosPerDivine || 0).toFixed(1) + ' c')),
      h('div', null, 'Mods from poe2db ' + when(m.fetched) + ' · prices from poe.ninja ' + when(m.pricesFetched)),
    );

    const sel = $('class-select');
    const have = new Set(P2C.index.bases.map((b) => b.cls));
    for (const [label, list] of CLASS_ORDER) {
      const og = h('optgroup', { label });
      for (const c of list) if (have.has(c)) og.append(h('option', { value: c, text: pretty(c) }));
      sel.append(og);
    }
    loadState();
    sel.value = S.cls;
    sel.addEventListener('change', () => { S.cls = sel.value; S.base = null; S.targets = []; S.results = null; pickDefaultBase(); });
    $('base-filter').addEventListener('input', (e) => { S.baseFilter = e.target.value.toLowerCase(); renderBases(); });
    $('ilvl').value = S.ilvl;
    $('ilvl').addEventListener('change', (e) => {
      S.ilvl = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 82));
      e.target.value = S.ilvl;
      rebuildPool();
    });
    $('base-price').value = S.basePriceEx;
    $('base-price').addEventListener('change', (e) => { S.basePriceEx = Math.max(0, parseFloat(e.target.value) || 0); S.results = null; saveState(); renderResults(); });
    $('mod-filter').addEventListener('input', (e) => { S.filter = e.target.value.toLowerCase(); renderMods(); });
    $('opt-omens').checked = S.opts.omens;
    $('opt-greater').checked = S.opts.greater;
    $('opt-omens').addEventListener('change', (e) => { S.opts.omens = e.target.checked; S.results = null; saveState(); renderResults(); });
    $('opt-greater').addEventListener('change', (e) => { S.opts.greater = e.target.checked; S.results = null; saveState(); renderResults(); });
    $('opt-bases').value = S.opts.maxBases;
    $('opt-bases').addEventListener('change', (e) => {
      S.opts.maxBases = Math.max(1, parseInt(e.target.value, 10) || 500);
      e.target.value = S.opts.maxBases;
      S.results = null; saveState(); renderResults();
    });
    $('go').addEventListener('click', run);
    renderAssumptions();
    if (S.base) selectBase(S.base, true); else pickDefaultBase();
  }
  document.addEventListener('DOMContentLoaded', init);

  function basesOf(cls) {
    return P2C.index.bases.filter((b) => b.cls === cls).sort((a, b) => b.lv - a.lv || a.n.localeCompare(b.n));
  }
  function pickDefaultBase() {
    const list = basesOf(S.cls);
    // prefer the highest plain base (not Runeforged/Runemastered variants)
    const plain = list.find((b) => !/^Rune(forged|mastered)/.test(b.n)) || list[0];
    if (plain) selectBase(plain, false);
  }

  // ---------- base panel ----------
  function renderBases() {
    const box = $('base-list');
    box.textContent = '';
    for (const b of basesOf(S.cls)) {
      if (S.baseFilter && !b.n.toLowerCase().includes(S.baseFilter)) continue;
      box.append(h('div', { class: 'base-row' + (S.base === b ? ' sel' : ''), onclick: () => selectBase(b, false), title: b.n },
        b.icon ? h('img', { src: b.icon, alt: '', loading: 'lazy' }) : null,
        h('span', { class: 'nm', text: b.n }),
        h('span', { class: 'lv', text: 'lv ' + b.lv })));
    }
    const sel = box.querySelector('.sel');
    if (sel && !S.baseFilter) sel.scrollIntoView({ block: 'nearest' });
  }

  function renderBaseCard() {
    const card = $('base-card');
    card.textContent = '';
    const b = S.base;
    if (!b) return;
    const props = Object.entries(b.props || {}).map(([k, v]) => k + ': ' + v).join(' · ');
    card.append(h('div', { class: 'base-card' },
      b.icon ? h('img', { src: b.icon, alt: '' }) : null,
      h('div', null,
        h('div', { class: 'name', text: b.n }),
        h('div', { class: 'props', text: (S.pageInfo ? S.pageInfo.label : pretty(b.cls)) + (props ? ' · ' + props : '') }),
        b.req ? h('div', { class: 'req', text: 'Requires ' + b.req }) : null,
        b.imp && b.imp.length ? h('div', { class: 'imp', text: b.imp.join('\n') }) : null,
        h('a', { href: 'https://poe2db.tw/us/' + b.href, target: '_blank', rel: 'noopener', class: 'req', text: 'poe2db page' }))));
  }

  async function selectBase(b, keepTargets) {
    const samePage = S.base && S.base.page === b.page;
    S.base = b;
    if (!keepTargets && !samePage) { S.targets = []; S.open.clear(); }
    S.results = null;
    renderBases();
    $('mods-title').textContent = 'loading…';
    try {
      S.page = await P2C.loadPage(b.page);
    } catch (ex) {
      $('mods-title').textContent = ex.message;
      return;
    }
    if (S.base !== b) return;
    S.pageInfo = P2C.index.pages.find((p) => p.key === b.page) || { key: b.page, label: b.page, group: '' };
    rebuildPool();
  }

  function rebuildPool() {
    if (!S.page) return;
    S.pool = E.preparePool(S.page, S.ilvl, S.pageInfo);
    S.targets = S.targets.filter((t) => S.pool.groups.has(t.group));
    S.results = null;
    renderBaseCard();
    const maxLv = Math.max(0, ...S.pool.mods.filter((m) => m.src === 'normal' && m.w > 0).map((m) => m.lv));
    $('ilvl-hint').textContent = S.ilvl < maxLv
      ? `Mods up to level ${maxLv} exist on this base: item level ${S.ilvl} can't roll the ones above it.`
      : `Item level ${S.ilvl} can roll every mod on this base. A lower item level removes the top tiers (fewer mods to hit).`;
    saveState();
    renderMods();
    renderTargets();
    renderResults();
    if (S.autoRun) { S.autoRun = false; if (!$('go').disabled) run(); }
  }

  // ---------- mods panel ----------
  const TABS = [
    { id: 'P', label: 'Prefixes' }, { id: 'S', label: 'Suffixes' },
    { id: 'D', label: 'Desecrated' }, { id: 'E', label: 'Essences' }, { id: 'O', label: 'Other' },
  ];

  function groupsFor(tab) {
    const pool = S.pool;
    const all = [...pool.groups.values()];
    if (tab === 'P' || tab === 'S') return all.filter((g) => g.g === tab && g.tiers.length).sort((a, b) => b.weight - a.weight);
    if (tab === 'D') return all.filter((g) => g.desec.length).sort((a, b) => a.g.localeCompare(b.g) || a.text.localeCompare(b.text));
    if (tab === 'O') return all.filter((g) => !g.tiers.length && !g.desec.length && (g.perfect.length || g.ess.length || g.other.length));
    return [];
  }

  function renderMods() {
    const pool = S.pool;
    if (!pool) return;
    $('mods-title').textContent = S.pageInfo.label + ' · item level ' + S.ilvl;
    const tabs = $('mod-tabs');
    tabs.textContent = '';
    for (const t of TABS) {
      const n = t.id === 'E' ? pool.essences.size : groupsFor(t.id).length;
      if (!n && t.id !== 'P' && t.id !== 'S') continue;
      tabs.append(h('button', { class: 'tab' + (S.tab === t.id ? ' on' : ''), role: 'tab', onclick: () => { S.tab = t.id; renderMods(); } },
        t.label, h('span', { class: 'n', text: n })));
    }
    const hint = $('mods-hint');
    hint.textContent = '';
    if (S.pageInfo.noWeights) hint.append(h('span', { class: 'warn', text: 'poe2db has no weights for this item class: every mod is treated as equally likely, so the odds are rough. ' }));
    if (S.tab === 'P' || S.tab === 'S') hint.append(`Odds are for one Exalted Orb on a rare with room on that side: any side / with a ${S.tab === 'P' ? 'Sinistral' : 'Dextral'} Exaltation omen. Click a mod for its tiers.`);
    else if (S.tab === 'D') hint.append('Added by Abyss bones and revealed at the Well of Souls (3 choices). poe2db has no weights for these: equal ones are assumed.');
    else if (S.tab === 'E') hint.append('Essences on this base. Lesser/normal/Greater: magic → rare with that mod. Perfect and others: on a rare, remove a random mod and add theirs.');
    else hint.append('Mods only special currency gives.');

    const list = $('mod-list');
    list.textContent = '';
    if (S.tab === 'E') { renderEssences(list); return; }
    const wanted = new Map(S.targets.map((t) => [t.group, t]));
    for (const g of groupsFor(S.tab)) {
      const hay = (g.text + ' ' + g.tiers.map((m) => m.n + ' ' + m.t).join(' ') + ' ' + g.desec.map((m) => m.n + ' ' + m.t).join(' ')).toLowerCase();
      if (S.filter && !hay.includes(S.filter)) continue;
      list.append(renderGroup(g, wanted.get(g.key)));
    }
    if (!list.children.length) list.append(h('p', { class: 'hint', text: 'Nothing here.' }));
  }

  function renderGroup(g, want) {
    const pool = S.pool;
    const side = sideOf(g.key);
    const open = S.open.has(g.key);
    const head = h('div', { class: 'grp-head', onclick: () => { open ? S.open.delete(g.key) : S.open.add(g.key); renderMods(); } });
    head.append(h('span', { class: 'txt', text: g.text }));
    if (g.ess.length) head.append(h('span', { class: 'badge ess', title: g.ess.map((m) => m.ess).join(', '), text: 'essence' }));
    if (g.perfect.length) head.append(h('span', { class: 'badge ess', title: g.perfect.map((m) => m.ess).join(', '), text: 'perfect' }));
    if (g.tiers.length) {
      const top = g.tiers.find((m) => m.lv <= pool.ilvl);
      const all = E.groupOdds(pool, g.key, 99, 0);
      head.append(h('span', { class: 'odds' },
        h('b', { text: pct(all.any) }), ' / ' + pct(all.side), h('br'),
        `${g.tiers.length} tier${g.tiers.length > 1 ? 's' : ''}` + (top ? ` · best here T${top.tier}` : ' · none at this level')));
    } else if (g.desec.length) {
      const fac = [...new Set(g.desec.map((m) => m.fac).filter(Boolean))].join(', ');
      head.append(h('span', { class: 'badge des', text: fac || 'desecrated' }));
      const n = pool.desec[g.g].length;
      head.append(h('span', { class: 'odds', text: n ? `in ${pct(Math.min(1, 3 / n))} of reveals` : '' }));
    }
    if (!g.tiers.length) {
      head.append(h('button', { class: 'addbtn', onclick: (e) => { e.stopPropagation(); toggleTarget(g.key, null); }, text: want ? 'remove' : 'want' }));
    }
    const box = h('div', { class: 'grp ' + side + (want ? ' wanted' : '') }, head);
    if (open && g.tiers.length) box.append(renderTiers(g, want));
    if (open) {
      const sp = specialList(g);
      if (sp) box.append(sp);
    }
    return box;
  }

  function renderTiers(g, want) {
    const pool = S.pool;
    const sideW = pool.sideWeight(g.g, 0), allW = sideW + pool.sideWeight(E.OTHER[g.g], 0);
    const tbl = h('table', { class: 'tiers' },
      h('tr', null, h('th', null, 'Tier'), h('th', null, 'Mod'), h('th', { class: 'num' }, 'Lv'), h('th', { class: 'num' }, 'Weight'),
        h('th', { class: 'num', title: 'this tier or better, one exalt: any side / side omen' }, 'This or better'), h('th', null, '')));
    let cum = 0;
    for (const m of g.tiers) {
      const can = m.lv <= pool.ilvl;
      if (can) cum += m.w;
      const inT = want && want.minTier && m.tier <= want.minTier;
      tbl.append(h('tr', { class: (can ? '' : 'locked') + (inT ? ' in' : '') },
        h('td', null, 'T' + m.tier),
        h('td', { class: 't' }, h('div', { text: m.t }), h('div', { class: 'hint', text: m.n })),
        h('td', { class: 'num', text: m.lv }),
        h('td', { class: 'num', text: m.w }),
        h('td', { class: 'num', text: can && allW ? pct(cum / allW) + ' / ' + pct(cum / sideW) : 'needs ilvl ' + m.lv }),
        h('td', null, can ? h('button', { onclick: () => setTarget(g.key, m.tier), text: want && want.minTier === m.tier ? '✓' : 'want T' + m.tier + '+' }) : null)));
    }
    return tbl;
  }

  function specialList(g) {
    const rows = [];
    const p = prices();
    for (const m of g.ess) rows.push(h('div', null, h('span', { class: 'cur', text: m.ess }), ` (magic → rare): ${m.t}`, p[m.ess] != null ? ` · ${money(p[m.ess])}` : ''));
    for (const m of g.perfect) rows.push(h('div', null, h('span', { class: 'cur', text: m.ess }), ` (rare, swaps a random mod): ${m.t}`, p[m.ess] != null ? ` · ${money(p[m.ess])}` : ''));
    for (const m of g.desec) rows.push(h('div', null, h('span', { class: 'cur', text: m.n }), ` desecrated, lv ${m.lv}: ${m.t}`));
    for (const m of g.other) rows.push(h('div', null, `${m.src}: ${m.t}`));
    return rows.length ? h('div', { class: 'special' }, rows) : null;
  }

  function renderEssences(list) {
    const p = prices();
    const ess = [...S.pool.essences.values()].filter((e) => e.mods.length)
      .sort((a, b) => a.perfect - b.perfect || a.name.localeCompare(b.name));
    for (const e of ess) {
      const mods = e.mods.map((i) => S.pool.mods[i]);
      if (S.filter && !(e.name + ' ' + mods.map((m) => m.t).join(' ')).toLowerCase().includes(S.filter)) continue;
      const g = S.pool.groups.get(mods[0].group);
      list.append(h('div', { class: 'grp ' + mods[0].g },
        h('div', { class: 'grp-head', onclick: () => { if (g) { S.tab = g.tiers.length ? g.g : g.desec.length ? 'D' : 'O'; S.open.add(g.key); renderMods(); } } },
          h('span', { class: 'txt' }, h('span', { class: 'cur', text: e.name }), h('br'), mods.map((m) => m.t).join('\n')),
          h('span', { class: 'badge ess', text: e.perfect ? 'on rare' : 'magic → rare' }),
          h('span', { class: 'odds', text: p[e.name] != null ? money(p[e.name]) : 'no price' }))));
    }
  }

  // ---------- targets ----------
  function setTarget(group, minTier) {
    const t = S.targets.find((x) => x.group === group);
    if (t) t.minTier = minTier; else S.targets.push({ group, minTier });
    S.results = null;
    saveState(); renderMods(); renderTargets(); renderResults();
  }
  function toggleTarget(group, minTier) {
    const k = S.targets.findIndex((x) => x.group === group);
    if (k >= 0) S.targets.splice(k, 1); else S.targets.push({ group, minTier });
    S.results = null;
    saveState(); renderMods(); renderTargets(); renderResults();
  }

  function renderTargets() {
    const box = $('targets');
    box.textContent = '';
    if (!S.pool) return;
    if (!S.targets.length) {
      const most = S.pool.rareCap || 1;
      box.append(h('div', { class: 'empty', text: `Pick up to ${most} prefix${most > 1 ? 'es' : ''} and ${most} suffix${most > 1 ? 'es' : ''}: open a mod in the middle and click "want T…+" on the lowest tier you'd accept.` }));
    }
    for (const t of S.targets) {
      const g = S.pool.groups.get(t.group);
      const side = sideOf(g.key);
      const row = h('div', { class: 'target ' + side },
        h('span', { class: 'side', text: side === 'D' ? 'D' : side }),
        h('span', { class: 'txt', text: g.text }));
      if (g.tiers.length) {
        const sel = h('select', { onchange: (e) => setTarget(g.key, parseInt(e.target.value, 10)) });
        for (const m of g.tiers) {
          if (m.lv > S.pool.ilvl) continue;
          sel.append(h('option', { value: m.tier, selected: t.minTier === m.tier, text: (m.tier === 1 ? 'T1 only' : 'T' + m.tier + ' or better') + ' · ' + m.t.split('\n')[0] }));
        }
        row.append(sel);
      }
      row.append(h('button', { class: 'x', title: 'remove', onclick: () => toggleTarget(g.key), text: '×' }));
      box.append(row);
    }
    const { errors } = E.compileTargets(S.pool, S.targets);
    const nP = S.targets.filter((t) => modSide(t.group) === 'P').length;
    const nS = S.targets.filter((t) => modSide(t.group) === 'S').length;
    const most = S.pool.rareCap || 1;
    box.append(h('div', { class: 'slots', text: `Prefixes ${nP}/${most} · Suffixes ${nS}/${most}` + (S.pool.rareCap === 0 ? ' (magic only)' : '') }));
    for (const e of errors) box.append(h('div', { class: 'err', text: e }));
    $('go').disabled = !S.targets.length || errors.length > 0 || S.running;
  }

  // ---------- search ----------
  async function run() {
    if (S.running) return;
    const { targets, errors } = E.compileTargets(S.pool, S.targets);
    if (errors.length || !targets.length) return;
    S.running = true;
    const id = ++S.runId;
    $('go').disabled = true;
    $('go').textContent = 'Simulating crafts…';
    const bar = $('progress');
    bar.hidden = false;
    bar.firstChild.style.width = '0';
    $('results').textContent = '';
    try {
      const res = await E.search(S.pool, targets, prices(), {
        omens: S.opts.omens, greater: S.opts.greater, maxBases: S.opts.maxBases, baseCost: S.basePriceEx / exPerDiv(),
      }, (f) => { bar.firstChild.style.width = Math.round(f * 100) + '%'; });
      if (id === S.runId) S.results = { list: res, targets };
    } catch (ex) {
      S.results = { error: ex.message };
      console.error(ex);
    }
    S.running = false;
    bar.hidden = true;
    $('go').textContent = 'Find the cheapest recipe';
    renderTargets();
    renderResults();
  }

  function renderResults() {
    const box = $('results');
    box.textContent = '';
    const r = S.results;
    if (!r) return;
    if (r.error) { box.append(h('p', { class: 'err', text: r.error })); return; }
    if (!r.list.length) {
      box.append(h('p', { class: 'err', text: `No recipe finished within ${S.opts.maxBases} bases in the simulation: this combination is too unlikely (or needs currency poe.ninja has no price for). Allow more bases, a lower tier, or fewer mods.` }));
      return;
    }
    box.append(h('p', { class: 'hint', text: `Simulated, not tried in game. Average of ${count(r.list[0].n)} simulated attempts per recipe, prices from poe.ninja.` }));
    // alternatives that cost 10x the best aren't worth reading
    const shown = r.list.filter((x) => x.mean <= r.list[0].mean * 10).slice(0, 4);
    shown.forEach((res, k) => box.append(renderRecipe(res, r.targets, k === 0)));
  }

  function fixTxt(v) {
    const cur = (name) => h('span', { class: 'cur', text: name });
    return {
      annul: [cur(E.ANNUL), ' (removes a random mod; if it takes a wanted one, keep going)'],
      annulSide: [cur(E.ANNUL), ' with ', cur(E.OMEN.annul.P), ' / ', cur(E.OMEN.annul.S), ' (only from that side)'],
      chaos: [cur(E.TIER_NAMES.chaos[v.rareTier]), ' (swaps a random mod; if it takes a wanted one, keep going)'],
      chaosSide: [cur(E.TIER_NAMES.chaos[v.rareTier]), ' with ', cur(E.OMEN.erase.P), ' / ', cur(E.OMEN.erase.S), ' (only swaps on that side)'],
    }[v.fix];
  }

  function recipeTitle(v) {
    if (v.chaosOnly) return 'Alchemy, then Chaos spam';
    if (v.start === 'alch') return 'Alchemy' + (v.bone ? ', then desecrate' : ', then Exalts');
    if (v.start === 'essence') return v.essence + ', then Exalts';
    return 'Transmute' + (v.aug ? ' + Augment' : '') + ', Regal, then Exalts';
  }

  function renderRecipe(res, targets, best) {
    const v = res.v;
    const p = prices();
    const tt = (t) => S.pool.groups.get(t.group).text.split('\n')[0];
    const tierTxt = (t) => (t.minTier ? (t.minTier === 1 ? ' (T1)' : ` (T${t.minTier}+)`) : '');
    const normal = targets.filter((t) => t.canRoll && !(v.viaPerfect && v.viaPerfect.target === t.id));
    const bases = res.used[E.BASE] || 0;
    const early = v.keep >= targets.length;
    const steps = [];
    const cur = (name) => h('span', { class: 'cur', text: name });

    const needIlvl = Math.max(...targets.map((t) => t.needIlvl || 0));
    steps.push(h('li', null, `Get white ${S.base.n} bases with item level ${S.ilvl}` +
      (needIlvl && needIlvl < S.ilvl ? ` (${needIlvl}+ is enough for these tiers, but a lower item level changes the odds)` : '') +
      `. You'll go through about `, h('b', { text: count(bases) }), bases >= 2 ? ' of them.' : '.'));

    const keepList = (k, pool) => {
      if (k <= 0) return 'Any result is fine.';
      const names = pool.map((t) => tt(t) + tierTxt(t));
      return (k >= pool.length ? 'Keep it only if it has ' + names.join(' and ') : `Keep it only if it has at least ${k} of: ` + names.join('; ')) +
        '; otherwise take the next base.';
    };
    if (v.start === 'alch') {
      steps.push(h('li', null, cur(E.ALCH), v.alchOmen ? [' with ', cur(E.OMEN.alch[v.alchOmen])] : null,
        `: white → rare with 4 mods. ${keepList(v.keep, normal)} `, h('span', { class: 'odds', text: v.keep ? oneIn(res.keepP) + ' bases' : '' })));
    } else {
      const tn = E.TIER_NAMES.transmute[v.magicTier], an = E.TIER_NAMES.augment[v.magicTier];
      const others = v.start === 'essence' ? normal.filter((t) => t.id !== v.essTarget) : normal;
      steps.push(h('li', null, cur(tn), v.aug ? [' then ', cur(an)] : null,
        v.magicTier ? ` (they skip mods below level ${E.TIER_MIN_LV.transmute[v.magicTier]})` : '',
        `. ${keepList(v.keep, others)} `, h('span', { class: 'odds', text: v.keep ? oneIn(res.keepP) + ' bases' : '' })));
      if (early) {
        steps.push(h('li', null, 'That magic item already has everything you asked for. ', cur(E.TIER_NAMES.regal[0]), ' and Exalts only if you want more mods on it.'));
      } else if (v.start === 'essence') {
        const t = targets.find((x) => x.id === v.essTarget);
        steps.push(h('li', null, cur(v.essence), ': magic → rare, adds ' + tt(t) + ' for sure.'));
      } else {
        steps.push(h('li', null, cur(E.TIER_NAMES.regal[v.rareTier]), ': magic → rare, adds one random mod.'));
      }
    }

    if (!early) {
      if (v.chaosOnly) {
        steps.push(h('li', null, cur(E.TIER_NAMES.chaos[0]), ' until it has everything',
          v.fix === 'chaosSide' ? [' (with ', cur(E.OMEN.erase.P), ' / ', cur(E.OMEN.erase.S), ' when only one side still needs a mod)'] : '', '.'));
      } else if (normal.length > v.keep + (v.start === 'essence' && normal.some((t) => t.id === v.essTarget) ? 1 : 0)) {
        const ex = E.TIER_NAMES.exalt[v.rareTier];
        steps.push(h('li', null, cur(ex), v.rareTier ? ` (skips mods below level ${E.TIER_MIN_LV.exalt[v.rareTier]})` : '',
          ' while the side that still needs a mod has room',
          v.sideOmens ? [': add ', cur(E.OMEN.exalt.P), ' or ', cur(E.OMEN.exalt.S), ' when only one side still needs mods'] : '', '.',
          res.hits.exalt ? h('span', { class: 'note', text: ` Each exalt hits a wanted mod ${pct(res.hits.exalt[1] / res.hits.exalt[0])} of the time.` }) : null));
        steps.push(h('li', null, 'When that side is full of mods you don\'t want: ', fixTxt(v), '.'));
      } else if (targets.some((t) => !t.canRoll)) {
        steps.push(h('li', null, 'If the side the last mod needs is full: ', fixTxt(v), '. If that takes one of your mods, ',
          cur(E.TIER_NAMES.exalt[v.rareTier]), ' until it\'s back.'));
      }
      for (const t of targets) {
        const perfectHere = v.viaPerfect && v.viaPerfect.target === t.id ? v.viaPerfect.essence : (!t.canRoll && t.perfect.length ? t.perfect[0].ess : null);
        if (perfectHere) {
          steps.push(h('li', null, cur(perfectHere), ` while the item still has a mod you don't want: removes a random mod and adds ${tt(t)}`,
            v.crystOmens ? [' (', cur(E.OMEN.cryst.P), ' / ', cur(E.OMEN.cryst.S), ' pick the side it removes from)'] : '', '.'));
        }
        if (!t.canRoll && !t.perfect.length && t.desec.length && v.bone) {
          const fac = t.desec[0].fac;
          steps.push(h('li', null, 'Last, with a free ' + E.SIDE_NAME[t.g] + ': ', cur(v.bone.name),
            v.necro ? [' with ', cur(E.OMEN.necro[t.g])] : '', v.faction && fac ? [' and ', cur(E.OMEN.faction[fac])] : '',
            `, then reveal at the Well of Souls and pick ${tt(t)} if it's one of the 3 choices`,
            v.echoes ? [' (', cur(E.OMEN.echoes), ' rerolls the choices once)'] : '',
            '. If it isn\'t there, take any, then ', v.light ? [cur(E.OMEN.light), ' + ', cur(E.ANNUL)] : cur(E.ANNUL), ' and try again.',
            res.hits.desecrate ? h('span', { class: 'note', text: ` Each bone gets it ${pct(res.hits.desecrate[1] / res.hits.desecrate[0])} of the time.` }) : null));
        }
      }
      steps.push(h('li', { class: 'note' }, `If it isn't done after about ${v.cap} currency on the rare, start over with a new base (the simulation does). ` +
        `${pct(res.okRate)} of rares get finished.`));
    }

    // currency table
    const rows = Object.entries(res.used).map(([n, k]) => {
      const unit = n === E.BASE ? S.basePriceEx / exPerDiv() : p[n];
      return { n: n === E.BASE ? 'White ' + S.base.n : n, k, unit, sum: unit * k };
    }).sort((a, b) => b.sum - a.sum);
    const tbl = h('table', null, h('tr', null, h('th', null, 'Item'), h('th', { class: 'num' }, 'Used'), h('th', { class: 'num' }, 'Each'), h('th', { class: 'num' }, 'Total')));
    for (const r of rows) tbl.append(h('tr', null, h('td', { text: r.n }), h('td', { class: 'num', text: count(r.k) }), h('td', { class: 'num', text: money(r.unit) }), h('td', { class: 'num', text: money(r.sum) })));

    return h('div', { class: 'recipe' + (best ? ' best' : '') },
      h('div', { class: 'recipe-head' },
        h('span', { class: 'title', text: (best ? 'Cheapest: ' : '') + recipeTitle(v) }),
        h('span', { class: 'cost' }, '≈ ' + money(res.mean), h('small', { text: ' average' }))),
      h('div', { class: 'spread', text: `Half of crafts cost under ${money(res.p50)}, 9 in 10 under ${money(res.p90)}.` }),
      h('ol', null, steps),
      h('details', null, h('summary', null, 'Currency used per finished item'), tbl));
  }

  function renderAssumptions() {
    const m = P2C.index.meta;
    const items = [
      'Mod tiers, levels and weights come from poe2db (game data). A new mod is picked among every mod that can still roll on the item, by weight: prefixes and suffixes share one pool unless an omen says otherwise.',
      'Greater and Perfect orbs leave out mods below their minimum modifier level (Transmutation/Augmentation 44/70, Regal/Exalted/Chaos 35/50).',
      'Mods of the same family can\'t be on one item. A magic item has 1 prefix + 1 suffix; a rare 3 + 3.',
      'An essence on a magic item keeps its mods and adds its own; Perfect essences and alloys remove a random mod first.',
      'Desecrated mods have no public weights: equal weights are assumed, and a reveal shows 3 choices. Treat bone odds as a rough guide.',
      `Costs are averages over thousands of simulated crafts, using poe.ninja prices for ${m.league}. Currency poe.ninja doesn't price (some omens) isn't used.`,
      'The recipe search tries Transmute/Augment/Regal, essence and Alchemy starts, then Exalts with or without side omens, with Annulment or Chaos to make room, and picks the cheapest of each kind.',
      'Not modelled: Fracturing Orb, Homogenising and Catalysing omens, Bloodvials, crafting bench, and buying a half-done item.',
    ];
    const ul = $('assumptions');
    for (const t of items) ul.append(h('li', { text: t }));
  }
})();
