# POE2Craft

A website for Path of Exile 2 crafting. Pick a base and it shows every mod that base can roll: tiers, levels, weights, and the chance per Exalted Orb. Pick the mods you want and it simulates thousands of crafts to find the cheapest recipe, with the chance of each step and the expected cost at current poe.ninja prices.

## What it does

- **Bases and mods for every equipment class**, taken from [poe2db](https://poe2db.tw/us/Modifiers): prefixes, suffixes, desecrated mods (Amanamu, Kurgal, Ulaman), essences, Perfect essences and alloys, corruption enchants and Bloodmarks.
- **Craft ideas:** known 1.0 methods from community guides (fracture sniping, Chaos on a fractured +3 amulet, the fractured-Spirit +3 amulet finish, +2 minion helmets, 35% movement speed boots, Perfect Exalt fishing, Forgemarks, the Sanctify gamble), with their sources and today's prices of every currency they use, plus build pieces found with the simulation (triple resistance Tenebrous Ring, life and resistances ring, Spirit + Energy Shield body armour, +4 projectile bow, +1 projectile quiver). One click loads the item and mods into the calculator and prices the craft.
- **Buy instead of crafting:** after a search, the page prices finishing the craft from a bought rare that already has the hardest mod (fractured, or not fractured so the recipe can fracture it), with the other mods it has. It shows the most that base is worth paying, a box for the price you find, the total against crafting from white, and links that open the trade site searching for it. The links use the trade stat ids that `tools/fetch.py` downloads.
  The trade site doesn't let other sites read its prices. With [poe2verlay](https://github.com/flyingMooncake/Poe2verlay) 1.3.5+ running on the same computer, the page asks it instead (on `127.0.0.1:47923`): the cheapest listings show up under each option, with their mods, and the cheapest one is used when you type no price.
- **Which base and item level:** for the mods you picked, the chance per Exalt on every attribute type of the class and at the lowest item level each base can have, with a "Use" button. Bases whose implicit changes how many prefixes and suffixes a rare can have (Tenebrous Ring: 1 + 5) are suggested when your mods are mostly on one side, and the simulation uses that room.
- **Filters** for bases (attribute type, Normal/Runeforged/Runemastered, required level) and a list of each class's uniques, with their mods and poe.ninja price.
- **Odds:** each tier's weight, and the chance that one Exalted Orb hits it, on any side or with a Sinistral/Dextral Exaltation omen. Item level and the Greater/Perfect orbs' minimum modifier level are taken into account.
- **Recipes:** pick up to 3 prefixes and 3 suffixes, each with the lowest tier you'd accept. The search tries these starts:
  - Transmute (+ Augment) then Regal;
  - an essence;
  - Alchemy (with Sinistral/Dextral Alchemy omens);
  - hunting the hardest mod first: Transmute/Augment or Alchemy until it shows up, then the rest;
  - Fracturing Orb: a rare with the hardest mod plus 3 others, fractured (1 in 4 takes the right mod; 1.0 rules: desecrated mods don't count, and an item that already has a fractured mod can't be fractured);
  - an item you already have or buy: mark mods as "On my item" or "Fractured on my item", give its price and how many other mods it has.
  
  Each start is followed by Exalts (normal, Greater or Perfect; with or without side omens), with Annulment or Chaos (with or without side omens, or Chaos with Omen of Whittling) to make room. A "smart" Annulment uses the side omen only when it protects a wanted mod worth more than the omen. Perfect essences and Abyss bones are added for the mods that need them: Necromancy, faction, Abyssal Echoes and Light omens. Next to fractured mods the search also tries Chaos rerolls: Annul or Exalt to a set number of other mods, then Chaos until everything is there.
  
  For each recipe you get:
  - the order: where each wanted mod comes from on the finished items (magic base, essence, Exalts, Chaos...), from the simulation;
  - the steps, with the chance per Exalt of each missing mod;
  - the keep/restart rules;
  - the chances;
  - the average, median and 90th-percentile cost;
  - how many bases you'll go through;
  - every currency used per finished item;
  - the profit, if you give what the item sells for.

  When a much cheaper recipe needs more white bases than your limit, the page says so and offers to search again with more.

It's a simulation, not a promise: read **How this is worked out** on the page before spending big. In short:
- Desecrated mods have no public weights, so they are assumed equal.
- Flask and charm pages on poe2db have no weights either.
- poe2db lists weight 1 for about 60 mods, most of them new or changed in 1.0 (spell levels on staves and wands, minion levels on sceptres, cast speed on jewellery...). Their real weight is unknown: the page marks them "weight ?".
- Essence of the Breach adds its quality fractured (1.0), so recipes put it before Chaos rerolls. Fracturing Orb is blocked on items with a fractured mod, but the Breach is taken as allowed after one (the guides do it): not confirmed.
- Homogenising and Catalysing omens, Forgemarks, Bloodvials, Sanctification and Recombinators aren't modelled.

## Use it

Open `site/index.html` in a browser. It works straight from the disk; no server is needed.

Links keep the base, item level and wanted mods, so you can share a craft. Add `&run=1` to a link to start the search when the page opens, `&bases=N` to set the white base limit and `&sell=N` for the sale price in div. `#ideas=1` opens the craft ideas; `#idea=frac-snipe&run=1` loads one idea (ids in `site/js/ideas.js`) and prices it.

## Refresh the data

The data is in `site/data/` (generated, committed so the site works anywhere):

```sh
python3 -I tools/fetch.py                 # mods + bases from poe2db, prices from poe.ninja (~2 min)
python3 -I tools/fetch.py --prices-only   # prices only (a few seconds)
python3 -I tools/fetch.py --league "Conquerors of Wraeclast"
python3 -I tools/fetch.py --trade-only    # trade site stat ids for the trade links
```

Raw pages are cached in `cache/raw/` for 20 hours; `--refresh` ignores the cache.

On GitHub, `.github/workflows/pages.yml` publishes `site/` to GitHub Pages on every push. It refreshes the prices every 6 hours, and the mods once a day. To turn it on, go to Settings → Pages and set Source to "GitHub Actions".

## Check the engine

```sh
node tools/test-engine.js Amulets 82 "S|+# to Level of all Minion Skills@1" "P|+# to maximum Life@2"
```

This prints the odds for each wanted mod and the best recipes, with the currency they use.

## Files

| Path | What |
|---|---|
| `site/index.html`, `site/css/`, `site/js/app.js` | the page |
| `site/js/engine.js` | mod pools, odds, crafting simulation and recipe search (also runs in node) |
| `site/js/ideas.js` | the craft ideas: steps, sources, and the mods each one loads |
| `site/data/index.js` | bases, mod pages, prices |
| `site/data/mods/<page>.js` | one poe2db modifier page each (e.g. `Body_Armours_int`) |
| `tools/fetch.py` | data download |
| `tools/test-engine.js` | command-line check of the engine |

Not affiliated with Grinding Gear Games. Mod data © their owners, via poe2db.tw; prices via poe.ninja.
