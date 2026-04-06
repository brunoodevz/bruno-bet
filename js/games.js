// js/games.js
import {
  guardPage,
  formatBC,
  showToast,
  applyResult,
  db,
  doc,
  getDoc,
} from "./main.js";

const { user } = await guardPage();
const uid = user.uid;
let currentBalance = 0;

async function refreshBal() {
  const snap = await getDoc(doc(db, "users", uid));
  currentBalance = snap.data()?.brunobetBalance ?? 0;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
}

await refreshBal();
document.getElementById("loader").style.display = "none";

// ============================================================
// HELPERS
// ============================================================
window.openGame = (game) => {
  document.getElementById(`${game}Modal`).classList.add("open");
  if (game === "horse") initHorse();
  if (game === "mines") initMinesGrid();
};
window.closeModal = (id) =>
  document.getElementById(id).classList.remove("open");

function setResult(elId, msg, type = "") {
  const el = document.getElementById(elId);
  el.textContent = msg;
  el.className = `result-box${type ? ` ${type}` : ""}`;
}

async function placeBet(betInputId, gameName, onResult) {
  const bet = Math.floor(parseFloat(document.getElementById(betInputId).value));
  if (!bet || bet <= 0) {
    showToast("Valor inválido", "lose");
    return null;
  }
  if (bet > currentBalance) {
    showToast("Saldo insuficiente!", "lose");
    return null;
  }
  return { bet };
}

async function settleBet(bet, netChange, gameName, extra = {}) {
  currentBalance = await applyResult(uid, netChange, gameName, {
    bet,
    ...extra,
  });
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
}

// ============================================================
// 🎰 FORTUNE GEOVAN (SLOTS)
// ============================================================
const SLOT_SYMBOLS = ["🍋", "🍊", "🍇", "🍒", "⭐", "💎", "🃏", "7️⃣"];
const SLOT_MULTIPLIERS = {
  "💎": 50,
  "7️⃣": 20,
  "⭐": 10,
  "🃏": 8,
  "🍒": 5,
  "🍇": 3,
  "🍊": 2,
  "🍋": 1.5,
};

window.spinSlots = async () => {
  const ctx = await placeBet("slotsBet", "Fortune Geovan");
  if (!ctx) return;

  const btn = document.getElementById("spinBtn");
  btn.disabled = true;

  // Animate reels
  const reels = [0, 1, 2];
  reels.forEach((i) =>
    document.getElementById(`reel${i}`).classList.add("spinning"),
  );

  const results = [];
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 400 + i * 250));
    const sym = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
    results.push(sym);
    document.getElementById(`reel${i}`).classList.remove("spinning");
    document.getElementById(`reel${i}`).textContent = sym;
  }

  let netChange = -ctx.bet;
  let msg = "";

  if (results[0] === results[1] && results[1] === results[2]) {
    const mult = SLOT_MULTIPLIERS[results[0]] || 2;
    const winnings = ctx.bet * mult;
    netChange = winnings - ctx.bet;
    msg = `🎉 JACKPOT! Três ${results[0]}! +${formatBC(winnings)} BC (${mult}x)`;
    showToast(`JACKPOT ${mult}x! 🎉`, "win");
  } else if (
    results[0] === results[1] ||
    results[1] === results[2] ||
    results[0] === results[2]
  ) {
    const sym = results[0] === results[1] ? results[0] : results[2];
    const winnings = ctx.bet * 1.5;
    netChange = winnings - ctx.bet;
    msg = `✅ Dois iguais! ${sym} +${formatBC(winnings)} BC`;
    showToast(`Par! +${formatBC(winnings)} BC`, "win");
  } else {
    msg = `❌ Perdeu ${formatBC(ctx.bet)} BC. Tente de novo!`;
    showToast(`Perdeu ${formatBC(ctx.bet)} BC`, "lose");
  }

  document.getElementById("slotsResult").textContent = msg;
  await settleBet(ctx.bet, netChange, "Fortune Geovan");
  btn.disabled = false;
};

// Crash game moved to crash.html

