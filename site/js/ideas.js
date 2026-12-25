/* POE2Craft craft ideas: known methods from community guides, as presets for the calculator.
 * [[Name]] in a step shows that currency with its poe.ninja price. Targets use the mod group keys of the
 * mods panel (side|stat text); tier 1 = T1 only, 2 = T2 or better... have: 'have' | 'frac' = already on
 * the item you start from. */
window.P2C_IDEAS = [
  {
    id: 'frac-skill-spirit',
    title: 'Fractured +3 amulet: Chaos the Spirit on',
    tags: ['Amulet', 'mid budget', 'Chaos on a fracture'],
    cls: 'Amulets', base: 'Gold Amulet', ilvl: 81,
    targets: [
      { group: 'S|+# to Level of all Melee Skills', tier: 1, have: 'frac' },
      { group: 'P|+# to Spirit', tier: 1 },
    ],
    owned: { price: 7, junk: 3 },
    blurb: 'The hard suffix (+3 to a skill type, about 1 in 1,600 mod rolls) is locked by a fracture, so a Chaos Orb can never take it: every Chaos only has to find the T1 Spirit. Change Melee to your skill type in the mods panel.',
    steps: [
      'Buy a Gold Amulet (item level 75+, so +3 can roll) with a fractured +3 to your skill type and a few other mods. Set what you paid in the box under the mods.',
      '[[Chaos Orb]] until it has +(47-50) to Spirit. The calculator works out if you should keep the other mods (a full item: a Chaos that takes a prefix can only add a prefix) or annul them first.',
      'Then fill the other slots: see "+3 amulet from a fractured Spirit base" for the finishing steps.',
    ],
    source: { label: 'bugfree.gg, 1.0 crafting tricks (mid-budget fracture craft)', url: 'https://bugfree.gg/guides/poe2-crafting-tricks-1-0', date: 'Dec 2026' },
  },
  {
    id: 'frac-snipe',
    title: 'Fracture sniping: buy the T1, fracture it',
    tags: ['Any rare', 'budget', 'Fracturing Orb'],
    cls: 'Amulets', base: 'Gold Amulet', ilvl: 81,
    targets: [
      { group: 'S|+# to Level of all Melee Skills', tier: 1, have: 'have' },
      { group: 'P|+# to Spirit', tier: 1 },
    ],
    owned: { price: 1, junk: 3 },
    blurb: 'Rares with exactly 4 mods and one great line are cheap. A Fracturing Orb locks one random mod: 1 in 4 on a 4-mod item (1 in 5 with 5, 1 in 6 with 6). In 1.0 desecrated mods don\'t count toward the 4 and can\'t be fractured, and an item that already has a fractured mod can\'t be fractured again.',
    steps: [
      'Buy rares with 4 mods, one of them the T1 you want (here +3 to Melee Skills). Fewer mods means better odds, so 4 is the sweet spot.',
      '[[Fracturing Orb]]: 1 in 4 it locks your T1. If it locks another mod, that item is done for this craft: take the next one.',
      'With the T1 locked: Chaos for the next T1 (the idea above). The calculator adds the lost items and Fracturing Orbs to the cost.',
    ],
    source: { label: 'bugfree.gg (budget routes) and poe2crafting.com (Fracturing Orb guide)', url: 'https://poe2crafting.com/guides/poe2-fracturing-orb', date: 'Dec 2026' },
  },
  {
    id: 'spirit-base-plus3',
    title: '+3 amulet from a fractured Spirit base',
    tags: ['Amulet', 'high budget', 'Chaos, desecration, essences'],
    cls: 'Amulets', base: 'Gold Amulet', ilvl: 81,
    targets: [
      { group: 'P|+# to Spirit', tier: 1, have: 'frac' },
      { group: 'S|+# to Level of all Projectile Skills', tier: 1 },
    ],
    owned: { price: 40, junk: 3 },
    blurb: 'The guide\'s chaos counts: any +3 usually takes 500-700 Chaos, one specific +3 about 1,000-1,500. Fractured Spirit bases were about 40 div there (previous league prices). Run it to compare with the simulation.',
    steps: [
      'Item level 80-81 is the guide\'s pick: 75+ for +3, and an 82 base can roll level-82 single resistances that [[Omen of Whittling]] never takes (it removes the lowest-level mod).',
      '[[Chaos Orb]] until the +3 lands (what the calculator prices).',
      'Suffixes: [[Xoph\'s Catalyst]] to 20% quality, then [[Perfect Exalted Orb]] with [[Omen of Catalysing Exaltation]] and [[Omen of Dextral Exaltation]] for all resistances. Clear bad suffixes with [[Greater Chaos Orb]] + [[Omen of Whittling]].',
      'Last suffix: [[Ancient Collarbone]] with [[Omen of Dextral Necromancy]], revealed at the Well of Souls (keep crit damage, crit chance, skill quality or rarity). On a miss, [[Omen of Abyssal Echoes]] rerolls the 3 choices once, or [[Omen of Light]] + [[Orb of Annulment]] removes only the desecrated mod. About 10 tries in the guide.',
      'Prefixes: [[Essence of the Breach]] with [[Omen of Sinistral Crystallisation]] (in 1.0 its +20% maximum quality is a fractured mod, so Whittling can\'t remove it), then [[Perfect Essence of Enhancement]] with [[Omen of Sinistral Crystallisation]] for the defence prefix, [[Perfect Exalted Orb]] for the last one.',
      'Finish: [[Omen of the Blessed]] + [[Divine Orb]] for the implicit, anoint, then [[Divine Orb]] + [[Omen of Sanctification]] if you gamble (values go up or down, about ±20% in the video).',
    ],
    note: 'Sale prices in the guide (+3 projectile 500-730 div) are from the previous league: check trade before you start.',
    source: { label: 'guides-factory.com, PoE2 amulet crafting (1.0 summary of an Unstoppablebtw video)', url: 'https://guides-factory.com/guides/poe2-amulet-crafting-guide', date: 'Dec 2026' },
  },
  {
    id: 'minion-helmet',
    title: '+2 minion helmet',
    tags: ['Helmet', 'budget', 'Fracture + Chaos'],
    cls: 'Helmets', base: 'Ancestral Tiara', ilvl: 82,
    targets: [
      { group: 'S|+# to Level of all Minion Skills', tier: 1, have: 'have' },
      { group: 'P|#% increased Energy Shield', tier: 2 },
    ],
    owned: { price: 2, junk: 3 },
    blurb: 'A budget pick for 1.0: helmets with +2 to all Minion Skills. The guide quotes about 4-5 div spent and 20+ div when the tiers line up, by sniping a good base, then an essence and a desecration. Loaded here as: you buy a 4-mod helmet with +2 and want a T2+ Energy Shield prefix on it.',
    steps: [
      'Buy a 4-mod rare int helmet with +2 to Level of all Minion Skills. Set its price and other mods below.',
      'Let the calculator compare: [[Fracturing Orb]] the +2 then Chaos, or Exalts and Annulments around it.',
      'Desecrated suffixes for the last slot: [[Preserved Rib]] or [[Ancient Rib]] (mods panel, Desecrated tab).',
    ],
    source: { label: 'bugfree.gg, 1.0 crafting tricks (budget routes)', url: 'https://bugfree.gg/guides/poe2-crafting-tricks-1-0', date: 'Dec 2026' },
  },
  {
    id: 'ms-boots',
    title: '35% movement speed boots for pennies',
    tags: ['Boots', 'budget', 'Transmute + essence'],
    cls: 'Boots', base: 'Drakeskin Boots', ilvl: 82,
    targets: [
      { group: 'P|#% increased Movement Speed', tier: 1 },
      { group: 'P|+# to maximum Life', tier: 3 },
    ],
    blurb: '35% movement speed only rolls on item level 82 boots. The cheap way: Transmute and Augment white bases until one has it, then an essence for the life. Add resistances after with Exalts.',
    steps: [
      'Item level 82 white boots: [[Orb of Transmutation]], [[Orb of Augmentation]] until 35% movement speed.',
      '[[Greater Essence of the Body]]: magic to rare, adds life for sure.',
      'Then [[Exalted Orb]] with [[Omen of Dextral Exaltation]] for resistances: add them as wanted mods to price that too.',
    ],
    source: null,
  },
  {
    id: 'es-body',
    title: 'Energy Shield body armour: Alchemy and check',
    tags: ['Body armour', 'budget', 'Alchemy'],
    cls: 'Body_Armours', base: 'Feathered Raiment', ilvl: 82,
    targets: [
      { group: 'P|#% increased Energy Shield', tier: 2 },
      { group: 'P|+# to maximum Energy Shield', tier: 2 },
    ],
    blurb: 'Two big ES prefixes for a couple of div: plain Alchemy on white bases, keep the ones that have both. A start for an ES build, or a base to finish with Exalts, Perfect Exalt fishing or a fracture.',
    steps: [
      '[[Orb of Alchemy]] on white item level 82 bases; keep it if both prefixes are T2 or better.',
      'Finish the suffixes with [[Exalted Orb]] + [[Omen of Dextral Exaltation]].',
    ],
    source: null,
  },
  {
    id: 'perfect-exalt-fishing',
    title: 'Perfect Exalt fishing (controlled slams)',
    tags: ['Any rare', 'mid budget', 'Perfect Exalted Orb'],
    blurb: 'Unchanged in 1.0 according to bugfree.gg. A Perfect Exalted Orb only adds mods of level 50+, an omen picks the side, and a side Annulment undoes misses without touching the other side.',
    steps: [
      '[[Perfect Exalted Orb]] with [[Omen of Sinistral Exaltation]] or [[Omen of Dextral Exaltation]] into the side that needs the mod.',
      'Miss: [[Omen of Sinistral Annulment]] or [[Omen of Dextral Annulment]] + [[Orb of Annulment]] removes a random mod from that side only.',
      'The calculator tries this on every craft ("Exalts with side omens" with Perfect orbs, fixed with a side Annulment) and shows it when it\'s the cheapest. Keep "Use omens" and "Use Greater / Perfect orbs" ticked.',
    ],
    source: { label: 'bugfree.gg, 1.0 crafting tricks', url: 'https://bugfree.gg/guides/poe2-crafting-tricks-1-0', date: 'Dec 2026' },
  },
  {
    id: 'forgemark',
    title: 'Forgemark the junk (1.0 Reforging Bench)',
    tags: ['Any rare', 'new in 1.0', 'not simulated'],
    blurb: 'New in 1.0. Mark mods with a Forgemark material, reforge once at the bench: each marked mod becomes a random mod of the same side (prefix or suffix) from the item\'s normal pool, and it is fractured.',
    steps: [
      'Jewellery (amulet, ring): [[Vermilion Gold]], [[Auric Gold]] (mods level 35+), [[Eternal Gold]] (50+). Armour and belts: [[Scarlet Hide]], [[Incurable Hide]], [[Undying Hide]]. Weapons and quivers: [[Crimson Iron]], [[Sanguine Iron]], [[Sovereign Iron]].',
      'Right-click the material, click the mod to mark. Mark as many as you like, then reforge once.',
      'Only once per item, and never on an item with a fractured mod (Fracturing Orb, Essence of the Breach, an earlier reforge). The results are fractured: Chaos and Annulment can\'t change them. Use it last, on lines you\'d throw away anyway.',
    ],
    note: 'Not simulated: the weights of reforged results aren\'t published.',
    source: { label: 'poe2crafting.com, Reforging Bench and Forgemarks', url: 'https://poe2crafting.com/guides/poe2-reforging-bench-forgemarks', date: 'Dec 2026' },
  },
  {
    id: 'sanctify-sceptre',
    title: 'Sanctify gamble: +4 minion sceptre to +5',
    tags: ['Sceptre', 'gamble', 'not simulated'],
    cls: 'Sceptres',
    blurb: 'Omen of Sanctification + Divine Orb on a sceptre with +4 to all Minion Skills had about a 20% chance to make it +5, worth several hundred div; still viable in 1.0 per bugfree.gg (the spell version, +3 to +4, is much weaker). A miss usually resells near cost.',
    steps: [
      'One try: [[Divine Orb]] + [[Omen of Sanctification]] on a finished +4 sceptre.',
      'It rerolls the values of every mod, so the other mods can also go down.',
    ],
    note: 'Not simulated: poe2db has no real weight for +minion levels on sceptres (it lists 1), so the calculator can\'t price crafting the +4.',
    source: { label: 'bugfree.gg, 1.0 crafting tricks', url: 'https://bugfree.gg/guides/poe2-crafting-tricks-1-0', date: 'Dec 2026' },
  },
];
