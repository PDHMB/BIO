(() => {
  "use strict";

  const WIDTH = 900;
  const HEIGHT = 650;
  const CELL = 50;
  const COLUMNS = 18;
  const ROWS = 13;
  const HIGH_SCORE_KEY = "datadash-high-score";
  const ACHIEVEMENT_KEY = "datadash-achievements";
  const ASSET_TYPES = [
    { icon: "📄", name: "CSV", points: 100, color: "#43d9ff" },
    { icon: "📗", name: "Excel", points: 120, color: "#3ddc97" },
    { icon: "📊", name: "Power BI", points: 150, color: "#ffd166" },
    { icon: "🐍", name: "Python", points: 130, color: "#438bff" },
    { icon: "🗄", name: "SQL", points: 160, color: "#b07cff" },
    { icon: "⚙️", name: "ETL", points: 140, color: "#ff9f43" }
  ];
  const POWERUPS = [
    { name: "Data Quality Shield", icon: "🛡", color: "#3ddc97", duration: 9000 },
    { name: "SQL Speed Boost", icon: "⚡", color: "#ffd166", duration: 7000 },
    { name: "Python Auto Collect", icon: "🐍", color: "#438bff", duration: 8000 }
  ];
  const ENEMY_NAMES = ["Missing Values", "Duplicate Records", "Dirty Data", "Broken ETL Pipeline"];
  const MAZE = [
    "111111111111111111",
    "100000100000000001",
    "101110101111011101",
    "100010100000010001",
    "110010111011110101",
    "100000001000000101",
    "101111101111011101",
    "100000100000010001",
    "101110111011110101",
    "100010000010000001",
    "101011111110111101",
    "100000000000000001",
    "111111111111111111"
  ];

  const canvas = document.querySelector("#game-canvas");
  const context = canvas.getContext("2d");
  const elements = {
    score: document.querySelector("#score"),
    highScore: document.querySelector("#high-score"),
    level: document.querySelector("#level"),
    lives: document.querySelector("#lives"),
    assetStatus: document.querySelector("#asset-status"),
    powerStatus: document.querySelector("#power-status"),
    overlay: document.querySelector("#game-overlay"),
    overlayTitle: document.querySelector("#overlay-title"),
    overlayMessage: document.querySelector("#overlay-message"),
    overlayKicker: document.querySelector("#overlay-kicker"),
    overlayButton: document.querySelector("#overlay-button"),
    pauseButton: document.querySelector("#pause-button"),
    banner: document.querySelector("#level-banner"),
    achievements: document.querySelector("#achievements"),
    wrap: document.querySelector("#canvas-wrap"),
    confetti: document.querySelector("#confetti"),
    helpModal: document.querySelector("#help-modal"),
    dailyButton: document.querySelector("#daily-button"),
    soundButton: document.querySelector("#sound-button")
  };

  let player;
  let enemies = [];
  let assets = [];
  let powerups = [];
  let particles = [];
  let floaters = [];
  let score = 0;
  let level = 1;
  let lives = 3;
  let running = false;
  let paused = false;
  let gameOver = false;
  let invulnerableUntil = 0;
  let activePower = null;
  let powerUntil = 0;
  let collected = 0;
  let daily = false;
  let soundEnabled = false;
  let audioContext = null;
  let lastTime = 0;
  let keys = new Set();
  let animationId = 0;

  function track(name, data = {}) {
    window.gtag?.("event", name, { game_name: "DataDash", ...data });
  }

  function todayKey() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function seededRandom(text) {
    let state = [...text].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 2166136261);
    return () => {
      state += 0x6D2B79F5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function readNumber(key, fallback = 0) {
    try {
      return Number(localStorage.getItem(key)) || fallback;
    } catch {
      return fallback;
    }
  }

  function isOpen(column, row) {
    return column >= 0 && column < COLUMNS && row >= 0 && row < ROWS && MAZE[row][column] === "0";
  }

  function openCells(random = Math.random) {
    const cells = [];
    for (let row = 0; row < ROWS; row += 1) {
      for (let column = 0; column < COLUMNS; column += 1) {
        if (isOpen(column, row) && !(column === 1 && row === 1)) cells.push({ column, row });
      }
    }
    for (let index = cells.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1));
      [cells[index], cells[swap]] = [cells[swap], cells[index]];
    }
    return cells;
  }

  function worldPosition(cell) {
    return { x: cell.column * CELL + CELL / 2, y: cell.row * CELL + CELL / 2, column: cell.column, row: cell.row };
  }

  function createActor(cell, speed) {
    return {
      ...worldPosition(cell),
      radius: 15,
      speed,
      direction: { x: 0, y: 0 },
      nextDirection: { x: 0, y: 0 }
    };
  }

  function setupLevel() {
    const random = daily ? seededRandom(`DataDash-${todayKey()}-${level}`) : Math.random;
    const cells = openCells(random);
    player = createActor({ column: 1, row: 1 }, 145 + level * 5);
    assets = cells.slice(0, Math.min(12 + level * 2, 42)).map((cell, index) => ({
      ...worldPosition(cell),
      type: ASSET_TYPES[index % ASSET_TYPES.length],
      collected: false,
      pulse: random() * Math.PI * 2
    }));
    collected = 0;
    const enemyCount = Math.min(2 + Math.floor(level / 2), 6);
    enemies = Array.from({ length: enemyCount }, (_, index) => ({
      ...createActor(cells[cells.length - 1 - index], 78 + level * 9 + index * 4),
      name: ENEMY_NAMES[index % ENEMY_NAMES.length],
      color: ["#ff5c75", "#b07cff", "#ff9f43", "#3ddc97"][index % 4],
      changeAt: 0
    }));
    const powerCells = cells.slice(50, 53);
    powerups = powerCells.map((cell, index) => ({
      ...worldPosition(cell),
      type: POWERUPS[index % POWERUPS.length],
      active: true
    }));
    activePower = null;
    powerUntil = 0;
    invulnerableUntil = performance.now() + 1800;
    updateHud();
    showBanner(`LEVEL ${level}`);
  }

  function updateHud() {
    elements.score.textContent = score.toLocaleString();
    elements.highScore.textContent = readNumber(HIGH_SCORE_KEY).toLocaleString();
    elements.level.textContent = level;
    elements.lives.textContent = lives;
    elements.assetStatus.textContent = `${collected} / ${assets.length} assets`;
    elements.powerStatus.textContent = activePower
      ? `${activePower.icon} ${activePower.name}`
      : "No power-up";
  }

  function isWall(x, y, radius = 13) {
    const points = [
      [x - radius, y - radius], [x + radius, y - radius],
      [x - radius, y + radius], [x + radius, y + radius]
    ];
    return points.some(([pointX, pointY]) => !isOpen(Math.floor(pointX / CELL), Math.floor(pointY / CELL)));
  }

  function nearCentre(actor, tolerance = 7) {
    const column = Math.floor(actor.x / CELL);
    const row = Math.floor(actor.y / CELL);
    const centreX = column * CELL + CELL / 2;
    const centreY = row * CELL + CELL / 2;
    return Math.hypot(actor.x - centreX, actor.y - centreY) <= tolerance;
  }

  function snapToCentre(actor) {
    actor.x = Math.floor(actor.x / CELL) * CELL + CELL / 2;
    actor.y = Math.floor(actor.y / CELL) * CELL + CELL / 2;
  }

  function availableDirections(actor) {
    const directions = [
      { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }
    ];
    return directions.filter((direction) => {
      const column = Math.floor(actor.x / CELL) + direction.x;
      const row = Math.floor(actor.y / CELL) + direction.y;
      return isOpen(column, row);
    });
  }

  function moveActor(actor, delta, speedMultiplier = 1) {
    if (nearCentre(actor, Math.max(7, actor.speed * speedMultiplier * delta + 1))) {
      if (actor.nextDirection && !isWall(
        actor.x + actor.nextDirection.x * (actor.radius + 2),
        actor.y + actor.nextDirection.y * (actor.radius + 2)
      )) {
        const directionChanged = actor.direction.x !== actor.nextDirection.x
          || actor.direction.y !== actor.nextDirection.y;
        if (directionChanged) snapToCentre(actor);
        actor.direction = { ...actor.nextDirection };
      }
    }
    const nextX = actor.x + actor.direction.x * actor.speed * speedMultiplier * delta;
    const nextY = actor.y + actor.direction.y * actor.speed * speedMultiplier * delta;
    if (!isWall(nextX, actor.y)) actor.x = nextX;
    else actor.direction.x = 0;
    if (!isWall(actor.x, nextY)) actor.y = nextY;
    else actor.direction.y = 0;
  }

  function moveEnemy(enemy, delta, now) {
    if (nearCentre(enemy, Math.max(7, enemy.speed * delta + 1)) && now >= enemy.changeAt) {
      snapToCentre(enemy);
      const options = availableDirections(enemy).filter((direction) =>
        !(direction.x === -enemy.direction.x && direction.y === -enemy.direction.y)
      );
      const candidates = options.length ? options : availableDirections(enemy);
      const chase = Math.random() < Math.min(0.78, 0.45 + level * 0.035);
      if (chase) {
        candidates.sort((a, b) => {
          const scoreA = Math.hypot((enemy.x + a.x * CELL) - player.x, (enemy.y + a.y * CELL) - player.y);
          const scoreB = Math.hypot((enemy.x + b.x * CELL) - player.x, (enemy.y + b.y * CELL) - player.y);
          return scoreA - scoreB;
        });
        enemy.direction = candidates[0];
      } else {
        enemy.direction = candidates[Math.floor(Math.random() * candidates.length)] || { x: 0, y: 0 };
      }
      enemy.changeAt = now + 190;
    }
    moveActor(enemy, delta);
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function collectAssets(now) {
    assets.forEach((asset) => {
      if (asset.collected) return;
      const autoRange = activePower?.name === "Python Auto Collect" ? 70 : 24;
      if (distance(player, asset) < autoRange) {
        asset.collected = true;
        collected += 1;
        score += asset.type.points;
        burst(asset.x, asset.y, asset.type.color);
        floaters.push({ x: asset.x, y: asset.y, text: `+${asset.type.points}`, life: 900, color: asset.type.color });
        playTone(520);
        checkHighScore();
      }
    });
    powerups.forEach((powerup) => {
      if (!powerup.active || distance(player, powerup) > 25) return;
      powerup.active = false;
      activePower = powerup.type;
      powerUntil = now + powerup.type.duration;
      burst(powerup.x, powerup.y, powerup.type.color);
      showBanner(powerup.type.name);
      playTone(760);
    });
    if (collected === assets.length && running) completeLevel();
  }

  function checkCollisions(now) {
    if (now < invulnerableUntil) return;
    const enemy = enemies.find((candidate) => distance(player, candidate) < 28);
    if (!enemy) return;
    if (activePower?.name === "Data Quality Shield") {
      activePower = null;
      powerUntil = 0;
      invulnerableUntil = now + 2200;
      burst(player.x, player.y, "#3ddc97");
      showBanner("DATA QUALITY SHIELD");
      playTone(220);
      return;
    }
    lives -= 1;
    invulnerableUntil = now + 2400;
    elements.wrap.classList.remove("damage-flash");
    void elements.wrap.offsetWidth;
    elements.wrap.classList.add("damage-flash");
    burst(player.x, player.y, "#ff5c75", 30);
    playTone(110);
    updateHud();
    if (lives <= 0) {
      finishRun();
    } else {
      player = createActor({ column: 1, row: 1 }, 145 + level * 5);
      showBanner("DATA LOSS - KEEP MOVING");
    }
  }

  function update(delta, now) {
    if (!running || paused) return;
    if (activePower && now > powerUntil) {
      activePower = null;
      powerUntil = 0;
    }
    const speedMultiplier = activePower?.name === "SQL Speed Boost" ? 1.58 : 1;
    moveActor(player, delta, speedMultiplier);
    enemies.forEach((enemy) => moveEnemy(enemy, delta, now));
    collectAssets(now);
    checkCollisions(now);
    particles.forEach((particle) => {
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.life -= delta * 1000;
    });
    particles = particles.filter((particle) => particle.life > 0);
    floaters.forEach((floater) => {
      floater.y -= 28 * delta;
      floater.life -= delta * 1000;
    });
    floaters = floaters.filter((floater) => floater.life > 0);
    updateHud();
  }

  function drawMaze() {
    context.fillStyle = "#030914";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.strokeStyle = "rgba(67,217,255,.25)";
    context.lineWidth = 2;
    for (let row = 0; row < ROWS; row += 1) {
      for (let column = 0; column < COLUMNS; column += 1) {
        if (MAZE[row][column] !== "1") continue;
        const x = column * CELL;
        const y = row * CELL;
        context.fillStyle = "#102c49";
        context.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
        context.strokeRect(x + 4, y + 4, CELL - 8, CELL - 8);
      }
    }
  }

  function drawAsset(asset, now) {
    if (asset.collected) return;
    const scale = 1 + Math.sin(now / 220 + asset.pulse) * .08;
    context.save();
    context.translate(asset.x, asset.y);
    context.scale(scale, scale);
    context.shadowColor = asset.type.color;
    context.shadowBlur = 14;
    context.font = "25px Segoe UI Emoji";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(asset.type.icon, 0, 1);
    context.shadowBlur = 0;
    context.fillStyle = asset.type.color;
    context.font = "700 8px Segoe UI";
    context.fillText(asset.type.name.toUpperCase(), 0, 17);
    context.restore();
  }

  function drawPlayer(now) {
    if (now < invulnerableUntil && Math.floor(now / 120) % 2 === 0) return;
    context.save();
    context.translate(player.x, player.y);
    context.shadowColor = activePower?.color || "#43d9ff";
    context.shadowBlur = activePower ? 24 : 14;
    context.beginPath();
    context.arc(0, 0, 16, 0, Math.PI * 2);
    context.fillStyle = activePower?.color || "#43d9ff";
    context.fill();
    context.fillStyle = "#07111f";
    context.font = "800 13px Segoe UI";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("DA", 0, 1);
    if (player.direction.x || player.direction.y) {
      context.fillStyle = "#fff";
      context.beginPath();
      context.arc(player.direction.x * 7, player.direction.y * 7, 2.2, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  function drawEnemy(enemy, now) {
    const symbols = ["Ø", "≠", "⚠", "⛓"];
    const symbol = symbols[enemies.indexOf(enemy) % symbols.length];
    context.save();
    context.translate(enemy.x, enemy.y + Math.sin(now / 180 + enemy.x) * 1.5);
    context.shadowColor = enemy.color;
    context.shadowBlur = 16;
    context.fillStyle = enemy.color;
    context.beginPath();
    context.roundRect(-15, -15, 30, 30, 7);
    context.fill();
    context.shadowBlur = 0;
    context.strokeStyle = "rgba(255,255,255,.72)";
    context.lineWidth = 1.5;
    context.strokeRect(-11.5, -11.5, 23, 23);
    context.fillStyle = "#fff";
    context.font = "900 18px Segoe UI";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(symbol, 0, 0);
    context.fillStyle = "#ffb4bf";
    context.font = "700 7px Segoe UI";
    context.textAlign = "center";
    context.fillText("AVOID", 0, 25);
    context.restore();
  }

  function draw(now) {
    drawMaze();
    assets.forEach((asset) => drawAsset(asset, now));
    powerups.forEach((powerup) => {
      if (!powerup.active) return;
      context.save();
      context.translate(powerup.x, powerup.y);
      context.beginPath();
      context.arc(0, 0, 18 + Math.sin(now / 180) * 2, 0, Math.PI * 2);
      context.strokeStyle = powerup.type.color;
      context.lineWidth = 3;
      context.stroke();
      context.font = "22px Segoe UI Emoji";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(powerup.type.icon, 0, 1);
      context.shadowBlur = 0;
      context.fillStyle = powerup.type.color;
      context.font = "700 7px Segoe UI";
      context.fillText("POWER", 0, 28);
      context.restore();
    });
    enemies.forEach((enemy) => drawEnemy(enemy, now));
    if (player) drawPlayer(now);
    particles.forEach((particle) => {
      context.globalAlpha = Math.max(0, particle.life / 700);
      context.fillStyle = particle.color;
      context.fillRect(particle.x, particle.y, 4, 4);
    });
    context.globalAlpha = 1;
    floaters.forEach((floater) => {
      context.globalAlpha = Math.max(0, floater.life / 900);
      context.fillStyle = floater.color;
      context.font = "800 15px Segoe UI";
      context.textAlign = "center";
      context.fillText(floater.text, floater.x, floater.y);
    });
    context.globalAlpha = 1;
  }

  function burst(x, y, color, count = 18) {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 85;
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 500 + Math.random() * 250, color });
    }
  }

  function loop(now) {
    const delta = Math.min((now - lastTime) / 1000, 0.033);
    lastTime = now;
    update(delta, now);
    draw(now);
    animationId = requestAnimationFrame(loop);
  }

  function completeLevel() {
    running = false;
    score += 1000 * level;
    checkHighScore();
    unlock("level");
    showBanner(`DATASET COMPILED +${1000 * level}`);
    launchConfetti();
    playTone(720);
    elements.overlayKicker.textContent = `Level ${level} complete`;
    elements.overlayTitle.textContent = "Dataset Compiled!";
    elements.overlayMessage.textContent = `Every asset is collected. Bonus: ${(1000 * level).toLocaleString()} points.`;
    elements.overlayButton.textContent = "Next Level";
    elements.overlay.hidden = false;
    track("datadash_level_complete", { level, score });
  }

  function finishRun() {
    running = false;
    gameOver = true;
    unlock("survivor");
    elements.overlayKicker.textContent = "Data pipeline failed";
    elements.overlayTitle.textContent = "Run Ended";
    elements.overlayMessage.textContent = `Final score: ${score.toLocaleString()}. The data chaos got through.`;
    elements.overlayButton.textContent = "Restart";
    elements.overlay.hidden = false;
    track("datadash_game_over", { level, score });
  }

  function checkHighScore() {
    if (score <= readNumber(HIGH_SCORE_KEY)) return;
    localStorage.setItem(HIGH_SCORE_KEY, String(score));
    unlock("score");
  }

  function unlock(id) {
    let achievements;
    try {
      achievements = new Set(JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY)) || []);
    } catch {
      achievements = new Set();
    }
    achievements.add(id);
    localStorage.setItem(ACHIEVEMENT_KEY, JSON.stringify([...achievements]));
    renderAchievements();
  }

  function renderAchievements() {
    let unlocked = new Set();
    try {
      unlocked = new Set(JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY)) || []);
    } catch { /* Keep an empty achievement list. */ }
    const definitions = [
      ["level", "✓", "Clean dataset", "Complete a level"],
      ["score", "★", "Data star", "Set a high score"],
      ["survivor", "⚡", "Pipeline survivor", "Finish a complete run"],
      ["daily", "◷", "Daily analyst", "Start a daily challenge"]
    ];
    elements.achievements.replaceChildren();
    definitions.forEach(([id, icon, title, description]) => {
      const row = document.createElement("div");
      row.className = `achievement${unlocked.has(id) ? " unlocked" : ""}`;
      row.innerHTML = `<i>${icon}</i><span><strong>${title}</strong>${description}</span>`;
      elements.achievements.append(row);
    });
  }

  function startGame(resetScore = true) {
    if (resetScore) {
      score = 0;
      level = 1;
      lives = 3;
      gameOver = false;
    }
    paused = false;
    running = true;
    elements.overlay.hidden = true;
    elements.pauseButton.textContent = "Pause";
    setupLevel();
    lastTime = performance.now();
    track("datadash_start", { daily, level });
  }

  function setDirection(direction) {
    if (!player || !running || paused) return;
    const requested = {
      up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
      left: { x: -1, y: 0 }, right: { x: 1, y: 0 }
    }[direction];
    if (!requested) return;
    player.nextDirection = requested;
    // Apply immediately when the player is in an open corridor. Otherwise retain
    // the request until the next tile centre, like a classic arcade game.
    const lookAhead = CELL / 3;
    if (!isWall(player.x + requested.x * lookAhead, player.y + requested.y * lookAhead)) {
      player.direction = { ...requested };
    }
  }

  function resumeForInput() {
    if (!elements.helpModal.hidden || gameOver || !running) return;
    if (paused) {
      paused = false;
      elements.overlay.hidden = true;
      elements.pauseButton.textContent = "Pause";
      lastTime = performance.now();
    }
  }

  function showBanner(text) {
    elements.banner.textContent = text;
    elements.banner.classList.remove("show");
    void elements.banner.offsetWidth;
    elements.banner.classList.add("show");
  }

  function playTone(frequency) {
    if (!soundEnabled) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.035, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .12);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + .13);
    } catch (error) {
      console.warn("DataDash sound unavailable.", error);
    }
  }

  function launchConfetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = elements.confetti;
    const ctx = canvas.getContext("2d");
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    ctx.scale(ratio, ratio);
    const colors = ["#43d9ff", "#3ddc97", "#ffd166", "#b07cff", "#ff5c75"];
    const pieces = Array.from({ length: 140 }, () => ({ x: Math.random() * innerWidth, y: -Math.random() * 220, v: 2 + Math.random() * 4, drift: -1.5 + Math.random() * 3, c: colors[Math.floor(Math.random() * colors.length)], r: Math.random() * Math.PI }));
    const start = performance.now();
    function frame(now) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      pieces.forEach((piece) => {
        piece.y += piece.v;
        piece.x += piece.drift;
        piece.r += .07;
        ctx.save();
        ctx.translate(piece.x, piece.y);
        ctx.rotate(piece.r);
        ctx.fillStyle = piece.c;
        ctx.fillRect(-4, -5, 8, 10);
        ctx.restore();
      });
      if (now - start < 2800) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, innerWidth, innerHeight);
    }
    requestAnimationFrame(frame);
  }

  document.addEventListener("keydown", (event) => {
    if (!elements.helpModal.hidden) return;
    const directions = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right" };
    if (directions[event.key]) {
      event.preventDefault();
      keys.add(event.key);
      resumeForInput();
      setDirection(directions[event.key]);
    }
  });
  document.addEventListener("keyup", (event) => keys.delete(event.key));
  document.querySelectorAll("[data-direction]").forEach((button) => {
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      resumeForInput();
      setDirection(button.dataset.direction);
    });
  });
  elements.pauseButton.addEventListener("click", () => {
    if (gameOver || !running) return;
    paused = !paused;
    elements.pauseButton.textContent = paused ? "Resume" : "Pause";
    elements.overlayKicker.textContent = "Run paused";
    elements.overlayTitle.textContent = "Data pipeline paused";
    elements.overlayMessage.textContent = "Take a breath. Your data is waiting.";
    elements.overlayButton.textContent = "Continue";
    elements.overlay.hidden = !paused;
  });
  elements.overlayButton.addEventListener("click", () => {
    if (gameOver) startGame(true);
    else if (!running) {
      level += 1;
      startGame(false);
    } else {
      paused = false;
      elements.overlay.hidden = true;
      elements.pauseButton.textContent = "Pause";
    }
  });
  document.querySelector("#restart-button").addEventListener("click", () => startGame(true));
  elements.dailyButton.addEventListener("click", () => {
    daily = !daily;
    elements.dailyButton.setAttribute("aria-pressed", String(daily));
    if (daily) unlock("daily");
    startGame(true);
  });
  elements.soundButton.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    elements.soundButton.setAttribute("aria-pressed", String(soundEnabled));
    elements.soundButton.setAttribute("aria-label", soundEnabled ? "Turn sound off" : "Turn sound on");
    playTone(520);
  });
  document.querySelector("#help-button").addEventListener("click", () => elements.helpModal.hidden = false);
  document.querySelector("#help-button").addEventListener("click", () => paused = true);
  document.querySelector("#start-button").addEventListener("click", () => {
    elements.helpModal.hidden = true;
    paused = false;
    lastTime = performance.now();
  });
  document.querySelector("[data-close-modal]").addEventListener("click", () => {
    elements.helpModal.hidden = true;
    paused = false;
    lastTime = performance.now();
  });
  elements.helpModal.addEventListener("click", (event) => {
    if (event.target === elements.helpModal) {
      elements.helpModal.hidden = true;
      paused = false;
      lastTime = performance.now();
    }
  });

  renderAchievements();
  startGame(true);
  elements.helpModal.hidden = false;
  paused = true;
  cancelAnimationFrame(animationId);
  lastTime = performance.now();
  animationId = requestAnimationFrame(loop);
})();
