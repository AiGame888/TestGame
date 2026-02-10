/* MagicBox Tetris - pure Canvas */
(() => {
  "use strict";

  // ---------- DOM ----------
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const nextCanvas = document.getElementById("next");
  const nextCtx = nextCanvas.getContext("2d");
  const holdCanvas = document.getElementById("hold");
  const holdCtx = holdCanvas.getContext("2d");

  const ui = {
    score: document.getElementById("uiScore"),
    level: document.getElementById("uiLevel"),
    lines: document.getElementById("uiLines"),
    combo: document.getElementById("uiCombo"),
    overlay: document.getElementById("overlay"),
    overlayTitle: document.getElementById("overlayTitle"),
    overlayDesc: document.getElementById("overlayDesc"),
    btnStart: document.getElementById("btnStart"),
    btnPause: document.getElementById("btnPause"),
    btnRestart: document.getElementById("btnRestart"),
  };

  // ---------- Config ----------
  const BOARD_W = 10;
  const BOARD_H = 20;
  const SPAWN_Y = -2;

  const VIEW_W = canvas.width; // 480
  const VIEW_H = canvas.height; // 720

  // left board area + right info strip inside same canvas
  const PAD = 18;
  const PANEL_W = 130;
  const BOARD_PX_W = VIEW_W - PAD * 2 - PANEL_W;
  const CELL = Math.floor(BOARD_PX_W / BOARD_W); // integer cell size
  const BOARD_PX_H = CELL * BOARD_H;
  const BOARD_X = PAD;
  const BOARD_Y = Math.floor((VIEW_H - BOARD_PX_H) / 2);
  const INFO_X = BOARD_X + CELL * BOARD_W + 14;
  const INFO_Y = BOARD_Y;

  const COLORS = {
    bg0: "#070a12",
    bg1: "#0b1020",
    grid: "rgba(231,238,252,.08)",
    stroke: "rgba(231,238,252,.18)",
    text: "#e7eefc",
    muted: "rgba(231,238,252,.7)",
  };

  const PIECE_COLORS = {
    I: { a: "#22d3ee", b: "#7dd3fc" },
    O: { a: "#fbbf24", b: "#fde047" },
    T: { a: "#a78bfa", b: "#c4b5fd" },
    S: { a: "#34d399", b: "#86efac" },
    Z: { a: "#fb7185", b: "#fecdd3" },
    J: { a: "#60a5fa", b: "#93c5fd" },
    L: { a: "#f59e0b", b: "#fdba74" },
  };

  const KICKS_JLSTZ = {
    "0>1": [
      [0, 0],
      [-1, 0],
      [-1, 1],
      [0, -2],
      [-1, -2],
    ],
    "1>0": [
      [0, 0],
      [1, 0],
      [1, -1],
      [0, 2],
      [1, 2],
    ],
    "1>2": [
      [0, 0],
      [1, 0],
      [1, -1],
      [0, 2],
      [1, 2],
    ],
    "2>1": [
      [0, 0],
      [-1, 0],
      [-1, 1],
      [0, -2],
      [-1, -2],
    ],
    "2>3": [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, -2],
      [1, -2],
    ],
    "3>2": [
      [0, 0],
      [-1, 0],
      [-1, -1],
      [0, 2],
      [-1, 2],
    ],
    "3>0": [
      [0, 0],
      [-1, 0],
      [-1, -1],
      [0, 2],
      [-1, 2],
    ],
    "0>3": [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, -2],
      [1, -2],
    ],
  };

  const KICKS_I = {
    "0>1": [
      [0, 0],
      [-2, 0],
      [1, 0],
      [-2, -1],
      [1, 2],
    ],
    "1>0": [
      [0, 0],
      [2, 0],
      [-1, 0],
      [2, 1],
      [-1, -2],
    ],
    "1>2": [
      [0, 0],
      [-1, 0],
      [2, 0],
      [-1, 2],
      [2, -1],
    ],
    "2>1": [
      [0, 0],
      [1, 0],
      [-2, 0],
      [1, -2],
      [-2, 1],
    ],
    "2>3": [
      [0, 0],
      [2, 0],
      [-1, 0],
      [2, 1],
      [-1, -2],
    ],
    "3>2": [
      [0, 0],
      [-2, 0],
      [1, 0],
      [-2, -1],
      [1, 2],
    ],
    "3>0": [
      [0, 0],
      [1, 0],
      [-2, 0],
      [1, -2],
      [-2, 1],
    ],
    "0>3": [
      [0, 0],
      [-1, 0],
      [2, 0],
      [-1, 2],
      [2, -1],
    ],
  };

  const SHAPES = {
    I: [
      [
        [0, 1],
        [1, 1],
        [2, 1],
        [3, 1],
      ],
      [
        [2, 0],
        [2, 1],
        [2, 2],
        [2, 3],
      ],
      [
        [0, 2],
        [1, 2],
        [2, 2],
        [3, 2],
      ],
      [
        [1, 0],
        [1, 1],
        [1, 2],
        [1, 3],
      ],
    ],
    O: [
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ],
    ],
    T: [
      [
        [1, 1],
        [0, 2],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [1, 2],
        [2, 2],
        [1, 3],
      ],
      [
        [0, 2],
        [1, 2],
        [2, 2],
        [1, 3],
      ],
      [
        [1, 1],
        [0, 2],
        [1, 2],
        [1, 3],
      ],
    ],
    S: [
      [
        [1, 1],
        [2, 1],
        [0, 2],
        [1, 2],
      ],
      [
        [1, 1],
        [1, 2],
        [2, 2],
        [2, 3],
      ],
      [
        [1, 2],
        [2, 2],
        [0, 3],
        [1, 3],
      ],
      [
        [0, 1],
        [0, 2],
        [1, 2],
        [1, 3],
      ],
    ],
    Z: [
      [
        [0, 1],
        [1, 1],
        [1, 2],
        [2, 2],
      ],
      [
        [2, 1],
        [1, 2],
        [2, 2],
        [1, 3],
      ],
      [
        [0, 2],
        [1, 2],
        [1, 3],
        [2, 3],
      ],
      [
        [1, 1],
        [0, 2],
        [1, 2],
        [0, 3],
      ],
    ],
    J: [
      [
        [0, 1],
        [0, 2],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [1, 3],
      ],
      [
        [0, 2],
        [1, 2],
        [2, 2],
        [2, 3],
      ],
      [
        [1, 1],
        [1, 2],
        [0, 3],
        [1, 3],
      ],
    ],
    L: [
      [
        [2, 1],
        [0, 2],
        [1, 2],
        [2, 2],
      ],
      [
        [1, 1],
        [1, 2],
        [1, 3],
        [2, 3],
      ],
      [
        [0, 2],
        [1, 2],
        [2, 2],
        [0, 3],
      ],
      [
        [0, 1],
        [1, 1],
        [1, 2],
        [1, 3],
      ],
    ],
  };

  // ---------- Utilities ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const now = () => performance.now();

  function setOverlay(visible, title, desc) {
    ui.overlay.classList.toggle("hidden", !visible);
    if (title != null) ui.overlayTitle.textContent = title;
    if (desc != null) ui.overlayDesc.textContent = desc;
  }

  function syncHud() {
    ui.score.textContent = String(state.score);
    ui.level.textContent = String(state.level);
    ui.lines.textContent = String(state.lines);
    ui.combo.textContent = String(state.combo);
    ui.btnPause.textContent = state.phase === "paused" ? "繼續" : "暫停";
  }

  // ---------- RNG Bag ----------
  function makeBag() {
    const a = ["I", "O", "T", "S", "Z", "J", "L"];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- State ----------
  let state;
  function reset() {
    state = {
      phase: "menu", // menu | running | paused | over
      board: Array.from({ length: BOARD_H }, () => Array(BOARD_W).fill(null)),
      bag: [],
      next: [],
      hold: null,
      holdUsed: false,
      piece: null, // { type, rot, x, y }
      score: 0,
      level: 1,
      lines: 0,
      combo: 0,
      dropMs: 1000,
      dropAcc: 0,
      lockDelayMs: 420,
      lockAcc: 0,
      lastMoveAt: 0,
      // FX
      shake: 0,
      flash: 0, // line clear flash 0..1
      particles: [],
    };
    refillNext();
    spawn();
    syncHud();
    drawAll();
    setOverlay(true, "按 Enter 開始", "方向鍵移動/旋轉，空白鍵瞬降，C 保留，P 暫停。");
  }

  function refillNext() {
    while (state.next.length < 6) {
      if (!state.bag.length) state.bag = makeBag();
      state.next.push(state.bag.pop());
    }
  }

  function spawn() {
    refillNext();
    const type = state.next.shift();
    refillNext();
    state.piece = { type, rot: 0, x: 3, y: SPAWN_Y };
    state.holdUsed = false;
    state.lockAcc = 0;
    if (collides(state.piece, 0, 0, 0)) {
      state.phase = "over";
      setOverlay(true, "遊戲結束", "按 Enter 或「重新開始」再來一局。");
    }
    drawSide();
  }

  function collides(p, dx, dy, drot) {
    const rot = (p.rot + drot + 4) % 4;
    const shape = SHAPES[p.type][rot];
    for (const [sx, sy] of shape) {
      const x = p.x + sx + dx;
      const y = p.y + sy + dy;
      if (x < 0 || x >= BOARD_W) return true;
      if (y >= BOARD_H) return true;
      if (y >= 0 && state.board[y][x]) return true;
    }
    return false;
  }

  function placePiece() {
    const p = state.piece;
    const shape = SHAPES[p.type][p.rot];
    for (const [sx, sy] of shape) {
      const x = p.x + sx;
      const y = p.y + sy;
      if (y >= 0 && y < BOARD_H && x >= 0 && x < BOARD_W) {
        state.board[y][x] = p.type;
      }
    }
  }

  function tryMove(dx, dy) {
    if (!state.piece) return false;
    if (!collides(state.piece, dx, dy, 0)) {
      state.piece.x += dx;
      state.piece.y += dy;
      state.lastMoveAt = now();
      return true;
    }
    return false;
  }

  function tryRotate(dir) {
    const p = state.piece;
    if (!p) return false;
    const from = p.rot;
    const to = (p.rot + (dir > 0 ? 1 : -1) + 4) % 4;
    const key = `${from}>${to}`;
    const kicks = p.type === "I" ? (KICKS_I[key] ?? [[0, 0]]) : (KICKS_JLSTZ[key] ?? [[0, 0]]);
    // O piece rotation is identical; still okay
    for (const [kx, ky] of kicks) {
      if (!collides(p, kx, -ky, dir > 0 ? 1 : -1)) {
        p.x += kx;
        p.y += -ky;
        p.rot = to;
        state.lastMoveAt = now();
        return true;
      }
    }
    return false;
  }

  function hardDrop() {
    const p = state.piece;
    if (!p) return;
    let d = 0;
    while (!collides(p, 0, 1, 0)) {
      p.y += 1;
      d += 1;
    }
    state.score += d * 2;
    lock();
  }

  function hold() {
    if (!state.piece || state.holdUsed) return;
    const cur = state.piece.type;
    state.holdUsed = true;
    if (!state.hold) {
      state.hold = cur;
      spawn();
    } else {
      const tmp = state.hold;
      state.hold = cur;
      state.piece = { type: tmp, rot: 0, x: 3, y: SPAWN_Y };
      if (collides(state.piece, 0, 0, 0)) {
        state.phase = "over";
        setOverlay(true, "遊戲結束", "按 Enter 或「重新開始」再來一局。");
      }
    }
    drawSide();
  }

  function lock() {
    placePiece();
    const cleared = clearLines();
    if (cleared > 0) {
      state.flash = 1;
      state.shake = Math.min(1.0, state.shake + 0.35 + cleared * 0.10);
      // scoring (classic-ish)
      const table = { 1: 100, 2: 300, 3: 500, 4: 800 };
      const base = (table[cleared] ?? 0) * state.level;
      const comboBonus = state.combo > 0 ? state.combo * 50 * state.level : 0;
      state.score += base + comboBonus;
      state.lines += cleared;
      state.combo += 1;
      // level up each 10 lines
      const lv = 1 + Math.floor(state.lines / 10);
      if (lv !== state.level) {
        state.level = lv;
      }
      state.dropMs = clamp(1000 * Math.pow(0.86, state.level - 1), 85, 1000);
      spawnParticles(cleared);
    } else {
      state.combo = 0;
    }
    spawn();
    syncHud();
  }

  function clearLines() {
    let n = 0;
    for (let y = BOARD_H - 1; y >= 0; y--) {
      let full = true;
      for (let x = 0; x < BOARD_W; x++) {
        if (!state.board[y][x]) { full = false; break; }
      }
      if (full) {
        state.board.splice(y, 1);
        state.board.unshift(Array(BOARD_W).fill(null));
        n += 1;
        y += 1; // re-check same y after shifting
      }
    }
    return n;
  }

  // ---------- FX ----------
  function spawnParticles(lines) {
    const count = 36 + lines * 22;
    for (let i = 0; i < count; i++) {
      const rx = Math.random();
      const ry = Math.random();
      state.particles.push({
        x: BOARD_X + rx * (CELL * BOARD_W),
        y: BOARD_Y + (0.35 + ry * 0.3) * (CELL * BOARD_H),
        vx: (Math.random() * 2 - 1) * (120 + lines * 30),
        vy: - (120 + Math.random() * 260 + lines * 60),
        life: 0,
        ttl: 520 + Math.random() * 260,
        s: 1.5 + Math.random() * 2.4,
        c: Math.random() < 0.5 ? "rgba(56,189,248,.9)" : "rgba(167,139,250,.9)",
      });
    }
  }

  function updateFx(dt) {
    // shake + flash
    state.shake *= Math.pow(0.0015, dt / 1000);
    state.flash *= Math.pow(0.0009, dt / 1000);
    // particles
    const g = 980;
    for (const p of state.particles) {
      p.life += dt;
      p.vy += g * (dt / 1000);
      p.x += p.vx * (dt / 1000);
      p.y += p.vy * (dt / 1000);
    }
    state.particles = state.particles.filter((p) => p.life < p.ttl);
  }

  // ---------- Rendering ----------
  function drawAll() {
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);

    // bg
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, COLORS.bg0);
    g.addColorStop(1, COLORS.bg1);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // shake
    const sx = (Math.random() * 2 - 1) * 10 * (state.shake ?? 0);
    const sy = (Math.random() * 2 - 1) * 8 * (state.shake ?? 0);
    ctx.save();
    ctx.translate(sx, sy);

    // board frame
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,.03)";
    roundRect(ctx, BOARD_X - 10, BOARD_Y - 10, CELL * BOARD_W + 20, CELL * BOARD_H + 20, 16);
    ctx.fill();
    ctx.strokeStyle = COLORS.stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // board background
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.22)";
    roundRect(ctx, BOARD_X, BOARD_Y, CELL * BOARD_W, CELL * BOARD_H, 12);
    ctx.fill();
    ctx.restore();

    // grid
    ctx.save();
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    for (let x = 0; x <= BOARD_W; x++) {
      ctx.beginPath();
      ctx.moveTo(BOARD_X + x * CELL + 0.5, BOARD_Y + 0);
      ctx.lineTo(BOARD_X + x * CELL + 0.5, BOARD_Y + BOARD_H * CELL);
      ctx.stroke();
    }
    for (let y = 0; y <= BOARD_H; y++) {
      ctx.beginPath();
      ctx.moveTo(BOARD_X + 0, BOARD_Y + y * CELL + 0.5);
      ctx.lineTo(BOARD_X + BOARD_W * CELL, BOARD_Y + y * CELL + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // locked blocks
    for (let y = 0; y < BOARD_H; y++) {
      for (let x = 0; x < BOARD_W; x++) {
        const t = state.board[y][x];
        if (!t) continue;
        drawCell(x, y, t, 1);
      }
    }

    // ghost
    if (state.phase === "running" && state.piece) {
      const gp = { ...state.piece };
      while (!collides(gp, 0, 1, 0)) gp.y += 1;
      drawPiece(gp, 0.24);
    }

    // active piece
    if (state.piece) drawPiece(state.piece, 1);

    // clear flash
    if (state.flash > 0.02) {
      ctx.save();
      ctx.globalAlpha = state.flash * 0.35;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,255,255,.9)";
      roundRect(ctx, BOARD_X, BOARD_Y, CELL * BOARD_W, CELL * BOARD_H, 12);
      ctx.fill();
      ctx.restore();
    }

    // particles
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of state.particles) {
      const t = clamp(p.life / p.ttl, 0, 1);
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.s * (1 - t * 0.25), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // right side mini HUD on main canvas
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,.03)";
    roundRect(ctx, INFO_X, INFO_Y, PANEL_W - 12, CELL * BOARD_H, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(231,238,252,.14)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = COLORS.text;
    ctx.font = `12px ${getComputedStyle(document.documentElement).getPropertyValue("--mono") || "ui-monospace"}`;
    ctx.fillText(`分數  ${state.score}`, INFO_X + 10, INFO_Y + 22);
    ctx.fillText(`等級  ${state.level}`, INFO_X + 10, INFO_Y + 44);
    ctx.fillText(`消行  ${state.lines}`, INFO_X + 10, INFO_Y + 66);
    ctx.fillText(`連消  ${state.combo}`, INFO_X + 10, INFO_Y + 88);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`↓ 軟降 +1`, INFO_X + 10, INFO_Y + 120);
    ctx.fillText(`Space 瞬降`, INFO_X + 10, INFO_Y + 140);
    ctx.fillText(`C Hold`, INFO_X + 10, INFO_Y + 160);
    ctx.restore();

    ctx.restore(); // unshake
  }

  function drawSide() {
    // next / hold canvases
    drawMini(nextCtx, state.next[0] ?? null);
    drawMini(holdCtx, state.hold);
    syncHud();
  }

  function drawMini(c, type) {
    const w = c.canvas.width;
    const h = c.canvas.height;
    c.clearRect(0, 0, w, h);
    c.fillStyle = "rgba(0,0,0,.18)";
    roundRect(c, 10, 10, w - 20, h - 20, 14);
    c.fill();
    c.strokeStyle = "rgba(231,238,252,.14)";
    c.lineWidth = 1.5;
    c.stroke();
    if (!type) return;
    const shape = SHAPES[type][0];
    const minX = Math.min(...shape.map((p) => p[0]));
    const maxX = Math.max(...shape.map((p) => p[0]));
    const minY = Math.min(...shape.map((p) => p[1]));
    const maxY = Math.max(...shape.map((p) => p[1]));
    const cw = Math.floor((w - 40) / 4);
    const ox = Math.floor(w / 2 - ((maxX - minX + 1) * cw) / 2);
    const oy = Math.floor(h / 2 - ((maxY - minY + 1) * cw) / 2);
    for (const [sx, sy] of shape) {
      const x = ox + (sx - minX) * cw;
      const y = oy + (sy - minY) * cw;
      drawMiniCell(c, x, y, cw, type);
    }
  }

  function drawMiniCell(c, x, y, s, type) {
    const col = PIECE_COLORS[type] ?? { a: "#e7eefc", b: "#ffffff" };
    c.save();
    c.shadowColor = col.a;
    c.shadowBlur = 12;
    c.fillStyle = col.a;
    roundRect(c, x + 2, y + 2, s - 4, s - 4, 10);
    c.fill();
    c.shadowBlur = 0;
    const g = c.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, col.b);
    g.addColorStop(1, "rgba(255,255,255,.05)");
    c.globalAlpha = 0.22;
    c.fillStyle = g;
    roundRect(c, x + 4, y + 4, s - 8, s - 8, 9);
    c.fill();
    c.restore();
  }

  function drawPiece(p, alpha) {
    const shape = SHAPES[p.type][p.rot];
    for (const [sx, sy] of shape) {
      const x = p.x + sx;
      const y = p.y + sy;
      if (y < 0) continue;
      drawCell(x, y, p.type, alpha);
    }
  }

  function drawCell(x, y, type, alpha) {
    const col = PIECE_COLORS[type] ?? { a: "#e7eefc", b: "#ffffff" };
    const px = BOARD_X + x * CELL;
    const py = BOARD_Y + y * CELL;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = col.a;
    ctx.shadowBlur = 18 * alpha;
    ctx.fillStyle = col.a;
    roundRect(ctx, px + 2, py + 2, CELL - 4, CELL - 4, 10);
    ctx.fill();

    // highlight
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alpha * 0.22;
    const g = ctx.createLinearGradient(px, py, px + CELL, py + CELL);
    g.addColorStop(0, col.b);
    g.addColorStop(1, "rgba(255,255,255,.05)");
    ctx.fillStyle = g;
    roundRect(ctx, px + 5, py + 5, CELL - 10, CELL - 10, 9);
    ctx.fill();

    // outline
    ctx.globalAlpha = alpha * 0.75;
    ctx.strokeStyle = "rgba(255,255,255,.16)";
    ctx.lineWidth = 1.25;
    roundRect(ctx, px + 2.5, py + 2.5, CELL - 5, CELL - 5, 10);
    ctx.stroke();
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  // ---------- Loop ----------
  let last = now();
  function tick() {
    const t = now();
    const dt = clamp(t - last, 0, 45);
    last = t;

    if (state.phase === "running") update(dt);
    updateFx(dt);
    drawAll();

    requestAnimationFrame(tick);
  }

  function update(dt) {
    state.dropAcc += dt;

    const p = state.piece;
    if (!p) return;

    // gravity step
    while (state.dropAcc >= state.dropMs) {
      state.dropAcc -= state.dropMs;
      if (!tryMove(0, 1)) {
        state.lockAcc += state.dropMs;
        break;
      } else {
        state.lockAcc = 0;
      }
    }

    // lock delay
    if (collides(p, 0, 1, 0)) {
      state.lockAcc += dt;
      if (state.lockAcc >= state.lockDelayMs) {
        lock();
      }
    } else {
      state.lockAcc = 0;
    }
  }

  // ---------- Input ----------
  const keyState = new Set();
  let dasDir = 0;
  let dasT = 0;
  let arrT = 0;
  const DAS_MS = 140;
  const ARR_MS = 28;

  function togglePause() {
    if (state.phase === "running") {
      state.phase = "paused";
      setOverlay(true, "已暫停", "按 P 或 Enter 繼續。");
    } else if (state.phase === "paused") {
      state.phase = "running";
      setOverlay(false);
    }
    syncHud();
  }

  function startIfNeeded() {
    if (state.phase === "menu") {
      state.phase = "running";
      setOverlay(false);
      syncHud();
      return;
    }
    if (state.phase === "paused") {
      togglePause();
      return;
    }
    if (state.phase === "over") {
      reset();
      state.phase = "running";
      setOverlay(false);
      return;
    }
  }

  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    const block = ["arrowleft", "arrowright", "arrowdown", "arrowup", " ", "c", "z", "p", "enter"].includes(k);
    if (block) e.preventDefault();

    if (k === "p") return togglePause();
    if (k === "enter") return startIfNeeded();
    if (state.phase !== "running") return;

    if (k === "c") return hold();
    if (k === " ") return hardDrop();
    if (k === "arrowup" || k === "x") return tryRotate(1);
    if (k === "z") return tryRotate(-1);

    keyState.add(k);
    if (k === "arrowleft") {
      dasDir = -1;
      dasT = 0;
      arrT = 0;
      tryMove(-1, 0);
    } else if (k === "arrowright") {
      dasDir = 1;
      dasT = 0;
      arrT = 0;
      tryMove(1, 0);
    } else if (k === "arrowdown") {
      // soft drop immediate tick
      if (tryMove(0, 1)) state.score += 1;
      syncHud();
    }
  });

  window.addEventListener("keyup", (e) => {
    const k = e.key.toLowerCase();
    keyState.delete(k);
    if (k === "arrowleft" && dasDir === -1) dasDir = keyState.has("arrowright") ? 1 : 0;
    if (k === "arrowright" && dasDir === 1) dasDir = keyState.has("arrowleft") ? -1 : 0;
  });

  function updateAutoMove(dt) {
    if (state.phase !== "running") return;
    // DAS/ARR for left/right
    if (dasDir !== 0) {
      dasT += dt;
      if (dasT >= DAS_MS) {
        arrT += dt;
        while (arrT >= ARR_MS) {
          arrT -= ARR_MS;
          tryMove(dasDir, 0);
        }
      }
    }
    // soft drop hold
    if (keyState.has("arrowdown")) {
      // faster fall without changing gravity (keeps rules stable)
      if (tryMove(0, 1)) {
        state.score += 1;
        syncHud();
      }
    }
  }

  // integrate auto move into render loop by monkey patching update
  const _update = update;
  update = function patchedUpdate(dt) {
    updateAutoMove(dt);
    _update(dt);
  };

  // ---------- Buttons ----------
  ui.btnStart.addEventListener("click", () => startIfNeeded());
  ui.btnPause.addEventListener("click", () => togglePause());
  ui.btnRestart.addEventListener("click", () => {
    reset();
    state.phase = "running";
    setOverlay(false);
  });

  // ---------- Boot ----------
  reset();
  tick();
})();



