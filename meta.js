// ── meta.js ────────────────────────────────────────────────────────────────
// Persistent state across runs: money, upgrade tree, hidden metric totals.
// Stored in localStorage.

const Meta = (() => {
  const STORAGE_KEY = 'katastrofa_meta_v1';

  // ── Upgrade definitions ────────────────────────────────────────────────
  // cat: display category | requires: prerequisite id or null
  // unlockMetric: hidden metric threshold to show this upgrade
  // effect: merged into runEffects at run start
  const UPGRADES = [
    // ── ČAS ───────────────────────────────────────────────────────────────
    { id: 'time1',    cat: 'ČAS',        name: 'EXTRA ČAS I',       desc: '+1s na každý run.',                    cost: 50,   requires: null,       effect: { runTime: +1 } },
    { id: 'time2',    cat: 'ČAS',        name: 'EXTRA ČAS II',      desc: '+2s na každý run.',                   cost: 200,  requires: 'time1',    effect: { runTime: +2 } },
    { id: 'time3',    cat: 'ČAS',        name: 'EXTRA ČAS III',     desc: '+3s na každý run.',                   cost: 600,  requires: 'time2',    effect: { runTime: +3 } },
    { id: 'time4',    cat: 'ČAS',        name: 'EXTRA ČAS IV',      desc: '+4s na každý run.',                   cost: 1500, requires: 'time3',    effect: { runTime: +4 } },
    { id: 'time5',    cat: 'ČAS',        name: 'EXTRA ČAS V',       desc: '+5s na každý run.',                   cost: 4000, requires: 'time4',    effect: { runTime: +5 } },

    // ── KATASTROFA ────────────────────────────────────────────────────────
    { id: 'speed1',   cat: 'KATASTROFA', name: 'RYCHLOST I',        desc: 'Katastrofa reaguje rychleji.',         cost: 80,   requires: null,       effect: { disasterSpeed: +0.02 } },
    { id: 'speed2',   cat: 'KATASTROFA', name: 'RYCHLOST II',       desc: 'Ještě rychlejší reakce.',              cost: 300,  requires: 'speed1',   effect: { disasterSpeed: +0.03 } },
    { id: 'speed3',   cat: 'KATASTROFA', name: 'RYCHLOST III',      desc: 'Maximální reakce katastrofy.',         cost: 900,  requires: 'speed2',   effect: { disasterSpeed: +0.05 } },
    { id: 'radius1',  cat: 'KATASTROFA', name: 'NIČIVOST I',        desc: 'Dosah katastrofy +15px.',              cost: 120,  requires: null,       effect: { disasterRadius: +15 } },
    { id: 'radius2',  cat: 'KATASTROFA', name: 'NIČIVOST II',       desc: 'Dosah katastrofy +20px.',              cost: 400,  requires: 'radius1',  effect: { disasterRadius: +20 } },
    { id: 'radius3',  cat: 'KATASTROFA', name: 'NIČIVOST III',      desc: 'Dosah katastrofy +25px.',              cost: 1000, requires: 'radius2',  effect: { disasterRadius: +25 } },
    { id: 'radius4',  cat: 'KATASTROFA', name: 'NIČIVOST IV',       desc: 'Obří oblast ničení +30px.',            cost: 2500, requires: 'radius3',  effect: { disasterRadius: +30 } },
    { id: 'magnet1',  cat: 'KATASTROFA', name: 'MAGNETISMUS I',     desc: 'Továrny přitahují katastrofu silněji.',cost: 350,  requires: null,       effect: { magnetStrength: +0.2 } },
    { id: 'magnet2',  cat: 'KATASTROFA', name: 'MAGNETISMUS II',    desc: 'Ještě silnější přitahování.',          cost: 1000, requires: 'magnet1',  effect: { magnetStrength: +0.3 } },

    // ── EKONOMIKA ─────────────────────────────────────────────────────────
    { id: 'money1',   cat: 'EKONOMIKA',  name: 'ŠMEJDI I',          desc: '+20% peněz z každé budovy.',           cost: 100,  requires: null,       effect: { moneyMult: +0.2 } },
    { id: 'money2',   cat: 'EKONOMIKA',  name: 'ŠMEJDI II',         desc: '+30% peněz z každé budovy.',           cost: 350,  requires: 'money1',   effect: { moneyMult: +0.3 } },
    { id: 'money3',   cat: 'EKONOMIKA',  name: 'ŠMEJDI III',        desc: '+50% peněz z každé budovy.',           cost: 900,  requires: 'money2',   effect: { moneyMult: +0.5 } },
    { id: 'money4',   cat: 'EKONOMIKA',  name: 'ŠMEJDI IV',         desc: '+80% peněz z každé budovy.',           cost: 2500, requires: 'money3',   effect: { moneyMult: +0.8 } },
    { id: 'bank1',       cat: 'EKONOMIKA',  name: 'ZLATÁ BANKA',       desc: 'Banky mají 2× větší multiplikátor.',        cost: 400,  requires: 'unlock_bank',          effect: { bankMultBoost: +1.0 } },
    { id: 'bankgrowth1', cat: 'EKONOMIKA',  name: 'BANKOVNÍ BOOM I',   desc: 'Budovy u bank rostou +2 hodnoty/s navíc.',   cost: 500,  requires: 'unlock_bank',          effect: { bankGrowthRate: +2 } },
    { id: 'bankgrowth2', cat: 'EKONOMIKA',  name: 'BANKOVNÍ BOOM II',  desc: 'Budovy u bank rostou +4 hodnoty/s navíc.',   cost: 1400, requires: 'bankgrowth1', effect: { bankGrowthRate: +4 } },
    { id: 'bankrange1',  cat: 'EKONOMIKA',  name: 'VLIV BANKY I',      desc: 'Bankovní efekt dosáhne na 2 sousedy.',       cost: 700,  requires: 'unlock_bank',          effect: { bankGrowthRange: +1 } },
    { id: 'bankrange2',  cat: 'EKONOMIKA',  name: 'VLIV BANKY II',     desc: 'Bankovní efekt dosáhne na 3 sousedy.',       cost: 1800, requires: 'bankrange1',  effect: { bankGrowthRange: +1 } },
    { id: 'clockbonus1', cat: 'EKONOMIKA', name: 'ZLATÉ HODINY I',  desc: 'Hodinové věže přidají +1s navíc.',     cost: 600,  requires: null,       effect: { extraClockBonus: +1 } },
    { id: 'clockbonus2', cat: 'EKONOMIKA', name: 'ZLATÉ HODINY II', desc: 'Hodinové věže přidají +2s navíc.',     cost: 1800, requires: 'clockbonus1', effect: { extraClockBonus: +2 } },

    // ── MAPA ──────────────────────────────────────────────────────────────
    { id: 'map1',     cat: 'MAPA',       name: 'ZOOM OUT I',        desc: 'Větší území (+20 parcel).',            cost: 250,  requires: null,       effect: { extraCells: +20 } },
    { id: 'map2',     cat: 'MAPA',       name: 'ZOOM OUT II',       desc: 'Ještě větší mapa (+30 parcel).',       cost: 700,  requires: 'map1',     effect: { extraCells: +30 } },
    { id: 'map3',     cat: 'MAPA',       name: 'ZOOM OUT III',      desc: 'Obrovská metropole (+50 parcel).',     cost: 2000, requires: 'map2',     effect: { extraCells: +50 } },
    { id: 'map4',     cat: 'MAPA',       name: 'ZOOM OUT IV',      desc: 'Obrovská metropole (+150 parcel).',     cost: 2000, requires: 'map2',     effect: { extraCells: +150 } },
    { id: 'map5',     cat: 'MAPA',       name: 'ZOOM OUT V',      desc: 'Obrovská metropole (+1500 parcel).',     cost: 2000, requires: 'map2',     effect: { extraCells: +1500 } },

    // ── MĚSTO ─────────────────────────────────────────────────────────────
    { id: 'grow1',    cat: 'MĚSTO',      name: 'URBANISMUS I',      desc: 'Budovy rostou rychleji.',              cost: 150,  requires: null,       effect: { growthInterval: -500 } },
    { id: 'grow2',    cat: 'MĚSTO',      name: 'URBANISMUS II',     desc: 'Ještě rychlejší zástavba.',            cost: 450,  requires: 'grow1',    effect: { growthInterval: -800 } },
    { id: 'grow3',    cat: 'MĚSTO',      name: 'URBANISMUS III',    desc: 'Maximální rychlost stavby.',           cost: 1200, requires: 'grow2',    effect: { growthInterval: -1000 } },
    { id: 'density1', cat: 'MĚSTO',      name: 'HUSTOTA I',         desc: 'Město začíná z 70% zastavěné.',        cost: 300,  requires: null,       effect: { initialFillBoost: +0.10 } },
    { id: 'density2', cat: 'MĚSTO',      name: 'HUSTOTA II',        desc: 'Město začíná z 80% zastavěné.',        cost: 850,  requires: 'density1', effect: { initialFillBoost: +0.10 } },
    { id: 'rubble1',  cat: 'MĚSTO',      name: 'DEMOLICE I',        desc: 'Trosky mizí 2× rychleji.',             cost: 200,  requires: null,       effect: { rubbleReduction: 2000 } },
    { id: 'rubble2',  cat: 'MĚSTO',      name: 'DEMOLICE II',       desc: 'Trosky mizí 3× rychleji.',             cost: 600,  requires: 'rubble1',  effect: { rubbleReduction: 3000 } },

    // ── DOPRAVA ───────────────────────────────────────────────────────────
    { id: 'cars1',    cat: 'DOPRAVA',    name: 'AUTOPARK I',        desc: '+15 aut na silnicích.',                cost: 180,  requires: null,       effect: { extraCars: +15 } },
    { id: 'cars2',    cat: 'DOPRAVA',    name: 'AUTOPARK II',       desc: '+20 aut na silnicích.',                cost: 500,  requires: 'cars1',    effect: { extraCars: +20 } },
    { id: 'cars3',    cat: 'DOPRAVA',    name: 'AUTOPARK III',      desc: '+30 aut na silnicích.',                cost: 1400, requires: 'cars2',    effect: { extraCars: +30 } },
    { id: 'cars4',    cat: 'DOPRAVA',    name: 'AUTOPARK IV',      desc: '+300 aut na silnicích.',                cost: 1500, requires: 'cars3',    effect: { extraCars: +300 } },
    { id: 'carspeed1',cat: 'DOPRAVA',    name: 'ADRENALIN I',       desc: 'Auta jezdí 50% rychleji.',             cost: 120,  requires: null,       effect: { carSpeedMult: +0.5 } },
    { id: 'carspeed2',cat: 'DOPRAVA',    name: 'ADRENALIN II',      desc: 'Auta jezdí 100% rychleji.',            cost: 400,  requires: 'carspeed1',effect: { carSpeedMult: +1.0 } },

    // ── BUDOVY ────────────────────────────────────────────────────────────
    { id: 'unlock_bank',  cat: 'BUDOVY', name: 'Banka',  desc: 'Odemkne banku - hromadí peníze',          cost: 400, requires: null,               effect: { unlockBank: true } },
    { id: 'unlock_autoservis',  cat: 'BUDOVY', name: 'AUTOSERVISY',  desc: 'Odemkne autoservisy — každý generuje auta v okolí.',          cost: 400, requires: null,               effect: { unlockAutoservis: true } },
    { id: 'unlock_supermarket', cat: 'BUDOVY', name: 'SUPERMARKETY', desc: 'Odemkne supermarkety — přitahují dopravu ze širokého okolí.', cost: 600, requires: null,               effect: { unlockSupermarket: true } },
    { id: 'unlock_lesopark',    cat: 'BUDOVY', name: 'LESOPARKÍ',    desc: 'Odemkne lesoparkí — sousední parcely rostou rychleji.',       cost: 350, requires: null,               effect: { unlockLesopark: true } },

    // ── SPECIÁLNÍ (odemykají se skrytými metrikami) ───────────────────────
    { id: 'chaos1',      cat: 'SPECIÁLNÍ', name: 'CHAOSMAJSTER',    desc: 'Eventy se objevují 2× častěji.',       cost: 300,  requires: null,
      unlockMetric: { metric: 'CHAOS_TOTAL', value: 3 },           effect: { eventChance: +0.004 } },
    { id: 'chaos2',      cat: 'SPECIÁLNÍ', name: 'ANARCHIE',        desc: 'Eventy se objevují 3× častěji.',       cost: 800,  requires: 'chaos1',
      unlockMetric: { metric: 'CHAOS_TOTAL', value: 10 },          effect: { eventChance: +0.004 } },
    { id: 'tower1',      cat: 'SPECIÁLNÍ', name: 'VĚŽE ELIT',       desc: 'Věže mají 2× hodnotu.',                cost: 500,  requires: null,
      unlockMetric: { metric: 'DESTRUCTION_TOTAL', value: 50 },    effect: { towerMult: +1.0 } },
    { id: 'tower2',      cat: 'SPECIÁLNÍ', name: 'NEBETYČNÉ VĚŽE', desc: 'Věže mají 3× hodnotu.',                cost: 1500, requires: 'tower1',
      unlockMetric: { metric: 'DESTRUCTION_TOTAL', value: 200 },   effect: { towerMult: +2.0 } },
    { id: 'prosperity1', cat: 'SPECIÁLNÍ', name: 'ZLATÝ VĚK',      desc: 'Velká města dávají pasivní bonus.',    cost: 800,  requires: null,
      unlockMetric: { metric: 'PROSPERITY_PEAK', value: 40 },      effect: { prosperityBonus: true } },

    // ── RESET ─────────────────────────────────────────────────────────────
    { id: 'reset', cat: 'RESET', name: 'VELKÝ RESET', isReset: true,
      desc: 'Smaže veškerý progres a peníze. Začíná od nuly. Nevratné!',
      cost: 0, requires: null, effect: {} },
  ];

  // ── Persistent state ───────────────────────────────────────────────────
  let state = {
    money: 0,
    runCount: 0,
    bestScore: 0,
    ownedUpgrades: [],
    CHAOS_TOTAL: 0,
    DESTRUCTION_TOTAL: 0,
    PROSPERITY_PEAK: 0,
    mapType: 'circle',
  };

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) state = { ...state, ...JSON.parse(raw) };
    } catch (_) {}
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  // ── Run effects ────────────────────────────────────────────────────────
  function getRunEffects() {
    const effects = {
      runTime: 0,
      disasterSpeed: 0,
      disasterRadius: 0,
      moneyMult: 0,
      extraCells: 0,
      growthInterval: 0,
      eventChance: 0,
      towerMult: 0,
      prosperityBonus: false,
      extraCars: 0,
      carSpeedMult: 0,
      extraClockBonus: 0,
      bankMultBoost: 0,
      rubbleReduction: 0,
      magnetStrength: 0,
      initialFillBoost: 0,
      unlockBank: false,
      unlockAutoservis: false,
      unlockSupermarket: false,
      unlockLesopark: false,
      bankGrowthRate: 0,
      bankGrowthRange: 0,
    };
    for (const id of state.ownedUpgrades) {
      const upg = UPGRADES.find(u => u.id === id);
      if (!upg) continue;
      for (const [k, v] of Object.entries(upg.effect)) {
        if (typeof v === 'boolean') effects[k] = effects[k] || v;
        else effects[k] = (effects[k] || 0) + v;
      }
    }
    return effects;
  }

  // ── Upgrade purchase ───────────────────────────────────────────────────
  function canBuy(id) {
    const upg = UPGRADES.find(u => u.id === id);
    if (!upg) return false;
    if (state.ownedUpgrades.includes(id)) return false;
    if (state.money < upg.cost) return false;
    if (upg.requires && !state.ownedUpgrades.includes(upg.requires)) return false;
    return true;
  }

  function buy(id) {
    if (!canBuy(id)) return false;
    const upg = UPGRADES.find(u => u.id === id);
    state.money -= upg.cost;
    state.ownedUpgrades.push(id);
    save();
    return true;
  }

  // ── Post-run update ────────────────────────────────────────────────────
  function endRun(score, runMetrics) {
    state.money += score;
    state.runCount++;
    if (score > state.bestScore) state.bestScore = score;
    state.CHAOS_TOTAL += runMetrics.CHAOS || 0;
    state.DESTRUCTION_TOTAL += runMetrics.DESTRUCTION || 0;
    if ((runMetrics.PROSPERITY || 0) > state.PROSPERITY_PEAK) {
      state.PROSPERITY_PEAK = runMetrics.PROSPERITY;
    }
    save();
  }

  // ── Visible upgrades for UI ────────────────────────────────────────────
  function getVisibleUpgrades() {
    return UPGRADES.filter(upg => {
      if (!upg.unlockMetric) return true;
      return state[upg.unlockMetric.metric] >= upg.unlockMetric.value;
    });
  }

  function getState() { return state; }
  function setMapType(t) { state.mapType = t; save(); }
  function getMapType() { return state.mapType || 'circle'; }

  function resetAll() {
    state = {
      money: 0, runCount: 0, bestScore: 0,
      ownedUpgrades: [],
      CHAOS_TOTAL: 0, DESTRUCTION_TOTAL: 0, PROSPERITY_PEAK: 0,
      mapType: 'circle',
    };
    save();
  }

  return {
    load, save, endRun, buy, canBuy,
    getRunEffects, getVisibleUpgrades, getState,
    setMapType, getMapType, resetAll,
    UPGRADES,
  };
})();