// ============================================================
// 🐎 HORSE RACING
// ============================================================
const HORSES = [
  { name: "Raio", color: "#f5c842", jockey: "#e74c3c" },
  { name: "Trovão", color: "#00e5ff", jockey: "#2980b9" },
  { name: "Vento", color: "#b47aff", jockey: "#8e44ad" },
  { name: "Foguete", color: "#ff3b5c", jockey: "#c0392b" },
  { name: "Atleta", color: "#00e676", jockey: "#27ae60" },
];

let selectedHorse = null;
let horseRunning = false;
let horseOdds = [];
let horseAnimFrame = null;

function initHorse() {
  selectedHorse = null;
  horseRunning = false;
  document.getElementById("horseResult").className = "result-box";
  document.getElementById("horseResult").textContent =
    "Escolha um cavalo e aposte!";
  document.getElementById("horseBtn").disabled = false;

  horseOdds = HORSES.map(() => +(1.5 + Math.random() * 3.5).toFixed(2));

  // Build selector list
  document.getElementById("horseTrack").innerHTML =
    HORSES.map(
      (h, i) => `
    <div class="horse-item" id="horseItem${i}" onclick="selectHorse(${i})">
      <span class="horse-dot" style="background:${h.color}"></span>
      <span class="horse-name">${h.name}</span>
      <span class="horse-odd" id="horseOdd${i}">${horseOdds[i]}x</span>
    </div>
  `,
    ).join("") +
    `<canvas id="horseCanvas" width="600" height="220" style="width:100%;border-radius:12px;margin-top:10px;display:block;"></canvas>`;

  drawHorseIdle();
}

function drawHorseIdle() {
  const canvas = document.getElementById("horseCanvas");
  if (!canvas) return;
  const c = canvas.getContext("2d");
  drawTrackBg(c, canvas.width, canvas.height);
  HORSES.forEach((h, i) => {
    const y = laneY(i, canvas.height);
    drawHorse(c, 40, y, h.color, h.jockey, 0);
    c.font = "bold 11px sans-serif";
    c.fillStyle = h.color;
    c.fillText(h.name, 48, y - 14);
  });
}

function laneY(i, height) {
  const top = 28,
    bottom = height - 18;
  return top + (i / (HORSES.length - 1)) * (bottom - top);
}

function drawTrackBg(c, w, h) {
  // Sky gradient
  const sky = c.createLinearGradient(0, 0, 0, h * 0.45);
  sky.addColorStop(0, "#1a3a5c");
  sky.addColorStop(1, "#2d6a9f");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h * 0.45);

  // Stands silhouette
  c.fillStyle = "#0d2236";
  c.beginPath();
  c.moveTo(0, h * 0.45);
  for (let x = 0; x <= w; x += 18) {
    c.lineTo(x, h * 0.45 - (x % 36 === 0 ? 18 : 8));
  }
  c.lineTo(w, h * 0.45);
  c.closePath();
  c.fill();

  // Ground
  const ground = c.createLinearGradient(0, h * 0.45, 0, h);
  ground.addColorStop(0, "#5a3e1b");
  ground.addColorStop(1, "#3b2710");
  c.fillStyle = ground;
  c.fillRect(0, h * 0.45, w, h);

  // Track lanes (dirt stripes)
  for (let i = 0; i < HORSES.length; i++) {
    const y = laneY(i, h);
    c.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
    c.fillRect(0, y - 16, w, 30);
  }

  // Finish line
  const fx = w - 30;
  c.fillStyle = "rgba(255,255,255,0.9)";
  c.fillRect(fx, h * 0.45, 4, h);
  // Checkered pattern on finish
  const sq = 8;
  for (let row = 0; row * sq < h; row++) {
    for (let col = 0; col < 2; col++) {
      if ((row + col) % 2 === 0) {
        c.fillStyle = "#000";
        c.fillRect(fx + col * sq, h * 0.45 + row * sq, sq, sq);
      }
    }
  }

  // Crowd dots (tiny)
  c.fillStyle = "rgba(255,255,255,0.15)";
  for (let x = 10; x < w; x += 12) {
    c.beginPath();
    c.arc(x, h * 0.3 + Math.sin(x) * 6, 2, 0, Math.PI * 2);
    c.fill();
  }
}

