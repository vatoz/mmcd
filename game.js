// ── game.js ────────────────────────────────────────────────────────────────
// Main game loop. Orchestrates City, Disaster, Events, Meta, UI.

const Game = (() => {
  // ── Canvas & context ───────────────────────────────────────────────────
  let canvas, ctx;
  let W, H;

  // ── Run state ──────────────────────────────────────────────────────────
  let running = false;
  let timeLeft = 0;
  let score = 0;
  let lastTimestamp = 0;

  // Applied effects for this run
  let runEffects = {};

  // Hidden metrics for this run
  let runMetrics = { DESTRUCTION: 0, PROSPERITY: 0, CHAOS: 0 };

  // Disaster name (for HUD)
  let disasterName = '';

  // Particles (floating score numbers)
  let particles = [];

  // ── Init ───────────────────────────────────────────────────────────────
  function init() {
    canvas = document.getElementById('game-canvas');
    ctx = canvas.getContext('2d');

    resize();
    window.addEventListener('resize', resize);

    Meta.load();
    UI.init();

    // Mouse tracking
    canvas.addEventListener('mousemove', e => {
      const rect = canvas.getBoundingClientRect();
      Disaster.updateCursor(e.clientX - rect.left, e.clientY - rect.top);
    });

    // Show meta screen first
    UI.renderMeta(startRun);
  }

  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }

  // ── Start run ──────────────────────────────────────────────────────────
  function startRun() {
    runEffects = Meta.getRunEffects();
    runMetrics = { DESTRUCTION: 0, PROSPERITY: 0, CHAOS: 0 };
    score = 0;
    particles = [];

    // Apply effects
    const runDuration = CONFIG.BASE_RUN_DURATION + (runEffects.runTime || 0);
    timeLeft = runDuration;

    // Patch CONFIG for this run — read by City, Disaster at their own tick/init
    CONFIG._seedCount      = CONFIG.CITY_SEED_COUNT + (runEffects.extraCells || 0) + Meta.getState().runCount;
    CONFIG._carCount       = CONFIG.CAR_COUNT + (runEffects.extraCars || 0);
    CONFIG._carSpeed       = CONFIG.CAR_SPEED * (1 + (runEffects.carSpeedMult || 0));
    CONFIG._growthInterval = CONFIG.GROWTH_INTERVAL + (runEffects.growthInterval || 0);
    CONFIG._disasterLerp   = CONFIG.DISASTER_LERP_SPEED + (runEffects.disasterSpeed || 0);
    CONFIG._magnetStrength = CONFIG.DISASTER_MAGNET_STRENGTH + (runEffects.magnetStrength || 0);
    CONFIG._clockBonus     = CONFIG.TIME_BONUS_SECONDS + (runEffects.extraClockBonus || 0);
    CONFIG._bankMult       = CONFIG.INCOME_BOOST_MULTIPLIER * (1 + (runEffects.bankMultBoost || 0));
    CONFIG._rubbleBase     = Math.max(1000, 6000 - (runEffects.rubbleReduction || 0));
    CONFIG._initialFill    = 0.6 + (runEffects.initialFillBoost || 0);
    CONFIG._eventChance    = CONFIG.EVENT_CHANCE_PER_TICK + (runEffects.eventChance || 0);
    CONFIG._bankGrowthRate  = 1 + (runEffects.bankGrowthRate  || 0); // base 1/s + upgrades
    CONFIG._bankGrowthRange = 1 + (runEffects.bankGrowthRange || 0); // base 1 hop + upgrades
    CONFIG._unlockedBuildings = {
      autoservis:  !!runEffects.unlockAutoservis,
      bank:  !!runEffects.unlockBank,
      supermarket: !!runEffects.unlockSupermarket,
      lesopark:    !!runEffects.unlockLesopark,
    };
    CONFIG._mapType = Meta.getMapType();

    const mapSeed = Math.floor(Math.random() * 99999);

    // Init city
    City.init(canvas, mapSeed);

    // Init disaster
    disasterName = Disaster.start(W, H);
    const baseRadius = CONFIG.DISASTER_BASE_RADIUS + (runEffects.disasterRadius || 0);
    Disaster.setRadius(baseRadius);

    // Init events
    Events.init(
      (value) => {
        const mult = 1 + (runEffects.moneyMult || 0);
        score += Math.floor(value * mult);
        runMetrics.DESTRUCTION++;
        spawnParticle(`+${Math.floor(value * mult)}`);
      },
      (seconds) => {
        timeLeft += seconds;
        spawnParticle(`+${seconds}s ⏱`, '#44ffff');
      }
    );

    running = true;
    UI.showScreen('game');
    lastTimestamp = performance.now();
    requestAnimationFrame(loop);
  }

  // ── Main loop ──────────────────────────────────────────────────────────
  function loop(timestamp) {
    if (!running) return;

    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
    lastTimestamp = timestamp;

    update(dt);
    render();

    requestAnimationFrame(loop);
  }

  function update(dt) {
    timeLeft -= dt;
    if (timeLeft <= 0) {
      endRun();
      return;
    }

    City.tick(dt);

    // Disaster tick — get destroyed cells
    const destroyed = Disaster.tick(dt);
    for (const d of destroyed) {
      // Leprechaun steal: building value redirected to banks, not player
      if (d.tag === 'leprechaun_steal') {
        spawnParticle('→🏦', '#33ee44', d.cx, d.cy);
        runMetrics.DESTRUCTION++;
        continue;
      }

      let value = d.value;

      // Money multiplier from upgrades
      const mult = 1 + (runEffects.moneyMult || 0);

      // Tower type multiplier
      if (d.type === 'tower' && runEffects.towerMult) {
        value = Math.floor(value * (1 + runEffects.towerMult));
      }

      score += Math.floor(value * mult);
      runMetrics.DESTRUCTION++;

      if (d.timeBonus) {
        timeLeft += d.timeBonus;
        spawnParticle(`+${d.timeBonus}s ⏱`, '#44ffff', d.cx, d.cy);
      } else {
        spawnParticle(`+${Math.floor(value * mult)}`, '#ffcc00', d.cx, d.cy);
      }
    }

    // Prosperity metric: peak simultaneous building count
    const bCount = City.getBuildingCount();
    if (bCount > runMetrics.PROSPERITY) runMetrics.PROSPERITY = bCount;

    // Prosperity bonus (if unlocked): large cities give passive score
    if (runEffects.prosperityBonus && bCount >= 35) {
      score += Math.floor(bCount * 0.01 * dt);
    }

    // Events
    const eventLabel = Events.tick(dt, W, H);
    if (eventLabel) {
      UI.showEventBanner(eventLabel);
      runMetrics.CHAOS++;
    }

    // HUD
    UI.updateHUD(timeLeft, score, disasterName, runMetrics);
    UI.tickBanner(dt);

    // Particles
    for (const p of particles) {
      p.y -= 40 * dt;
      p.life -= dt;
    }
    particles = particles.filter(p => p.life > 0);
  }

  // ── Render ─────────────────────────────────────────────────────────────
  function render() {
    // Sea background
    ctx.fillStyle = '#06111e';
    ctx.fillRect(0, 0, W, H);

    _drawSea();
    City.draw(ctx, 1, 0, 0);
    _drawCitySeaBorder();
    Disaster.draw(ctx);
    Events.draw(ctx);
    drawParticles();
    drawCursor();
  }

  function _drawSea() {
    const t = Date.now() * 0.0004;
    ctx.save();

    // Animated wave lines across whole canvas
    for (let row = 0; row < 22; row++) {
      const yBase = (row / 22) * H;
      const phase = row * 0.71;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 5) {
        const y = yBase
          + Math.sin(x * 0.014 + t       + phase) * 4
          + Math.sin(x * 0.031 + t * 1.4 + phase) * 2;
        x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      const alpha = 0.10 + Math.sin(t * 0.9 + row) * 0.04;
      ctx.strokeStyle = `rgba(20,65,110,${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Radial vignette — deeper/darker toward corners
    const cx = W / 2, cy = H / 2;
    const vign = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.28, cx, cy, Math.max(W, H) * 0.72);
    vign.addColorStop(0, 'rgba(6,17,30,0)');
    vign.addColorStop(1, 'rgba(2,6,12,0.55)');
    ctx.fillStyle = vign;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
  }

  function _drawCitySeaBorder() {
    const cx = W / 2, cy = H / 2;
    const t = Date.now() * 0.0004;
    const pulse = 0.55 + Math.sin(t * 2.1) * 0.15;

    if (CONFIG._mapType === 'nyc') {
      const s  = Math.min(W, H);
      const mw = s * 0.34, mh = s * 0.86;
      const left = cx - mw / 2, top = cy - mh / 2;
      const pad = 22;
      // Gradient glow rect border (outer fill)
      ctx.save();
      ctx.shadowColor = 'rgba(25,90,180,0.5)';
      ctx.shadowBlur = 22;
      ctx.strokeStyle = `rgba(60,140,220,${pulse.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(left, top, mw, mh);
      ctx.restore();
    } else {
      const r = CONFIG._mapType === 'prague' ? Math.min(W, H) * 0.42 : Math.min(W, H) * 0.46;
      const grad = ctx.createRadialGradient(cx, cy, r - 18, cx, cy, r + 22);
      grad.addColorStop(0,   'rgba(15,60,130,0)');
      grad.addColorStop(0.45,'rgba(25,90,180,0.28)');
      grad.addColorStop(0.75,'rgba(10,40,90,0.55)');
      grad.addColorStop(1,   'rgba(6,17,30,0.82)');
      ctx.beginPath();
      ctx.arc(cx, cy, r + 22, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(60,140,220,${pulse.toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function drawParticles() {
    ctx.save();
    for (const p of particles) {
      ctx.globalAlpha = p.life;
      ctx.font = `bold ${p.size}px 'Share Tech Mono', monospace`;
      ctx.fillStyle = p.color;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.restore();
  }

  function drawCursor() {
    const pos = Disaster.getPos();
    // Draw a subtle reticle at cursor position (actual disaster position shown by disaster sprite)
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, CONFIG.DISASTER_BASE_RADIUS + (runEffects.disasterRadius || 0), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function spawnParticle(text, color = '#ffcc00', px, py) {
    const base = (px !== undefined) ? { x: px, y: py } : Disaster.getPos();
    particles.push({
      text,
      x: base.x + (Math.random() - 0.5) * 40,
      y: base.y - 10,
      color,
      life: 1.2,
      size: 13 + Math.random() * 4,
    });
  }

  // ── End run ────────────────────────────────────────────────────────────
  function endRun() {
    running = false;
    Disaster.stop();
    // Cash out accumulated bank values
    const mult = 1 + (runEffects.moneyMult || 0);
    const bankBonus = Math.floor(City.getTotalBankValue() * mult);
    score += bankBonus;
    Meta.endRun(score, runMetrics);
    UI.showRunOver(score, runMetrics, bankBonus, () => {
      UI.renderMeta(startRun);
    });
  }

  return { init };
})();

// ── Boot ───────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => Game.init());
