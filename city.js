// ── city.js ────────────────────────────────────────────────────────────────
// Manages city state: voronoi map, buildings, growth ticks, cars, rendering.

const City = (() => {
  // ── State ──────────────────────────────────────────────────────────────
  let map = null;       // { cells, edges, graph }
  let W = 0, H = 0;
  let buildings = [];         // buildings[cellId] = buildingType id or null
  let cellHealth = [];        // cellHealth[cellId] = 0..1
  let cellValue  = [];        // cellValue[cellId]  = number or null
  let rubbleTimer = [];
  let centralParkCells = new Set(); // cell ids locked to lesopark / empty
  let waterCells = new Set();       // cell ids that are non-destructible water
  let cellAge = [];                  // seconds a building has been alive (for grow-in animation)
  let cars = [];
  let growthTimer = 0;
  let bankGrowthTimer = 0;
  let passiveGrowthTimer = 0;

  // ── Init ───────────────────────────────────────────────────────────────
  function init(canvas, mapSeed) {
    W = canvas.width;
    H = canvas.height;
    const rng = mulberry32(mapSeed);

    // Resolve map shape
    const mapType = CONFIG._mapType || 'circle';
    let inB, isCPFn, isWaterFn;
    if (mapType === 'nyc') {
      const nyc = Voronoi.nycBounds(W, H);
      inB       = (x, y) => nyc.inB(x, y);
      isCPFn    = (x, y) => nyc.isCentralPark(x, y);
      isWaterFn = null;
    } else if (mapType === 'prague') {
      const prg = Voronoi.pragueBounds(W, H);
      inB       = (x, y) => prg.inB(x, y);
      isCPFn    = null;
      isWaterFn = (x, y) => prg.isVltava(x, y);
    } else {
      inB       = (x, y) => { const dx=x-W/2, dy=y-H/2; return dx*dx+dy*dy < (Math.min(W,H)*0.46)**2; };
      isCPFn    = null;
      isWaterFn = null;
    }

    const seeds = Voronoi.generateSeeds(CONFIG._seedCount || CONFIG.CITY_SEED_COUNT, W, H, rng, inB);
    map = Voronoi.generate(seeds.x, seeds.y, W, H, inB);
    const n = map.cells.length;
    buildings  = new Array(n).fill(null);
    cellHealth = new Array(n).fill(1);
    cellValue  = new Array(n).fill(null);
    cellAge    = new Array(n).fill(0);
    rubbleTimer = new Array(n).fill(0);
    bankGrowthTimer = 0;
    passiveGrowthTimer = 2.0;
    centralParkCells = new Set();
    waterCells = new Set();

    // Seed initial buildings
    const initialFill = CONFIG._initialFill || 0.6;
    for (let i = 0; i < n; i++) {
      if (rng() < initialFill) {
        buildings[i] = weightedRandom(CONFIG.BUILDING_WEIGHTS);
      }
    }

    // Mark water cells (rivers etc.) — non-destructible, rendered as water
    if (isWaterFn) {
      for (let i = 0; i < n; i++) {
        if (isWaterFn(map.cells[i].cx, map.cells[i].cy)) {
          waterCells.add(i);
          buildings[i]  = null;
          cellHealth[i] = 1;
          cellValue[i]  = null;
        }
      }
    }

    // Mark Central Park cells and force their type
    if (isCPFn) {
      const parkUnlocked = (CONFIG._unlockedBuildings || {}).lesopark;
      for (let i = 0; i < n; i++) {
        if (isCPFn(map.cells[i].cx, map.cells[i].cy)) {
          centralParkCells.add(i);
          buildings[i]  = parkUnlocked ? 'lesopark' : null;
          cellHealth[i] = 1;
          cellValue[i]  = null;
        }
      }
    }

    _initCars();
    growthTimer = CONFIG._growthInterval || CONFIG.GROWTH_INTERVAL;
  }

  // ── Cars ───────────────────────────────────────────────────────────────
  function _initCars() {
    cars = [];
    const edges = map.edges;
    if (!edges.length) return;
    const carCount = CONFIG._carCount || CONFIG.CAR_COUNT;
    const carSpeed = CONFIG._carSpeed || CONFIG.CAR_SPEED;
    for (let i = 0; i < carCount; i++) {
      const edge = edges[Math.floor(Math.random() * edges.length)];
      cars.push({
        edge,
        t: Math.random(),
        dir: Math.random() < 0.5 ? 1 : -1,
        color: CONFIG.CAR_COLORS[i % CONFIG.CAR_COLORS.length],
        speed: carSpeed * (0.7 + Math.random() * 0.6),
      });
    }
    // Autoservis: extra cars per building already on map at init
    if ((CONFIG._unlockedBuildings || {}).autoservis) {
      for (let i = 0; i < map.cells.length; i++) {
        if (buildings[i] === 'autoservis') _spawnAutoservisCars(i);
      }
    }
  }

  function _spawnAutoservisCars(cellId) {
    const edges = map.edges;
    if (!edges.length) return;
    const cell = map.cells[cellId];
    const carSpeed = CONFIG._carSpeed || CONFIG.CAR_SPEED;
    // Pick the 5 nearest edges by midpoint distance
    const nearby = edges
      .map(e => {
        const dx = (e.x1 + e.x2) / 2 - cell.cx;
        const dy = (e.y1 + e.y2) / 2 - cell.cy;
        return { e, d: dx * dx + dy * dy };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
    for (let j = 0; j < 3; j++) {
      const pick = nearby[Math.floor(Math.random() * nearby.length)];
      cars.push({
        edge: pick.e,
        t: Math.random(),
        dir: Math.random() < 0.5 ? 1 : -1,
        color: '#ffaa44',
        speed: carSpeed * (0.8 + Math.random() * 0.4),
      });
    }
  }

  function _updateCars(dt) {
    const edges = map.edges;
    const unlocked = CONFIG._unlockedBuildings || {};

    // Collect supermarket positions once per tick
    const supermarkets = [];
    if (unlocked.supermarket) {
      for (let i = 0; i < map.cells.length; i++) {
        if (buildings[i] === 'supermarket') supermarkets.push(map.cells[i]);
      }
    }

    for (const car of cars) {
      car.t += car.dir * car.speed * dt;
      if (car.t > 1 || car.t < 0) {
        const endCell = car.dir > 0 ? car.edge.b : car.edge.a;
        const candidates = edges.filter(e => e.a === endCell || e.b === endCell);

        let nextEdge;
        // Supermarket attraction: 35% chance to steer toward nearest supermarket
        if (supermarkets.length > 0 && candidates.length > 0 && Math.random() < 0.35) {
          const endC = map.cells[endCell];
          let nearestSm = supermarkets[0], nearestD = Infinity;
          for (const sm of supermarkets) {
            const dx = sm.cx - endC.cx, dy = sm.cy - endC.cy;
            const d = dx * dx + dy * dy;
            if (d < nearestD) { nearestD = d; nearestSm = sm; }
          }
          const scored = candidates.map(e => {
            const oc = map.cells[e.a === endCell ? e.b : e.a];
            const dx = oc.cx - nearestSm.cx, dy = oc.cy - nearestSm.cy;
            return { e, d: dx * dx + dy * dy };
          });
          scored.sort((a, b) => a.d - b.d);
          nextEdge = scored[0].e;
        } else {
          nextEdge = candidates.length
            ? candidates[Math.floor(Math.random() * candidates.length)]
            : car.edge;
        }

        car.edge = nextEdge;
        car.dir = (nextEdge.a === endCell) ? 1 : -1;
        car.t = car.dir > 0 ? 0 : 1;
      }
    }
  }

  // ── Growth tick ────────────────────────────────────────────────────────
  function tick(dt) {
    // Rubble timers
    for (let i = 0; i < map.cells.length; i++) {
      if (rubbleTimer[i] > 0) {
        rubbleTimer[i] -= dt * 1000;
        if (rubbleTimer[i] <= 0) rubbleTimer[i] = 0;
      }
    }

    // Building grow-in animation
    for (let i = 0; i < map.cells.length; i++) {
      if (buildings[i] !== null) cellAge[i] += dt;
    }

    // Growth
    growthTimer -= dt * 1000;
    if (growthTimer <= 0) {
      growthTimer = CONFIG._growthInterval || CONFIG.GROWTH_INTERVAL;
      _growCity();
    }

    // Bank value growth — every second boost neighbors (upgrade-based)
    bankGrowthTimer -= dt;
    if (bankGrowthTimer <= 0) {
      bankGrowthTimer = 1.0;
      _tickBankGrowth();
    }

    // Passive growth — every 2 seconds
    passiveGrowthTimer -= dt;
    if (passiveGrowthTimer <= 0) {
      passiveGrowthTimer = 2.0;
      _tickPassiveGrowth();
    }

    _updateCars(dt);
  }

  function _growCity() {
    const n = map.cells.length;
    const unlocked = CONFIG._unlockedBuildings || {};

    for (let i = 0; i < n; i++) {
      // Water cells are permanently non-buildable
      if (waterCells.has(i)) continue;

      // Central Park cells always regrow as lesopark (or stay empty)
      if (centralParkCells.has(i)) {
        if (buildings[i] === null && rubbleTimer[i] <= 0 && unlocked.lesopark) {
          buildings[i] = 'lesopark';
          cellHealth[i] = 1;
          cellValue[i] = null;
        }
        continue;
      }

      if (buildings[i] !== null) continue;
      if (rubbleTimer[i] > 0) continue;

      // Lesopark boost: neighboring lesopark raises growth chance
      const nearLesopark = unlocked.lesopark &&
        Array.from(map.graph[i]).some(j => buildings[j] === 'lesopark');
      const growChance = nearLesopark
        ? Math.min(0.95, CONFIG.GROWTH_CHANCE * 2.5)
        : CONFIG.GROWTH_CHANCE;
      if (Math.random() > growChance) continue;

      // Check if any neighbor has a building (organic spread)
      const neighborHasBuilding = Array.from(map.graph[i]).some(j => buildings[j] !== null);
      if (!neighborHasBuilding && Math.random() > 0.15) continue;

      // Build weighted table for this cell
      const weights = { ...CONFIG.BUILDING_WEIGHTS };
      if (unlocked.autoservis)  weights.autoservis  = 12;
      if (unlocked.supermarket) weights.supermarket  = 8;
      if (unlocked.lesopark)    weights.lesopark     = 10;

      // Church bonus: boosts spawn quality nearby
      const nearChurch = Array.from(map.graph[i]).some(j => buildings[j] === 'church');
      if (nearChurch) {
        weights.bank     = (weights.bank || 0) * 2;
        weights.clocktwr = (weights.clocktwr || 0) * 2;
      }

      buildings[i] = weightedRandom(weights);
      cellHealth[i] = 1;
      cellAge[i]    = 0;   // start grow-in animation

      // Autoservis: immediately spawn extra cars for this building
      if (buildings[i] === 'autoservis') _spawnAutoservisCars(i);

      cellValue[i] = null; // fresh building starts at base value
    }
  }

  // ── Bank value growth ──────────────────────────────────────────────────
  function _tickBankGrowth() {
    const rate  = CONFIG._bankGrowthRate  || 1;
    const range = CONFIG._bankGrowthRange || 1;

    for (let i = 0; i < map.cells.length; i++) {
      if (buildings[i] !== 'bank') continue;
      const nearby = _cellsInRange(i, range);
      for (const j of nearby) {
        if (buildings[j] === null || buildings[j] === 'bank') continue;
        const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[j]);
        if (cellValue[j] === null) cellValue[j] = type ? type.value : 10;
        cellValue[j] += rate;
      }
    }
  }

  // ── Passive growth (every 2s) ──────────────────────────────────────────
  function _tickPassiveGrowth() {
    const n = map.cells.length;

    // Pass 1 — base growth: +10 if value < 100 (all buildings except lesopark/water)
    for (let i = 0; i < n; i++) {
      if (buildings[i] === null || waterCells.has(i)) continue;
      if (buildings[i] === 'lesopark') continue;
      const cv = getCellValue(i);
      if (cv < 100) {
        if (cellValue[i] === null) {
          const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[i]);
          cellValue[i] = type ? type.value : 10;
        }
        cellValue[i] = Math.min(100, cellValue[i] + 10);
      }
    }

    // Pass 2 — bank symbiosis: collect deltas first, then apply atomically
    const delta = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (buildings[i] === null || buildings[i] === 'bank' || waterCells.has(i)) continue;
      for (const j of map.graph[i]) {
        if (buildings[j] !== 'bank') continue;
        const growth = getCellValue(j) * 0.05;
        delta[i] += growth;   // neighbor grows
        delta[j] += growth;   // bank grows by same amount
      }
    }
    for (let i = 0; i < n; i++) {
      if (delta[i] === 0 || buildings[i] === null) continue;
      if (cellValue[i] === null) {
        const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[i]);
        cellValue[i] = type ? type.value : 10;
      }
      cellValue[i] += delta[i];
    }
  }

  // BFS — returns Set of cell ids within `range` hops of `startId` (excluding start)
  function _cellsInRange(startId, range) {
    const visited = new Set([startId]);
    let frontier = [startId];
    for (let d = 0; d < range; d++) {
      const next = [];
      for (const c of frontier) {
        for (const nb of map.graph[c]) {
          if (!visited.has(nb)) { visited.add(nb); next.push(nb); }
        }
      }
      frontier = next;
    }
    visited.delete(startId);
    return visited;
  }

  // ── Destruction ────────────────────────────────────────────────────────
  /**
   * Damage cells in a radius around (wx, wy).
   * Returns array of { cellId, type, value } for each destroyed cell.
   */
  function destroyInRadius(wx, wy, radius, damage = 1.0) {
    const destroyed = [];
    for (let i = 0; i < map.cells.length; i++) {
      if (waterCells.has(i)) continue;
      if (buildings[i] === null) continue;
      const cell = map.cells[i];
      const dx = cell.cx - wx, dy = cell.cy - wy;
      if (dx*dx + dy*dy > radius*radius) continue;

      cellHealth[i] -= damage;
      if (cellHealth[i] <= 0) {
        const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[i]);
        let value = cellValue[i] !== null ? cellValue[i] : (type ? type.value : 10);

        // Bank income boost: check if this cell or neighbor is a bank
        const bankMult = CONFIG._bankMult || CONFIG.INCOME_BOOST_MULTIPLIER;
        if (type && type.effect === 'income_boost') value *= bankMult;
        const nearBank = Array.from(map.graph[i]).some(j => buildings[j] === 'bank');
        if (nearBank) value = Math.floor(value * bankMult);

        // Clock tower: notify via event
        if (type && type.effect === 'time_bonus') {
          destroyed.push({ cellId: i, type: buildings[i], value, timeBonus: CONFIG._clockBonus || CONFIG.TIME_BONUS_SECONDS, cx: cell.cx, cy: cell.cy });
        } else {
          destroyed.push({ cellId: i, type: buildings[i], value, cx: cell.cx, cy: cell.cy });
        }

        buildings[i] = null;
        cellHealth[i] = 0;
        cellValue[i]  = null;
        cellAge[i]    = 0;
        rubbleTimer[i] = CONFIG._rubbleBase || 6000;
      }
    }
    return destroyed;
  }

  /**
   * Instant destroy single cell (for events like meteor)
   */
  function destroyCell(cellId) {
    if (waterCells.has(cellId)) return null;
    if (buildings[cellId] === null) return null;
    const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[cellId]);
    const value = cellValue[cellId] !== null ? cellValue[cellId] : (type ? type.value : 10);
    buildings[cellId] = null;
    cellHealth[cellId] = 0;
    cellValue[cellId]  = null;
    cellAge[cellId]    = 0;
    rubbleTimer[cellId] = (CONFIG._rubbleBase || 6000) + 2000;
    return { cellId, type: type?.id, value, cx: map.cells[cellId].cx, cy: map.cells[cellId].cy };
  }

  // ── Helpers ────────────────────────────────────────────────────────────
  function getCellAt(wx, wy) {
    let best = Infinity, bestId = -1;
    for (let i = 0; i < map.cells.length; i++) {
      const c = map.cells[i];
      const dx = c.cx - wx, dy = c.cy - wy;
      const d = dx*dx + dy*dy;
      if (d < best) { best = d; bestId = i; }
    }
    return bestId;
  }

  function getBuildingCount() {
    return buildings.filter(b => b !== null).length;
  }

  // ── Rendering ──────────────────────────────────────────────────────────
  function draw(ctx, zoom, panX, panY) {
    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(zoom, zoom);

    _drawCells(ctx);
    _drawRoads(ctx);
    _drawBuildings(ctx);
    _drawCars(ctx);

    ctx.restore();
  }

  function _drawCells(ctx) {
    for (let i = 0; i < map.cells.length; i++) {
      const cell = map.cells[i];
      if (cell.polygon.length < 3) continue;

      ctx.beginPath();
      ctx.moveTo(cell.polygon[0][0], cell.polygon[0][1]);
      for (let j = 1; j < cell.polygon.length; j++) {
        ctx.lineTo(cell.polygon[j][0], cell.polygon[j][1]);
      }
      ctx.closePath();

      // Water cells (river) — animated blue, non-destructible
      if (waterCells.has(i)) {
        const wt = Date.now() * 0.0008;
        const wave = Math.sin(cell.cx * 0.025 + wt) * 0.07;
        ctx.fillStyle = `rgba(18,65,140,${(0.72 + wave).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(50,120,210,0.35)';
        ctx.lineWidth = 0.5;
        ctx.stroke();
        continue;
      }

      if (buildings[i] !== null) {
        const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[i]);
        const baseColor = type ? type.color : '#888';
        // Slight dimming by health
        ctx.fillStyle = cellHealth[i] < 1 ? _dimColor(baseColor, cellHealth[i]) : baseColor + '22';
      } else if (rubbleTimer[i] > 0) {
        ctx.fillStyle = '#44332244';
      } else {
        ctx.fillStyle = '#11111a';
      }
      ctx.fill();
      ctx.strokeStyle = '#1a1a2a';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }

  function _drawRoads(ctx) {
    ctx.lineWidth = 2.5;
    for (const edge of map.edges) {
      ctx.beginPath();
      ctx.moveTo(edge.x1, edge.y1);
      ctx.lineTo(edge.x2, edge.y2);
      ctx.strokeStyle = '#222233';
      ctx.stroke();

      // Road center line
      ctx.setLineDash([4, 8]);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = '#333344';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2.5;
    }
  }

  function _drawBuildings(ctx) {
    // Painter's algorithm: render top → bottom so southern buildings overlap northern ones
    const order = Array.from({ length: map.cells.length }, (_, i) => i)
      .sort((a, b) => map.cells[a].cy - map.cells[b].cy);

    for (const i of order) {
      if (buildings[i] === null) continue;
      const cell = map.cells[i];
      const poly = cell.polygon;
      if (poly.length < 3) continue;
      const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[i]);
      if (!type) continue;

      const health = cellHealth[i];
      if (health <= 0) continue;

      ctx.save();
      ctx.globalAlpha = health;

      // ── Lesopark: trees instead of 3D building ──────────────────────────
      if (type.id === 'lesopark') {
        _drawParkTrees(ctx, cell, i);
        ctx.restore();
        continue;
      }

      // Height derived from effective value (grows near banks): 6 px base, uncapped
      const effectiveValue = cellValue[i] !== null ? cellValue[i] : type.value;
      const maxBh = Math.min(60, 6 + Math.max(0, (effectiveValue - 10) / 70) * 9);
      // New buildings grow in over 8 seconds from minimum (6px) to full height
      const growFactor = Math.min(1, (cellAge[i] || 0) / 8);
      const bh = 6 + (maxBh - 6) * growFactor;

      let ox = 0, oy = 0;
      if (health < 0.5) {
        const shake = (1 - health) * 2.5;
        ox = (Math.random() - 0.5) * shake;
        oy = (Math.random() - 0.5) * shake;
      }

      const [r, g, b] = _hexToRgb(type.color);
      const n = poly.length;

      // ── Side walls — one quad per polygon edge ───────────────────────────
      for (let j = 0; j < n; j++) {
        const p1 = poly[j];
        const p2 = poly[(j + 1) % n];
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1) continue;

        // Outward normal X: nx = dy/len.  Right-facing walls (nx > 0) = darker.
        const nx = dy / len;
        const shade = 0.35 + (1 - Math.max(-1, Math.min(1, nx))) * 0.11; // 0.35–0.57

        ctx.beginPath();
        ctx.moveTo(p1[0] + ox, p1[1] + oy);
        ctx.lineTo(p2[0] + ox, p2[1] + oy);
        ctx.lineTo(p2[0] + ox, p2[1] + oy - bh);
        ctx.lineTo(p1[0] + ox, p1[1] + oy - bh);
        ctx.closePath();
        ctx.fillStyle = `rgb(${Math.floor(r*shade)},${Math.floor(g*shade)},${Math.floor(b*shade)})`;
        ctx.fill();

        // Windows for houses on viewer-facing walls (outward normal Y > 0)
        const ny = -dx / len;
        if (type.id === 'house' && ny > 0.25 && len >= 10 && bh >= 8) {
          const cols = Math.max(1, Math.floor(len / 8));
          const rows = Math.max(1, Math.floor((bh - 3) / 5));
          ctx.fillStyle = `rgb(${Math.min(255,r+120)},${Math.min(255,g+110)},${Math.min(255,Math.floor(b*0.6)+60)})`;
          for (let wr = 0; wr < rows; wr++) {
            const vt = (wr + 1) / (rows + 1); // 0=ground, 1=roof
            for (let wc = 0; wc < cols; wc++) {
              const t = (wc + 1) / (cols + 1);
              const wx = p1[0] + ox + dx * t - 1;
              const wy = p1[1] + oy + dy * t - bh * vt - 1;
              ctx.fillRect(wx, wy, 2, 2);
            }
          }
        }
      }

      // ── Roof — same polygon shifted up by bh ─────────────────────────────
      ctx.beginPath();
      ctx.moveTo(poly[0][0] + ox, poly[0][1] + oy - bh);
      for (let j = 1; j < n; j++) {
        ctx.lineTo(poly[j][0] + ox, poly[j][1] + oy - bh);
      }
      ctx.closePath();
      ctx.fillStyle = `rgb(${Math.floor(r*0.80)},${Math.floor(g*0.80)},${Math.floor(b*0.80)})`;
      ctx.fill();

      // ── Value label on roof (all buildings; banks prefixed with $) ──────
      const displayVal = Math.round(cellValue[i] !== null ? cellValue[i] : type.value);
      const label = type.id === 'bank' ? `$${displayVal}` : String(displayVal);
      const fontSize = Math.max(6, Math.min(10, bh * 0.6));
      ctx.font = `${fontSize}px 'Share Tech Mono', monospace`;
      ctx.fillStyle = type.id === 'bank' ? '#ffcc00' : 'rgba(230,220,200,0.72)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, cell.cx + ox, cell.cy + oy - bh - 1);

      ctx.restore();
    }

    // Rubble markers
    for (let i = 0; i < map.cells.length; i++) {
      if (waterCells.has(i)) continue;
      if (buildings[i] !== null || rubbleTimer[i] <= 0) continue;
      const cell = map.cells[i];
      ctx.save();
      ctx.translate(cell.cx, cell.cy);
      ctx.font = '10px Share Tech Mono';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#554433';
      ctx.globalAlpha = 0.5;
      ctx.fillText('░', 0, 0);
      ctx.restore();
    }
  }

  function _drawCars(ctx) {
    for (const car of cars) {
      const e = car.edge;
      const x = e.x1 + (e.x2 - e.x1) * car.t;
      const y = e.y1 + (e.y2 - e.y1) * car.t;
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = car.color;
      ctx.fill();
    }
  }

  function _dimColor(hex, factor) {
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    const f = 0.2 + factor * 0.8;
    return `rgb(${Math.floor(r*f)},${Math.floor(g*f)},${Math.floor(b*f)})`;
  }

  function _hexToRgb(hex) {
    return [
      parseInt(hex.slice(1,3),16),
      parseInt(hex.slice(3,5),16),
      parseInt(hex.slice(5,7),16),
    ];
  }

  // ── Park tree rendering ────────────────────────────────────────────────
  function _drawParkTrees(ctx, cell, cellIdx) {
    const cellSize = Math.sqrt(cell.pixels?.length || 1000);
    const count = Math.max(2, Math.min(9, Math.floor(cellSize / 20)));
    // Stable per-cell PRNG so trees don't jitter each frame
    const prng = mulberry32(cellIdx * 73891 + 42);
    for (let t = 0; t < count; t++) {
      const tx = cell.cx + (prng() - 0.5) * cellSize * 0.52;
      const ty = cell.cy + (prng() - 0.5) * cellSize * 0.44;
      _drawSingleTree(ctx, tx, ty, 7 + prng() * 6);
    }
  }

  function _drawSingleTree(ctx, cx, cy, s) {
    // Trunk
    ctx.fillStyle = '#4a2e10';
    ctx.fillRect(cx - 1, cy, 2, s * 0.22);

    // Three stacked triangle tiers (bottom = widest)
    const tiers = [
      { yBase: cy,           w: s * 0.42, h: s * 0.32 },
      { yBase: cy - s * 0.22, w: s * 0.30, h: s * 0.28 },
      { yBase: cy - s * 0.40, w: s * 0.18, h: s * 0.25 },
    ];
    for (const tier of tiers) {
      ctx.beginPath();
      ctx.moveTo(cx,            tier.yBase - tier.h);
      ctx.lineTo(cx - tier.w,   tier.yBase);
      ctx.lineTo(cx + tier.w,   tier.yBase);
      ctx.closePath();
      ctx.fillStyle = '#2e7d32';
      ctx.fill();
      // Subtle highlight on left edge
      ctx.strokeStyle = 'rgba(100,190,100,0.22)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }

  // ── Targeted helpers (used by new monster types) ──────────────────────
  function getBuildingsInRadius(wx, wy, r) {
    const result = [];
    const r2 = r * r;
    for (let i = 0; i < map.cells.length; i++) {
      if (waterCells.has(i) || buildings[i] === null) continue;
      const c = map.cells[i];
      const dx = c.cx - wx, dy = c.cy - wy;
      if (dx*dx + dy*dy <= r2) result.push({ cellId: i, cell: c, type: buildings[i] });
    }
    return result;
  }

  function damageCellById(cellId, damage) {
    if (waterCells.has(cellId) || buildings[cellId] === null) return null;
    cellHealth[cellId] -= damage;
    if (cellHealth[cellId] > 0) return null;

    const cell = map.cells[cellId];
    const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[cellId]);
    let value = cellValue[cellId] !== null ? cellValue[cellId] : (type ? type.value : 10);
    const bankMult = CONFIG._bankMult || CONFIG.INCOME_BOOST_MULTIPLIER;
    if (type && type.effect === 'income_boost') value *= bankMult;
    if (Array.from(map.graph[cellId]).some(j => buildings[j] === 'bank'))
      value = Math.floor(value * bankMult);

    const result = (type && type.effect === 'time_bonus')
      ? { cellId, type: buildings[cellId], value, timeBonus: CONFIG._clockBonus || CONFIG.TIME_BONUS_SECONDS, cx: cell.cx, cy: cell.cy }
      : { cellId, type: buildings[cellId], value, cx: cell.cx, cy: cell.cy };

    buildings[cellId] = null;
    cellHealth[cellId] = 0;
    cellValue[cellId]  = null;
    cellAge[cellId]    = 0;
    rubbleTimer[cellId] = CONFIG._rubbleBase || 6000;
    return result;
  }

  function addCellValue(cellId, amount) {
    if (buildings[cellId] === null) return;
    const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[cellId]);
    if (cellValue[cellId] === null) cellValue[cellId] = type ? type.value : 10;
    cellValue[cellId] += amount;
  }

  function getCellValue(cellId) {
    if (buildings[cellId] === null) return 0;
    if (cellValue[cellId] !== null) return cellValue[cellId];
    const type = CONFIG.BUILDING_TYPES.find(t => t.id === buildings[cellId]);
    return type ? type.value : 10;
  }

  function getTotalBankValue() {
    let total = 0;
    for (let i = 0; i < map.cells.length; i++) {
      if (buildings[i] === 'bank') total += getCellValue(i);
    }
    return Math.floor(total);
  }

  // ── Factory magnet ─────────────────────────────────────────────────────
  function getFactoryPull(wx, wy, strength) {
    // Returns { dx, dy } attraction toward nearest factory
    let best = Infinity, bx = 0, by = 0;
    for (let i = 0; i < map.cells.length; i++) {
      if (buildings[i] !== 'factory') continue;
      const c = map.cells[i];
      const dx = c.cx - wx, dy = c.cy - wy;
      const d2 = dx*dx + dy*dy;
      if (d2 < best) { best = d2; bx = dx; by = dy; }
    }
    if (best === Infinity) return { dx: 0, dy: 0 };
    const dist = Math.sqrt(best);
    return { dx: (bx / dist) * strength * 50, dy: (by / dist) * strength * 50 };
  }

  return {
    init, tick, draw,
    destroyInRadius, destroyCell,
    getBuildingsInRadius, damageCellById, addCellValue, getCellValue, getTotalBankValue,
    getCellAt, getBuildingCount,
    getFactoryPull,
    get cells() { return map?.cells; },
    get edges() { return map?.edges; },
    get graph() { return map?.graph; },
    get buildings() { return buildings; },
  };
})();