function drawHorse(c, x, y, bodyColor, jockeyColor, frame) {
  const t = frame;
  // Leg offsets for gallop cycle
  const legPhase = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5];
  const legLen = 10;

  // Body bob
  const bob = Math.sin(t * 0.4) * 2;

  // Body
  c.save();
  c.translate(x, y + bob);

  // Shadow
  c.fillStyle = "rgba(0,0,0,0.25)";
  c.beginPath();
  c.ellipse(4, 12, 16, 4, 0, 0, Math.PI * 2);
  c.fill();

  // Legs
  c.strokeStyle = bodyColor;
  c.lineWidth = 2.5;
  c.lineCap = "round";
  legPhase.forEach((phase, li) => {
    const swing = Math.sin(t * 0.4 + phase) * legLen;
    const lx = li < 2 ? -8 : 6;
    c.beginPath();
    c.moveTo(lx, 4);
    c.lineTo(lx + swing * 0.5, 14);
    c.stroke();
  });

  // Horse body (ellipse)
  c.fillStyle = bodyColor;
  c.beginPath();
  c.ellipse(0, 0, 18, 9, -0.15, 0, Math.PI * 2);
  c.fill();

  // Neck
  c.beginPath();
  c.moveTo(12, -4);
  c.quadraticCurveTo(18, -14, 16, -18);
  c.lineWidth = 7;
  c.strokeStyle = bodyColor;
  c.stroke();

  // Head
  c.fillStyle = bodyColor;
  c.beginPath();
  c.ellipse(17, -20, 7, 5, 0.5, 0, Math.PI * 2);
  c.fill();

  // Eye
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(20, -21, 1.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#000";
  c.beginPath();
  c.arc(20.5, -21, 0.8, 0, Math.PI * 2);
  c.fill();

  // Mane
  c.strokeStyle = "#fff8";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(14, -18);
  c.quadraticCurveTo(10, -12, 8, -8);
  c.stroke();

  // Tail
  const tailSwing = Math.sin(t * 0.4 + 1) * 8;
  c.strokeStyle = "#fff8";
  c.lineWidth = 2.5;
  c.beginPath();
  c.moveTo(-16, -2);
  c.quadraticCurveTo(-24 + tailSwing, 4, -22 + tailSwing, 10);
  c.stroke();

  // Jockey body
  c.fillStyle = jockeyColor;
  c.beginPath();
  c.ellipse(4, -14, 5, 7, -0.3, 0, Math.PI * 2);
  c.fill();

  // Jockey head (helmet)
  c.fillStyle = jockeyColor;
  c.beginPath();
  c.arc(8, -22, 5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(8, -22, 3, 0, Math.PI * 2);
  c.fill();

  // Jockey arm/whip
  const whipSwing = Math.sin(t * 0.4) * 5;
  c.strokeStyle = "#fff";
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(6, -16);
  c.lineTo(14 + whipSwing, -26 + whipSwing * 0.3);
  c.stroke();

  c.restore();
}

window.selectHorse = (i) => {
  if (horseRunning) return;
  selectedHorse = { index: i, odd: horseOdds[i] };
  document.querySelectorAll(".horse-item").forEach((el, j) => {
    el.classList.toggle("selected", j === i);
  });
};

window.runHorse = async () => {
  if (!selectedHorse) {
    showToast("Escolha um cavalo!", "lose");
    return;
  }
  if (horseRunning) return;
  const ctx = await placeBet("horseBet", "Corrida de Cavalos");
  if (!ctx) return;

  horseRunning = true;
  document.getElementById("horseBtn").disabled = true;

  const canvas = document.getElementById("horseCanvas");
  const c = canvas.getContext("2d");
  const W = canvas.width,
    H = canvas.height;
  const TRACK_END = W - 34;

  const winnerIdx = Math.floor(Math.random() * HORSES.length);
  const positions = HORSES.map(() => 0);
  const speeds = HORSES.map((_, i) => 1.2 + Math.random() * 1.0);
  // Ensure winner wins
  speeds[winnerIdx] += 0.5;

  // Dust particles
  const dust = [];
  let frame = 0;

  await new Promise((resolve) => {
    function tick() {
      frame++;
      let done = false;

      // Update positions
      HORSES.forEach((_, i) => {
        if (positions[i] >= 1) return;
        const burst = Math.random() < 0.08 ? 1.6 : 1.0; // random burst
        positions[i] = Math.min(
          1,
          positions[i] + (speeds[i] * burst) / TRACK_END,
        );
        if (positions[i] >= 1) done = true;

        // Spawn dust
        if (frame % 3 === 0) {
          const hx = 40 + positions[i] * TRACK_END;
          const hy = laneY(i, H);
          dust.push({
            x: hx - 20,
            y: hy + 8,
            life: 1,
            vx: -1 - Math.random(),
            vy: -0.5 + Math.random(),
          });
        }
      });

      // Update dust
      for (let d of dust) {
        d.x += d.vx;
        d.y += d.vy;
        d.life -= 0.04;
      }
      dust.splice(0, dust.filter((d) => d.life <= 0).length);

      // Draw
      drawTrackBg(c, W, H);

      // Draw dust
      dust.forEach((d) => {
        c.fillStyle = `rgba(180,140,80,${d.life * 0.4})`;
        c.beginPath();
        c.arc(d.x, d.y, 3 * d.life, 0, Math.PI * 2);
        c.fill();
      });

      // Sort by position for overlap (draw behind first)
      const order = HORSES.map((_, i) => i).sort(
        (a, b) => positions[a] - positions[b],
      );
      order.forEach((i) => {
        const hx = 40 + positions[i] * TRACK_END;
        const hy = laneY(i, H);
        drawHorse(c, hx, hy, HORSES[i].color, HORSES[i].jockey, frame + i * 10);

        // Name tag
        c.font = "bold 10px sans-serif";
        c.fillStyle = HORSES[i].color;
        c.fillText(HORSES[i].name, Math.max(8, hx - 16), hy - 16);
      });

      if (done) {
        resolve();
        return;
      }
      horseAnimFrame = requestAnimationFrame(tick);
    }
    horseAnimFrame = requestAnimationFrame(tick);
  });

  // Final frame — show winner at finish
  drawTrackBg(c, W, H);
  HORSES.forEach((h, i) => {
    const hx = 40 + positions[i] * TRACK_END;
    drawHorse(c, hx, laneY(i, H), h.color, h.jockey, frame);
  });

  const won = winnerIdx === selectedHorse.index;
  const netChange = won
    ? Math.floor(ctx.bet * selectedHorse.odd - ctx.bet)
    : -ctx.bet;

  setResult(
    "horseResult",
    won
      ? `🏆 ${HORSES[winnerIdx].name} venceu! Você apostou certo! +${formatBC(ctx.bet * selectedHorse.odd)} BC`
      : `❌ ${HORSES[winnerIdx].name} venceu! Perdeu ${formatBC(ctx.bet)} BC`,
    won ? "win" : "lose",
  );
  won
    ? showToast(`Ganhou ${formatBC(ctx.bet * selectedHorse.odd)} BC! 🏆`, "win")
    : showToast(
        `${HORSES[winnerIdx].name} venceu. Perdeu ${formatBC(ctx.bet)} BC`,
        "lose",
      );

  await settleBet(ctx.bet, netChange, "Corrida de Cavalos");
  horseRunning = false;
  document.getElementById("horseBtn").disabled = false;
};

// ============================================================
// 🪙 COIN FLIP
// ============================================================
let coinChoice = null;

window.setCoinChoice = (choice) => {
  coinChoice = choice;
  document
    .getElementById("choiceH")
    .classList.toggle("selected", choice === "heads");
  document
    .getElementById("choiceT")
    .classList.toggle("selected", choice === "tails");
};

window.flipCoin = async () => {
  if (!coinChoice) {
    showToast("Escolha cara ou coroa!", "lose");
    return;
  }
  const ctx = await placeBet("coinBet", "Coin Flip");
  if (!ctx) return;

  const btn = document.getElementById("coinBtn");
  btn.disabled = true;
  const coinEl = document.getElementById("coinEl");
  coinEl.classList.add("flipping");

  await new Promise((r) => setTimeout(r, 1200));
  coinEl.classList.remove("flipping");

  const result = Math.random() < 0.5 ? "heads" : "tails";
  coinEl.textContent = result === "heads" ? "👑" : "🦅";

  const won = result === coinChoice;
  const netChange = won ? ctx.bet : -ctx.bet;

  setResult(
    "coinResult",
    won
      ? `✅ ${result === "heads" ? "CARA" : "COROA"}! Ganhou ${formatBC(ctx.bet * 2)} BC!`
      : `❌ ${result === "heads" ? "CARA" : "COROA"}! Perdeu ${formatBC(ctx.bet)} BC`,
    won ? "win" : "lose",
  );

  won
    ? showToast(`Ganhou ${formatBC(ctx.bet * 2)} BC!`, "win")
    : showToast(`Perdeu ${formatBC(ctx.bet)} BC`, "lose");

  await settleBet(ctx.bet, netChange, "Coin Flip");
  btn.disabled = false;
};

// ============================================================
// 🎲 DICE
// ============================================================
const DICE_EMOJIS = ["", "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"];
let diceChoice = null;

window.setDiceNum = (n) => {
  diceChoice = n;
  document.querySelectorAll(".dice-num").forEach((btn, i) => {
    btn.classList.toggle("selected", i + 1 === n);
  });
};

window.rollDice = async () => {
  if (!diceChoice) {
    showToast("Escolha um número!", "lose");
    return;
  }
  const ctx = await placeBet("diceBet", "Dice");
  if (!ctx) return;

  const btn = document.getElementById("diceBtn");
  btn.disabled = true;
  const display = document.getElementById("diceDisplay");

  // Animate
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 80));
    display.textContent = DICE_EMOJIS[Math.floor(Math.random() * 6) + 1];
  }

  const result = Math.floor(Math.random() * 6) + 1;
  display.textContent = DICE_EMOJIS[result];

  const won = result === diceChoice;
  const netChange = won ? ctx.bet * 5 : -ctx.bet;

  setResult(
    "diceResult",
    won
      ? `🎲 Acertou o ${result}! Ganhou ${formatBC(ctx.bet * 6)} BC! (6x)`
      : `❌ Saiu ${result}. Perdeu ${formatBC(ctx.bet)} BC`,
    won ? "win" : "lose",
  );

  won
    ? showToast(`Acertou! +${formatBC(ctx.bet * 6)} BC 🎲`, "win")
    : showToast(`Saiu ${result}. Perdeu.`, "lose");

  await settleBet(ctx.bet, netChange, "Dice");
  btn.disabled = false;
};

