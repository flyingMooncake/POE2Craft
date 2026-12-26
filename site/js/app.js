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
    targets: [], // {group, minTier, have: null | 'have' | 'frac'}
    owned: { price: 5, junk: 0 }, // the item you start from, when some mods are already on it
    tab: 'P', filter: '', baseFilter: '', open: new Set(),
    view: 'bases', attr: '', variant: '', maxReq: null, unique: null,
    opts: { omens: true, greater: true, maxBases: 500 },
    sell: null, // what a finished item sells for (div): recipes show the profit
    buy: {}, // price you'd pay for a base that already has a mod: "group@tier!f" -> div
    buyJunk: 3, buyRun: 0, // other mods on the bought rare
    link: null, // poe2verlay on this computer: false = not there, else its /status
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
    const t = S.targets.map((x) => x.group + '@' + (x.minTier || '') + (x.have === 'frac' ? 'f' : x.have === 'have' ? 'h' : '')).join(';;');
    const hash = new URLSearchParams({ b: S.base ? S.base.href : '', i: S.ilvl, t });
    if (S.targets.some((x) => x.have)) hash.set('o', S.owned.price + ',' + S.owned.junk);
    history.replaceState(null, '', '#' + hash.toString());
    try {
      localStorage.setItem('p2c', JSON.stringify({
        basePriceEx: S.basePriceEx, opts: S.opts, hash: hash.toString(), sell: S.sell, buy: S.buy, buyJunk: S.buyJunk,
        filters: { attr: S.attr, variant: S.variant, maxReq: S.maxReq },
      }));
    } catch (_) { /* private mode */ }
  }
  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('p2c') || '{}'); } catch (_) { saved = {}; }
    if (saved.basePriceEx != null) S.basePriceEx = saved.basePriceEx;
    if (saved.opts) Object.assign(S.opts, saved.opts);
    if (saved.buy && typeof saved.buy === 'object') S.buy = saved.buy;
    if (saved.buyJunk != null) S.buyJunk = Math.max(0, Math.min(5, saved.buyJunk | 0));
    if (saved.sell > 0) S.sell = saved.sell;
    if (saved.filters) Object.assign(S, { attr: saved.filters.attr || '', variant: saved.filters.variant || '', maxReq: saved.filters.maxReq || null });
    const q = new URLSearchParams((location.hash || '').slice(1) || saved.hash || '');
    const b = q.get('b');
    const base = b && P2C.index.bases.find((x) => x.href === b);
    if (base) {
      S.base = base; S.cls = base.cls;
      // a linked base must show in the list
      if (activeAttr() && base.attr !== activeAttr()) S.attr = '';
      if (S.variant && (S.variant === 'normal' ? base.variant : base.variant !== S.variant)) S.variant = '';
      if (S.maxReq && base.lv > S.maxReq) S.maxReq = null;
    }
    S.autoRun = q.get('run') === '1';
    S.ideasOnLoad = q.get('ideas') === '1';
    S.ideaOnLoad = q.get('idea');
    if (parseFloat(q.get('sell')) > 0) S.sell = parseFloat(q.get('sell'));
    if (parseInt(q.get('bases'), 10) > 0) S.opts.maxBases = parseInt(q.get('bases'), 10);
    if (q.get('i')) S.ilvl = Math.max(1, Math.min(100, parseInt(q.get('i'), 10) || 82));
    const t = q.get('t');
    if (t && base) S.targets = t.split(';;').filter(Boolean).map((x) => {
      const at = x.lastIndexOf('@'), tier = x.slice(at + 1);
      return {
        group: x.slice(0, at), minTier: parseInt(tier, 10) || null,
        have: /f$/.test(tier) ? 'frac' : /h$/.test(tier) ? 'have' : null,
      };
    });
    const o = (q.get('o') || '').split(',');
    if (o.length === 2) S.owned = { price: Math.max(0, parseFloat(o[0]) || 0), junk: Math.max(0, Math.min(5, parseInt(o[1], 10) || 0)) };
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
    sel.addEventListener('change', () => {
      S.cls = sel.value; S.base = null; S.unique = null; S.targets = []; S.results = null;
      renderBaseFilters(); pickDefaultBase();
    });
    $('base-filter').addEventListener('input', (e) => { S.baseFilter = e.target.value.toLowerCase(); renderBases(); });
    for (const u of P2C.index.uniques || []) {
      const b = baseByName().get(u.base);
      if (b && b.attr) u.attr = b.attr;
    }
    renderBaseFilters();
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
    $('opt-sell').value = S.sell || '';
    $('opt-sell').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      S.sell = v > 0 ? v : null;
      e.target.value = S.sell || '';
      saveState(); renderResults();
    });
    $('go').addEventListener('click', run);
    $('ideas-btn').addEventListener('click', () => showIdeas($('ideas').hidden));
    renderIdeas();
    if (S.ideasOnLoad) showIdeas(true);
    renderAssumptions();
    // #idea=<id> opens a craft idea (with &run=1: and prices it)
    const idea = S.ideaOnLoad && (window.P2C_IDEAS || []).find((x) => x.id === S.ideaOnLoad && x.targets);
    if (idea) loadIdea(idea, S.autoRun);
    else if (S.base) selectBase(S.base, true); else pickDefaultBase();
  }
  document.addEventListener('DOMContentLoaded', init);

  function basesOf(cls) {
    return P2C.index.bases.filter((b) => b.cls === cls).sort((a, b) => b.lv - a.lv || a.n.localeCompare(b.n));
  }
  let byName = null;
  function baseByName() {
    if (!byName) { byName = new Map(); for (const b of P2C.index.bases) if (!byName.has(b.n)) byName.set(b.n, b); }
    return byName;
  }
  const uniquePrice = (u) => ((P2C.index.uniquePrices || {})[u.n] || null);
  function uniquesOf(cls) {
    return (P2C.index.uniques || []).filter((u) => u.cls === cls)
      .sort((a, b) => ((uniquePrice(b) || {}).d || 0) - ((uniquePrice(a) || {}).d || 0) || a.n.localeCompare(b.n));
  }

  // ---------- craft ideas ----------
  function showIdeas(on) {
    $('ideas').hidden = !on;
    $('ideas-btn').classList.toggle('on', on);
    $('ideas-btn').setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) window.scrollTo({ top: 0 });
  }

  /** Text with [[Currency]] marks: the name, styled, with its poe.ninja price. */
  function richText(str) {
    const p = prices();
    return str.split(/\[\[([^\]]+)\]\]/).map((part, k) => (k % 2
      ? h('span', { class: 'cur', title: p[part] != null ? 'poe.ninja: ' + money(p[part]) : 'no poe.ninja price' }, part,
        p[part] != null ? h('small', { class: 'px', text: ' ' + money(p[part]) }) : null)
      : part));
  }

  function renderIdeas() {
    const grid = $('ideas-grid');
    grid.textContent = '';
    for (const idea of window.P2C_IDEAS || []) {
      const loadable = idea.cls && idea.targets && idea.targets.length;
      const card = h('article', { class: 'idea' },
        h('h3', { text: idea.title }),
        h('div', { class: 'tags' }, idea.tags.map((t) => h('span', { class: 'tag', text: t }))),
        h('p', null, richText(idea.blurb)),
        h('ol', null, idea.steps.map((st) => h('li', null, richText(st)))),
        idea.note ? h('p', { class: 'note' }, richText(idea.note)) : null,
        idea.source ? h('p', { class: 'src' }, 'Source: ', idea.source.url ? h('a', { href: idea.source.url, target: '_blank', rel: 'noopener', text: idea.source.label }) : idea.source.label, idea.source.date ? ' · ' + idea.source.date : '') : null,
        h('div', { class: 'btns' },
          loadable ? h('button', { class: 'go small', onclick: () => loadIdea(idea, true), text: 'Load and find the recipe' }) : null,
          loadable ? h('button', { class: 'btn-small', onclick: () => loadIdea(idea, false), text: 'Load only' }) : null,
          !loadable && idea.cls ? h('button', { class: 'btn-small', onclick: () => loadIdea(idea, false), text: 'Show ' + pretty(idea.cls) + ' mods' }) : null));
      grid.append(card);
    }
  }

  function loadIdea(idea, runNow) {
    const base = P2C.index.bases.find((b) => b.cls === idea.cls && b.n === idea.base) ||
      basesOf(idea.cls).find((b) => !b.variant) || basesOf(idea.cls)[0];
    if (!base) return;
    Object.assign(S, { cls: idea.cls, attr: '', variant: '', maxReq: null, baseFilter: '', view: 'bases', unique: null });
    $('class-select').value = S.cls;
    $('base-filter').value = '';
    if (idea.ilvl) { S.ilvl = idea.ilvl; $('ilvl').value = S.ilvl; }
    S.targets = (idea.targets || []).map((t) => ({ group: t.group, minTier: t.tier || null, have: t.have || null }));
    if (idea.owned) S.owned = Object.assign({}, idea.owned);
    S.open.clear();
    for (const t of S.targets) S.open.add(t.group);
    if (S.targets.length) S.tab = modSide(S.targets.find((t) => !t.have) ? S.targets.find((t) => !t.have).group : S.targets[0].group);
    S.autoRun = !!runNow && S.targets.length > 0;
    S.results = null;
    showIdeas(false);
    renderBaseFilters();
    const missing = S.targets.length;
    selectBase(base, true).then(() => {
      // a mod the data doesn't have any more: say so instead of dropping it quietly
      if (S.targets.length < missing) {
        $('targets').prepend(h('div', { class: 'err', text: 'Some mods of this idea aren\'t in the current poe2db data, so they were left out.' }));
      }
    });
  }

  // ---------- base filters ----------
  const ATTR_ORDER = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'];
  const attrLabel = (a) => a.split('_').map((x) => x[0].toUpperCase() + x.slice(1)).join('/');
  const attrsOf = (cls) => ATTR_ORDER.filter((a) => P2C.index.bases.some((b) => b.cls === cls && b.attr === a));
  // the attribute filter only counts on classes that have more than one kind
  function activeAttr() {
    const list = attrsOf(S.cls);
    return list.length > 1 && list.includes(S.attr) ? S.attr : '';
  }
  function visibleBases() {
    const a = activeAttr();
    return basesOf(S.cls).filter((b) => (!S.baseFilter || b.n.toLowerCase().includes(S.baseFilter))
      && (!a || b.attr === a)
      && (!S.variant || (S.variant === 'normal' ? !b.variant : b.variant === S.variant))
      && (!S.maxReq || b.lv <= S.maxReq));
  }
  function visibleUniques() {
    const a = activeAttr();
    return uniquesOf(S.cls).filter((u) => (!S.baseFilter || (u.n + ' ' + u.base).toLowerCase().includes(S.baseFilter))
      && (!a || !u.attr || u.attr === a)
      && (!S.maxReq || u.lv <= S.maxReq));
  }
  const chip = (label, on, fn, cls) => h('button', { class: 'chip' + (cls ? ' ' + cls : '') + (on ? ' on' : ''), onclick: fn, text: label });

  function setFilter(key, value) {
    S[key] = value;
    $('base-list').scrollTop = 0;
    saveState();
    renderBaseFilters();
    renderBases();
    // a different attribute means a different mod pool: show a base that matches
    if (key === 'attr' && S.view === 'bases' && S.base && !visibleBases().includes(S.base)) pickDefaultBase();
  }
  function setView(v) {
    S.view = v;
    $('base-list').scrollTop = 0;
    renderBaseFilters();
    renderBases();
    renderBaseCard();
  }

  function renderBaseFilters() {
    const nb = basesOf(S.cls).length, nu = uniquesOf(S.cls).length;
    if (!nu) S.view = 'bases';
    const view = $('base-view');
    view.textContent = '';
    view.append(
      h('button', { class: 'tab' + (S.view === 'bases' ? ' on' : ''), role: 'tab', onclick: () => setView('bases') }, 'Bases', h('span', { class: 'n', text: nb })),
      nu ? h('button', { class: 'tab' + (S.view === 'uniques' ? ' on' : ''), role: 'tab', onclick: () => setView('uniques') }, 'Uniques', h('span', { class: 'n', text: nu })) : null);
    $('base-filter-label').textContent = S.view === 'uniques' ? 'Find a unique' : 'Find a base';

    const box = $('base-filters');
    box.textContent = '';
    const attrs = attrsOf(S.cls), a = activeAttr();
    if (attrs.length > 1) {
      box.append(h('div', { class: 'chips' }, h('span', { class: 'lbl', text: 'Attributes' }),
        chip('All', !a, () => setFilter('attr', '')),
        attrs.map((x) => chip(attrLabel(x), a === x, () => setFilter('attr', x), x.includes('_') ? '' : x))));
    }
    const variants = ['Runeforged', 'Runemastered'].filter((v) => P2C.index.bases.some((b) => b.cls === S.cls && b.variant === v));
    if (S.view === 'bases' && variants.length) {
      box.append(h('div', { class: 'chips' }, h('span', { class: 'lbl', text: 'Base type' }),
        chip('All', !S.variant, () => setFilter('variant', '')),
        chip('Normal', S.variant === 'normal', () => setFilter('variant', 'normal')),
        variants.map((v) => chip(v, S.variant === v, () => setFilter('variant', v)))));
    }
    const req = h('input', { type: 'number', min: 1, max: 100, placeholder: 'any', value: S.maxReq || null, title: 'Hide items that need a higher character level' });
    req.addEventListener('change', () => {
      const v = parseInt(req.value, 10);
      setFilter('maxReq', v > 0 ? Math.min(100, v) : null);
    });
    box.append(h('label', { class: 'reqrow' }, 'Required level up to', req));
  }

  function pickDefaultBase() {
    const list = visibleBases().length ? visibleBases() : basesOf(S.cls);
    // prefer the highest plain base (not Runeforged/Runemastered variants)
    const plain = list.find((b) => !b.variant) || list[0];
    if (plain) selectBase(plain, false);
  }

  // ---------- base panel ----------
  function renderBases() {
    if (S.view === 'uniques') return renderUniques();
    const box = $('base-list');
    box.textContent = '';
    const list = visibleBases();
    if (!list.length) box.append(h('div', { class: 'empty', text: 'No base matches these filters.' }));
    for (const b of list) {
      box.append(h('div', { class: 'base-row' + (S.base === b ? ' sel' : ''), onclick: () => selectBase(b, false), title: b.n + (b.req ? ' - requires ' + b.req : '') },
        b.icon ? h('img', { src: b.icon, alt: '', loading: 'lazy' }) : null,
        h('span', { class: 'nm', text: b.n }),
        h('span', { class: 'lv', text: 'lv ' + b.lv })));
    }
    // bring the picked base into view inside the list only (scrollIntoView would move the whole page)
    const sel = box.querySelector('.sel');
    if (sel && !S.baseFilter) {
      const r = sel.getBoundingClientRect(), bx = box.getBoundingClientRect();
      if (r.top < bx.top || r.bottom > bx.bottom) box.scrollTop += r.top - bx.top - (box.clientHeight - r.height) / 2;
    }
  }

  function renderUniques() {
    const box = $('base-list');
    box.textContent = '';
    const list = visibleUniques();
    if (!list.length) box.append(h('div', { class: 'empty', text: 'No unique matches these filters.' }));
    for (const u of list) {
      const p = uniquePrice(u);
      box.append(h('div', { class: 'base-row uq' + (S.unique === u ? ' sel' : ''), title: u.n + ' (' + u.base + ')',
        onclick: () => { S.unique = u; renderUniques(); renderBaseCard(); } },
        u.icon ? h('img', { src: u.icon, alt: '', loading: 'lazy' }) : null,
        h('span', { class: 'nm' }, u.n, h('span', { class: 'sub', text: u.base + ' · lv ' + u.lv })),
        h('span', { class: 'px', text: p ? money(p.d) : '' })));
    }
  }

  function renderUniqueCard(card) {
    const u = S.unique;
    if (!u) {
      card.append(h('div', { class: 'hint', text: "Pick a unique to see its mods and poe.ninja price. Uniques can't be crafted: the recipe panel still works on the base picked under Bases." }));
      return;
    }
    const p = uniquePrice(u);
    const base = baseByName().get(u.base);
    card.append(h('div', { class: 'base-card' },
      u.icon ? h('img', { src: u.icon, alt: '' }) : null,
      h('div', null,
        h('div', { class: 'name', text: u.n }),
        h('div', { class: 'props', text: u.base + ' · ' + (p ? money(p.d) + ' on poe.ninja (' + p.n + ' listed)' : 'no poe.ninja price') }),
        u.req ? h('div', { class: 'req', text: 'Requires ' + u.req }) : null,
        u.imp.length ? h('div', { class: 'imp', text: u.imp.join('\n') }) : null,
        u.mods.length ? h('div', { class: 'umods', text: u.mods.join('\n') }) : null,
        u.href ? h('a', { href: 'https://poe2db.tw/us/' + u.href, target: '_blank', rel: 'noopener', class: 'req', text: 'poe2db page' }) : null,
        base ? h('div', null, h('button', { class: 'btn-small', onclick: () => { setView('bases'); selectBase(base, false); }, text: 'Show mods for a rare ' + base.n })) : null)));
  }

  function renderBaseCard() {
    const card = $('base-card');
    card.textContent = '';
    if (S.view === 'uniques') return renderUniqueCard(card);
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
    S.pool = E.preparePool(S.page, S.ilvl, S.pageInfo, S.base);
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
    if (g.unknownW) head.append(h('span', { class: 'badge unk', title: 'poe2db lists weight 1 for this mod, as for most mods new or changed in 1.0: its real weight is unknown, so its odds here are not real.', text: 'weight ?' }));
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
        h('td', { class: 'num', text: m.unknownW ? '?' : m.w, title: m.unknownW ? 'poe2db lists 1: unknown' : null }),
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
      const mp = S.pool.rareCap ? S.pool.caps.P : 1, ms = S.pool.rareCap ? S.pool.caps.S : 1;
      box.append(h('div', { class: 'empty', text: `Pick up to ${mp} prefix${mp !== 1 ? 'es' : ''} and ${ms} suffix${ms !== 1 ? 'es' : ''}: open a mod in the middle and click "want T…+" on the lowest tier you'd accept.` }));
    }
    for (const t of S.targets) {
      const g = S.pool.groups.get(t.group);
      const side = sideOf(g.key);
      const row = h('div', { class: 'target ' + side },
        h('span', { class: 'side', text: side === 'D' ? 'D' : side }),
        h('span', { class: 'txt', text: g.text }));
      row.append(h('button', { class: 'x', title: 'remove', onclick: () => toggleTarget(g.key), text: '×' }));
      const ctl = h('div', { class: 'ctl' });
      row.append(ctl);
      if (g.tiers.length) {
        const sel = h('select', { onchange: (e) => setTarget(g.key, parseInt(e.target.value, 10)) });
        for (const m of g.tiers) {
          if (m.lv > S.pool.ilvl) continue;
          sel.append(h('option', { value: m.tier, selected: t.minTier === m.tier, text: (m.tier === 1 ? 'T1 only' : 'T' + m.tier + ' or better') + ' · ' + m.t.split('\n')[0] }));
        }
        ctl.append(sel);
      }
      const st = h('select', { class: 'have', title: 'Is this mod already on the item you start from?',
        onchange: (e) => { t.have = e.target.value || null; S.results = null; saveState(); renderTargets(); renderResults(); } },
      h('option', { value: '', text: 'Need it', selected: !t.have }),
      h('option', { value: 'have', text: 'On my item', selected: t.have === 'have' }),
      h('option', { value: 'frac', text: 'Fractured on my item', selected: t.have === 'frac' }));
      ctl.append(st);
      box.append(row);
    }
    if (S.targets.some((t) => t.have)) {
      const num = (key, attrs) => {
        const el = h('input', Object.assign({ type: 'number', class: 'small', value: S.owned[key] }, attrs));
        el.addEventListener('change', () => {
          const v = key === 'junk' ? Math.max(0, Math.min(5, parseInt(el.value, 10) || 0)) : Math.max(0, parseFloat(el.value) || 0);
          S.owned[key] = v; el.value = v; S.results = null; saveState(); renderResults();
        });
        return el;
      };
      box.append(h('div', { class: 'owned' },
        `You start from a rare ${S.base ? S.base.n : 'item'} with the mods marked "on my item". It costs `,
        num('price', { min: 0, step: 'any' }), ' div and has ', num('junk', { min: 0, max: 5 }),
        ' other mods on it you don\'t want.'));
    }
    const { errors, warnings } = E.compileTargets(S.pool, S.targets);
    const nP = S.targets.filter((t) => modSide(t.group) === 'P').length;
    const nS = S.targets.filter((t) => modSide(t.group) === 'S').length;
    const capP = S.pool.rareCap ? S.pool.caps.P : 1, capS = S.pool.rareCap ? S.pool.caps.S : 1;
    box.append(h('div', { class: 'slots', text: `Prefixes ${nP}/${capP} · Suffixes ${nS}/${capS}` + (S.pool.rareCap === 0 ? ' (magic only)' : '') +
      (S.pool.rareCap && (capP !== S.pool.rareCap || capS !== S.pool.rareCap) ? ` (${S.base.n}'s implicit)` : '') }));
    for (const e of errors) box.append(h('div', { class: 'err', text: e }));
    for (const w of warnings) box.append(h('div', { class: 'warn', text: w }));
    $('go').disabled = !S.targets.length || errors.length > 0 || S.running;
    renderAdvisor();
  }

  // ---------- which base: attribute types and item levels compared ----------
  let advisorId = 0, advisorKey = '';
  async function renderAdvisor() {
    const box = $('advisor');
    const key = [S.cls, S.base && S.base.n, S.ilvl, S.targets.map((t) => t.group + t.minTier + t.have).join(',')].join('/');
    if (key === advisorKey) return;
    advisorKey = key;
    const id = ++advisorId;
    box.textContent = '';
    if (!S.pool || !S.base || !S.targets.length || S.targets.some((t) => t.have)) return;
    const specs = [];
    for (const t of S.targets) {
      const g = S.pool.groups.get(t.group);
      if (!g || !g.tiers.length) continue;
      const ref = t.minTier ? g.tiers[Math.min(t.minTier, g.tiers.length) - 1] : null;
      specs.push({ group: t.group, minVal: ref ? ref.val : -Infinity,
        name: g.text.split('\n')[0] + (t.minTier ? (t.minTier === 1 ? ' (T1)' : ` (T${t.minTier}+)`) : '') });
    }
    if (!specs.length) return;
    const keys = [...new Set(basesOf(S.cls).map((b) => b.page))];
    const pages = await Promise.all(keys.map((k) => P2C.loadPage(k).catch(() => null)));
    if (id !== advisorId) return;
    // a lower total = fewer rolls to hit every mod once
    const total = (odds) => odds.reduce((sum, o) => sum + (o && o.p > 0 ? 1 / o.p : Infinity), 0);
    const rows = [];
    const add = (pg, k, b, il, tag) => {
      if (rows.some((r) => r.b === b && r.il === il)) { if (tag === 'yours') rows.find((r) => r.b === b && r.il === il).yours = true; return; }
      const odds = E.quickOdds(pg, specs, il);
      rows.push({ k, b, il, odds, total: total(odds), tag, yours: tag === 'yours' });
    };
    keys.forEach((k, n) => {
      const pg = pages[n];
      if (!pg) return;
      const plain = basesOf(S.cls).filter((b) => b.page === k && !b.variant);
      if (!plain.length) return;
      const need = Math.max(1, ...E.quickOdds(pg, specs, 100).map((o) => (o ? o.need : 1)));
      if (S.base.page === k) {
        // your base type: yours, then the same base at the lowest item level it can have
        add(pg, k, S.base, S.ilvl, 'yours');
        add(pg, k, S.base, Math.max(need, S.base.lv), 'low');
        // armour: a lower base that drops below your base's level (lower defences)
        if (keys.length > 1 && S.base.lv > need) {
          const low = plain.find((b) => b.lv <= need);
          if (low) add(pg, k, low, need, 'low');
        }
      } else {
        // another attribute type: its top base (best defences), and one that drops low enough for the trick
        const top = plain[0];
        add(pg, k, top, Math.max(need, top.lv), 'top');
        const low = plain.find((b) => b.lv <= need);
        if (low && low !== top) add(pg, k, low, need, 'low');
      }
    });
    if (!rows.length) return;
    rows.sort((a, b) => a.total - b.total);
    const mine = rows.find((r) => r.yours);
    const label = (k) => (P2C.index.pages.find((x) => x.key === k) || { label: pretty(k) }).label;
    const props = (b) => Object.entries(b.props || {}).map(([k, v]) => k + ' ' + v).join(', ');
    const wrap = h('details', { class: 'advisor', open: rows[0] !== mine && (!mine || rows[0].total < mine.total * 0.9) },
      h('summary', null, 'Which base and item level? ',
        mine && rows[0] !== mine && rows[0].total < mine.total * 0.97
          ? h('span', { class: 'good', text: `${label(rows[0].k)} ${rows[0].b.n}, item level ${rows[0].il}: ${pct(1 - rows[0].total / mine.total)} fewer rolls` })
          : h('span', { class: 'dim', text: 'yours is the easiest' })),
      h('p', { class: 'hint', text: 'Chance per Exalt with a side omen for each mod, on each base type at the lowest item level it can have. ' +
        (keys.length > 1 ? 'Each attribute type has its own mod pool. ' : 'Every base here shares one mod pool: pick it for its implicit. ') +
        'A base drops at its own level or higher; a lower item level leaves out high-level mods you don\'t want, but lower bases have lower defences.' }));
    const shown = rows.slice(0, 6);
    if (mine && !shown.includes(mine)) shown.push(mine);
    for (const r of shown) {
      const rel = mine && r !== mine ? (r.total < mine.total ? pct(1 - r.total / mine.total) + ' fewer rolls' : (r.total / mine.total).toFixed(1) + '× the rolls') : '';
      wrap.append(h('div', { class: 'adv-row' + (r === rows[0] ? ' best' : '') + (r.yours ? ' yours' : '') },
        h('div', { class: 'adv-name' },
          h('b', { text: r.b.n }), ` · ${label(r.k)} · item level ${r.il}`,
          r.yours ? h('span', { class: 'tag', text: 'yours' }) : null,
          r.tag === 'low' && !r.yours ? h('span', { class: 'tag', text: 'lower item level' }) : null,
          rel ? h('span', { class: 'rel', text: rel }) : null,
          !r.yours ? h('button', { class: 'btn-small', onclick: () => { S.ilvl = r.il; $('ilvl').value = r.il; advisorKey = ''; selectBase(r.b, true); }, text: 'Use' }) : null),
        h('div', { class: 'adv-odds', text: specs.map((sp, i) => `${sp.name}: ${r.odds[i] ? (r.odds[i].p > 0 ? oneIn(r.odds[i].p) : 'not at this level') : "doesn't roll"}`).join(' · ') + (props(r.b) ? ' · ' + props(r.b) : '') })));
    }
    // bases whose implicit gives more room on the side most of your mods are on
    const nP = S.targets.filter((t) => modSide(t.group) === 'P').length, nS = S.targets.filter((t) => modSide(t.group) === 'S').length;
    const myCaps = S.pool.caps;
    const roomy = basesOf(S.cls).filter((b) => b.page === S.base.page && !b.variant && b !== S.base).map((b) => ({ b, caps: E.affixCaps(b, S.pool.rareCap) }))
      .filter((x) => x.caps.P >= nP && x.caps.S >= nS && (x.caps.P - nP) + (x.caps.S - nS) > 0 &&
        ((nS > nP && x.caps.S > myCaps.S) || (nP > nS && x.caps.P > myCaps.P)))
      .sort((a, b) => (nS > nP ? b.caps.S - a.caps.S : b.caps.P - a.caps.P));
    if (roomy.length) {
      const x = roomy[0];
      wrap.open = true;
      wrap.querySelector('summary').append(h('span', { class: 'good', text: ` · ${x.b.n} has room for ${x.caps.P} prefix${x.caps.P !== 1 ? 'es' : ''} and ${x.caps.S} suffix${x.caps.S !== 1 ? 'es' : ''}` }));
      wrap.append(h('div', { class: 'adv-row best' },
        h('div', { class: 'adv-name' }, h('b', { text: x.b.n }), ` · ${x.caps.P} prefix${x.caps.P !== 1 ? 'es' : ''} + ${x.caps.S} suffix${x.caps.S !== 1 ? 'es' : ''} (its implicit)`,
          h('button', { class: 'btn-small', onclick: () => { advisorKey = ''; selectBase(x.b, true); }, text: 'Use' })),
        h('div', { class: 'adv-odds', text: `Same mod pool, more room on the side your ${nS > nP ? nS + ' suffixes' : nP + ' prefixes'} need: fewer mods to clear while you roll. Run the recipe on it to compare.` })));
    }
    box.append(wrap);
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
        itemCost: S.owned.price, ownedJunk: S.owned.junk,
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
    if (id === S.runId && S.results && S.results.list && S.results.list.length) buyAnalysis(S.results, id);
  }

  // ---------- buy a base that already has the hard mod, instead of crafting it ----------
  async function buyAnalysis(r, id) {
    const run = ++S.buyRun;
    if (S.targets.some((t) => t.have) || r.targets.length < 2) return;
    const normal = r.targets.filter((t) => t.canRoll);
    if (!normal.length || S.pool.rareCap < 2) return;
    const odds = (t) => E.groupOdds(S.pool, t.group, t.minTier || 99, 0).any;
    const hard = normal.slice().sort((a, b) => odds(a) - odds(b)).slice(0, 2);
    const plan = [];
    hard.forEach((t, k) => { plan.push({ t, frac: true }); if (k === 0) plan.push({ t, frac: false }); });
    r.buy = { pending: plan.length, rows: [], junk: S.buyJunk, live: {} };
    renderBuy();
    livePrices(r, plan, run);
    for (const pl of plan) {
      const spec = S.targets.map((x) => (x.group === pl.t.group ? Object.assign({}, x, { have: pl.frac ? 'frac' : 'have' }) : x));
      const comp = E.compileTargets(S.pool, spec);
      let list = [];
      if (!comp.errors.length) {
        try {
          list = await E.search(S.pool, comp.targets, prices(), {
            omens: S.opts.omens, greater: S.opts.greater, maxBases: S.opts.maxBases, baseCost: S.basePriceEx / exPerDiv(),
            itemCost: 0, ownedJunk: r.buy.junk, budgetMs: 900, finalRuns: 1200,
          }, null);
        } catch (ex) { console.error(ex); }
      }
      if (id !== S.runId || S.results !== r || run !== S.buyRun) return;
      r.buy.pending--;
      if (list.length) r.buy.rows.push({ t: pl.t, frac: pl.frac, list, targets: comp.targets, key: pl.t.group + '@' + (pl.t.minTier || '') + (pl.frac ? '!f' : '!h') });
      renderBuy();
    }
  }

  /** Cheapest finish (and which recipe) when the bought item costs `price` div. */
  function buyTotal(row, price) {
    let best = null;
    for (const res of row.list) {
      const items = res.used[E.ITEM] || 1;
      const total = res.mean + items * (price || 0);
      if (!best || total < best.total) best = { res, items, total };
    }
    return best;
  }
  function breakEven(row, craft) {
    let be = -Infinity;
    for (const res of row.list) be = Math.max(be, (craft - res.mean) / (res.used[E.ITEM] || 1));
    return be;
  }

  // trade site search (opens pre-filled; prices aren't read: the trade API doesn't allow other sites)
  const TRADE_CAT = {
    Claws: 'weapon.claw', Daggers: 'weapon.dagger', Wands: 'weapon.wand', One_Hand_Swords: 'weapon.onesword', One_Hand_Axes: 'weapon.oneaxe',
    One_Hand_Maces: 'weapon.onemace', Sceptres: 'weapon.sceptre', Spears: 'weapon.spear', Flails: 'weapon.flail', Bows: 'weapon.bow',
    Staves: 'weapon.staff', Two_Hand_Swords: 'weapon.twosword', Two_Hand_Axes: 'weapon.twoaxe', Two_Hand_Maces: 'weapon.twomace',
    Quarterstaves: 'weapon.warstaff', Crossbows: 'weapon.crossbow', Traps: 'weapon.trap', Talismans: 'weapon.talisman', Quivers: 'armour.quiver',
    Tower_Shields: 'armour.towershield', Targes: 'armour.targe', Bucklers: 'armour.buckler', Crest_Shields: 'armour.crestshield', Foci: 'armour.focus',
    Gloves: 'armour.gloves', Boots: 'armour.boots', Body_Armours: 'armour.chest', Helmets: 'armour.helmet', Amulets: 'accessory.amulet',
    Rings: 'accessory.ring', Belts: 'accessory.belt', Jewels: 'jewel', Life_Flasks: 'flask.life', Mana_Flasks: 'flask.mana', Charms: 'flask.charm',
  };
  const tradeKey = (line) => line.replace(/\+(?=#)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  /** Lowest value of one line of a tier ("Adds (26-39) to (44-66)": the trade site uses the average, 35). */
  function lineMin(line) {
    const vals = [];
    const re = /\((-?[\d.]+)-(-?[\d.]+)\)|(-?\d+(?:\.\d+)?)/g;
    let m;
    while ((m = re.exec(line))) vals.push(m[1] != null ? Math.min(parseFloat(m[1]), parseFloat(m[2])) : parseFloat(m[3]));
    if (!vals.length) return null;
    return vals.length >= 2 && /Adds .* to /.test(line) ? (vals[0] + vals[1]) / 2 : vals[0];
  }
  function tradeUrl(t, frac, base, minIlvl) {
    const query = tradeQuery(t, frac, base, minIlvl);
    if (!query) return null;
    const league = P2C.index.trade.league || P2C.index.meta.league;
    return 'https://www.pathofexile.com/trade2/search/poe2/' + encodeURIComponent(league) + '?q=' +
      encodeURIComponent(JSON.stringify({ query, sort: { price: 'asc' } }));
  }
  function tradeQuery(t, frac, base, minIlvl) {
    const T = P2C.index.trade;
    if (!T || !T.stats) return null;
    const g = S.pool.groups.get(t.group);
    const ref = t.minTier ? g.tiers[Math.min(t.minTier, g.tiers.length) - 1] : null;
    const lines = g.text.split('\n'), vals = ref ? ref.t.split('\n') : [];
    const stats = [];
    for (let k = 0; k < lines.length; k++) {
      const ent = T.stats[tradeKey(lines[k])];
      const ids = ent && (frac ? ent.f : ent.e);
      if (!ids || !ids.length) return null;
      const min = vals[k] != null ? lineMin(vals[k]) : null;
      const value = min != null ? { min } : {};
      stats.push({ type: 'count', value: { min: 1 }, filters: ids.map((id) => ({ id: (frac ? 'fractured.' : 'explicit.') + id, value })) });
    }
    const tf = { rarity: { option: 'nonunique' } };
    if (minIlvl) tf.ilvl = { min: minIlvl };
    if (!base) tf.category = { option: TRADE_CAT[S.cls] };
    const query = { status: { option: 'online' }, stats, filters: { type_filters: { filters: tf } } };
    if (base) query.type = base;
    return query;
  }

  // ---------- poe2verlay on this computer: live trade prices ----------
  // The trade site doesn't let other sites read it; poe2verlay (the price overlay) searches it and answers on 127.0.0.1.
  const LINK = 'http://127.0.0.1:47923';
  async function probeLink() {
    try {
      const ctl = new AbortController();
      const tm = setTimeout(() => ctl.abort(), 2000);
      const r = await fetch(LINK + '/status', { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(tm);
      S.link = r.ok ? await r.json() : false;
    } catch (_) {
      S.link = false;
    }
    return S.link;
  }
  async function linkSearch(query) {
    const r = await fetch(LINK + '/trade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), cache: 'no-store' });
    let j = null;
    try { j = await r.json(); } catch (_) { /* not json */ }
    if (!r.ok) throw new Error((j && j.error) || 'poe2verlay answered ' + r.status);
    return j;
  }
  /** Live prices for each buy option, one search at a time (the trade site limits how fast). */
  async function livePrices(r, plan, run) {
    if (!(await probeLink())) { renderBuy(); return; }
    // armour: each attribute type has its own mods, so search your base; otherwise any base of the class
    const split = new Set(basesOf(S.cls).map((b) => b.page)).size > 1;
    for (const pl of plan) {
      if (run !== S.buyRun || S.results !== r) return;
      const others = r.targets.filter((t) => t.id !== pl.t.id);
      const minIlvl = Math.max(0, ...others.map((t) => t.needIlvl || 0));
      const query = tradeQuery(pl.t, pl.frac, split ? S.base.n : null, minIlvl);
      const key = pl.t.group + '@' + (pl.t.minTier || '') + (pl.frac ? '!f' : '!h');
      if (!query) { r.buy.live[key] = { error: 'no trade id for this mod' }; continue; }
      r.buy.live[key] = { loading: true };
      renderBuy();
      try {
        r.buy.live[key] = await linkSearch(query);
      } catch (ex) {
        r.buy.live[key] = { error: ex.message };
      }
      if (run !== S.buyRun || S.results !== r) return;
      renderBuy();
    }
  }
  const cheapestLive = (live) => (live && live.listings ? live.listings.find((l) => l.divine != null) : null);

  function liveLine(live, junk) {
    if (!live) return null;
    if (live.loading) return h('div', { class: 'live dim', text: 'Asking poe2verlay for trade prices…' });
    if (live.error) return h('div', { class: 'live bad', text: 'Trade prices: ' + live.error });
    const ls = live.listings || [];
    const box = h('div', { class: 'live' }, `On trade now: ${count(live.total)} listed`, ls.length ? ', cheapest ' : '.');
    ls.slice(0, 5).forEach((l, k) => {
      const nm = l.mods.length;
      const tip = [l.title + (l.ilvl ? ` · item level ${l.ilvl}` : ''), l.price + (l.instant ? ' · instant buyout' : '') + ' · listed ' + l.age]
        .concat(l.mods.map((m) => (m.k === 'fractured' ? '[fractured] ' : m.k === 'desecrated' ? '[desecrated] ' : '') + m.t)).join('\n');
      if (k) box.append(' · ');
      box.append(h('span', { class: 'chip' + (nm > junk + 1 ? ' more' : ''), title: tip }, l.divine != null ? money(l.divine) : l.price, h('small', { text: ` (${nm} mods)` })));
    });
    if (live.url) box.append(' ', h('a', { href: live.url, target: '_blank', rel: 'noopener', text: 'open the search' }));
    const first = cheapestLive(live);
    if (first && first.mods.length !== junk + 1) {
      box.append(h('div', { class: 'dim', text: `The cheapest has ${first.mods.length} mods: set "other mods" above to ${Math.max(0, Math.min(5, first.mods.length - 1))} to price it as it is (hybrid mods count as 2 lines).` }));
    }
    return box;
  }

  function renderBuy() {
    const box = $('buy-box');
    const r = S.results;
    if (!box || !r || !r.buy) return;
    box.textContent = '';
    const craft = r.list[0].mean;
    const tt = (t) => S.pool.groups.get(t.group).text.split('\n')[0] + (t.minTier ? (t.minTier === 1 ? ' (T1)' : ` (T${t.minTier}+)`) : '');
    const rows = r.buy.rows.map((row) => ({ row, be: breakEven(row, craft) })).sort((a, b) => b.be - a.be);
    const junkSel = h('select', { class: 'small' }, [0, 1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: n === r.buy.junk, text: String(n) })));
    junkSel.addEventListener('change', () => { S.buyJunk = +junkSel.value; saveState(); buyAnalysis(r, S.runId); });
    const wrap = h('div', { class: 'buy' }, h('h4', { text: 'Buy a base that already has the hard mod?' }),
      h('p', { class: 'hint' }, `The cheapest craft from white is ${money(craft)}. Below: what finishing costs from a bought rare ${S.base.n} with one of your mods and `,
        junkSel, ` other mods, and the most it's worth paying. Look up the price on trade and type it in.`));
    for (const { row, be } of rows) {
      const live = r.buy.live[row.key];
      const auto = cheapestLive(live);
      const priceOf = () => (S.buy[row.key] != null ? S.buy[row.key] : auto ? auto.divine : null);
      const price = S.buy[row.key];
      const best = buyTotal(row, priceOf());
      const others = row.targets.filter((t) => !t.have);
      const minIlvl = Math.max(0, ...others.map((t) => t.needIlvl || 0));
      const out = h('span', { class: 'verdict' });
      const showVerdict = () => {
        const p2 = priceOf();
        out.textContent = '';
        if (p2 == null) return;
        const b2 = buyTotal(row, p2);
        out.className = 'verdict ' + (b2.total < craft ? 'good' : 'bad');
        out.textContent = (S.buy[row.key] == null ? 'At the cheapest listing: ' : '') + `total ${money(b2.total)}, ` +
          (b2.total < craft ? `${money(craft - b2.total)} cheaper than crafting it all.` : `crafting from white is ${money(b2.total - craft)} cheaper.`);
      };
      const inp = h('input', { type: 'number', class: 'small', min: 0, step: 'any', placeholder: auto ? String(+auto.divine.toFixed(2)) : '?', value: price != null ? price : null });
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        if (inp.value === '' || !isFinite(v) || v < 0) delete S.buy[row.key]; else S.buy[row.key] = v;
        saveState();
        showVerdict();
      });
      const recipeBox = h('div', { class: 'buy-recipe', hidden: true });
      const links = [tradeUrl(row.t, row.frac, S.base.n, minIlvl), tradeUrl(row.t, row.frac, null, minIlvl)];
      const name = row.frac ? 'fractured ' + tt(row.t) : tt(row.t);
      const el = h('div', { class: 'buy-row' + (be > 0 ? '' : ' muted') },
        h('div', { class: 'buy-title' }, 'Buy one with ', h('b', { text: name }),
          row.frac ? '' : ' (not fractured: the recipe may fracture it)'),
        h('div', null, `Then ${recipeTitle(best.res.v, row.targets).replace(/^Your item, then /, '')}: about ${money(best.res.mean)} to finish` +
          (best.items > 1.06 ? `, using about ${count(best.items)} such items (the ones the Fracturing Orb misses are lost)` : '') + '. ',
          be > 0 ? h('span', null, 'Worth it if it costs less than ', h('b', { class: 'good', text: money(be) }), '.')
            : h('span', { class: 'bad', text: 'Not worth it even for free: finishing it costs more than crafting it all.' })),
        h('div', { class: 'buy-ctl' },
          h('label', null, 'Price on trade ', inp, ' div'), out,
          links[0] ? h('a', { href: links[0], target: '_blank', rel: 'noopener', text: 'Trade: ' + S.base.n }) : null,
          links[1] ? h('a', { href: links[1], target: '_blank', rel: 'noopener', text: 'any ' + pretty(S.cls).replace(/s$/, '').toLowerCase() }) : null,
          h('button', { class: 'btn-small', onclick: () => {
            recipeBox.hidden = !recipeBox.hidden;
            if (!recipeBox.hidden) {
              recipeBox.textContent = '';
              const b3 = buyTotal(row, priceOf());
              recipeBox.append(renderRecipe(b3.res, row.targets, false, { price: priceOf(), junk: r.buy.junk }));
            }
          }, text: 'Show the recipe' })),
        liveLine(live, r.buy.junk),
        recipeBox);
      showVerdict();
      wrap.append(el);
    }
    if (r.buy.pending > 0) wrap.append(h('p', { class: 'hint', text: `Checking what buying would save… (${r.buy.pending} left)` }));
    else if (!rows.length) wrap.append(h('p', { class: 'hint', text: 'No buy option finished in the simulation.' }));
    if (!P2C.index.trade) wrap.append(h('p', { class: 'hint', text: 'Trade links need the trade stat list, not in this data yet.' }));
    if (S.link === false) {
      wrap.append(h('p', { class: 'hint', text: 'Live prices: run poe2verlay 1.3.5 or newer on this computer (tray menu: "Give POE2Craft (website) trade prices" ticked) and search again. If the browser asks to let this site reach devices on your local network, allow it.' }));
    } else if (S.link) {
      wrap.append(h('p', { class: 'hint', text: `Live prices from the trade site through poe2verlay ${S.link.version} (${S.link.league}).` }));
    }
    box.append(wrap);
  }

  function renderResults() {
    const box = $('results');
    box.textContent = '';
    const r = S.results;
    if (!r) return;
    if (r.error) { box.append(h('p', { class: 'err', text: r.error })); return; }
    const over = r.list.over;
    const overHint = () => {
      if (!over) return null;
      const allow = Math.ceil(over.bases * 1.3 / 100) * 100;
      return h('div', { class: 'over' },
        `A recipe that goes through about ${count(over.bases)} white bases (more than your ${S.opts.maxBases}) costs roughly ${money(over.mean)}: ${recipeTitle(over.v, r.targets)}. `,
        h('button', { class: 'btn-small', onclick: () => { S.opts.maxBases = allow; $('opt-bases').value = allow; saveState(); run(); }, text: `Allow ${count(allow)} bases and search again` }));
    };
    if (!r.list.length) {
      box.append(h('p', { class: 'err', text: `No recipe finished within ${S.opts.maxBases} bases in the simulation: this combination is too unlikely (or needs currency poe.ninja has no price for). Allow more bases, a lower tier, or fewer mods.` }));
      if (over) box.append(overHint());
      return;
    }
    box.append(h('p', { class: 'hint', text: `Simulated, not tried in game. Average of ${count(r.list[0].n)} simulated attempts per recipe, prices from poe.ninja.` }));
    // alternatives that cost 10x the best aren't worth reading
    if (over) box.append(overHint());
    const shown = r.list.filter((x) => x.mean <= r.list[0].mean * 10).slice(0, 4);
    shown.forEach((res, k) => {
      box.append(renderRecipe(res, r.targets, k === 0));
      if (k === 0) box.append(h('div', { id: 'buy-box' }));
    });
    renderBuy();
  }

  function fixTxt(v) {
    const cur = (name) => h('span', { class: 'cur', text: name });
    return {
      annul: [cur(E.ANNUL), ' (removes a random mod; if it takes a wanted one, keep going)'],
      annulSide: [cur(E.ANNUL), ' with ', cur(E.OMEN.annul.P), ' / ', cur(E.OMEN.annul.S), ' (only from that side)'],
      chaos: [cur(E.TIER_NAMES.chaos[v.rareTier]), ' (swaps a random mod; if it takes a wanted one, keep going)'],
      chaosSide: [cur(E.TIER_NAMES.chaos[v.rareTier]), ' with ', cur(E.OMEN.erase.P), ' / ', cur(E.OMEN.erase.S), ' (only swaps on that side)'],
      smart: [cur(E.ANNUL), '; add ', cur(E.OMEN.annul.P), ' / ', cur(E.OMEN.annul.S),
        ' (it only removes from the side that needs room) when a mod you want sits on the other side and is worth more than the omen. With nothing to lose, plain Annulment'],
      whittle: [cur(E.TIER_NAMES.chaos[v.rareTier]), ' with ', cur(E.OMEN.whittle), ' (swaps the lowest-level mod, so higher-level wanted mods stay; plain ', cur(E.ANNUL), ' when the lowest one is a wanted mod)'],
    }[v.fix];
  }

  /** Per mod: the chance one Exalt (this recipe's tier) with a side omen gives it. */
  function exaltOdds(res, normal) {
    const v = res.v;
    const want = normal.filter((t) => {
      const g = (res.got || [])[t.id] || {};
      return (g.exalt || 0) + (g.chaos || 0) > 0.05;
    });
    if (!want.length) return null;
    const omen = (t) => (t.g === 'P' ? 'Sinistral' : 'Dextral');
    return h('span', { class: 'note', text: ' With the omen: ' + want.map((t) => {
      const o = E.groupOdds(S.pool, t.group, t.minTier || 99, E.TIER_MIN_LV.exalt[v.rareTier]);
      return `${S.pool.groups.get(t.group).text.split('\n')[0]} ${oneIn(o.side)} (${omen(t)})`;
    }).join(', ') + '.' });
  }

  function recipeTitle(v, targets) {
    const then = v.finish === 'reroll' ? 'Chaos rerolls' : 'Exalts';
    if (v.start === 'owned') return 'Your item, then ' + then;
    const needT = v.need != null && targets ? targets.find((t) => t.id === v.need) : null;
    if (needT) {
      const name = S.pool.groups.get(needT.group).text.split('\n')[0];
      return (v.start === 'alch' ? 'Alchemy until ' + name + ', then Exalts' : 'Transmute' + (v.aug ? ' + Augment' : '') + ' until ' + name + ', Regal, then Exalts');
    }
    if (v.fracTarget != null) return (v.start === 'alch' ? 'Alchemy' : 'Transmute' + (v.aug ? ' + Augment' : '') + ', Regal') + ', Fracture, then ' + then;
    if (v.chaosOnly) return 'Alchemy, then Chaos spam';
    if (v.start === 'alch') return 'Alchemy' + (v.bone ? ', then desecrate' : ', then Exalts');
    if (v.start === 'essence') return v.essence + ', then Exalts';
    return 'Transmute' + (v.aug ? ' + Augment' : '') + ', Regal, then Exalts';
  }

  function renderRecipe(res, targets, best, buy) {
    const v = res.v;
    const own = buy ? { price: buy.price || 0, junk: buy.junk } : S.owned;
    const p = prices();
    const tt = (t) => S.pool.groups.get(t.group).text.split('\n')[0];
    const tierTxt = (t) => (t.minTier ? (t.minTier === 1 ? ' (T1)' : ` (T${t.minTier}+)`) : '');
    const normal = targets.filter((t) => t.canRoll && !(v.viaPerfect && v.viaPerfect.target === t.id));
    const bases = res.used[E.BASE] || 0;
    const early = v.keep >= targets.length;
    const steps = [];
    const cur = (name) => h('span', { class: 'cur', text: name });

    const owned = v.start === 'owned';
    const fracT = v.fracTarget != null ? targets.find((t) => t.id === v.fracTarget) : null;
    const needT = v.need != null ? targets.find((t) => t.id === v.need) : null;
    const needIlvl = Math.max(...targets.map((t) => t.needIlvl || 0));
    if (owned) {
      const have = targets.filter((t) => t.have);
      const needOthers = Math.max(0, ...targets.filter((t) => !t.have).map((t) => t.needIlvl || 0));
      steps.push(h('li', null, buy ? `Buy a rare ${S.base.n} (item level ${needOthers || S.ilvl}+) with ` : `Start from your rare ${S.base.n} (item level ${S.ilvl}) with `,
        have.map((t) => tt(t) + tierTxt(t) + (t.have === 'frac' ? ' (fractured)' : '')).join(', '),
        own.junk ? ` and ${own.junk} other mod${own.junk > 1 ? 's' : ''}` : '',
        buy && buy.price == null ? ' (type its price above to add it to the cost).' : `, counted at ${money(own.price)}.`,
        res.used[E.ITEM] > 1.06 ? h('span', { class: 'note', text: ` Some crafts ruin it: on average you need ${count(res.used[E.ITEM])} of them.` }) : null));
    } else {
      steps.push(h('li', null, `Get white ${S.base.n} bases with item level ${S.ilvl}` +
        (needIlvl && needIlvl < S.ilvl ? ` (${needIlvl}+ is enough for these tiers, but a lower item level changes the odds)` : '') +
        `. You'll go through about `, h('b', { text: count(bases) }), bases >= 2 ? ' of them.' : '.'));
    }

    const keepList = (k, pool) => {
      if (k <= 0) return 'Any result is fine.';
      const names = pool.map((t) => tt(t) + tierTxt(t));
      return (k >= pool.length ? 'Keep it only if it has ' + names.join(' and ') : `Keep it only if it has at least ${k} of: ` + names.join('; ')) +
        '; otherwise take the next base.';
    };
    if (owned) {
      // nothing to start: the item is there
    } else if (v.start === 'alch') {
      steps.push(h('li', null, cur(E.ALCH), v.alchOmen ? [' with ', cur(E.OMEN.alch[v.alchOmen])] : null,
        `: white → rare with 4 mods. ${keepList(v.keep, fracT ? [fracT] : needT ? [needT] : normal)} `, h('span', { class: 'odds', text: v.keep ? oneIn(res.keepP) + ' bases' : '' })));
    } else {
      const tn = E.TIER_NAMES.transmute[v.magicTier], an = E.TIER_NAMES.augment[v.magicTier];
      const others = fracT ? [fracT] : needT ? [needT] : v.start === 'essence' ? normal.filter((t) => t.id !== v.essTarget) : normal;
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

    const nHave = targets.filter((t) => t.have).length;
    const total = owned ? nHave + own.junk : 4;
    if (fracT) {
      steps.push(h('li', null, total < 4 ? [cur(E.TIER_NAMES.exalt[0]), ' until it has 4 mods, then '] : null, cur(E.FRACTURE),
        `: it fractures one random mod of the ${Math.max(4, total)} (desecrated mods don't count). You need it to take ${tt(fracT)}; if it takes another, ` +
        (owned ? 'that item is done for this craft: get another one like it.' : 'start over with a new base.'),
        res.hits.fracture ? h('span', { class: 'odds', text: ' ' + oneIn(res.hits.fracture[1] / res.hits.fracture[0]) + ' gets it' }) : null));
    }
    if (!early && v.finish === 'reroll') {
      const nFracOwned = targets.filter((t) => t.have === 'frac').length;
      const fracEss = targets.filter((t) => !t.have && !t.canRoll && t.perfect.length && E.FRAC_ESSENCES.has(t.perfect[0].ess));
      const nFrac = nFracOwned + (fracT ? 1 : 0) + fracEss.length;
      const fr = nFrac > 1 ? 'the fractured mods' : 'the fractured mod';
      const free = (fracT ? Math.max(4, total) - nFracOwned - 1 : total - nFracOwned) - fracEss.length;
      for (const t of fracEss) {
        steps.push(h('li', null, cur(t.perfect[0].ess), v.crystOmens ? [' with ', cur(E.OMEN.cryst[t.g])] : null,
          `: removes a ${v.crystOmens ? E.SIDE_NAME[t.g] : 'random mod'} and adds ${tt(t)}, fractured (1.0), so no Chaos or Annulment can take it.`));
      }
      const other = (n) => `${n} other mod${n > 1 ? 's' : ''}`;
      if (free > v.slots) {
        steps.push(h('li', null, cur(E.ANNUL), ` until only ${other(v.slots)} besides ${fr} ${v.slots > 1 ? 'are' : 'is'} left (about ${free - v.slots}).`));
      } else if (free < v.slots) {
        steps.push(h('li', null, cur(E.TIER_NAMES.exalt[0]), ` until it has ${other(v.slots)} besides ${fr}.`));
      }
      const want = targets.filter((t) => !t.have && t.id !== v.fracTarget && !fracEss.includes(t));
      const chaos = E.TIER_NAMES.chaos[v.rareTier];
      steps.push(h('li', null, cur(chaos), v.rareTier ? ` (skips mods below level ${E.TIER_MIN_LV.chaos[v.rareTier]})` : '',
        ` until it has ${want.map((t) => tt(t) + tierTxt(t)).join(' and ')}. A Chaos can't touch ${fr}, so it always swaps ` +
        (v.slots > 1 ? `one of the other ${v.slots}.` : 'the other mod.'),
        res.hits.chaos ? h('span', { class: 'note', text: ` Each Chaos hits a wanted mod ${oneIn(res.hits.chaos[1] / res.hits.chaos[0])}: about ${count(res.used[chaos] || 0)} Chaos per item.` }) : null));
    } else if (!early) {
      if (v.chaosOnly) {
        steps.push(h('li', null, cur(E.TIER_NAMES.chaos[0]), ' until it has everything',
          v.fix === 'chaosSide' ? [' (with ', cur(E.OMEN.erase.P), ' / ', cur(E.OMEN.erase.S), ' when only one side still needs a mod)'] : '', '.'));
      } else if (normal.length > v.keep + (v.start === 'essence' && normal.some((t) => t.id === v.essTarget) ? 1 : 0)) {
        const ex = E.TIER_NAMES.exalt[v.rareTier];
        steps.push(h('li', null, cur(ex), v.rareTier ? ` (skips mods below level ${E.TIER_MIN_LV.exalt[v.rareTier]})` : '',
          ' while the side that still needs a mod has room',
          v.sideOmens ? [': add ', cur(E.OMEN.exalt.P), ' or ', cur(E.OMEN.exalt.S), ' when only one side still needs mods'] : '', '.',
          res.hits.exalt ? h('span', { class: 'note', text: ` Each exalt hits a wanted mod ${pct(res.hits.exalt[1] / res.hits.exalt[0])} of the time.` }) : null,
          exaltOdds(res, normal)));
        steps.push(h('li', null, 'When that side is full of mods you don\'t want: ', fixTxt(v), '.'));
      } else if (targets.some((t) => !t.canRoll)) {
        steps.push(h('li', null, 'If the side the last mod needs is full: ', fixTxt(v), '. If that takes one of your mods, ',
          cur(E.TIER_NAMES.exalt[v.rareTier]), ' until it\'s back.'));
      }
      for (const t of targets) {
        const perfectHere = v.viaPerfect && v.viaPerfect.target === t.id ? v.viaPerfect.essence : (!t.canRoll && t.perfect.length ? t.perfect[0].ess : null);
        if (perfectHere) {
          steps.push(h('li', null, cur(perfectHere), ` while the item still has a mod you don't want: removes a random mod and adds ${tt(t)}`,
            E.FRAC_ESSENCES.has(perfectHere) ? ' (fractured in 1.0: nothing removes it after)' : '',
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
      if (!owned) {
        steps.push(h('li', { class: 'note' }, `If it isn't done after about ${v.cap} currency on the rare, start over with a new base (the simulation does). ` +
          (fracT ? '' : `${pct(res.okRate)} of rares get finished.`)));
      } else if (!fracT && res.okRate < 0.97) {
        steps.push(h('li', { class: 'note' }, `If it isn't done after about ${v.cap} currency, the simulation counts that as ruined and buys another item like yours. ${pct(res.okRate)} get finished.`));
      }
    }

    // currency table
    const rows = Object.entries(res.used).map(([n, k]) => {
      const unit = n === E.BASE ? S.basePriceEx / exPerDiv() : n === E.ITEM ? own.price : p[n];
      return { n: n === E.BASE ? 'White ' + S.base.n : n === E.ITEM ? (buy ? 'Bought ' : 'Your ') + S.base.n : n, k, unit, sum: unit * k };
    }).sort((a, b) => b.sum - a.sum);
    const tbl = h('table', null, h('tr', null, h('th', null, 'Item'), h('th', { class: 'num' }, 'Used'), h('th', { class: 'num' }, 'Each'), h('th', { class: 'num' }, 'Total')));
    for (const r of rows) tbl.append(h('tr', null, h('td', { text: r.n }), h('td', { class: 'num', text: count(r.k) }), h('td', { class: 'num', text: money(r.unit) }), h('td', { class: 'num', text: money(r.sum) })));

    const extra = buy ? (res.used[E.ITEM] || 1) * own.price : 0;
    return h('div', { class: 'recipe' + (best ? ' best' : '') },
      h('div', { class: 'recipe-head' },
        h('span', { class: 'title', text: (best ? 'Cheapest: ' : '') + (buy ? 'Bought base, then ' + recipeTitle(v, targets).replace(/^Your item, then /, '') : recipeTitle(v, targets)) }),
        h('span', { class: 'cost' }, '≈ ' + money(res.mean + extra), h('small', { text: ' average' }))),
      h('div', { class: 'spread', text: `Half of crafts cost under ${money(res.p50 + extra)}, 9 in 10 under ${money(res.p90 + extra)}.` }),
      buy ? null : profitLine(res),
      orderLine(res, targets, !!buy),
      h('ol', null, steps),
      h('details', null, h('summary', null, 'Currency used per finished item'), tbl));
  }

  // where each wanted mod came from on the finished items (simulation), in crafting order
  const SRC = {
    owned: [0, 'already on your item'], magic: [1, 'on the magic base'], alch: [1, 'in the Alchemy roll'],
    regal: [2, 'from the Regal Orb'], essence: [2, 'from the essence, for sure'], exalt: [3, 'from Exalts'],
    chaos: [3, 'from Chaos'], perfect: [4, 'from the Perfect essence'], desecrate: [5, 'from the Abyss bone'], other: [3, 'from later rolls'],
  };
  function orderLine(res, targets, bought) {
    if (!res.got) return null;
    const v = res.v;
    const tt = (t) => S.pool.groups.get(t.group).text.split('\n')[0] + (t.minTier ? (t.minTier === 1 ? ' T1' : ` T${t.minTier}+`) : '');
    const list = targets.map((t) => {
      const ent = Object.entries(res.got[t.id] || {}).sort((a, b) => b[1] - a[1]);
      const main = ent.length ? ent[0][0] : 'other';
      const alt = ent[1] && ent[1][1] >= 0.2 ? ent[1][0] : null;
      const rank = t.have === 'frac' ? -1 : (SRC[main] || SRC.other)[0];
      return { t, main, alt, rank, frac: t.have === 'frac' || v.fracTarget === t.id };
    }).sort((a, b) => a.rank - b.rank || (a.frac ? -1 : 0) - (b.frac ? -1 : 0));
    const lab = (src) => (bought && src === 'owned' ? 'on the item you buy' : (SRC[src] || SRC.other)[1]);
    // a magic item has one prefix and one suffix: two mods of one side can't both come from it
    const steps = [];
    for (const x of list) {
      const last = steps[steps.length - 1];
      if (last && x.main === 'magic' && last.main === 'magic' && !x.frac && !last.frac) last.items.push(x);
      else steps.push({ main: x.main, frac: x.frac, items: [x] });
    }
    const parts = [];
    steps.forEach((st, n) => {
      if (n) parts.push(' → ');
      const x = st.items[0];
      if (st.items.length === 1) {
        const essName = x.main === 'perfect' ? (v.viaPerfect && v.viaPerfect.target === x.t.id ? v.viaPerfect.essence : (x.t.perfect[0] || {}).ess) : null;
        parts.push(h('span', { class: 'step' }, h('b', { text: tt(x.t) }), ' ' + (essName ? 'from ' + essName + (E.FRAC_ESSENCES.has(essName) ? ' (fractured)' : '') : lab(x.main)) +
          (x.alt ? ` (or ${lab(x.alt)})` : '') +
          (x.t.have === 'frac' ? ' (fractured)' : v.fracTarget === x.t.id ? ', then fractured' : '')));
        return;
      }
      const bySide = { P: st.items.filter((y) => y.t.g === 'P'), S: st.items.filter((y) => y.t.g === 'S') };
      const span = h('span', { class: 'step' });
      ['P', 'S'].filter((sd) => bySide[sd].length).forEach((sd, k) => {
        const its = bySide[sd];
        if (k) span.append(' and ');
        its.forEach((y, j) => { if (j) span.append(' or '); span.append(h('b', { text: tt(y.t) })); });
      });
      span.append(' ' + lab('magic'));
      const crowded = bySide.P.length > 1 || bySide.S.length > 1;
      if (crowded) {
        const alts = {};
        for (const y of st.items) if (y.alt) alts[y.alt] = (alts[y.alt] || 0) + 1;
        const alt = Object.keys(alts).sort((a, b) => alts[b] - alts[a])[0];
        span.append(`, the other ${alt ? lab(alt) : lab('other')}`);
      }
      parts.push(span);
    });
    return h('div', { class: 'order', title: 'From the simulation: where each mod you want came from on the finished items' }, h('span', { class: 'lbl', text: 'Order: ' }), parts);
  }

  function profitLine(res) {
    if (!S.sell) return null;
    const gain = S.sell - res.mean;
    let under = 0;
    if (res.crafts) for (const c of res.crafts) if (c < S.sell) under++;
    const share = res.crafts && res.crafts.length ? under / res.crafts.length : null;
    return h('div', { class: 'profit ' + (gain >= 0 ? 'good' : 'bad') },
      `Sells for ${money(S.sell)}: ${gain >= 0 ? 'profit' : 'loss'} of about ${money(Math.abs(gain))} per item on average`,
      share != null ? `; ${pct(share)} of crafts cost less than that.` : '.');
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
      'Fracturing Orb (1.0 rules): the item needs 4 mods that can be fractured (desecrated ones don\'t count) and no fractured mod yet; one random mod gets fractured, so it takes the one you want 1 time in 4. Fractured mods are never removed by Annulment or Chaos, which makes Chaos rerolls next to them cheap.',
      'Omen of Whittling: the next Chaos removes the mod with the lowest modifier level (not tier). Ties are taken as random and fractured mods as skipped: neither is confirmed.',
      'poe2db lists weight 1 for about 60 mods, most of them new or changed in 1.0 (spell levels on staves and wands, minion levels on sceptres, cast speed on jewellery...). Their real weights are unknown: they show "weight ?" and the recipes treat them as almost impossible to roll.',
      'The search also hunts the hardest mod first: Transmute/Augment or Alchemy until it shows up, then the rest. White bases count toward the "at most N bases" limit; when a cheaper recipe needs more, the result says so.',
      'Mark mods as "On my item" or "Fractured on my item" to start from an item you have or buy: give its price and how many other mods it has.',
      'Essence of the Breach adds its +20% maximum quality fractured (1.0): Chaos and Annulment can\'t take it, so recipes use it before Chaos rerolls. It is taken as allowed on an item that already has a fractured mod (the guides do it; not confirmed).',
      '"Buy a base that already has the hard mod?" prices the rest of the craft from a bought rare with that mod and the number of other mods you set, then shows the most that base is worth. Prices come from you: the trade site doesn\'t let other sites read them, the links only open its search.',
      'Making room: besides plain Annulment and Chaos, the search tries a rule that picks per Annulment. With nothing you want at risk it uses a plain Annulment; when a wanted mod sits on the other side and is worth more than the omen (what it would cost to add it again), it adds the side Annulment omen.',
      '"Order" under each recipe comes from the simulation: where each wanted mod came from on the finished items (magic base, Alchemy, essence, Exalts, Chaos...).',
      '"Which base and item level?" compares the chance per Exalt (with a side omen) of each mod on every attribute type, at the lowest item level each base can have (a base never drops below its own level). It is a quick check: run the recipe on the base it suggests to compare costs. Bases whose implicit changes the number of prefixes and suffixes (Tenebrous, Penumbra, Dusk and Gloam rings...) are simulated with that room on rares; a magic item is taken as 1 prefix + 1 suffix on them too (not sure).',
      'Not modelled: Catalysing and Homogenising omens (no published numbers; Homogenising no longer drops), Forgemarks and Bloodvials (1.0 Reforging Bench), Sanctification, Recombinators. Omen of Greater Exaltation is never cheaper than two Exalted Orbs at today\'s prices.',
    ];
    const ul = $('assumptions');
    for (const t of items) ul.append(h('li', { text: t }));
  }
})();
