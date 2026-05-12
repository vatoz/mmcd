// ── ui.js ──────────────────────────────────────────────────────────────────
// Screen transitions, HUD, upgrade tree, event banners.

const UI = (() => {
  let screens = {};
  let elements = {};
  let eventBannerTimer = 0;

  function init() {
    screens = {
      meta: document.getElementById('meta-screen'),
      game: document.getElementById('game-screen'),
      runover: document.getElementById('runover-screen'),
    };
    elements = {
      metaMoney: document.getElementById('meta-money'),
      metaRun: document.getElementById('meta-run'),
      metaBest: document.getElementById('meta-best'),
      upgradeTree: document.getElementById('upgrade-tree'),
      startBtn: document.getElementById('start-btn'),
      hudTime: document.getElementById('hud-time'),
      hudScore: document.getElementById('hud-score'),
      hudDisaster: document.getElementById('hud-disaster-name'),
      hudMetrics: document.getElementById('hud-hidden-metrics'),
      eventBanner: document.getElementById('event-banner'),
      runoverTitle: document.getElementById('runover-title'),
      runoverStats: document.getElementById('runover-stats'),
      continueBtn: document.getElementById('continue-btn'),
    };
  }

  // ── Screen management ──────────────────────────────────────────────────
  function showScreen(name) {
    for (const [k, el] of Object.entries(screens)) {
      el.classList.toggle('active', k === name);
    }
  }

  // ── Meta screen ────────────────────────────────────────────────────────
  function renderMeta(onStart) {
    const s = Meta.getState();
    elements.metaMoney.textContent = s.money;
    elements.metaRun.textContent = s.runCount;
    elements.metaBest.textContent = s.bestScore;

    // Build upgrade tree: available (unlocked, unpurchased) by category; purchased at end
    elements.upgradeTree.innerHTML = '';
    const upgrades = Meta.getVisibleUpgrades();

    const owned = [];
    const catMap = {};
    const catOrder = [];

    for (const upg of upgrades) {
      if (s.ownedUpgrades.includes(upg.id)) { owned.push(upg); continue; }
      // Skip upgrades whose prerequisite isn't met yet
      const hasReq = !upg.requires || s.ownedUpgrades.includes(upg.requires);
      if (!hasReq) continue;
      const cat = upg.cat || 'OSTATNÍ';
      if (!catMap[cat]) { catMap[cat] = []; catOrder.push(cat); }
      catMap[cat].push(upg);
    }

    // Available upgrades grouped by category
    for (const cat of catOrder) {
      const section = document.createElement('div');
      section.className = 'upg-category';
      const header = document.createElement('div');
      header.className = 'upg-cat-header';
      header.textContent = cat;
      section.appendChild(header);
      const grid = document.createElement('div');
      grid.className = 'upg-cat-cards';

      for (const upg of catMap[cat]) {
        const affordable = s.money >= upg.cost || upg.isReset;
        const card = document.createElement('div');
        card.className = 'upgrade-card' +
          (upg.isReset ? ' reset-card' : '') +
          (!affordable ? ' unaffordable' : '');
        card.innerHTML = `
          <div class="upg-name">${upg.name}</div>
          <div class="upg-desc">${upg.desc}</div>
          <div class="upg-cost">💰 ${upg.cost}</div>
        `;
        card.addEventListener('click', () => {
          if (upg.isReset) {
            if (confirm('Opravdu chceš smazat veškerý progres a začít od nuly?')) {
              Meta.resetAll();
              onStart();
            }
            return;
          }
          if (Meta.buy(upg.id)) renderMeta(onStart);
        });
        grid.appendChild(card);
      }
      section.appendChild(grid);
      elements.upgradeTree.appendChild(section);
    }

    // Purchased upgrades — compact section at the bottom
    if (owned.length > 0) {
      const section = document.createElement('div');
      section.className = 'upg-category';
      const header = document.createElement('div');
      header.className = 'upg-cat-header upg-cat-owned';
      header.textContent = `ZAKOUPENO (${owned.length})`;
      section.appendChild(header);
      const grid = document.createElement('div');
      grid.className = 'upg-cat-cards';
      for (const upg of owned) {
        const card = document.createElement('div');
        card.className = 'upgrade-card owned';
        card.innerHTML = `
          <div class="upg-name">${upg.name}</div>
          <div class="upg-desc">${upg.desc}</div>
          <div class="upg-owned-badge">✓</div>
        `;
        grid.appendChild(card);
      }
      section.appendChild(grid);
      elements.upgradeTree.appendChild(section);
    }

    // Map selector
    const mapSel = document.getElementById('map-selector');
    if (mapSel) {
      const currentMap = Meta.getMapType();
      const maps = [
        { id: 'circle', label: '● KRUH' },
        { id: 'nyc',    label: '▬ NEW YORK' },
        { id: 'prague', label: '♦ PRAHA' },
      ];
      mapSel.innerHTML = '<span class="map-sel-label">TVAR MAPY:</span>';
      for (const m of maps) {
        const btn = document.createElement('button');
        btn.className = 'map-sel-btn' + (currentMap === m.id ? ' active' : '');
        btn.textContent = m.label;
        btn.addEventListener('click', () => {
          Meta.setMapType(m.id);
          renderMeta(onStart);
        });
        mapSel.appendChild(btn);
      }
    }

    elements.startBtn.onclick = onStart;
    showScreen('meta');
  }

  // ── HUD ───────────────────────────────────────────────────────────────
  function updateHUD(timeLeft, score, disasterName, runMetrics) {
    elements.hudTime.textContent = Math.ceil(timeLeft);
    elements.hudScore.textContent = score;
    elements.hudDisaster.textContent = disasterName;

    // Show a subset of hidden metrics as cryptic symbols (hinted but not named)
    elements.hudMetrics.innerHTML =
      `<span title="Destruction">☠ ${runMetrics.DESTRUCTION || 0}</span>` +
      `<span title="Prosperity">⚡ ${runMetrics.PROSPERITY || 0}</span>` +
      `<span title="Chaos">🌀 ${runMetrics.CHAOS || 0}</span>`;
  }

  // ── Event banner ───────────────────────────────────────────────────────
  function showEventBanner(label, duration = 2.5) {
    elements.eventBanner.textContent = label;
    elements.eventBanner.classList.add('visible');
    eventBannerTimer = duration;
  }

  function tickBanner(dt) {
    if (eventBannerTimer > 0) {
      eventBannerTimer -= dt;
      if (eventBannerTimer <= 0) {
        elements.eventBanner.classList.remove('visible');
      }
    }
  }

  // ── Run over screen ────────────────────────────────────────────────────
  function showRunOver(score, runMetrics, bankBonus, onContinue) {
    const bankLine = bankBonus > 0
      ? `<div>BANKOVNÍ BONUS: <strong>+${bankBonus}</strong></div>`
      : '';
    elements.runoverStats.innerHTML = `
      <div>SKÓRE: <strong>${score}</strong></div>
      ${bankLine}
      <div>BUDOV ZBOŘENO: <strong>${runMetrics.DESTRUCTION}</strong></div>
      <div>VRCHOL MĚSTA: <strong>${runMetrics.PROSPERITY}</strong></div>
      <div>EVENTY: <strong>${runMetrics.CHAOS}</strong></div>
    `;
    elements.continueBtn.onclick = onContinue;
    // Keep game screen visible — runover is an overlay on top of the frozen canvas
    screens.runover.classList.add('active');
  }

  return {
    init, showScreen,
    renderMeta, updateHUD,
    showEventBanner, tickBanner,
    showRunOver,
  };
})();