// ============================================================
// 💣 MINES
// ============================================================
const GRID_SIZE = 25;
const MINE_COUNT = 3;
let minesState = {
  active: false,
  mines: [],
  revealed: [],
  gems: 0,
  bet: 0,
  multiplier: 1,
};

function initMinesGrid() {
  minesState = {
    active: false,
    mines: [],
    revealed: Array(GRID_SIZE).fill(false),
    gems: 0,
    bet: 0,
    multiplier: 1,
  };
  document.getElementById("minesMultiplier").textContent = "1.00x";
  document.getElementById("minesGems").textContent = "💎 0 gemas";
  document.getElementById("minesBombs").textContent = `💣 ${MINE_COUNT} minas`;
  document.getElementById("minesCashBtn").disabled = true;
  document.getElementById("minesStartBtn").disabled = false;
  document.getElementById("minesResult").textContent =
    "Inicie o jogo e clique nas células!";
  document.getElementById("minesResult").className = "result-box mt-8";

  document.getElementById("minesGrid").innerHTML = Array(GRID_SIZE)
    .fill(0)
    .map(
      (_, i) =>
        `<div class="mine-cell" id="mineCell${i}" onclick="clickMine(${i})">🟫</div>`,
    )
    .join("");
}

window.startMines = async () => {
  const bet = Math.floor(parseFloat(document.getElementById("minesBet").value));
  if (!bet || bet <= 0) {
    showToast("Valor inválido", "lose");
    return;
  }
  if (bet > currentBalance) {
    showToast("Saldo insuficiente!", "lose");
    return;
  }

  // Place mines randomly
  const mines = new Set();
  while (mines.size < MINE_COUNT)
    mines.add(Math.floor(Math.random() * GRID_SIZE));

  minesState = {
    active: true,
    mines: [...mines],
    revealed: Array(GRID_SIZE).fill(false),
    gems: 0,
    bet,
    multiplier: 1,
  };

  currentBalance -= bet;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  document.getElementById("minesStartBtn").disabled = true;
  document.getElementById("minesCashBtn").disabled = false;
  document.getElementById("minesResult").textContent =
    "Boa sorte! Evite as minas 💣";
};

