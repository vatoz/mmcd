// ── voronoi.js ─────────────────────────────────────────────────────────────
// Generates Voronoi cells for the city map.
// Uses a simple pixel-scan approach (fast enough for our cell counts).
// Returns: { cells, edges, graph }
//   cells[i] = { id, cx, cy, polygon, pixels }
//   edges    = [ { a, b, x1,y1,x2,y2 } ]  (shared borders between cells)
//   graph[i] = Set of neighbor cell ids

const Voronoi = (() => {

  /**
   * Generate a Voronoi diagram.
   * @param {number[]} seedsX  - x coords of seeds
   * @param {number[]} seedsY  - y coords of seeds
   * @param {number} W         - canvas width
   * @param {number} H         - canvas height
   * @param {function} inBounds - (x,y) => bool, optional shape mask
   * @returns {{ cells, edges, graph }}
   */
  function generate(seedsX, seedsY, W, H, inBounds) {
    const N = seedsX.length;
    inBounds = inBounds || (() => true);

    // For each pixel, find nearest seed
    const owner = new Int16Array(W * H).fill(-1);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!inBounds(x, y)) continue;
        let best = Infinity, bestId = -1;
        for (let i = 0; i < N; i++) {
          const dx = x - seedsX[i], dy = y - seedsY[i];
          const d = dx * dx + dy * dy;
          if (d < best) { best = d; bestId = i; }
        }
        owner[y * W + x] = bestId;
      }
    }

    // Build cell pixel lists and detect edges
    const cells = Array.from({ length: N }, (_, i) => ({
      id: i, cx: seedsX[i], cy: seedsY[i],
      pixels: [], polygon: [],
    }));

    const edgeSet = new Map(); // "a_b" -> { a, b, points }
    const graph = Array.from({ length: N }, () => new Set());

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const id = owner[y * W + x];
        if (id < 0) continue;
        cells[id].pixels.push([x, y]);

        // Check 4-neighbors for edges
        const neighbors4 = [[x+1,y],[x,y+1],[x-1,y],[x,y-1]];
        for (const [nx, ny] of neighbors4) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nid = owner[ny * W + nx];
          if (nid >= 0 && nid !== id) {
            const a = Math.min(id, nid), b = Math.max(id, nid);
            const key = `${a}_${b}`;
            if (!edgeSet.has(key)) edgeSet.set(key, { a, b, points: [] });
            edgeSet.get(key).points.push([x + 0.5, y + 0.5]);
            graph[id].add(nid);
            graph[nid].add(id);
          }
        }
      }
    }

    // For each cell build a convex-ish polygon from boundary pixels
    for (const cell of cells) {
      cell.polygon = convexHullFromPixels(cell.pixels, cell.cx, cell.cy);
    }

    // For each edge, compute representative line segment (midpoint of boundary pixels)
    const edges = [];
    for (const [, e] of edgeSet) {
      if (e.points.length < 2) continue;
      // Use first and last sorted by angle from midpoint
      const mx = e.points.reduce((s,p) => s + p[0], 0) / e.points.length;
      const my = e.points.reduce((s,p) => s + p[1], 0) / e.points.length;
      e.points.sort((a, b) => Math.atan2(a[1]-my, a[0]-mx) - Math.atan2(b[1]-my, b[0]-mx));
      const p0 = e.points[0], p1 = e.points[e.points.length - 1];
      edges.push({ a: e.a, b: e.b, x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1] });
    }

    return { cells, edges, graph };
  }

  // Simple convex hull (gift wrapping) from a sample of pixels
  function convexHullFromPixels(pixels, cx, cy) {
    if (pixels.length === 0) return [];
    // Sample at most 200 random pixels for speed
    const sample = pixels.length <= 200
      ? pixels
      : pixels.filter((_, i) => i % Math.ceil(pixels.length / 200) === 0);

    if (sample.length < 3) return sample;

    // Gift wrapping
    let hull = [];
    let start = sample.reduce((a, b) => a[0] < b[0] ? a : b);
    let current = start;
    let loopCount = 0;
    do {
      hull.push(current);
      let next = sample[0];
      for (const p of sample) {
        const cross = (next[0]-current[0])*(p[1]-current[1]) - (next[1]-current[1])*(p[0]-current[0]);
        if (next === current || cross < 0) next = p;
      }
      current = next;
      loopCount++;
      if (loopCount > 200) break;
    } while (current !== start);

    return hull;
  }

  /**
   * Generate random seeds inside a simple circular/rectangular region.
   * mapType: 'rect' | 'circle' | custom inBounds fn
   *
   * Coordinate bias: for each axis, 50% of the time snap to a random
   * multiple of 100 + uniform jitter in [-5, +5], so values near
   * grid lines carry the same total probability mass as all other values.
   * Minimum distance between any two seeds is fixed at 30 px.
   */
  function generateSeeds(count, W, H, rng, mapType) {
    const seeds = { x: [], y: [] };
    const inB = typeof mapType === 'function'
      ? mapType
      : mapType === 'circle'
        ? (x, y) => {
            const dx = x - W/2, dy = y - H/2;
            return dx*dx + dy*dy < (Math.min(W,H)*0.46)**2;
          }
        : () => true;

    const MIN_DIST_SQ = 30 * 30;

    // Return a coordinate biased toward multiples of 100 (50 % of the time).
    function biasedCoord(max) {
      if (rng() < 0.9) {
        const m = Math.round(rng() * max / 100) * 100;
        return Math.max(5, Math.min(max - 5, m + (rng() * 10 - 5)));
      }
      return rng() * max;
    }

    let attempts = 0;
    while (seeds.x.length < count && attempts < count * 100) {
      attempts++;
      const x = biasedCoord(W);
      const y = biasedCoord(H);
      if (!inB(x, y)) continue;
      let ok = true;
      for (let i = 0; i < seeds.x.length; i++) {
        const dx = seeds.x[i] - x, dy = seeds.y[i] - y;
        if (dx*dx + dy*dy < MIN_DIST_SQ) { ok = false; break; }
      }
      if (ok) { seeds.x.push(x); seeds.y.push(y); }
    }
    return seeds;
  }

  /**
   * Returns boundary helpers for a Manhattan/NYC-shaped map.
   * The shape is a tall narrow rectangle centred on the canvas.
   * isCentralPark marks the upper-middle section (≈ 59th–110th St).
   */
  function nycBounds(W, H) {
    const s  = Math.min(W, H);
    const mw = s * 0.34;
    const mh = s * 0.86;
    const cx = W / 2, cy = H / 2;
    const left = cx - mw / 2, top = cy - mh / 2;
    return {
      inB(x, y) {
        return x >= left && x <= left + mw && y >= top && y <= top + mh;
      },
      isCentralPark(x, y) {
        const relY = (y - top) / mh;   // 0 = north, 1 = south
        const relX = (x - left) / mw;
        // Central Park ≈ 40–62 % from north, full width
        return relY >= 0.40 && relY <= 0.62 && relX >= 0.0 && relX <= 1.0;
      },
      mw, mh, cx, cy,
    };
  }

  /**
   * Returns boundary helpers for a Prague-shaped map (circle) with Vltava river.
   * The Vltava runs roughly N-S, slightly left of centre, curving gently east toward south.
   */
  function pragueBounds(W, H) {
    const s  = Math.min(W, H);
    const r  = s * 0.42;
    const cx = W / 2, cy = H / 2;
    return {
      inB(x, y) {
        const dx = x - cx, dy = y - cy;
        return dx * dx + dy * dy < r * r;
      },
      isVltava(x, y) {
        const dy = y - cy;
        // River centre shifts slightly eastward toward south
        const riverCx = cx - s * 0.05 + dy * 0.10;
        return Math.abs(x - riverCx) < s * 0.048;
      },
      r, cx, cy,
    };
  }

  return { generate, generateSeeds, nycBounds, pragueBounds };
})();
