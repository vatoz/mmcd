// ── events.js ──────────────────────────────────────────────────────────────
// Random city events: meteor, flood, hurricane.
// Each event has: trigger(), draw(ctx, dt), isFinished()

const Events = (() => {
  let activeEvents = [];
  let onDestroy = null;    // callback(cellId, value)
  let onTimeBonus = null;  // callback(seconds)

  function init(destroyCb, timeBonusCb) {
    onDestroy = destroyCb;
    onTimeBonus = timeBonusCb;
    activeEvents = [];
  }

  function trySpawn(canvasW, canvasH) {
    if (Math.random() > (CONFIG._eventChance || CONFIG.EVENT_CHANCE_PER_TICK)) return null;
    const type = CONFIG.EVENTS[Math.floor(Math.random() * CONFIG.EVENTS.length)];
    return spawn(type, canvasW, canvasH);
  }

  function spawn(type, canvasW, canvasH) {
    let event;
    switch (type) {
      case 'meteor':  event = makeMeteor(canvasW, canvasH); break;
      case 'flood':   event = makeFlood(canvasW, canvasH); break;
      case 'hurricane': event = makeHurricane(canvasW, canvasH); break;
      default: return null;
    }
    activeEvents.push(event);
    return event.label;
  }

  // ── Meteor ─────────────────────────────────────────────────────────────
  function makeMeteor(W, H) {
    // Meteor falls from top at random x, destroys cells at impact
    const targetX = W * 0.2 + Math.random() * W * 0.6;
    const targetY = H * 0.2 + Math.random() * H * 0.6;
    const startX = targetX + (Math.random() - 0.5) * 200;
    const startY = -60;
    const speed = 400; // px/s
    const totalDist = Math.hypot(targetX - startX, targetY - startY);
    let t = 0;
    let done = false;

    return {
      label: '☄ METEORIT!',
      tick(dt) {
        if (done) return;
        t += dt * speed / totalDist;
        if (t >= 1) {
          t = 1;
          done = true;
          // Impact: destroy cells in radius
          const destroyed = City.destroyInRadius(targetX, targetY, 50, 1.0);
          for (const d of destroyed) {
            onDestroy && onDestroy(d.value);
          }
        }
      },
      draw(ctx) {
        const x = startX + (targetX - startX) * t;
        const y = startY + (targetY - startY) * t;
        // Tail
        ctx.save();
        const angle = Math.atan2(targetY - startY, targetX - startX);
        const tailLen = 60 * (1 - t * 0.5);
        const grd = ctx.createLinearGradient(
          x - Math.cos(angle) * tailLen, y - Math.sin(angle) * tailLen, x, y
        );
        grd.addColorStop(0, 'rgba(255,200,50,0)');
        grd.addColorStop(1, 'rgba(255,100,50,0.9)');
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(angle) * tailLen, y - Math.sin(angle) * tailLen);
        ctx.lineTo(x, y);
        ctx.strokeStyle = grd;
        ctx.lineWidth = 6;
        ctx.stroke();
        // Rock
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#ff8833';
        ctx.fill();
        ctx.restore();

        // Impact flash
        if (done) {
          ctx.beginPath();
          ctx.arc(targetX, targetY, 60, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,200,50,0.3)';
          ctx.fill();
        }
      },
      isFinished() { return done; },
    };
  }

  // ── Flood ──────────────────────────────────────────────────────────────
  function makeFlood(W, H) {
    // Blue wave sweeps from one side, damages cells it passes over
    const fromLeft = Math.random() < 0.5;
    let waveX = fromLeft ? -30 : W + 30;
    const dir = fromLeft ? 1 : -1;
    const speed = 120; // px/s
    let elapsed = 0;
    const duration = W / speed + 1;
    const affected = new Set();

    return {
      label: '🌊 ZÁPLAVY!',
      tick(dt) {
        waveX += dir * speed * dt;
        elapsed += dt;
        // Damage cells the wave front is passing through
        if (City.cells) {
          for (let i = 0; i < City.cells.length; i++) {
            const c = City.cells[i];
            const passed = fromLeft ? c.cx < waveX : c.cx > waveX;
            if (passed && !affected.has(i) && City.buildings[i] !== null) {
              affected.add(i);
              if (Math.random() < 0.45) {
                const destroyed = City.destroyInRadius(c.cx, c.cy, 5, 1.0);
                for (const d of destroyed) onDestroy && onDestroy(d.value);
              }
            }
          }
        }
      },
      draw(ctx) {
        // Wave front
        const waveWidth = 40;
        const grd = ctx.createLinearGradient(
          waveX - waveWidth * dir, 0, waveX, 0
        );
        grd.addColorStop(0, 'rgba(50,150,255,0)');
        grd.addColorStop(1, 'rgba(50,150,255,0.35)');
        ctx.fillStyle = grd;
        ctx.fillRect(
          fromLeft ? waveX - waveWidth : waveX,
          0,
          waveWidth * dir,
          H
        );
        // Crest line
        ctx.beginPath();
        for (let y = 0; y <= H; y += 8) {
          const wx = waveX + Math.sin(y * 0.05 + elapsed * 5) * 6;
          y === 0 ? ctx.moveTo(wx, y) : ctx.lineTo(wx, y);
        }
        ctx.strokeStyle = 'rgba(100,200,255,0.8)';
        ctx.lineWidth = 3;
        ctx.stroke();
      },
      isFinished() { return elapsed > duration; },
    };
  }

  // ── Hurricane ─────────────────────────────────────────────────────────
  function makeHurricane(W, H) {
    // Large slow spinning vortex that drifts across the map
    const cx = Math.random() * W, cy = Math.random() * H;
    const vx = (Math.random() - 0.5) * 40;
    const vy = (Math.random() - 0.5) * 40;
    let x = cx, y = cy;
    let angle = 0;
    let elapsed = 0;
    const duration = 6;
    const radius = 80;

    return {
      label: '🌀 HURIKÁN!',
      tick(dt) {
        x += vx * dt;
        y += vy * dt;
        angle += dt * 2;
        elapsed += dt;
        const destroyed = City.destroyInRadius(x, y, radius * 0.6, 0.3 * dt * 3);
        for (const d of destroyed) onDestroy && onDestroy(d.value);
      },
      draw(ctx) {
        // Spiral rings
        for (let ring = 4; ring >= 0; ring--) {
          const r = radius * (ring / 4);
          const alpha = 0.1 + (4 - ring) * 0.08;
          ctx.beginPath();
          const pts = 60;
          for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2 + angle * (ring % 2 === 0 ? 1 : -1.3);
            const wobble = Math.sin(a * 4 + angle * 2) * r * 0.1;
            const px = x + (r + wobble) * Math.cos(a);
            const py = y + (r + wobble) * Math.sin(a);
            i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(80,140,255,${alpha})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(80,140,255,0.6)';
        ctx.fill();
      },
      isFinished() { return elapsed > duration; },
    };
  }

  // ── Update & Draw ──────────────────────────────────────────────────────
  function tick(dt, canvasW, canvasH) {
    // Spawn
    const label = trySpawn(canvasW, canvasH);

    // Update all active
    for (const e of activeEvents) e.tick(dt);

    // Remove finished
    const count = activeEvents.length;
    activeEvents = activeEvents.filter(e => !e.isFinished());

    return label;
  }

  function draw(ctx) {
    for (const e of activeEvents) e.draw(ctx);
  }

  return { init, tick, draw, spawn };
})();