window.clickMine = async (i) => {
  if (!minesState.active || minesState.revealed[i]) return;

  minesState.revealed[i] = true;
  const cell = document.getElementById(`mineCell${i}`);

  if (minesState.mines.includes(i)) {
    // BOOM
    cell.className = "mine-cell bomb revealed";
    cell.textContent = "💣";
    minesState.active = false;

    // Reveal all mines
    minesState.mines.forEach((mi) => {
      const el = document.getElementById(`mineCell${mi}`);
      el.className = "mine-cell bomb revealed";
      el.textContent = "💣";
    });

    document.getElementById("minesCashBtn").disabled = true;
    setResult(
      "minesResult",
      `💥 BOOM! Perdeu ${formatBC(minesState.bet)} BC!`,
      "lose",
    );
    showToast(
      `Acertou uma mina! Perdeu ${formatBC(minesState.bet)} BC`,
      "lose",
    );

    await applyResult(uid, -minesState.bet, "Mines", {
      bet: minesState.bet,
      gems: minesState.gems,
      won: false,
    });
  } else {
    // GEM!
    cell.className = "mine-cell gem revealed";
    cell.textContent = "💎";
    minesState.gems++;

    // Update multiplier: each gem increases by ~(GRID_SIZE - gems) / (GRID_SIZE - MINE_COUNT - gems)
    const safe = GRID_SIZE - MINE_COUNT;
    const remaining = safe - minesState.gems;
    minesState.multiplier = +(
      minesState.multiplier *
      ((safe - minesState.gems + 1) / (safe - minesState.gems + 2))
    );
    // Simplified formula for better UX
    minesState.multiplier = +(
      1 +
      minesState.gems * 0.4 +
      minesState.gems * minesState.gems * 0.05
    );

    document.getElementById("minesMultiplier").textContent =
      `${minesState.multiplier.toFixed(2)}x`;
    document.getElementById("minesGems").textContent =
      `💎 ${minesState.gems} gemas`;
  }
};

window.cashoutMines = async () => {
  if (!minesState.active || minesState.gems === 0) return;
  minesState.active = false;
  document.getElementById("minesCashBtn").disabled = true;

  const winnings = Math.floor(minesState.bet * minesState.multiplier);
  const net = winnings - minesState.bet;

  setResult(
    "minesResult",
    `✅ Sacou! ${minesState.gems} 💎 × ${minesState.multiplier}x = +${formatBC(winnings)} BC`,
    "win",
  );
  showToast(`Sacou ${minesState.multiplier}x! +${formatBC(net)} BC`, "win");

  currentBalance = await applyResult(uid, net, "Mines", {
    bet: minesState.bet,
    gems: minesState.gems,
    won: true,
  });
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
};

window.closeMines = () => {
  if (minesState.active) {
    minesState.active = false;
    applyResult(uid, -minesState.bet, "Mines", {
      bet: minesState.bet,
      gems: minesState.gems,
      won: false,
    });
  }
  closeModal("minesModal");
};
