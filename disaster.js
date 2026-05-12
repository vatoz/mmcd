// ── disaster.js ────────────────────────────────────────────────────────────
// Three disaster types, each with unique destruction patterns.
// Follows mouse with lag via a smoothed spline path.

const Disaster = (() => {
  // ── Types ──────────────────────────────────────────────────────────────
  const TYPES = {
    tornado: {
      name: 'TORNÁDO',
      symbol: '🌪',
      color: '#aaccff',
      // Spins outward with oscillating radius
      tick(state, dt) {
        state.angle = (state.angle || 0) + dt * 4;
        const wobble = Math.sin(state.angle * 3) * 15;
        const r = state.baseRadius + wobble;
        return City.destroyInRadius(state.x, state.y, r, 0.4 * dt * 3);
      },
      draw(ctx, state) {
        const r = state.baseRadius;
        const t = state.angle || 0;
        // Draw spinning rings
        for (let ring = 0; ring < 3; ring++) {
          const ringR = r * (0.4 + ring * 0.3);
          const pts = 8;
          ctx.beginPath();
          for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2 + t * (ring % 2 === 0 ? 1 : -1);
            const jitter = Math.sin(a * 5 + t) * ringR * 0.15;
            const px = state.x + (ringR + jitter) * Math.cos(a);
            const py = state.y + (ringR + jitter) * Math.sin(a);
            i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(170,200,255,${0.6 - ring * 0.15})`;
          ctx.lineWidth = 2 - ring * 0.5;
          ctx.stroke();
        }
        // Center eye
        ctx.beginPath();
        ctx.arc(state.x, state.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    },

    octopus: {
      name: 'CHOBOTNICE',
      symbol: '🐙',
      color: '#ff44aa',
      // Extends tentacles that grab nearby buildings
      tick(state, dt) {
        state.angle = (state.angle || 0) + dt * 1.5;
        state.grabTimer = (state.grabTimer || 0) + dt;
        const destroyed = [];
        if (state.grabTimer > 0.4) {
          state.grabTimer = 0;
          // Each tentacle tip can grab
          const tentacles = 6;
          for (let i = 0; i < tentacles; i++) {
            const a = state.angle + (i / tentacles) * Math.PI * 2;
            const len = state.baseRadius * (0.8 + Math.sin(state.angle * 2 + i) * 0.3);
            const tx = state.x + Math.cos(a) * len;
            const ty = state.y + Math.sin(a) * len;
            const hit = City.destroyInRadius(tx, ty, 12, 1.0);
            destroyed.push(...hit);
          }
        }
        return destroyed;
      },
      draw(ctx, state) {
        const t = state.angle || 0;
        const tentacles = 6;
        // Draw tentacles
        for (let i = 0; i < tentacles; i++) {
          const baseAngle = t + (i / tentacles) * Math.PI * 2;
          const len = state.baseRadius * (0.8 + Math.sin(t * 2 + i) * 0.3);
          ctx.beginPath();
          ctx.moveTo(state.x, state.y);
          // Bezier tentacle
          const cp1x = state.x + Math.cos(baseAngle - 0.4) * len * 0.5;
          const cp1y = state.y + Math.sin(baseAngle - 0.4) * len * 0.5;
          const cp2x = state.x + Math.cos(baseAngle + 0.3) * len * 0.8;
          const cp2y = state.y + Math.sin(baseAngle + 0.3) * len * 0.8;
          const ex = state.x + Math.cos(baseAngle) * len;
          const ey = state.y + Math.sin(baseAngle) * len;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, ex, ey);
          ctx.strokeStyle = 'rgba(255,68,170,0.8)';
          ctx.lineWidth = 4 - Math.sin(t + i) * 1.5;
          ctx.stroke();

          // Sucker dots along tentacle
          for (let s = 0; s < 3; s++) {
            const st = (s + 1) / 4;
            const sx = state.x + (ex - state.x) * st;
            const sy = state.y + (ey - state.y) * st;
            ctx.beginPath();
            ctx.arc(sx, sy, 2, 0, Math.PI * 2);
            ctx.fillStyle = '#ff88cc';
            ctx.fill();
          }
        }
        // Body
        ctx.beginPath();
        ctx.arc(state.x, state.y, 18, 0, Math.PI * 2);
        ctx.fillStyle = '#cc2288';
        ctx.fill();
        // Eyes
        for (const ex of [-6, 6]) {
          ctx.beginPath();
          ctx.arc(state.x + ex, state.y - 4, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(state.x + ex + Math.cos(t)*1.5, state.y - 4 + Math.sin(t)*1.5, 2, 0, Math.PI * 2);
          ctx.fillStyle = '#000';
          ctx.fill();
        }
      }
    },

    ufo: {
      name: 'UFO',
      symbol: '🛸',
      color: '#44ffee',
      tick(state, dt) {
        // Sinusoidal offset perpendicular to movement direction, ~40px amplitude, 3s cycle
        state.sinePhase = (state.sinePhase || 0) + dt * (Math.PI * 2 / 3);
        const perpAngle = (state.moveAngle || 0) + Math.PI / 2;
        state.x += Math.cos(perpAngle) * Math.sin(state.sinePhase) * 40;
        state.y += Math.sin(perpAngle) * Math.sin(state.sinePhase) * 40;

        if (!state.laser) state.laser = { targetId: null };
        const laser = state.laser;

        // Drop target if externally destroyed
        if (laser.targetId !== null && City.buildings[laser.targetId] === null) {
          laser.targetId = null;
        }

        // Acquire new target
        if (laser.targetId === null) {
          const candidates = City.getBuildingsInRadius(state.x, state.y, state.baseRadius + 120);
          if (candidates.length > 0)
            laser.targetId = candidates[Math.floor(Math.random() * candidates.length)].cellId;
        }

        // Fire laser — kills a building in ~2 seconds
        const destroyed = [];
        if (laser.targetId !== null) {
          const hit = City.damageCellById(laser.targetId, 0.5 * dt);
          if (hit) { destroyed.push(hit); laser.targetId = null; }
        }
        return destroyed;
      },
      draw(ctx, state) {
        const x = state.x, y = state.y;
        const t = Date.now() * 0.002;

        // Laser beam to target
        if (state.laser && state.laser.targetId !== null) {
          const tc = City.cells && City.cells[state.laser.targetId];
          if (tc) {
            const pulse = 0.55 + Math.sin(t * 10) * 0.45;
            ctx.save();
            ctx.shadowColor = '#00ffee';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.moveTo(x, y + 5);
            ctx.lineTo(tc.cx, tc.cy);
            ctx.strokeStyle = `rgba(0,255,220,${pulse.toFixed(2)})`;
            ctx.lineWidth = 2.5;
            ctx.stroke();
            // Thin white core
            ctx.shadowBlur = 0;
            ctx.beginPath();
            ctx.moveTo(x, y + 5);
            ctx.lineTo(tc.cx, tc.cy);
            ctx.strokeStyle = `rgba(255,255,255,${(pulse * 0.55).toFixed(2)})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
            // Impact ring
            ctx.beginPath();
            ctx.arc(tc.cx, tc.cy, 8 + Math.sin(t * 16) * 3, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(0,255,180,${(pulse * 0.75).toFixed(2)})`;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
          }
        }

        // UFO body
        ctx.save();
        ctx.translate(x, y);
        ctx.shadowColor = '#44ffee';
        ctx.shadowBlur = 18;

        // Disc
        ctx.beginPath();
        ctx.ellipse(0, 0, 26, 8, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#7adde8';
        ctx.fill();
        ctx.strokeStyle = '#aaffee';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Dome
        ctx.beginPath();
        ctx.ellipse(0, -4, 13, 10, 0, Math.PI, 0);
        ctx.fillStyle = 'rgba(190,255,250,0.5)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(200,255,252,0.85)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // Rotating rim lights
        ctx.shadowBlur = 6;
        const lc = 6;
        for (let i = 0; i < lc; i++) {
          const a = (i / lc) * Math.PI * 2 + t * 2.5;
          const on = (Math.floor(t * 4 + i) % 2 === 0);
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 20, Math.sin(a) * 6, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = on ? '#ffff55' : '#777733';
          ctx.shadowColor = on ? '#ffff55' : 'transparent';
          ctx.fill();
        }

        ctx.restore();
      }
    },

    leprechaun: {
      name: 'LEPRECHAUN',
      symbol: '🍀',
      color: '#33ee44',
      tick(state, dt) {
        state.grabTimer = (state.grabTimer || 0) + dt;
        const destroyed = [];
        if (state.grabTimer < 0.7) return destroyed;
        state.grabTimer = 0;

        const range = state.baseRadius;
        const all = City.getBuildingsInRadius(state.x, state.y, range);
        const banks  = all.filter(b => b.type === 'bank');
        const others = all.filter(b => b.type !== 'bank');

        if (others.length > 0) {
          // Steal a building → redirect value to nearby banks
          const pick = others[Math.floor(Math.random() * others.length)];
          const hit  = City.damageCellById(pick.cellId, 1.0);
          if (hit) {
            const nearBanks = City.getBuildingsInRadius(state.x, state.y, range * 1.8)
              .filter(b => b.type === 'bank');
            const share = hit.value / Math.max(1, nearBanks.length);
            if (!state.coinTrails) state.coinTrails = [];
            const now = Date.now();
            for (const b of nearBanks) {
              City.addCellValue(b.cellId, share);
              state.coinTrails.push({ sx: state.x, sy: state.y, tx: b.cell.cx, ty: b.cell.cy, t0: now });
            }
            destroyed.push({ ...hit, tag: 'leprechaun_steal' });
          }
        } else if (banks.length > 0) {
          // No prey — rob the richest bank
          const richest = banks.reduce((a, b) =>
            City.getCellValue(a.cellId) >= City.getCellValue(b.cellId) ? a : b
          );
          const hit = City.damageCellById(richest.cellId, 1.0);
          if (hit) destroyed.push(hit);
        }
        return destroyed;
      },
      draw(ctx, state) {
        const x = state.x, y = state.y;
        const now = Date.now();
        const t = now * 0.003;
        const bounce = Math.abs(Math.sin(t * 3.5)) * 8;

        // ── Animated $ coins flying from leprechaun to boosted banks ────────
        state.coinTrails = (state.coinTrails || []).filter(c => now - c.t0 < 850);
        if (state.coinTrails.length > 0) {
          ctx.save();
          ctx.font = 'bold 12px Share Tech Mono';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const c of state.coinTrails) {
            const p = (now - c.t0) / 850;            // 0→1 over 850ms
            const ep = p < 0.5 ? 2*p*p : -1+(4-2*p)*p; // ease-in-out
            const px = c.sx + (c.tx - c.sx) * ep;
            const py = c.sy + (c.ty - c.sy) * ep;
            const alpha = p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1; // fade last 25%
            ctx.globalAlpha = alpha;
            ctx.shadowColor = '#ffcc00';
            ctx.shadowBlur = 6;
            ctx.fillStyle = '#ffdd22';
            ctx.fillText('$', px, py);
          }
          ctx.globalAlpha = 1;
          ctx.restore();
        }

        ctx.save();
        ctx.translate(x, y - bounce);

        // Shadow
        ctx.beginPath();
        ctx.ellipse(0, 22 + bounce * 0.3, 13, 4, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fill();

        // Body
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fillStyle = '#33aa33';
        ctx.fill();

        // Coat lapels
        ctx.beginPath();
        ctx.moveTo(-5, -5); ctx.lineTo(0, 1); ctx.lineTo(5, -5);
        ctx.strokeStyle = '#226622';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Gold buckle
        ctx.fillStyle = '#ffcc00';
        ctx.fillRect(-3, -1, 6, 4);

        // Hat brim
        ctx.fillStyle = '#226622';
        ctx.fillRect(-14, -18, 28, 5);
        // Hat crown
        ctx.fillRect(-9, -40, 18, 23);
        // Hat gold band
        ctx.fillStyle = '#ffcc00';
        ctx.fillRect(-9, -20, 18, 3);

        // Clover badge
        ctx.font = '9px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🍀', 0, -29);

        // Shifty eyes
        const eyeDir = Math.round(Math.sin(t * 1.2)) * 2;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(-5, -4, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc( 5, -4, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111';
        ctx.beginPath(); ctx.arc(-5 + eyeDir, -4, 2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc( 5 + eyeDir, -4, 2, 0, Math.PI * 2); ctx.fill();

        // Grin
        ctx.beginPath();
        ctx.arc(0, 4, 6, 0.2, Math.PI - 0.2);
        ctx.strokeStyle = '#113311';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.restore();
      }
    },

    godzilla: {
      name: 'GODZILLA',
      symbol: '🦖',
      color: '#44ff88',
      // Alternating left/right footsteps
      tick(state, dt) {
        state.stepTimer = (state.stepTimer || 0) + dt;
        state.foot = state.foot || 'left';
        const destroyed = [];
        if (state.stepTimer > 0.6) {
          state.stepTimer = 0;
          // Foot offset
          const offset = state.foot === 'left' ? -20 : 20;
          const perpAngle = (state.moveAngle || 0) + Math.PI / 2;
          const fx = state.x + Math.cos(perpAngle) * offset;
          const fy = state.y + Math.sin(perpAngle) * offset;
          const hit = City.destroyInRadius(fx, fy, state.baseRadius * 0.55, 1.0);
          destroyed.push(...hit);
          state.lastFootX = fx;
          state.lastFootY = fy;
          state.lastFoot = state.foot;
          state.foot = state.foot === 'left' ? 'right' : 'left';
          state.footFlash = 0.3; // seconds of flash
        }
        if (state.footFlash > 0) state.footFlash -= dt;
        return destroyed;
      },
      draw(ctx, state) {
        const t = Date.now() * 0.003;
        // Body (simple typographic monster)
        ctx.save();
        ctx.translate(state.x, state.y);

        // Shadow
        ctx.beginPath();
        ctx.ellipse(0, 20, 30, 10, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fill();

        // Body block
        ctx.font = 'bold 40px Share Tech Mono';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#44ff88';
        ctx.fillText('▓', 0, 0);

        // Head
        ctx.font = 'bold 20px Share Tech Mono';
        ctx.fillStyle = '#66ffaa';
        ctx.fillText('▲', 0, -28);

        // Eyes
        ctx.font = '12px Share Tech Mono';
        ctx.fillStyle = '#ff4400';
        ctx.fillText('◉◉', 0, -30);

        ctx.restore();

        // Footstep flash
        if (state.lastFootX && state.footFlash > 0) {
          ctx.beginPath();
          ctx.arc(state.lastFootX, state.lastFootY, state.baseRadius * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(68,255,136,${state.footFlash * 2})`;
          ctx.fill();
        }
      }
    }
  };

  // ── Cursor tracking path ───────────────────────────────────────────────
  let cursorX = 0, cursorY = 0;
  let posX = 0, posY = 0;         // smoothed disaster position
  let velX = 0, velY = 0;         // velocity for smoothing
  let pathHistory = [];            // recent positions for trail
  let currentType = null;
  let state = {};
  let active = false;
  let moveAngle = 0;

  function start(canvasW, canvasH, typeName) {
    // Pick random type if not specified
    const typeKeys = Object.keys(TYPES);
    typeName = typeName || typeKeys[Math.floor(Math.random() * typeKeys.length)];
    currentType = TYPES[typeName] || TYPES.tornado;

    posX = canvasW / 2;
    posY = canvasH / 2;
    cursorX = posX;
    cursorY = posY;
    velX = 0; velY = 0;
    pathHistory = [];
    state = {
      x: posX, y: posY,
      baseRadius: CONFIG.DISASTER_BASE_RADIUS,
      angle: 0, moveAngle: 0,
    };
    active = true;
    return currentType.name;
  }

  function stop() { active = false; }

  function setRadius(r) { if (state) state.baseRadius = r; }

  function updateCursor(x, y) { cursorX = x; cursorY = y; }

  function tick(dt) {
    if (!active) return [];

    // Spring-damper follow
    const magnetStr = CONFIG._magnetStrength || CONFIG.DISASTER_MAGNET_STRENGTH;
    const targetX = cursorX + City.getFactoryPull(posX, posY, magnetStr).dx;
    const targetY = cursorY + City.getFactoryPull(posX, posY, magnetStr).dy;
    const stiffness = (CONFIG._disasterLerp || CONFIG.DISASTER_LERP_SPEED) * 60;
    const damping = 0.88;
    velX = (velX + (targetX - posX) * stiffness * dt) * damping;
    velY = (velY + (targetY - posY) * stiffness * dt) * damping;
    posX += velX;
    posY += velY;

    // Track movement angle for Godzilla
    if (Math.abs(velX) + Math.abs(velY) > 0.5) {
      moveAngle = Math.atan2(velY, velX);
    }

    state.x = posX;
    state.y = posY;
    state.moveAngle = moveAngle;

    // Trail
    pathHistory.push({ x: posX, y: posY });
    if (pathHistory.length > CONFIG.DISASTER_TRAIL_LENGTH) pathHistory.shift();

    // Delegate to type tick
    return currentType.tick(state, dt);
  }

  function draw(ctx) {
    if (!active || !currentType) return;

    // Draw trail
    if (pathHistory.length > 2) {
      ctx.beginPath();
      ctx.moveTo(pathHistory[0].x, pathHistory[0].y);
      for (let i = 1; i < pathHistory.length; i++) {
        ctx.lineTo(pathHistory[i].x, pathHistory[i].y);
      }
      ctx.strokeStyle = `rgba(255,100,50,0.08)`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    currentType.draw(ctx, state);
  }

  function getTypeName() { return currentType?.name || ''; }
  function getTypeColor() { return currentType?.color || '#fff'; }
  function getPos() { return { x: posX, y: posY }; }

  return { start, stop, tick, draw, updateCursor, setRadius, getTypeName, getTypeColor, getPos };
})();
