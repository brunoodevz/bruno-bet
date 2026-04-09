// js/games.js
import {
  guardPage,
  formatBC,
  showToast,
  applyResult,
  db,
  doc,
  getDoc,
  updateDoc,
  setDoc,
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
// SISTEMA DE BANCA PERMANENTE
// - Ao alocar: deduz do saldo, salva em Firestore (gameBanks/{uid})
// - Banca NÃO pode ser devolvida — fica no jogo até acabar
// - GANHOS vão diretamente para a conta corrente (brunobetBalance)
// - PERDAS saem apenas da banca em Firestore
// ============================================================

const BANK_DOC = () => doc(db, "gameBanks", uid);
const gameBankrolls = {};

async function loadBanksFromFirestore() {
  try {
    const snap = await getDoc(BANK_DOC());
    if (snap.exists()) {
      const data = snap.data();
      ["horse", "coin", "dice", "mines", "double", "blackjack"].forEach(
        (game) => {
          if (data[game] && data[game].remaining > 0) {
            gameBankrolls[game] = { ...data[game] };
          }
        },
      );
    }
  } catch (e) {
    console.warn("Erro ao carregar bancas:", e);
  }
}

async function saveBankToFirestore(game) {
  const b = gameBankrolls[game];
  const payload = {};
  ["horse", "coin", "dice", "mines", "double", "blackjack"].forEach((g) => {
    payload[g] = gameBankrolls[g]
      ? {
          allocated: gameBankrolls[g].allocated,
          remaining: gameBankrolls[g].remaining,
          updatedAt: Date.now(),
        }
      : null;
  });
  try {
    await setDoc(BANK_DOC(), payload, { merge: true });
  } catch (e) {
    console.warn("Erro ao salvar banca:", e);
  }
}

await loadBanksFromFirestore();

async function allocateBankroll(game, amount) {
  amount = Math.floor(amount);
  if (amount <= 0) {
    showToast("Banca inválida!", "lose");
    return false;
  }
  if (amount > currentBalance) {
    showToast("Saldo insuficiente para essa banca!", "lose");
    return false;
  }
  if (gameBankrolls[game]) {
    showToast("Você já tem uma banca ativa nesse jogo!", "lose");
    return false;
  }

  currentBalance = await applyResult(uid, -amount, "Banca", {
    game,
    action: "entrada_banca",
    banca: amount,
  });
  gameBankrolls[game] = { allocated: amount, remaining: amount };
  await saveBankToFirestore(game);
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  showToast(`🏦 Banca de ${formatBC(amount)} BC alocada!`, "info");
  return true;
}

async function withdrawBankroll(game) {
  const b = gameBankrolls[game];
  if (!b) return;
  const amount = b.remaining;
  if (amount <= 0) {
    showToast("Banca já está vazia!", "lose");
    return;
  }

  delete gameBankrolls[game];
  await saveBankToFirestore(game);

  currentBalance = await applyResult(uid, amount, "Retirada de Banca", {
    game,
    action: "retirada_banca",
    valor: amount,
  });
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  showToast(`💸 ${formatBC(amount)} BC devolvidos ao saldo!`, "win");
  updateBankrollDisplay(game);
}

async function deductFromBank(game, amount) {
  const b = gameBankrolls[game];
  if (!b) return;
  b.remaining = Math.max(0, b.remaining - amount);
  if (b.remaining === 0) {
    delete gameBankrolls[game];
    showToast("Banca esgotada! Aloque uma nova banca.", "lose");
  }
  await saveBankToFirestore(game);
  updateBankrollDisplay(game);
}

async function addWinToBank(game, winnings) {
  const b = gameBankrolls[game];
  if (!b || winnings <= 0) return;
  b.remaining += winnings;
  await saveBankToFirestore(game);
  updateBankrollDisplay(game);
}

function updateBankrollDisplay(game) {
  const el = document.getElementById(`${game}BankrollDisplay`);
  if (!el) return;
  const b = gameBankrolls[game];
  const btn = document.getElementById(`${game}BankrollBtn`);
  const inp = document.getElementById(`${game}BankrollInput`);
  const withdrawBtn = document.getElementById(`${game}WithdrawBtn`);

  if (b) {
    const pct = b.remaining / b.allocated;
    const color =
      pct < 0.3 ? "var(--red)" : pct < 0.6 ? "var(--gold)" : "var(--green)";
    el.innerHTML = `<span style="color:${color}">💰 Banca: <strong>${formatBC(b.remaining)}</strong> <span class="bank-alloc">/ ${formatBC(b.allocated)} BC alocados</span></span>`;
    document
      .querySelectorAll(`#${game}Modal .game-bet-input`)
      .forEach((i) => (i.disabled = false));
    if (btn) {
      btn.textContent = "🔒 Banca Ativa";
      btn.disabled = true;
      btn.style.opacity = "0.5";
    }
    if (inp) inp.disabled = true;
    if (withdrawBtn) withdrawBtn.style.display = "block";
  } else {
    el.innerHTML = `<span style="color:var(--text2)">💰 Banca: — <span style="opacity:.6">(defina acima)</span></span>`;
    document
      .querySelectorAll(`#${game}Modal .game-bet-input`)
      .forEach((i) => (i.disabled = true));
    if (btn) {
      btn.textContent = "✅ Alocar Banca";
      btn.disabled = false;
      btn.style.opacity = "1";
    }
    if (inp) inp.disabled = false;
    if (withdrawBtn) withdrawBtn.style.display = "none";
  }
}

window.confirmBankroll = async (game) => {
  if (gameBankrolls[game]) return;
  const inp = document.getElementById(`${game}BankrollInput`);
  const amount = Math.floor(parseFloat(inp?.value || 0));
  const ok = await allocateBankroll(game, amount);
  if (ok) updateBankrollDisplay(game);
};

window.halfBet = (game) => {
  const b = gameBankrolls[game];
  if (!b) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  const half = Math.floor(b.remaining / 2);
  const inp = document.getElementById(`${game}Bet`);
  if (inp) inp.value = Math.max(1, half);
};

window.maxBet = (game) => {
  const b = gameBankrolls[game];
  if (!b) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  const inp = document.getElementById(`${game}Bet`);
  if (inp) inp.value = b.remaining;
};

window.withdrawGameBankroll = async (game) => {
  if (game === "mines" && minesState?.active) {
    showToast("Finalize o jogo de Mines antes de retirar a banca!", "lose");
    return;
  }
  await withdrawBankroll(game);
};

// ============================================================
// HELPERS
// ============================================================
window.openGame = (game) => {
  document.getElementById(`${game}Modal`).classList.add("open");
  updateBankrollDisplay(game);
  if (game === "horse") initHorse();
  if (game === "mines") initMinesGrid();
};

window.closeModal = async (id) => {
  const game = id.replace("Modal", "");
  if (game === "mines" && minesState?.active) {
    showToast("Finalize o jogo de Mines antes de fechar!", "lose");
    return;
  }
  document.getElementById(id).classList.remove("open");
};

function setResult(elId, msg, type = "") {
  const el = document.getElementById(elId);
  el.textContent = msg;
  el.className = `result-box${type ? ` ${type}` : ""}`;
}

async function placeBet(betInputId, game) {
  const bet = Math.floor(parseFloat(document.getElementById(betInputId).value));
  if (!bet || bet <= 0) {
    showToast("Valor inválido", "lose");
    return null;
  }
  const b = gameBankrolls[game];
  if (!b) {
    showToast("Defina uma banca primeiro!", "lose");
    return null;
  }
  if (bet > b.remaining) {
    showToast(
      `Aposta maior que a banca! (${formatBC(b.remaining)} BC restantes)`,
      "lose",
    );
    return null;
  }
  return { bet };
}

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
let selectedHorse = null,
  horseRunning = false,
  horseOdds = [],
  horseAnimFrame = null;

function initHorse() {
  selectedHorse = null;
  horseRunning = false;
  document.getElementById("horseResult").className = "result-box";
  document.getElementById("horseResult").textContent =
    "Escolha um cavalo e aposte!";
  document.getElementById("horseBtn").disabled = false;
  horseOdds = HORSES.map(() => +(1.5 + Math.random() * 3.5).toFixed(2));
  document.getElementById("horseTrack").innerHTML =
    HORSES.map(
      (h, i) => `
      <div class="horse-item" id="horseItem${i}" onclick="selectHorse(${i})">
        <span class="horse-dot" style="background:${h.color}"></span>
        <span class="horse-name">${h.name}</span>
        <span class="horse-odd" id="horseOdd${i}">${horseOdds[i]}x</span>
      </div>`,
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
  return 28 + (i / (HORSES.length - 1)) * (height - 46);
}

function drawTrackBg(c, w, h) {
  const sky = c.createLinearGradient(0, 0, 0, h * 0.45);
  sky.addColorStop(0, "#1a3a5c");
  sky.addColorStop(1, "#2d6a9f");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h * 0.45);
  c.fillStyle = "#0d2236";
  c.beginPath();
  c.moveTo(0, h * 0.45);
  for (let x = 0; x <= w; x += 18)
    c.lineTo(x, h * 0.45 - (x % 36 === 0 ? 18 : 8));
  c.lineTo(w, h * 0.45);
  c.closePath();
  c.fill();
  const ground = c.createLinearGradient(0, h * 0.45, 0, h);
  ground.addColorStop(0, "#5a3e1b");
  ground.addColorStop(1, "#3b2710");
  c.fillStyle = ground;
  c.fillRect(0, h * 0.45, w, h);
  for (let i = 0; i < HORSES.length; i++) {
    const y = laneY(i, h);
    c.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
    c.fillRect(0, y - 16, w, 30);
  }
  const fx = w - 30;
  c.fillStyle = "rgba(255,255,255,0.9)";
  c.fillRect(fx, h * 0.45, 4, h);
  const sq = 8;
  for (let row = 0; row * sq < h; row++)
    for (let col = 0; col < 2; col++)
      if ((row + col) % 2 === 0) {
        c.fillStyle = "#000";
        c.fillRect(fx + col * sq, h * 0.45 + row * sq, sq, sq);
      }
  c.fillStyle = "rgba(255,255,255,0.15)";
  for (let x = 10; x < w; x += 12) {
    c.beginPath();
    c.arc(x, h * 0.3 + Math.sin(x) * 6, 2, 0, Math.PI * 2);
    c.fill();
  }
}

function drawHorse(c, x, y, bodyColor, jockeyColor, frame) {
  const t = frame,
    legPhase = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5],
    legLen = 10,
    bob = Math.sin(t * 0.4) * 2;
  c.save();
  c.translate(x, y + bob);
  c.fillStyle = "rgba(0,0,0,0.25)";
  c.beginPath();
  c.ellipse(4, 12, 16, 4, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = bodyColor;
  c.lineWidth = 2.5;
  c.lineCap = "round";
  legPhase.forEach((phase, li) => {
    const swing = Math.sin(t * 0.4 + phase) * legLen,
      lx = li < 2 ? -8 : 6;
    c.beginPath();
    c.moveTo(lx, 4);
    c.lineTo(lx + swing * 0.5, 14);
    c.stroke();
  });
  c.fillStyle = bodyColor;
  c.beginPath();
  c.ellipse(0, 0, 18, 9, -0.15, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.moveTo(12, -4);
  c.quadraticCurveTo(18, -14, 16, -18);
  c.lineWidth = 7;
  c.strokeStyle = bodyColor;
  c.stroke();
  c.fillStyle = bodyColor;
  c.beginPath();
  c.ellipse(17, -20, 7, 5, 0.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(20, -21, 1.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#000";
  c.beginPath();
  c.arc(20.5, -21, 0.8, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#fff8";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(14, -18);
  c.quadraticCurveTo(10, -12, 8, -8);
  c.stroke();
  const tailSwing = Math.sin(t * 0.4 + 1) * 8;
  c.strokeStyle = "#fff8";
  c.lineWidth = 2.5;
  c.beginPath();
  c.moveTo(-16, -2);
  c.quadraticCurveTo(-24 + tailSwing, 4, -22 + tailSwing, 10);
  c.stroke();
  c.fillStyle = jockeyColor;
  c.beginPath();
  c.ellipse(4, -14, 5, 7, -0.3, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = jockeyColor;
  c.beginPath();
  c.arc(8, -22, 5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(8, -22, 3, 0, Math.PI * 2);
  c.fill();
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
  document
    .querySelectorAll(".horse-item")
    .forEach((el, j) => el.classList.toggle("selected", j === i));
};

window.runHorse = async () => {
  if (!selectedHorse) {
    showToast("Escolha um cavalo!", "lose");
    return;
  }
  if (horseRunning) return;
  const ctx = await placeBet("horseBet", "horse");
  if (!ctx) return;

  horseRunning = true;
  document.getElementById("horseBtn").disabled = true;

  const canvas = document.getElementById("horseCanvas");
  const c = canvas.getContext("2d");
  const W = canvas.width,
    H = canvas.height,
    TRACK_END = W - 34;
  const winnerIdx = Math.floor(Math.random() * HORSES.length);
  const positions = HORSES.map(() => 0);
  const speeds = HORSES.map(() => 1.2 + Math.random() * 1.0);
  speeds[winnerIdx] += 0.5;
  const dust = [];
  let frame = 0;

  await new Promise((resolve) => {
    function tick() {
      frame++;
      let done = false;
      HORSES.forEach((_, i) => {
        if (positions[i] >= 1) return;
        const burst = Math.random() < 0.08 ? 1.6 : 1.0;
        positions[i] = Math.min(
          1,
          positions[i] + (speeds[i] * burst) / TRACK_END,
        );
        if (positions[i] >= 1) done = true;
        if (frame % 3 === 0) {
          const hx = 40 + positions[i] * TRACK_END,
            hy = laneY(i, H);
          dust.push({
            x: hx - 20,
            y: hy + 8,
            life: 1,
            vx: -1 - Math.random(),
            vy: -0.5 + Math.random(),
          });
        }
      });
      for (let d of dust) {
        d.x += d.vx;
        d.y += d.vy;
        d.life -= 0.04;
      }
      dust.splice(0, dust.filter((d) => d.life <= 0).length);
      drawTrackBg(c, W, H);
      dust.forEach((d) => {
        c.fillStyle = `rgba(180,140,80,${d.life * 0.4})`;
        c.beginPath();
        c.arc(d.x, d.y, 3 * d.life, 0, Math.PI * 2);
        c.fill();
      });
      const order = HORSES.map((_, i) => i).sort(
        (a, b) => positions[a] - positions[b],
      );
      order.forEach((i) => {
        const hx = 40 + positions[i] * TRACK_END,
          hy = laneY(i, H);
        drawHorse(c, hx, hy, HORSES[i].color, HORSES[i].jockey, frame + i * 10);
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

  drawTrackBg(c, W, H);
  HORSES.forEach((h, i) =>
    drawHorse(
      c,
      40 + positions[i] * (W - 34),
      laneY(i, H),
      h.color,
      h.jockey,
      frame,
    ),
  );

  const won = winnerIdx === selectedHorse.index;
  await deductFromBank("horse", ctx.bet);
  if (won) {
    const winnings = Math.floor(ctx.bet * selectedHorse.odd);
    await addWinToBank("horse", winnings);
    setResult(
      "horseResult",
      `🏆 ${HORSES[winnerIdx].name} venceu! +${formatBC(winnings)} BC na banca!`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca! 🏆`, "win");
  } else {
    setResult(
      "horseResult",
      `❌ ${HORSES[winnerIdx].name} venceu! Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
  }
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
  const ctx = await placeBet("coinBet", "coin");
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

  await deductFromBank("coin", ctx.bet);
  if (won) {
    const winnings = ctx.bet * 2;
    await addWinToBank("coin", winnings);
    setResult(
      "coinResult",
      `✅ ${result === "heads" ? "CARA" : "COROA"}! +${formatBC(winnings)} BC na banca!`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca!`, "win");
  } else {
    setResult(
      "coinResult",
      `❌ ${result === "heads" ? "CARA" : "COROA"}! Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
  }
  btn.disabled = false;
};

// ============================================================
// 🎲 DICE
// ============================================================
const DICE_EMOJIS = ["", "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"];
let diceChoice = null;

window.setDiceNum = (n) => {
  diceChoice = n;
  document
    .querySelectorAll(".dice-num")
    .forEach((btn, i) => btn.classList.toggle("selected", i + 1 === n));
};

window.rollDice = async () => {
  if (!diceChoice) {
    showToast("Escolha um número!", "lose");
    return;
  }
  const ctx = await placeBet("diceBet", "dice");
  if (!ctx) return;

  const btn = document.getElementById("diceBtn");
  btn.disabled = true;
  const display = document.getElementById("diceDisplay");
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 80));
    display.textContent = DICE_EMOJIS[Math.floor(Math.random() * 6) + 1];
  }

  const result = Math.floor(Math.random() * 6) + 1;
  display.textContent = DICE_EMOJIS[result];
  const won = result === diceChoice;

  await deductFromBank("dice", ctx.bet);
  if (won) {
    const winnings = ctx.bet * 6;
    await addWinToBank("dice", winnings);
    setResult(
      "diceResult",
      `🎲 Acertou o ${result}! +${formatBC(winnings)} BC na banca! (6x)`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca! 🎲`, "win");
  } else {
    setResult(
      "diceResult",
      `❌ Saiu ${result}. Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
  }
  btn.disabled = false;
};

// ============================================================
// 💣 MINES
// ============================================================
const GRID_SIZE = 25,
  MINE_COUNT = 3;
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
  const b = gameBankrolls["mines"];
  if (!b) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  if (bet > b.remaining) {
    showToast(
      `Aposta maior que a banca! (${formatBC(b.remaining)} BC)`,
      "lose",
    );
    return;
  }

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
  document.getElementById("minesStartBtn").disabled = true;
  document.getElementById("minesCashBtn").disabled = false;
  document.getElementById("minesResult").textContent =
    "Boa sorte! Evite as minas 💣";
  document.getElementById("minesMultiplier").textContent = "1.00x";
};

window.clickMine = async (i) => {
  if (!minesState.active || minesState.revealed[i]) return;
  minesState.revealed[i] = true;
  const cell = document.getElementById(`mineCell${i}`);

  if (minesState.mines.includes(i)) {
    cell.className = "mine-cell bomb revealed";
    cell.textContent = "💣";
    minesState.active = false;
    minesState.mines.forEach((mi) => {
      const el = document.getElementById(`mineCell${mi}`);
      el.className = "mine-cell bomb revealed";
      el.textContent = "💣";
    });
    document.getElementById("minesCashBtn").disabled = true;
    setResult(
      "minesResult",
      `💥 BOOM! Perdeu ${formatBC(minesState.bet)} BC da banca!`,
      "lose",
    );
    showToast(
      `Acertou uma mina! Perdeu ${formatBC(minesState.bet)} BC`,
      "lose",
    );
    await deductFromBank("mines", minesState.bet);
    document.getElementById("minesStartBtn").disabled = false;
  } else {
    cell.className = "mine-cell gem revealed";
    cell.textContent = "💎";
    minesState.gems++;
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
  await deductFromBank("mines", minesState.bet);
  await addWinToBank("mines", winnings);
  setResult(
    "minesResult",
    `✅ Sacou! ${minesState.gems} 💎 × ${minesState.multiplier}x = +${formatBC(winnings)} BC na banca!`,
    "win",
  );
  showToast(
    `+${formatBC(winnings)} BC na banca! (${minesState.multiplier}x) 💎`,
    "win",
  );
  document.getElementById("minesStartBtn").disabled = false;
};

window.closeMines = async () => {
  if (minesState.active) {
    showToast("Finalize ou perca o jogo antes de fechar!", "lose");
    return;
  }
  document.getElementById("minesModal").classList.remove("open");
};

// ============================================================
// 🎯 DOUBLE — Roleta com 15 segmentos (7 vermelho, 7 preto, 1 verde)
// ============================================================

// Registro de jogos nas funções existentes
const _origOpenGame = window.openGame;
window.openGame = (game) => {
  if (game === "double") {
    document.getElementById("doubleModal").classList.add("open");
    updateBankrollDisplay("double");
    initDoubleWheel();
    return;
  }
  if (game === "blackjack") {
    document.getElementById("blackjackModal").classList.add("open");
    updateBankrollDisplay("blackjack");
    bjResetUI();
    return;
  }
  _origOpenGame(game);
};

// ============================================================
// ❓ COMO JOGAR — toggle
// ============================================================
window.toggleHowTo = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  const visible = el.style.display !== "none";
  el.style.display = visible ? "none" : "block";
};

// ---- Double wheel ----
const DBL_SEGMENTS = [
  // 15 segmentos: 0=verde, 1-7=vermelho, 8-14=preto (alternando visual)
  { color: "green", label: "0" },
  { color: "red", label: "1" },
  { color: "black", label: "2" },
  { color: "red", label: "3" },
  { color: "black", label: "4" },
  { color: "red", label: "5" },
  { color: "black", label: "6" },
  { color: "red", label: "7" },
  { color: "black", label: "8" },
  { color: "red", label: "9" },
  { color: "black", label: "10" },
  { color: "red", label: "11" },
  { color: "black", label: "12" },
  { color: "red", label: "13" },
  { color: "black", label: "14" },
];

const DBL_COLORS = {
  red: "#dc3545",
  black: "#2a2a3a",
  green: "#00c864",
};

let doubleChoice = null;
let doubleSpinning = false;
let doubleAngle = 0;

function initDoubleWheel() {
  doubleChoice = null;
  doubleSpinning = false;
  document
    .querySelectorAll(".double-choice")
    .forEach((b) => b.classList.remove("selected"));
  document.getElementById("doubleSpinResult").textContent = "";
  document.getElementById("doubleResult").textContent =
    "Escolha uma cor e gire!";
  document.getElementById("doubleResult").className = "result-box";
  document.getElementById("doubleBtn").disabled = false;
  drawDoubleWheel(doubleAngle);
}

function drawDoubleWheel(angle) {
  const canvas = document.getElementById("doubleCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width,
    H = canvas.height;
  const cx = W / 2,
    cy = H / 2,
    R = Math.min(W, H) / 2 - 4;
  const N = DBL_SEGMENTS.length;
  const slice = (Math.PI * 2) / N;

  ctx.clearRect(0, 0, W, H);

  // Draw segments
  for (let i = 0; i < N; i++) {
    const start = angle + i * slice - Math.PI / 2;
    const end = start + slice;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, start, end);
    ctx.closePath();
    ctx.fillStyle = DBL_COLORS[DBL_SEGMENTS[i].color];
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Label
    const mid = start + slice / 2;
    const lx = cx + R * 0.72 * Math.cos(mid);
    const ly = cy + R * 0.72 * Math.sin(mid);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(mid + Math.PI / 2);
    ctx.font = "bold 11px Orbitron, sans-serif";
    ctx.fillStyle = DBL_SEGMENTS[i].color === "black" ? "#ccc" : "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(DBL_SEGMENTS[i].label, 0, 0);
    ctx.restore();
  }

  // Center cap
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 26);
  grad.addColorStop(0, "#2a2a3a");
  grad.addColorStop(1, "#111");
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "rgba(245,200,66,0.5)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // BBX text
  ctx.font = "bold 9px Orbitron, sans-serif";
  ctx.fillStyle = "rgba(245,200,66,0.85)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("BBX", cx, cy);

  // Outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(245,200,66,0.3)";
  ctx.lineWidth = 3;
  ctx.stroke();
}

window.setDoubleChoice = (choice) => {
  if (doubleSpinning) return;
  doubleChoice = choice;
  document
    .getElementById("dblChoiceRed")
    .classList.toggle("selected", choice === "red");
  document
    .getElementById("dblChoiceBlack")
    .classList.toggle("selected", choice === "black");
  document
    .getElementById("dblChoiceGreen")
    .classList.toggle("selected", choice === "green");
};

window.spinDouble = async () => {
  if (!doubleChoice) {
    showToast("Escolha uma cor!", "lose");
    return;
  }
  if (doubleSpinning) return;
  const betCtx = await placeBet("doubleBet", "double");
  if (!betCtx) return;

  doubleSpinning = true;
  document.getElementById("doubleBtn").disabled = true;
  document.getElementById("doubleSpinResult").textContent = "";

  // Decide resultado com probabilidades corretas
  const r = Math.random();
  let winSegIdx;
  if (r < 1 / 15) {
    // green (index 0)
    winSegIdx = 0;
  } else if (r < 8 / 15) {
    // red (indexes 1,3,5,7,9,11,13)
    const reds = [1, 3, 5, 7, 9, 11, 13];
    winSegIdx = reds[Math.floor(Math.random() * reds.length)];
  } else {
    // black (indexes 2,4,6,8,10,12,14)
    const blacks = [2, 4, 6, 8, 10, 12, 14];
    winSegIdx = blacks[Math.floor(Math.random() * blacks.length)];
  }

  const N = DBL_SEGMENTS.length;
  const slice = (Math.PI * 2) / N;

  // Calcular ângulo alvo: segmento winSegIdx precisa estar no topo (needle em -PI/2)
  // A needle aponta para cima (ângulo 0 no canvas = direita; -PI/2 = cima)
  // Segmento i começa em: angle + i*slice - PI/2
  // Queremos centro do segmento winIdx no topo: angle + winIdx*slice + slice/2 - PI/2 = -PI/2
  // => angle = -winIdx*slice - slice/2
  const targetAngle = -winSegIdx * slice - slice / 2;

  // Gira 5-8 voltas completas + ângulo alvo
  const extraSpins = (5 + Math.floor(Math.random() * 4)) * Math.PI * 2;
  const finalAngle = targetAngle + extraSpins;

  // Animação easing
  const startAngle = doubleAngle;
  const delta =
    finalAngle -
    ((((startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) -
      (((targetAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) >
    0
      ? 0
      : 0);
  const totalDelta =
    extraSpins +
    ((targetAngle - (startAngle % (Math.PI * 2)) + Math.PI * 4) %
      (Math.PI * 2));

  const duration = 3500;
  const startTime = performance.now();

  await new Promise((resolve) => {
    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      // ease out cubic
      const ease = 1 - Math.pow(1 - t, 3);
      doubleAngle = startAngle + totalDelta * ease;
      drawDoubleWheel(doubleAngle);
      if (t < 1) requestAnimationFrame(frame);
      else {
        doubleAngle = targetAngle;
        drawDoubleWheel(doubleAngle);
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });

  const seg = DBL_SEGMENTS[winSegIdx];
  const won = seg.color === doubleChoice;
  const segColor = DBL_COLORS[seg.color];

  const spinResultEl = document.getElementById("doubleSpinResult");
  spinResultEl.textContent =
    seg.color === "green"
      ? "🟢 VERDE!"
      : seg.color === "red"
        ? "🔴 VERMELHO"
        : "⚫ PRETO";
  spinResultEl.style.color = segColor;

  // Bet already validated — now settle: deduct bet, on win return bet + profit
  const bet = betCtx.bet;
  await deductFromBank("double", bet);
  if (won) {
    const mult = doubleChoice === "green" ? 14 : 2;
    const payout = bet * mult; // returned stake + profit
    await addWinToBank("double", payout);
    const profit = payout - bet;
    setResult(
      "doubleResult",
      `✅ ${spinResultEl.textContent}! +${formatBC(profit)} BC de lucro! (${mult}x)`,
      "win",
    );
    showToast(`+${formatBC(profit)} BC lucro! 🎯`, "win");
  } else {
    setResult(
      "doubleResult",
      `❌ ${spinResultEl.textContent}. -${formatBC(bet)} BC da banca.`,
      "lose",
    );
    showToast(`-${formatBC(bet)} BC da banca`, "lose");
  }

  doubleSpinning = false;
  document.getElementById("doubleBtn").disabled = false;
};

// ============================================================
// 🃏 BLACKJACK — Dealer com IA própria
// ============================================================

const BJ_SUITS = ["♠", "♣", "♥", "♦"];
const BJ_RANKS = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];

function bjCreateDeck() {
  const deck = [];
  for (const suit of BJ_SUITS)
    for (const rank of BJ_RANKS) deck.push({ suit, rank });
  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function bjCardValue(rank) {
  if (["J", "Q", "K"].includes(rank)) return 10;
  if (rank === "A") return 11;
  return parseInt(rank);
}

function bjHandValue(hand) {
  let total = 0,
    aces = 0;
  for (const c of hand) {
    total += bjCardValue(c.rank);
    if (c.rank === "A") aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

function bjIsRed(suit) {
  return suit === "♥" || suit === "♦";
}

function bjRenderCard(card, hidden = false) {
  if (hidden) return `<div class="bj-card hidden"></div>`;
  const cls = bjIsRed(card.suit) ? "bj-card red-card" : "bj-card";
  return `<div class="${cls}">${card.rank}<br>${card.suit}</div>`;
}

function bjRenderHand(handEl, hand, hideSecond = false) {
  handEl.innerHTML = hand
    .map((c, i) => bjRenderCard(c, hideSecond && i === 1))
    .join("");
}

let bjDeck = [];
let bjPlayerHand = [];
let bjDealerHand = [];
let bjGameActive = false;
let bjCurrentBet = 0;

function bjResetUI() {
  bjGameActive = false;
  bjCurrentBet = 0;
  document.getElementById("bjPlayerHand").innerHTML = "";
  document.getElementById("bjDealerHand").innerHTML = "";
  document.getElementById("bjPlayerScore").textContent = "";
  document.getElementById("bjDealerScore").textContent = "";
  document.getElementById("bjResult").textContent = "Aposte e inicie a rodada!";
  document.getElementById("bjResult").className = "result-box";
  document.getElementById("bjDealBtn").disabled = false;
  document.getElementById("bjHitBtn").disabled = true;
  document.getElementById("bjStandBtn").disabled = true;
}

// ---- Dealer AI ----
// O dealer segue regras de casino mas com pequenas variações comportamentais
// para parecer "vivo" e não totalmente previsível:
// - Base: para em 17+ (hard), sempre pede em <17
// - Soft 17: ~60% das vezes pede mais uma carta
// - Em 18: 12% de chance de arriscar mais uma carta
// - Nunca ultrapassa 21 intencionalmente (mas pode estourar por azar)
function bjDealerShouldHit(hand) {
  const total = bjHandValue(hand);
  if (total < 17) return true;
  // Soft 17 (tem ás valendo 11)
  const rawSum = hand.reduce((s, c) => s + bjCardValue(c.rank), 0);
  const isSoft = rawSum !== total && total === 17;
  if (isSoft) return Math.random() < 0.6; // 60% hit on soft 17
  if (total === 18) return Math.random() < 0.12; // 12% hit on 18 (risky!)
  return false; // stand on 19+
}

function bjUpdateScores(hideDealer = true) {
  const playerScore = bjHandValue(bjPlayerHand);
  document.getElementById("bjPlayerScore").textContent = playerScore;
  if (!hideDealer) {
    document.getElementById("bjDealerScore").textContent =
      bjHandValue(bjDealerHand);
  } else {
    document.getElementById("bjDealerScore").textContent =
      bjCardValue(bjDealerHand[0].rank) + "+?";
  }
}

window.bjDeal = async () => {
  if (bjGameActive) return;
  const betCtx = await placeBet("blackjackBet", "blackjack");
  if (!betCtx) return;

  bjDeck = bjCreateDeck();
  bjPlayerHand = [bjDeck.pop(), bjDeck.pop()];
  bjDealerHand = [bjDeck.pop(), bjDeck.pop()];
  bjCurrentBet = betCtx.bet;
  bjGameActive = true;

  document.getElementById("bjDealBtn").disabled = true;
  document.getElementById("bjHitBtn").disabled = false;
  document.getElementById("bjStandBtn").disabled = false;
  document.getElementById("bjResult").textContent = "";
  document.getElementById("bjResult").className = "result-box";

  const playerHandEl = document.getElementById("bjPlayerHand");
  const dealerHandEl = document.getElementById("bjDealerHand");
  bjRenderHand(playerHandEl, bjPlayerHand);
  bjRenderHand(dealerHandEl, bjDealerHand, true); // esconde 2ª carta do dealer
  bjUpdateScores(true);

  const playerVal = bjHandValue(bjPlayerHand);

  // Checar Blackjack imediato
  if (playerVal === 21) {
    await bjFinishRound(true); // player blackjack — revela dealer
  }
};

window.bjHit = async () => {
  if (!bjGameActive) return;
  bjPlayerHand.push(bjDeck.pop());
  bjRenderHand(document.getElementById("bjPlayerHand"), bjPlayerHand);
  bjUpdateScores(true);

  const val = bjHandValue(bjPlayerHand);
  if (val > 21) {
    // Bust
    await bjFinishRound(false, true);
  } else if (val === 21) {
    // Stand automático
    await bjStand();
  }
};

window.bjStand = async () => {
  if (!bjGameActive) return;
  document.getElementById("bjHitBtn").disabled = true;
  document.getElementById("bjStandBtn").disabled = true;
  await bjFinishRound(false, false);
};

async function bjFinishRound(playerBlackjack = false, playerBust = false) {
  bjGameActive = false;

  // Revelar carta escondida do dealer
  bjRenderHand(document.getElementById("bjDealerHand"), bjDealerHand, false);
  bjUpdateScores(false);
  await new Promise((r) => setTimeout(r, 600));

  const playerVal = bjHandValue(bjPlayerHand);
  let dealerVal = bjHandValue(bjDealerHand);

  if (!playerBust) {
    // Dealer joga (IA)
    while (bjDealerShouldHit(bjDealerHand) && bjHandValue(bjDealerHand) <= 21) {
      await new Promise((r) => setTimeout(r, 700));
      bjDealerHand.push(bjDeck.pop());
      bjRenderHand(
        document.getElementById("bjDealerHand"),
        bjDealerHand,
        false,
      );
      dealerVal = bjHandValue(bjDealerHand);
      document.getElementById("bjDealerScore").textContent = dealerVal;
    }
  }

  dealerVal = bjHandValue(bjDealerHand);
  const dealerBust = dealerVal > 21;
  const dealerBlackjack = bjDealerHand.length === 2 && dealerVal === 21;

  // Determinar resultado
  let outcome; // 'bj', 'win', 'push', 'lose'
  if (playerBust) {
    outcome = "lose";
  } else if (playerBlackjack && dealerBlackjack) {
    outcome = "push";
  } else if (playerBlackjack) {
    outcome = "bj";
  } else if (dealerBust) {
    outcome = "win";
  } else if (playerVal > dealerVal) {
    outcome = "win";
  } else if (playerVal === dealerVal) {
    outcome = "push";
  } else {
    outcome = "lose";
  }

  // Settle bet: deduct stake, return stake+profit on win
  const stake = bjCurrentBet;
  await deductFromBank("blackjack", stake);

  if (outcome === "bj") {
    // Blackjack pays 3:2 → payout = stake * 2.5
    const payout = Math.floor(stake * 2.5);
    await addWinToBank("blackjack", payout);
    const profit = payout - stake;
    setResult(
      "bjResult",
      `🃏 BLACKJACK! +${formatBC(profit)} BC de lucro! (2.5x)`,
      "win",
    );
    showToast(`BLACKJACK! +${formatBC(profit)} BC! 🃏`, "win");
  } else if (outcome === "win") {
    // Normal win pays 1:1 → payout = stake * 2
    const payout = stake * 2;
    await addWinToBank("blackjack", payout);
    const profit = payout - stake;
    const reason = dealerBust ? "💥 Dealer estourou!" : "✅ Você venceu!";
    setResult("bjResult", `${reason} +${formatBC(profit)} BC de lucro!`, "win");
    showToast(`+${formatBC(profit)} BC lucro! 🃏`, "win");
  } else if (outcome === "push") {
    // Push: return stake (no profit, no loss)
    await addWinToBank("blackjack", stake);
    setResult(
      "bjResult",
      `🤝 Empate! Aposta de ${formatBC(stake)} BC devolvida.`,
      "info",
    );
    showToast("Empate — aposta devolvida", "info");
  } else {
    // Lose: stake already deducted above, nothing to add
    const reason = playerBust
      ? "💥 Você estourou!"
      : dealerBlackjack
        ? "🃏 Dealer Blackjack!"
        : "❌ Dealer venceu!";
    setResult("bjResult", `${reason} -${formatBC(stake)} BC da banca.`, "lose");
    showToast(`-${formatBC(stake)} BC da banca`, "lose");
  }

  document.getElementById("bjDealBtn").disabled = false;
  document.getElementById("bjHitBtn").disabled = true;
  document.getElementById("bjStandBtn").disabled = true;
}
