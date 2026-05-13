// ── config.js ──────────────────────────────────────────────────────────────
// All tunable constants in one place. Edit here, effects propagate everywhere.

const CONFIG = {
  // Run settings
  BASE_RUN_DURATION: 20,        // seconds per run (upgradeable)
  CITY_SEED_COUNT: 180,         // number of voronoi seed points
  INITIAL_ZOOM: 1.0,

  // Disaster
  DISASTER_TRAIL_LENGTH: 80,    // points in the smoothed path buffer
  DISASTER_LERP_SPEED: 0.0015,   // how fast it follows cursor (0=never, 1=instant)
  DISASTER_BASE_RADIUS: 45,     // base destruction radius in px

  // Building growth
  GROWTH_INTERVAL: 2500,        // ms between city growth ticks
  GROWTH_CHANCE: 0.35,          // probability an empty cell fills per tick

  // Building types
  // name, symbol, value (money on destroy), color, special effect tag
  BUILDING_TYPES: [
    { id: 'house',    symbol: '⌂', value: 10,  color: '#88aaff', effect: 'none' },
    { id: 'tower',    symbol: '▪', value: 30,  color: '#aaffcc', effect: 'none' },
    { id: 'bank',     symbol: '$', value: 80,  color: '#ffdd44', effect: 'income_boost' },
    { id: 'church',   symbol: '†', value: 20,  color: '#ffaaff', effect: 'neighbor_boost' },
    { id: 'factory',  symbol: '▲', value: 15,  color: '#ff8844', effect: 'disaster_magnet' },
    { id: 'clocktwr',   symbol: '◉', value: 50, color: '#44ffff', effect: 'time_bonus' },
    { id: 'autoservis', symbol: '⚙', value: 25, color: '#ffaa44', effect: 'car_spawn' },
    { id: 'supermarket',symbol: '⬡', value: 40, color: '#ff88dd', effect: 'car_magnet' },
    { id: 'lesopark',   symbol: '♣', value: 15, color: '#55ee44', effect: 'growth_boost' },
  ],

  // Growth weights per building type (relative probability of spawning)
  // New building types start at 0 — enabled via upgrades
  BUILDING_WEIGHTS: {
    house: 50, tower: 20, church: 10, factory: 15, clocktwr: 5,
    autoservis: 0, supermarket: 0, lesopark: 0, bank: 0,
  },

  // Special effect parameters
  INCOME_BOOST_MULTIPLIER: 1.5, // bank multiplies nearby destroy value
  NEIGHBOR_BOOST_RADIUS: 2,     // church affects this many cells of graph distance
  TIME_BONUS_SECONDS: 3,        // clock tower adds this when destroyed
  DISASTER_MAGNET_STRENGTH: 0.3,// factory pulls disaster path toward itself

  // Cars
  CAR_COUNT: 40,
  CAR_SPEED: 0.6,               // fraction of road edge per second
  CAR_COLORS: ['#ff4400','#ffcc00','#00ff99','#44aaff','#ff44aa','#ffffff'],

  // Hidden metrics (internal counters, never shown raw)
  // These accumulate across the run and affect upgrade unlocks
  METRICS: {
    DESTRUCTION: 0,   // total buildings destroyed this run
    PROSPERITY: 0,    // peak simultaneous building count
    CHAOS: 0,         // meteorite / flood events triggered
  },

  // Meta-progression: unlock thresholds for hidden metrics (cumulative across all runs)
  UNLOCK_THRESHOLDS: {
    chaos_3: { metric: 'CHAOS_TOTAL', value: 3 },
    destruction_50: { metric: 'DESTRUCTION_TOTAL', value: 50 },
    prosperity_40: { metric: 'PROSPERITY_PEAK', value: 40 },
  },

  // Random events
  EVENT_CHANCE_PER_TICK: 0.004, // checked every frame
  EVENTS: ['meteor', 'flood', 'hurricane'],
};

function loadWeights(){
// Build weighted table for this cell
      const weights = { ...CONFIG.BUILDING_WEIGHTS };
      const unlocked = CONFIG._unlockedBuildings || {};
      console.log(unlocked);
      if (unlocked.bank)  weights.bank  = 4;
      if (unlocked.autoservis)  weights.autoservis  = 12;
      if (unlocked.supermarket) weights.supermarket  = 8;
      if (unlocked.lesopark)    weights.lesopark     = 10;
      return weights;

}

// For array (bank:10,house:5 ) return in two times more  bank than house
function weightedRandom(weights) {
  
  const filtered = Object.fromEntries(Object.entries(weights).filter(([, v]) => v > 0));
  
  const keys = Object.keys(filtered);
  const total = keys.reduce((s, k) => s + filtered[k], 0);
 
  let r = Math.random() * total;
  for (const k of keys) { r -= filtered[k]; if (r <= 0) return k; }
  return keys[keys.length - 1];
}

// Seeded PRNG (mulberry32) — used for map generation so same seed = same map shape
function mulberry32(seed) {
  return function() {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
