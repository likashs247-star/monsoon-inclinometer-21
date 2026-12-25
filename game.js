(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // UI elements
  const hud = document.getElementById("hud");
  const controls = document.getElementById("controls");
  const titleScreen = document.getElementById("titleScreen");
  const pauseScreen = document.getElementById("pauseScreen");
  const gameOverScreen = document.getElementById("gameOverScreen");

  const scoreVal = document.getElementById("scoreVal");
  const multVal = document.getElementById("multVal");
  const tiltVal = document.getElementById("tiltVal");
  const phaseVal = document.getElementById("phaseVal");
  const pressureBar = document.getElementById("pressureBar");
  const pressureVal = document.getElementById("pressureVal");
  const bestVal = document.getElementById("bestVal");
  const titleBest = document.getElementById("titleBest");

  const muteBtn = document.getElementById("muteBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const startBtn = document.getElementById("startBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  const restartFromPauseBtn = document.getElementById("restartFromPauseBtn");
  const retryBtn = document.getElementById("retryBtn");

  const leftBtn = document.getElementById("leftBtn");
  const rightBtn = document.getElementById("rightBtn");
  const drainBtn = document.getElementById("drainBtn");
  const drainCd = document.getElementById("drainCd");

  const failReasonEl = document.getElementById("failReason");
  const finalScoreEl = document.getElementById("finalScore");
  const finalBestEl = document.getElementById("finalBest");
  const finalPhaseEl = document.getElementById("finalPhase");
  const finalTimeEl = document.getElementById("finalTime");

  const STORAGE_KEY = "monsoon_inclinometer_best_v1";
  let bestScore = Number(localStorage.getItem(STORAGE_KEY) || 0);
  titleBest.textContent = bestScore.toLocaleString();
  bestVal.textContent = bestScore.toLocaleString();

  // Viewport sizing
  let width = 1280;
  let height = 720;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  // Procedural Web Audio (monsoon rain bed + pump hiss + thunder + alarm)
  let audioCtx = null;
  let rainGain = null;
  let muted = false;

  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();

    // Soft filtered noise for rain
    const bufferSize = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.45;
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1100;
    filter.Q.value = 0.7;

    rainGain = audioCtx.createGain();
    rainGain.gain.value = muted ? 0 : 0.04;

    noise.connect(filter);
    filter.connect(rainGain);
    rainGain.connect(audioCtx.destination);
    noise.start();
  }

  function playTone(freq, duration, type = "triangle", volume = 0.08) {
    if (muted || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, audioCtx.currentTime + duration);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function toggleMute() {
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
    if (rainGain && audioCtx) {
      rainGain.gain.setTargetAtTime(muted ? 0 : 0.05, audioCtx.currentTime, 0.08);
    }
  }
  muteBtn.addEventListener("click", () => {
    ensureAudio();
    toggleMute();
  });

  // Monsoon phases
  const PHASES = [
    { name: "DRIZZLE", rainRate: 140, windBase: 8, gustAmp: 9, satRate: 2.8, bandHalf: 9.5 },
    { name: "STEADY RAIN", rainRate: 220, windBase: 14, gustAmp: 15, satRate: 4.1, bandHalf: 8.5 },
    { name: "CROSSWIND SQUALL", rainRate: 300, windBase: 22, gustAmp: 22, satRate: 5.2, bandHalf: 7.5 },
    { name: "CLOUDBURST", rainRate: 380, windBase: 28, gustAmp: 28, satRate: 6.4, bandHalf: 6.8 },
    { name: "EYE OF STORM", rainRate: 180, windBase: 18, gustAmp: 34, satRate: 3.6, bandHalf: 7.2 },
    { name: "SUPER TYPHOON", rainRate: 460, windBase: 36, gustAmp: 38, satRate: 7.6, bandHalf: 6.0 }
  ];

  // Game state
  let state = "title"; // "title" | "playing" | "paused" | "gameover"
  let timeElapsed = 0;
  let score = 0;
  let multiplier = 1.0;
  let phaseIndex = 0;
  let maxPhaseReached = 1;

  // Inclinometer physics (degrees)
  let tilt = 0; // -45 to +45
  let tiltVel = 0;
  let targetCenter = 0; // drifts slowly
  let bandHalf = 9.5;
  let pressure = 18; // 0 to 100
  let highPressureTimer = 0;
  let drainCooldown = 0;
  const DRAIN_MAX_CD = 4.2;

  // Storm state
  let wind = 0;
  let gustPhase = 0;
  let lightningAlpha = 0;
  let nextLightning = 5;
  let screenShake = 0;
  let drainPulse = 0;
  let alarmTimer = 0;

  // Input state
  const input = { left: false, right: false, jump: false, fine: false, mouseDown: false, mouseX: null };

  // Terrace operator character state (local coordinates relative to borehole pivot)
  const player = {
    x: -46,
    y: 0, // 0 = standing on terrace deck, negative = jumping upward
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true
  };
  const PLAYER_MIN_X = -150;
  const PLAYER_MAX_X = 110;
  const PLAYER_SPEED = 165;
  const PLAYER_ACCEL = 1100;
  const PLAYER_FRICTION = 9.5;
  const JUMP_VEL = -235;
  const GRAVITY = 680;
  let interactPrompt = "";
  let interactFlash = 0;

  // Movable loads traveling across the balancing platform
  const platformLoads = [];
  let nextLoadSpawn = 3.5;

  // Particles
  const raindrops = [];
  const splashes = [];
  const debris = [];

  function initRain() {
    raindrops.length = 0;
    for (let i = 0; i < 420; i++) {
      raindrops.push({
        x: Math.random() * width,
        y: Math.random() * height,
        len: 12 + Math.random() * 18,
        speed: 520 + Math.random() * 340,
        alpha: 0.18 + Math.random() * 0.42
      });
    }
  }
  initRain();

  function resetGame() {
    timeElapsed = 0;
    score = 0;
    multiplier = 1.0;
    phaseIndex = 0;
    maxPhaseReached = 1;
    tilt = (Math.random() - 0.5) * 4;
    tiltVel = 0;
    targetCenter = 0;
    bandHalf = PHASES[0].bandHalf;
    pressure = 18;
    highPressureTimer = 0;
    drainCooldown = 0;
    wind = 0;
    gustPhase = 0;
    lightningAlpha = 0;
    nextLightning = 4 + Math.random() * 5;
    screenShake = 0;
    drainPulse = 0;
    alarmTimer = 0;
    splashes.length = 0;
    debris.length = 0;
    input.left = false;
    input.right = false;
    input.jump = false;
    input.fine = false;
    input.mouseDown = false;
    input.mouseX = null;
    player.x = -46;
    player.y = 0;
    player.vx = 0;
    player.vy = 0;
    player.facing = 1;
    player.grounded = true;
    interactPrompt = "";
    interactFlash = 0;
    platformLoads.length = 0;
    nextLoadSpawn = 3.2;
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    state = "playing";
    titleScreen.classList.add("hidden");
    pauseScreen.classList.add("hidden");
    gameOverScreen.classList.add("hidden");
    hud.classList.remove("hidden");
    controls.classList.remove("hidden");
    if (rainGain && audioCtx && !muted) {
      rainGain.gain.setTargetAtTime(0.06, audioCtx.currentTime, 0.25);
    }
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      pauseScreen.classList.remove("hidden");
      if (rainGain && audioCtx) rainGain.gain.setTargetAtTime(0.015, audioCtx.currentTime, 0.15);
    } else if (state === "paused") {
      state = "playing";
      pauseScreen.classList.add("hidden");
      if (rainGain && audioCtx && !muted) rainGain.gain.setTargetAtTime(0.06, audioCtx.currentTime, 0.15);
    }
  }

  function triggerGameOver(reason) {
    state = "gameover";
    screenShake = 16;
    playTone(95, 0.65, "sawtooth", 0.14);

    // Spawn landslide debris
    const cx = width * 0.5;
    const cy = height * 0.68;
    for (let i = 0; i < 48; i++) {
      debris.push({
        x: cx + (Math.random() - 0.5) * width * 0.5,
        y: cy + (Math.random() - 0.5) * 40,
        vx: (Math.random() - 0.5) * 260 + (tilt > 0 ? 120 : -120),
        vy: -80 - Math.random() * 190,
        r: 3 + Math.random() * 7,
        color: i % 2 === 0 ? "#4f3e31" : "#6b5542"
      });
    }

    const finalScore = Math.floor(score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    bestVal.textContent = bestScore.toLocaleString();
    titleBest.textContent = bestScore.toLocaleString();

    failReasonEl.textContent = reason;
    finalScoreEl.textContent = finalScore.toLocaleString();
    finalBestEl.textContent = bestScore.toLocaleString();
    finalPhaseEl.textContent = String(maxPhaseReached);
    finalTimeEl.textContent = `${Math.floor(timeElapsed)}s`;

    hud.classList.add("hidden");
    controls.classList.add("hidden");
    gameOverScreen.classList.remove("hidden");
    if (rainGain && audioCtx) rainGain.gain.setTargetAtTime(0.02, audioCtx.currentTime, 0.3);
  }

  function activateDrain() {
    if (state !== "playing" || drainCooldown > 0) return;
    ensureAudio();
    pressure = Math.max(0, pressure - 28);
    drainCooldown = DRAIN_MAX_CD;
    drainPulse = 1.0;
    highPressureTimer = 0;
    // Slight stabilizing impulse
    tiltVel -= Math.sign(tilt) * 4.5;
    playTone(320, 0.28, "sine", 0.09);
  }

  // Event listeners
  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  restartFromPauseBtn.addEventListener("click", startGame);
  resumeBtn.addEventListener("click", togglePause);
  pauseBtn.addEventListener("click", togglePause);
  drainBtn.addEventListener("click", activateDrain);

  function bindHoldButton(btn, key) {
    const on = (e) => {
      e.preventDefault();
      input[key] = true;
      btn.classList.add("active");
    };
    const off = () => {
      input[key] = false;
      btn.classList.remove("active");
    };
    btn.addEventListener("pointerdown", on);
    window.addEventListener("pointerup", off);
    btn.addEventListener("pointercancel", off);
    btn.addEventListener("pointerleave", off);
  }
  bindHoldButton(leftBtn, "left");
  bindHoldButton(rightBtn, "right");

  function interactWithObject() {
    if (state !== "playing") return;
    // Near Sluice Gate wheel (x ≈ -18)
    if (Math.abs(player.x - (-18)) < 38) {
      activateDrain();
      interactFlash = 0.6;
      return;
    }
    // Near Weather Station Mast (x ≈ 0..24) — brief tilt stabilization
    if (Math.abs(player.x - 12) < 34) {
      ensureAudio();
      tiltVel *= 0.35;
      tilt *= 0.88;
      interactFlash = 0.6;
      playTone(440, 0.16, "triangle", 0.08);
    }
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      input.fine = true;
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      input.left = true;
      leftBtn.classList.add("active");
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      input.right = true;
      rightBtn.classList.add("active");
    } else if (e.code === "ArrowUp" || e.code === "KeyW") {
      if (state === "playing" && player.grounded) {
        player.vy = JUMP_VEL;
        player.grounded = false;
        playTone(260, 0.09, "sine", 0.05);
      }
    } else if (e.code === "KeyE") {
      interactWithObject();
    } else if (e.code === "Space") {
      e.preventDefault();
      if (state === "title") startGame();
      else if (state === "gameover") startGame();
      else activateDrain();
    } else if (e.code === "KeyP") {
      if (state === "playing" || state === "paused") togglePause();
    }
  });

  // Mouse / pointer controls on canvas for smooth steering & interaction
  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = e.clientX - rect.left;
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (state !== "playing") return;
    const rect = canvas.getBoundingClientRect();
    input.mouseX = e.clientX - rect.left;
    if (e.button === 2) {
      if (player.grounded) {
        player.vy = JUMP_VEL;
        player.grounded = false;
        playTone(260, 0.09, "sine", 0.05);
      }
      return;
    }
    input.mouseDown = true;
    // Quick-click near center borehole/sluice to trigger interaction
    const relX = input.mouseX - width * 0.5;
    if (Math.abs(relX - (-18)) < 42 || Math.abs(relX - 12) < 36) {
      interactWithObject();
    }
  });
  window.addEventListener("pointerup", () => {
    input.mouseDown = false;
  });
  canvas.addEventListener("dblclick", () => {
    if (state === "playing" && player.grounded) {
      player.vy = JUMP_VEL;
      player.grounded = false;
      playTone(260, 0.09, "sine", 0.05);
    }
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  window.addEventListener("keyup", (e) => {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      input.fine = false;
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      input.left = false;
      leftBtn.classList.remove("active");
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      input.right = false;
      rightBtn.classList.remove("active");
    }
  });

  function updateHUD() {
    const p = PHASES[phaseIndex];
    scoreVal.textContent = Math.floor(score).toLocaleString();
    multVal.textContent = `${multiplier.toFixed(1)}×`;
    tiltVal.textContent = `${tilt >= 0 ? "+" : ""}${tilt.toFixed(1)}°`;
    phaseVal.textContent = `PHASE ${phaseIndex + 1} · ${p.name}`;
    pressureBar.style.width = `${Math.min(100, Math.max(0, pressure))}%`;
    pressureVal.textContent = `${Math.round(pressure)}%`;

    if (drainCooldown <= 0) {
      drainBtn.classList.add("ready");
      drainBtn.classList.remove("cooling");
      drainCd.textContent = "READY";
    } else {
      drainBtn.classList.remove("ready");
      drainBtn.classList.add("cooling");
      drainCd.textContent = `${drainCooldown.toFixed(1)}s`;
    }
  }

  function stepSimulation(dt) {
    // Rain & lightning animate even on title screen for atmosphere
    const p = PHASES[phaseIndex];
    gustPhase += dt * (0.7 + phaseIndex * 0.14);
    const ambientWind = Math.sin(gustPhase) * (p.windBase * 0.7) + Math.sin(gustPhase * 2.3) * (p.gustAmp * 0.55);
    wind += (ambientWind - wind) * Math.min(1, dt * 2.2);

    // Lightning
    nextLightning -= dt;
    if (nextLightning <= 0) {
      lightningAlpha = 0.55 + Math.random() * 0.3;
      nextLightning = (state === "playing" ? 4.5 : 8) + Math.random() * 6;
      if (state === "playing" && !muted) playTone(68, 0.45, "triangle", 0.08);
    }
    lightningAlpha = Math.max(0, lightningAlpha - dt * 2.4);
    screenShake = Math.max(0, screenShake - dt * 28);
    drainPulse = Math.max(0, drainPulse - dt * 2.4);

    // Update rain particles
    const activeCount = Math.min(raindrops.length, p.rainRate);
    for (let i = 0; i < activeCount; i++) {
      const r = raindrops[i];
      r.x += (wind * 5.2) * dt;
      r.y += r.speed * dt;
      if (r.y > height) {
        if (Math.random() < 0.25 && splashes.length < 70) {
          splashes.push({ x: r.x, y: height - 10 - Math.random() * 6, life: 0.22 });
        }
        r.y = -20 - Math.random() * 60;
        r.x = Math.random() * (width + 260) - 130;
      }
      if (r.x > width + 140) r.x -= width + 260;
      if (r.x < -140) r.x += width + 260;
    }

    for (let i = splashes.length - 1; i >= 0; i--) {
      splashes[i].life -= dt;
      if (splashes[i].life <= 0) splashes.splice(i, 1);
    }

    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.vy += 460 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y > height + 40) debris.splice(i, 1);
    }

    if (state !== "playing") return;

    // Update terrace operator with smooth acceleration & damping (keyboard + mouse)
    let moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (moveDir === 0 && input.mouseDown && input.mouseX !== null) {
      const targetLocalX = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, input.mouseX - width * 0.5));
      const diff = targetLocalX - player.x;
      if (Math.abs(diff) > 6) {
        moveDir = Math.max(-1, Math.min(1, diff / 45));
      }
    }

    if (Math.abs(moveDir) > 0.02) {
      player.vx += moveDir * PLAYER_ACCEL * dt;
      player.vx = Math.max(-PLAYER_SPEED, Math.min(PLAYER_SPEED, player.vx));
      player.facing = moveDir >= 0 ? 1 : -1;
    } else {
      player.vx *= Math.exp(-PLAYER_FRICTION * dt);
      if (Math.abs(player.vx) < 2) player.vx = 0;
    }

    player.x += player.vx * dt;
    if (player.x <= PLAYER_MIN_X) {
      player.x = PLAYER_MIN_X;
      player.vx = Math.max(0, player.vx);
    } else if (player.x >= PLAYER_MAX_X) {
      player.x = PLAYER_MAX_X;
      player.vx = Math.min(0, player.vx);
    }
    if (!player.grounded) {
      player.vy += GRAVITY * dt;
      player.y += player.vy * dt;
      if (player.y >= 0) {
        player.y = 0;
        player.vy = 0;
        player.grounded = true;
      }
    }
    interactFlash = Math.max(0, interactFlash - dt);
    if (Math.abs(player.x - (-18)) < 38) {
      interactPrompt = drainCooldown <= 0 ? "[E] DRAIN SLUICE" : "COOLING...";
    } else if (Math.abs(player.x - 12) < 34) {
      interactPrompt = "[E] STEADY MAST";
    } else {
      interactPrompt = "";
    }

    timeElapsed += dt;
    phaseIndex = Math.min(PHASES.length - 1, Math.floor(timeElapsed / 18));
    maxPhaseReached = Math.max(maxPhaseReached, phaseIndex + 1);
    bandHalf = p.bandHalf;

    // Slowly drift green calibration band
    targetCenter = Math.sin(timeElapsed * 0.32) * (10 + phaseIndex * 1.8) + Math.sin(timeElapsed * 0.13) * 6;

    // Pore water pressure rises with rainfall
    pressure = Math.min(100, pressure + p.satRate * dt);
    if (drainCooldown > 0) drainCooldown = Math.max(0, drainCooldown - dt);

    // Update movable loads traveling across the terrace-sluice platform
    nextLoadSpawn -= dt;
    if (nextLoadSpawn <= 0 && platformLoads.length < 2) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      platformLoads.push({
        x: dir > 0 ? -62 : 62,
        vx: dir * (24 + phaseIndex * 4 + Math.random() * 10),
        weight: 0.75 + Math.random() * 0.65,
        kind: Math.random() < 0.5 ? "sack" : "weight"
      });
      nextLoadSpawn = Math.max(3.6, 7.2 - phaseIndex * 0.6) + Math.random() * 2;
    }

    let loadTorque = 0;
    const isUnbalanced = Math.abs(tilt) >= 18;
    for (let i = platformLoads.length - 1; i >= 0; i--) {
      const ld = platformLoads[i];
      // Load Protection: engage safety wheel brakes when the platform becomes unbalanced
      ld.braked = isUnbalanced;
      if (!ld.braked) {
        ld.x += ld.vx * dt;
      } else {
        // Gently nudge away from outer edges so loads never fall off
        ld.x = Math.max(-54, Math.min(54, ld.x));
      }
      // Load applies torque proportional to its distance from the fulcrum
      loadTorque += (ld.x / 62) * ld.weight * 14;
      if (!ld.braked && (ld.x < -72 || ld.x > 72)) {
        platformLoads.splice(i, 1);
      }
    }

    // Slope physics: player position acts as a real counterweight + active brace torque + traveling loads
    const satFactor = 0.65 + (pressure / 100) * 1.45;
    const windTorque = wind * 0.58 * satFactor;
    const instability = tilt * (0.38 + (pressure / 100) * 0.52); // soil slips faster when saturated
    const fineFactor = input.fine ? 0.45 : 1.0;
    const counterweightTorque = (player.x / PLAYER_MAX_X) * 12;
    const playerTorque = ((input.right ? 1 : 0) * 44 - (input.left ? 1 : 0) * 44) * fineFactor + counterweightTorque;

    tiltVel += (windTorque + instability + playerTorque + loadTorque) * dt;
    // Damping
    tiltVel *= Math.pow(0.24, dt);
    tilt += tiltVel * dt;

    // Danger checks
    const absTilt = Math.abs(tilt);
    if (absTilt > 28) {
      alarmTimer -= dt;
      if (alarmTimer <= 0) {
        playTone(540, 0.09, "square", 0.035);
        alarmTimer = 0.48;
      }
      screenShake = Math.max(screenShake, (absTilt - 28) * 0.25);
    }

    if (absTilt >= 42) {
      triggerGameOver("LANDSLIDE TRIGGERED");
      return;
    }

    if (pressure >= 99.5) {
      highPressureTimer += dt;
      screenShake = Math.max(screenShake, 3);
      if (highPressureTimer >= 2.6) {
        triggerGameOver("LIQUEFACTION COLLAPSE");
        return;
      }
    } else {
      highPressureTimer = Math.max(0, highPressureTimer - dt * 1.5);
    }

    // Scoring inside green calibration band
    const distFromBand = Math.abs(tilt - targetCenter);
    if (distFromBand <= bandHalf) {
      multiplier = Math.min(5.0, multiplier + dt * 0.28);
      score += (26 + phaseIndex * 8) * multiplier * dt;
    } else {
      multiplier = Math.max(1.0, multiplier - dt * 0.45);
      score += 4 * dt;
    }

    updateHUD();
  }

  function drawScene() {
    ctx.save();
    if (screenShake > 0.2) {
      const sx = (Math.random() - 0.5) * screenShake;
      const sy = (Math.random() - 0.5) * screenShake;
      ctx.translate(sx, sy);
    }

    // Sky gradient (layered monsoon clouds over emerald-teal horizon)
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#0b1a24");
    sky.addColorStop(0.38, "#183644");
    sky.addColorStop(0.72, "#2c5864");
    sky.addColorStop(1, "#467675");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Soft overcast sun glow behind clouds
    const sunGlow = ctx.createRadialGradient(width * 0.72, height * 0.2, 10, width * 0.72, height * 0.2, width * 0.36);
    sunGlow.addColorStop(0, "rgba(220, 240, 232, 0.22)");
    sunGlow.addColorStop(0.5, "rgba(140, 196, 200, 0.08)");
    sunGlow.addColorStop(1, "rgba(140, 196, 200, 0)");
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, width, height);

    // Layered cloudy skies (distant lighter + closer darker monsoon clouds)
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 7 : 6;
      const speedMul = layer === 0 ? 6 : 13;
      const alpha = layer === 0 ? 0.28 : 0.42;
      ctx.fillStyle = layer === 0 ? `rgba(182, 210, 218, ${alpha})` : `rgba(18, 34, 46, ${alpha})`;
      for (let i = 0; i < count; i++) {
        const cx = ((i * 280 + timeElapsed * (speedMul + wind * 0.35)) % (width + 440)) - 220;
        const cy = (layer === 0 ? 68 : 108) + (i % 3) * 32;
        const rx = (layer === 0 ? 150 : 185) + (i % 2) * 55;
        const ry = layer === 0 ? 34 : 46;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx + rx * 0.35, cy - ry * 0.28, rx * 0.55, ry * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Lightning flash overlay & jagged sky bolt
    if (lightningAlpha > 0.01) {
      ctx.fillStyle = `rgba(215, 240, 255, ${lightningAlpha * 0.28})`;
      ctx.fillRect(0, 0, width, height);
      if (lightningAlpha > 0.32) {
        ctx.save();
        ctx.strokeStyle = `rgba(235, 248, 255, ${Math.min(1, lightningAlpha * 1.4)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        let bx = width * 0.32 + Math.sin(nextLightning * 3.1) * (width * 0.22);
        let by = 0;
        ctx.moveTo(bx, by);
        for (let seg = 0; seg < 6; seg++) {
          bx += Math.sin(seg * 2.7 + nextLightning) * 28;
          by += height * 0.075;
          ctx.lineTo(bx, by);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Far misty mountains
    ctx.fillStyle = "#1f424a";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.62);
    ctx.lineTo(width * 0.14, height * 0.4);
    ctx.lineTo(width * 0.28, height * 0.5);
    ctx.lineTo(width * 0.46, height * 0.33);
    ctx.lineTo(width * 0.64, height * 0.48);
    ctx.lineTo(width * 0.82, height * 0.31);
    ctx.lineTo(width, height * 0.46);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Mid mountain range with atmospheric green-slate tint
    ctx.fillStyle = "#183834";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.72);
    ctx.lineTo(width * 0.18, height * 0.45);
    ctx.lineTo(width * 0.36, height * 0.56);
    ctx.lineTo(width * 0.58, height * 0.44);
    ctx.lineTo(width * 0.77, height * 0.39);
    ctx.lineTo(width * 0.94, height * 0.54);
    ctx.lineTo(width, height * 0.5);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Animated Waterfalls cascading down the mid mountains
    const drawWaterfall = (wx, topY, botY, wWidth) => {
      const wfGrad = ctx.createLinearGradient(0, topY, 0, botY);
      wfGrad.addColorStop(0, "rgba(210, 244, 250, 0.72)");
      wfGrad.addColorStop(0.65, "rgba(170, 224, 238, 0.52)");
      wfGrad.addColorStop(1, "rgba(200, 240, 248, 0.18)");
      ctx.fillStyle = wfGrad;
      ctx.fillRect(wx - wWidth / 2, topY, wWidth, botY - topY);

      // Moving foam streaks
      ctx.strokeStyle = "rgba(240, 252, 255, 0.7)";
      ctx.lineWidth = 1.6;
      const t = (performance.now() * 0.001) % 100;
      for (let i = 0; i < 4; i++) {
        const sx = wx - wWidth * 0.35 + (i / 3) * (wWidth * 0.7);
        const offset = ((t * (1.8 + i * 0.25) + i * 0.37) % 1);
        const y1 = topY + offset * (botY - topY - 18);
        ctx.beginPath();
        ctx.moveTo(sx, y1);
        ctx.lineTo(sx, Math.min(botY, y1 + 18 + (i % 2) * 10));
        ctx.stroke();
      }

      // Rising mist spray at base
      const mist = ctx.createRadialGradient(wx, botY, 4, wx, botY, wWidth * 2.8);
      mist.addColorStop(0, "rgba(215, 245, 250, 0.45)");
      mist.addColorStop(1, "rgba(215, 245, 250, 0)");
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.arc(wx, botY, wWidth * 2.8, 0, Math.PI * 2);
      ctx.fill();
    };
    drawWaterfall(width * 0.18, height * 0.46, height * 0.72, Math.max(10, width * 0.012));
    drawWaterfall(width * 0.77, height * 0.4, height * 0.71, Math.max(14, width * 0.016));

    // Soft valley mist separating mountains from foreground paddy terraces
    const valleyMist = ctx.createLinearGradient(0, height * 0.56, 0, height * 0.78);
    valleyMist.addColorStop(0, "rgba(182, 224, 220, 0)");
    valleyMist.addColorStop(0.55, "rgba(182, 224, 220, 0.16)");
    valleyMist.addColorStop(1, "rgba(182, 224, 220, 0)");
    ctx.fillStyle = valleyMist;
    ctx.fillRect(0, height * 0.56, width, height * 0.22);

    // Tilted hillside paddy field cutaway centered at bottom-middle
    const pivotX = width * 0.5;
    const pivotY = height * 0.86;
    const tiltRad = (tilt * Math.PI) / 180;

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(tiltRad * 0.28);

    // Saturation water tint inside soil
    const satRatio = pressure / 100;
    const bedrock = "#26313a";

    // Bedrock layer
    ctx.fillStyle = bedrock;
    ctx.beginPath();
    ctx.moveTo(-width * 0.7, 200);
    ctx.lineTo(-width * 0.7, -height * 0.02);
    ctx.lineTo(width * 0.7, -height * 0.08);
    ctx.lineTo(width * 0.7, 200);
    ctx.closePath();
    ctx.fill();

    // Lush green paddy field terraces (stacked curved bands)
    const terraceColors = [
      { top: "#4f8f47", bund: "#304f2a", y: -height * 0.21, curve: -height * 0.08 },
      { top: "#3f7e3c", bund: "#274423", y: -height * 0.15, curve: -height * 0.06 },
      { top: "#336e34", bund: "#213a1f", y: -height * 0.09, curve: -height * 0.04 },
      { top: "#285a2d", bund: "#1a2f19", y: -height * 0.03, curve: -height * 0.025 }
    ];
    terraceColors.forEach((tr, idx) => {
      // Flooded green paddy terrace band
      ctx.fillStyle = tr.top;
      ctx.beginPath();
      ctx.moveTo(-width * 0.7, tr.y + 18);
      ctx.quadraticCurveTo(0, tr.y + tr.curve, width * 0.7, tr.y + 4);
      ctx.lineTo(width * 0.7, tr.y + 72);
      ctx.lineTo(-width * 0.7, tr.y + 72);
      ctx.closePath();
      ctx.fill();

      // Subtle water reflection shimmer on each terrace
      ctx.fillStyle = `rgba(148, 214, 212, ${0.12 + satRatio * 0.14})`;
      ctx.beginPath();
      ctx.moveTo(-width * 0.7, tr.y + 20);
      ctx.quadraticCurveTo(0, tr.y + tr.curve + 2, width * 0.7, tr.y + 6);
      ctx.lineTo(width * 0.7, tr.y + 16);
      ctx.quadraticCurveTo(0, tr.y + tr.curve + 14, -width * 0.7, tr.y + 30);
      ctx.closePath();
      ctx.fill();

      // Animated flowing water ripple streaks across the flooded terrace
      const flowT = performance.now() * 0.001;
      ctx.strokeStyle = `rgba(205, 242, 246, ${0.16 + satRatio * 0.18})`;
      ctx.lineWidth = 1.1;
      for (let f = 0; f < 5; f++) {
        const fx = (((f * 260 + flowT * (38 + idx * 9 + Math.abs(wind) * 0.6)) % (width * 1.2)) - width * 0.6);
        const u = (fx + width * 0.7) / (width * 1.4);
        const fy =
          (1 - u) * (1 - u) * (tr.y + 24) +
          2 * (1 - u) * u * (tr.y + tr.curve + 8) +
          u * u * (tr.y + 10);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + 28 + (f % 2) * 14, fy);
        ctx.stroke();
      }

      // Earthen terrace retaining bund line
      ctx.strokeStyle = tr.bund;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-width * 0.7, tr.y + 18);
      ctx.quadraticCurveTo(0, tr.y + tr.curve, width * 0.7, tr.y + 4);
      ctx.stroke();

      // Small overflowing water cascade spilling from one terrace to the next
      if (idx < terraceColors.length - 1) {
        const spillX = (idx % 2 === 0 ? -0.26 : 0.24) * width;
        const u = (spillX + width * 0.7) / (width * 1.4);
        const sy =
          (1 - u) * (1 - u) * (tr.y + 18) +
          2 * (1 - u) * u * (tr.y + tr.curve) +
          u * u * (tr.y + 4);
        ctx.fillStyle = "rgba(195, 238, 245, 0.36)";
        ctx.fillRect(spillX - 5, sy, 10, 42);
        ctx.strokeStyle = "rgba(235, 252, 255, 0.55)";
        ctx.lineWidth = 1.2;
        const dropOffset = (flowT * 46 + idx * 13) % 28;
        ctx.beginPath();
        ctx.moveTo(spillX, sy + dropOffset);
        ctx.lineTo(spillX, sy + dropOffset + 12);
        ctx.stroke();
      }

      // Swaying rice shoots along the terrace crest
      ctx.strokeStyle = idx % 2 === 0 ? "#7bc464" : "#67ad54";
      ctx.lineWidth = 1.4;
      const sway = Math.sin(performance.now() * 0.002 + idx) * 2.5 + wind * 0.1;
      for (let rx = -width * 0.56; rx <= width * 0.56; rx += 28) {
        const u = (rx + width * 0.7) / (width * 1.4);
        const yOnCurve =
          (1 - u) * (1 - u) * (tr.y + 18) +
          2 * (1 - u) * u * (tr.y + tr.curve) +
          u * u * (tr.y + 4);
        ctx.beginPath();
        ctx.moveTo(rx, yOnCurve + 6);
        ctx.lineTo(rx + sway, yOnCurve - 5);
        ctx.stroke();
      }
    });

    // Pore water sheen rising inside the soil
    if (satRatio > 0.05) {
      ctx.fillStyle = `rgba(58, 175, 215, ${0.06 + satRatio * 0.2})`;
      ctx.fillRect(-width * 0.7, -height * 0.04 - satRatio * 42, width * 1.4, satRatio * 74 + 40);
    }

    // Inclinometer borehole casing in center
    ctx.fillStyle = "#192630";
    ctx.fillRect(-7, -height * 0.22, 14, height * 0.28);
    ctx.strokeStyle = drainPulse > 0 ? "#3cd093" : "#d9b166";
    ctx.lineWidth = 2;
    ctx.strokeRect(-7, -height * 0.22, 14, height * 0.28);

    // Borehole depth sensor dots
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = pressure > 75 ? "#ef5b5b" : "#3cd093";
      ctx.beginPath();
      ctx.arc(0, -height * 0.17 + i * 28, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Terrace-sluice gate mechanism, hillside conveyor belts & operator character
    drawHillsideConveyors(0, -height * 0.22);
    drawSluiceOperator(0, -height * 0.22);

    // Weather station mast
    ctx.strokeStyle = "#cbd9e2";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -height * 0.22);
    ctx.lineTo(0, -height * 0.3);
    ctx.stroke();

    ctx.restore();

    // Central Brass Inclinometer Dial
    drawInclinometerDial(width * 0.5, height * 0.44, Math.min(width, height) * 0.25);

    // Drain pulse ring
    if (drainPulse > 0.02) {
      ctx.strokeStyle = `rgba(60, 208, 147, ${drainPulse * 0.7})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.44, (1.15 - drainPulse * 0.4) * Math.min(width, height) * 0.25, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rain foreground
    const p = PHASES[phaseIndex];
    const activeCount = Math.min(raindrops.length, p.rainRate);
    ctx.lineCap = "round";
    for (let i = 0; i < activeCount; i++) {
      const r = raindrops[i];
      ctx.strokeStyle = `rgba(182, 224, 244, ${r.alpha})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x + wind * 0.18, r.y + r.len);
      ctx.stroke();
    }

    // Rain splashes
    ctx.strokeStyle = "rgba(182, 224, 244, 0.38)";
    ctx.lineWidth = 1.2;
    for (let i = 0; i < splashes.length; i++) {
      const s = splashes[i];
      ctx.beginPath();
      ctx.arc(s.x, s.y, (0.24 - s.life) * 28, Math.PI, Math.PI * 2);
      ctx.stroke();
    }

    // Debris on game over
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawHillsideConveyors(baseX, baseY) {
    const t = performance.now() * 0.001;
    const beltSpeed = 42 + phaseIndex * 8;
    const drawBelt = (x1, y1, x2, y2, dir) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      // Steel support legs anchored into the paddy terrace
      ctx.strokeStyle = "#2b3a44";
      ctx.lineWidth = 3.5;
      for (let i = 1; i <= 2; i++) {
        const u = i / 3;
        const lx = x1 + dx * u;
        const ly = y1 + dy * u;
        ctx.beginPath();
        ctx.moveTo(lx, ly + 4);
        ctx.lineTo(lx, ly + 42);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(x1, y1);
      ctx.rotate(ang);

      // Belt casing
      ctx.fillStyle = "#1f2a33";
      ctx.fillRect(0, -5, len, 10);
      ctx.strokeStyle = "#8a6d37";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(0, -5, len, 10);

      // Moving tread slats
      const spacing = 16;
      const shift = ((t * beltSpeed * dir) % spacing + spacing) % spacing;
      ctx.strokeStyle = "rgba(180, 210, 224, 0.35)";
      ctx.lineWidth = 1.5;
      for (let s = shift; s < len - 2; s += spacing) {
        ctx.beginPath();
        ctx.moveTo(s, -4);
        ctx.lineTo(s, 4);
        ctx.stroke();
      }

      // Rotating brass drive rollers at both ends
      [0, len].forEach((rx) => {
        ctx.save();
        ctx.translate(rx, 0);
        ctx.rotate(t * (beltSpeed / 12) * dir);
        ctx.fillStyle = "#d9b166";
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#3b2c15";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.lineTo(4, 0);
        ctx.stroke();
        ctx.restore();
      });

      // Small loads gliding along the hillside conveyor belt
      const loadCount = 2;
      for (let i = 0; i < loadCount; i++) {
        const u = (((t * (beltSpeed / len) * 0.85 * dir) + i / loadCount) % 1 + 1) % 1;
        const lx = 10 + u * (len - 20);
        if ((i + (dir > 0 ? 0 : 1)) % 2 === 0) {
          ctx.fillStyle = "#c9a66b";
          ctx.beginPath();
          ctx.ellipse(lx, -9, 6.5, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "#485966";
          ctx.fillRect(lx - 5.5, -13, 11, 8);
          ctx.strokeStyle = "#f2cf88";
          ctx.lineWidth = 1;
          ctx.strokeRect(lx - 5.5, -13, 11, 8);
        }
      }

      ctx.restore();
    };

    // Left intake conveyor & right outfeed conveyor connecting to the balancing platform
    drawBelt(baseX - Math.max(190, width * 0.34), baseY - 12, baseX - 96, baseY + 12, 1);
    drawBelt(baseX + 48, baseY + 12, baseX + Math.max(190, width * 0.34), baseY + 26, 1);
  }

  function drawSluiceOperator(baseX, baseY) {
    const t = performance.now() * 0.001;
    const bracing = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const lean = bracing * 4.5 + Math.sin(t * 2.2) * 0.8 + wind * 0.03;
    const wheelAngle = t * (bracing !== 0 ? 5.5 : 0.4) * (bracing || 1);
    const pumpDip = drainPulse > 0 ? Math.sin(drainPulse * Math.PI) * 5 : 0;

    // Movable inclinometer balancing platform resting on a brass fulcrum & rail
    const platformSlide = Math.max(-16, Math.min(16, player.x * 0.14 + bracing * 5));
    const platformTilt = Math.max(-0.14, Math.min(0.14, (player.x * 0.0007) + (tilt * 0.0022)));
    const px = baseX - 24 + platformSlide;
    const py = baseY + 6;

    // Fixed iron guide rail below platform
    ctx.fillStyle = "#202b33";
    ctx.fillRect(baseX - 96, py + 19, 144, 5);
    ctx.strokeStyle = "#8a6d37";
    ctx.lineWidth = 1;
    ctx.strokeRect(baseX - 96, py + 19, 144, 5);

    // Central brass fulcrum triangle
    ctx.fillStyle = "#b88e47";
    ctx.beginPath();
    ctx.moveTo(px - 10, py + 20);
    ctx.lineTo(px + 10, py + 20);
    ctx.lineTo(px, py + 4);
    ctx.closePath();
    ctx.fill();

    // Twin hydraulic struts connecting rail to balancing beam ends
    const endOffset = 62;
    const leftLift = Math.sin(-platformTilt) * endOffset;
    const rightLift = Math.sin(platformTilt) * endOffset;
    ctx.strokeStyle = "#6c8796";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px - 44, py + 19);
    ctx.lineTo(px - endOffset + 6, py + leftLift + 4);
    ctx.moveTo(px + 44, py + 19);
    ctx.lineTo(px + endOffset - 6, py + rightLift + 4);
    ctx.stroke();

    // Tilting balancing platform beam
    ctx.save();
    ctx.translate(px, py + 2);
    ctx.rotate(platformTilt);
    ctx.fillStyle = "#5a422d";
    ctx.fillRect(-endOffset, -3, endOffset * 2, 8);
    ctx.strokeStyle = "#e8c474";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-endOffset, -3, endOffset * 2, 8);

    // Built-in inclinometer spirit-level tube inside the beam
    ctx.fillStyle = "rgba(12, 26, 36, 0.9)";
    ctx.fillRect(-18, -1, 36, 4);
    const bubbleX = Math.max(-13, Math.min(13, -platformTilt * 95));
    ctx.fillStyle = Math.abs(platformTilt) < 0.05 ? "#3cd093" : "#f2cf88";
    ctx.beginPath();
    ctx.arc(bubbleX, 1, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Raised brass end-stop bumpers & retaining guardrail to prevent loads from falling
    ctx.strokeStyle = "rgba(232, 196, 116, 0.7)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-endOffset + 3, -3);
    ctx.lineTo(-endOffset + 3, -11);
    ctx.lineTo(endOffset - 3, -11);
    ctx.lineTo(endOffset - 3, -3);
    ctx.stroke();

    // Draw traveling loads riding atop the balancing platform
    for (let i = 0; i < platformLoads.length; i++) {
      const ld = platformLoads[i];
      const bob = ld.braked ? 0 : Math.sin(t * 9 + i) * 0.8;
      if (ld.kind === "sack") {
        // Woven rice sack load
        ctx.fillStyle = "#c9a66b";
        ctx.beginPath();
        ctx.ellipse(ld.x, -9 + bob, 8 * ld.weight * 0.85, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#6e5227";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        // Brass ballast weight crate
        const w = 13 * ld.weight * 0.85;
        ctx.fillStyle = "#485966";
        ctx.fillRect(ld.x - w / 2, -13 + bob, w, 10);
        ctx.strokeStyle = "#f2cf88";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(ld.x - w / 2, -13 + bob, w, 10);
      }
      // Tiny roller wheels (glow amber when safety brakes are engaged)
      ctx.fillStyle = ld.braked ? "#f5b041" : "#1c2329";
      ctx.beginPath();
      ctx.arc(ld.x - 4, -3, 2, 0, Math.PI * 2);
      ctx.arc(ld.x + 4, -3, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Hanging brass plumb-bobs at both ends of the balancing platform (always hang toward gravity)
    const bobColor = Math.abs(tilt) >= 28 ? "#ef5b5b" : Math.abs(platformTilt) < 0.045 ? "#3cd093" : "#f2cf88";
    const worldAngleOffset = -(tilt * Math.PI / 180) * 0.28 + Math.sin(t * 2.4) * 0.025 + wind * 0.0012;
    [-endOffset + 8, endOffset - 8].forEach((localEndX) => {
      const anchorX = px + Math.cos(platformTilt) * localEndX;
      const anchorY = py + 6 + Math.sin(platformTilt) * localEndX;
      const cordLen = 30;
      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(worldAngleOffset);

      // Reference vertical centerline tick (shows ideal balance)
      ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cordLen + 5);
      ctx.lineTo(0, cordLen + 11);
      ctx.stroke();

      // Plumb cord
      ctx.strokeStyle = "rgba(232, 224, 200, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, cordLen);
      ctx.stroke();

      // Weighted conical brass plumb-bob
      ctx.fillStyle = bobColor;
      ctx.beginPath();
      ctx.moveTo(-4, cordLen - 2);
      ctx.lineTo(4, cordLen - 2);
      ctx.lineTo(0, cordLen + 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#3e2c14";
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.restore();
    });

    // Sluice gate frame & turning brass wheel
    const gx = baseX - 18;
    const gy = py - 22;
    ctx.strokeStyle = "#3d2c1e";
    ctx.lineWidth = 4;
    ctx.strokeRect(gx - 8, gy, 16, 22);

    // Turning brass valve wheel
    ctx.save();
    ctx.translate(gx, gy + 10);
    ctx.rotate(wheelAngle);
    ctx.strokeStyle = "#e8c474";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(7, 0);
    ctx.moveTo(0, -7);
    ctx.lineTo(0, 7);
    ctx.stroke();
    ctx.restore();

    // Water spray jet when drain pump fires
    if (drainPulse > 0.08) {
      ctx.save();
      ctx.strokeStyle = `rgba(110, 238, 210, ${drainPulse * 0.9})`;
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(gx - 8, gy + 16);
        ctx.lineTo(gx - 28 - i * 10 * drainPulse, gy + 24 + i * 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Operator character (bright yellow monsoon raincoat & hat)
    const cx = baseX + player.x;
    const cy = py + player.y + pumpDip * 0.35;

    // Boots
    ctx.fillStyle = "#1c2329";
    ctx.fillRect(cx - 5, cy - 5, 4, 5);
    ctx.fillRect(cx + 1, cy - 5, 4, 5);

    // Yellow raincoat torso (trapezoid)
    ctx.fillStyle = "#f2c14e";
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy - 18);
    ctx.lineTo(cx + 6, cy - 18);
    ctx.lineTo(cx + 9, cy - 4);
    ctx.lineTo(cx - 9, cy - 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#b5851f";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Arms (reach toward wheel if close, otherwise follow facing direction)
    ctx.strokeStyle = "#f2c14e";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (Math.abs(player.x - (-18)) < 42 && player.grounded) {
      ctx.moveTo(cx + 4, cy - 15);
      ctx.lineTo(gx - 4, gy + 10 + pumpDip * 0.5);
    } else {
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx + player.facing * 9, cy - 11 + (player.grounded ? 0 : -5));
    }
    ctx.stroke();

    // Head
    ctx.fillStyle = "#f0c9a0";
    ctx.beginPath();
    ctx.arc(cx + lean * 0.15, cy - 23, 5, 0, Math.PI * 2);
    ctx.fill();

    // Rain hat (sou'wester)
    ctx.fillStyle = "#e0a92b";
    ctx.beginPath();
    ctx.moveTo(cx - 8 + lean * 0.2, cy - 25);
    ctx.quadraticCurveTo(cx + lean * 0.2, cy - 33, cx + 8 + lean * 0.2, cy - 25);
    ctx.closePath();
    ctx.fill();

    // Floating interaction prompt above player
    if (state === "playing" && interactPrompt) {
      ctx.font = "700 10px ui-monospace, Consolas, monospace";
      ctx.textAlign = "center";
      const tw = ctx.measureText(interactPrompt).width + 12;
      ctx.fillStyle = interactFlash > 0 ? "rgba(60, 208, 147, 0.9)" : "rgba(11, 22, 32, 0.85)";
      ctx.fillRect(cx - tw / 2, cy - 52, tw, 17);
      ctx.strokeStyle = "rgba(242, 207, 136, 0.7)";
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - tw / 2, cy - 52, tw, 17);
      ctx.fillStyle = interactFlash > 0 ? "#0c1922" : "#f2cf88";
      ctx.fillText(interactPrompt, cx, cy - 40);
    }
  }

  function drawInclinometerDial(cx, cy, radius) {
    // Outer brass bezel
    const bezel = ctx.createRadialGradient(cx, cy - radius * 0.3, radius * 0.1, cx, cy, radius * 1.12);
    bezel.addColorStop(0, "#233645");
    bezel.addColorStop(0.84, "#101e29");
    bezel.addColorStop(0.92, "#b88e47");
    bezel.addColorStop(0.97, "#f0cf89");
    bezel.addColorStop(1, "#7c5c26");

    ctx.fillStyle = bezel;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.06, 0, Math.PI * 2);
    ctx.fill();

    // Inner dial face
    ctx.fillStyle = "rgba(10, 20, 29, 0.94)";
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // Arc mapping: -45°..+45° mapped to top semicircle
    const degToArc = (deg) => -Math.PI / 2 + (deg * 1.42 * Math.PI) / 180;

    // Danger zone arcs
    ctx.lineWidth = Math.max(8, radius * 0.085);
    ctx.lineCap = "butt";

    ctx.strokeStyle = "rgba(239, 91, 91, 0.55)";
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.78, degToArc(-45), degToArc(-28));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.78, degToArc(28), degToArc(45));
    ctx.stroke();

    // Green calibration band (moving safe zone)
    ctx.strokeStyle = "rgba(60, 208, 147, 0.78)";
    ctx.lineWidth = Math.max(10, radius * 0.1);
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.78, degToArc(targetCenter - bandHalf), degToArc(targetCenter + bandHalf));
    ctx.stroke();

    // Tick marks
    for (let deg = -45; deg <= 45; deg += 5) {
      const ang = degToArc(deg);
      const isMajor = deg % 15 === 0;
      const r1 = radius * (isMajor ? 0.63 : 0.71);
      const r2 = radius * 0.85;
      ctx.strokeStyle = Math.abs(deg) >= 30 ? "#ef5b5b" : isMajor ? "#e8f1f5" : "rgba(232,241,245,0.45)";
      ctx.lineWidth = isMajor ? 2.2 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      ctx.stroke();
    }

    // Wind arrow indicator at top
    const windRatio = Math.max(-1, Math.min(1, wind / 45));
    ctx.fillStyle = "rgba(180, 224, 245, 0.8)";
    ctx.font = `700 ${Math.max(11, radius * 0.09)}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textAlign = "center";
    const arrow = windRatio > 0.12 ? "WIND →" : windRatio < -0.12 ? "← WIND" : "WIND ·";
    ctx.fillText(arrow, cx, cy - radius * 0.34);

    // Digital readout inside lower dial
    ctx.fillStyle = Math.abs(tilt) >= 28 ? "#ef5b5b" : Math.abs(tilt - targetCenter) <= bandHalf ? "#3cd093" : "#f2cf88";
    ctx.font = `800 ${Math.max(18, radius * 0.19)}px ui-monospace, Consolas, monospace`;
    ctx.fillText(`${tilt >= 0 ? "+" : ""}${tilt.toFixed(1)}°`, cx, cy + radius * 0.42);

    ctx.fillStyle = "#8ea7b5";
    ctx.font = `600 ${Math.max(9, radius * 0.07)}px sans-serif`;
    ctx.fillText("INCLINATION", cx, cy + radius * 0.56);

    // Needle
    const needleAng = degToArc(Math.max(-45, Math.min(45, tilt)));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(needleAng);

    // Needle shadow
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    ctx.moveTo(-12, 5);
    ctx.lineTo(radius * 0.8, 3);
    ctx.lineTo(-12, -1);
    ctx.closePath();
    ctx.fill();

    // Brass/crimson needle
    ctx.fillStyle = Math.abs(tilt) >= 28 ? "#ef5b5b" : "#f2cf88";
    ctx.beginPath();
    ctx.moveTo(-16, 4.5);
    ctx.lineTo(radius * 0.82, 0);
    ctx.lineTo(-16, -4.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Center cap
    ctx.fillStyle = "#d9b166";
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(8, radius * 0.075), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#162632";
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3.5, radius * 0.032), 0, Math.PI * 2);
    ctx.fill();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    stepSimulation(dt);
    drawScene();

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
