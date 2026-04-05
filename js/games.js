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
  const bet = parseFloat(document.getElementById(betInputId).value);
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
 
  closeModal("crashModal");
 
// ============================================================
// 🐎 HORSE RACING
// ============================================================
const HORSES = [
  { name: "Raio", emoji: "🐎", color: "#f5c842" },
  { name: "Trovão", emoji: "🏇", color: "#00e5ff" },
  { name: "Vento", emoji: "🐎", color: "#7b2ff7" },
  { name: "Foguete", emoji: "🏇", color: "#ff3b5c" },
  { name: "Atleta", emoji: "🐎", color: "#00e676" },
];
 
let selectedHorse = null;
let horseRunning = false;
 
function initHorse() {
  selectedHorse = null;
  horseRunning = false;
  document.getElementById("horseResult").className = "result-box";
  document.getElementById("horseResult").textContent =
    "Escolha um cavalo e aposte!";
  document.getElementById("horseBtn").disabled = false;
 
  document.getElementById("horseTrack").innerHTML = HORSES.map((h, i) => {
    const odd = +(1.5 + Math.random() * 3.5).toFixed(2);
    return `<div class="horse-item" id="horseItem${i}" onclick="selectHorse(${i},${odd})">
      <span class="horse-emoji">${h.emoji}</span>
      <span class="horse-name">${h.name}</span>
      <div class="horse-track-bar"><div class="horse-progress" id="horseBar${i}" style="background:${h.color}"></div></div>
      <span class="horse-odd" id="horseOdd${i}">${odd}x</span>
    </div>`;
  }).join("");
}
 
window.selectHorse = (i, odd) => {
  if (horseRunning) return;
  selectedHorse = { index: i, odd };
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
 
  // Animate
  const positions = [0, 0, 0, 0, 0];
  const speeds = HORSES.map(() => 0.5 + Math.random() * 1.5);
  // Give winner a slight boost
  const winnerIdx = Math.floor(Math.random() * 5);
 
  await new Promise((resolve) => {
    const interval = setInterval(() => {
      let finished = false;
      HORSES.forEach((_, i) => {
        const boost = i === winnerIdx ? 1.3 : 1;
        positions[i] = Math.min(
          100,
          positions[i] + speeds[i] * boost * (Math.random() * 0.8 + 0.6),
        );
        document.getElementById(`horseBar${i}`).style.width =
          positions[i] + "%";
        if (positions[i] >= 100) finished = true;
      });
      if (finished) {
        clearInterval(interval);
        resolve();
      }
    }, 50);
  });
 
  const won = winnerIdx === selectedHorse.index;
  const netChange = won ? +(ctx.bet * selectedHorse.odd - ctx.bet) : -ctx.bet;
 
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
  const bet = parseFloat(document.getElementById("minesBet").value);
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
    ).toFixed(2);
    // Simplified formula for better UX
    minesState.multiplier = +(
      1 +
      minesState.gems * 0.4 +
      minesState.gems * minesState.gems * 0.05
    ).toFixed(2);
 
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
 
  const winnings = +(minesState.bet * minesState.multiplier).toFixed(2);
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
 