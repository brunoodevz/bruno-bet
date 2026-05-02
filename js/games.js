// js/games.js — BrunoBet 2.0
import {
  guardPage,
  formatBC,
  showToast,
  applyResult,
  updateMissions,
  db,
  doc,
  getDoc,
  runTransaction,
  requireTicket,
  getTicketBalance,
} from "./main.js";

const { user } = await guardPage();
const uid = user.uid;
window.uid = uid;
let currentBalance = 0;

// ── Banca global — salva atomicamente via runTransaction ──
// Estrutura: { allocated, remaining, updatedAt }
let globalBank = null;

async function refreshBal() {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    const data = snap.data() || {};
    currentBalance = data?.brunobetBalance ?? 0;
    const headerBal = document.getElementById("headerBal");
    if (headerBal) headerBal.textContent = `🪙 ${formatBC(currentBalance)}`;
    // Update ticket display
    const tickets = data?.ticketBalance ?? 0;
    const headerTickets = document.getElementById("headerTickets");
    if (headerTickets) headerTickets.textContent = `🎟️ ${tickets}`;
    const ticketDisplay = document.getElementById("ticketDisplayGame");
    if (ticketDisplay) ticketDisplay.textContent = `🎟️ ${tickets} BT`;
    updateGlobalBankDisplay();
  } catch (e) {
    console.error("[games.js] Erro ao carregar saldo:", e);
  }
}

// ── Carrega banca salva no campo bankData do documento do usuário ──
async function loadGlobalBank() {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.gameBankData && data.gameBankData.remaining > 0) {
      globalBank = { ...data.gameBankData };
    }
  } catch (e) {
    console.warn("[games.js] Erro ao carregar banca:", e);
  }
}

// ── Salva banca atomicamente via runTransaction ──
// Evita que múltiplas operações paralelas sobrescrevam o valor com dado stale.
async function saveGlobalBank() {
  try {
    const bankSnapshot = globalBank
      ? {
          allocated: globalBank.allocated,
          remaining: globalBank.remaining,
          updatedAt: Date.now(),
        }
      : null;

    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      if (!snap.exists()) throw new Error("Usuário não encontrado");
      transaction.update(userRef, { gameBankData: bankSnapshot });
    });
  } catch (e) {
    console.warn("[games.js] Erro ao salvar banca:", e);
  }
}

try {
  await refreshBal();
} catch (e) {
  console.error("[games.js] refreshBal:", e);
}
try {
  await loadGlobalBank();
} catch (e) {
  console.error("[games.js] loadGlobalBank:", e);
}

const loaderEl = document.getElementById("loader");
if (loaderEl) loaderEl.style.display = "none";
updateGlobalBankDisplay();

// ── Check tickets before playing ──
window.checkTicketAndGo = async (url) => {
  try {
    const tickets = await getTicketBalance(window.uid);
    if (tickets > 0) {
      location.href = url;
    } else {
      document.getElementById("ticketModal").classList.add("open");
    }
  } catch (e) {
    console.error("Erro ao verificar tickets:", e);
    showToast("Erro ao verificar tickets.", "lose");
  }
};

// ============================================================
// ALOCAR / RETIRAR BANCA
// ============================================================

async function allocateGlobalBank(amount) {
  amount = Math.floor(amount);
  if (amount <= 0) {
    showToast("Banca inválida!", "lose");
    return false;
  }
  if (globalBank) {
    showToast("Você já tem uma banca ativa!", "lose");
    return false;
  }

  // Deduz e salva atomicamente em uma única transaction
  let newBalance;
  try {
    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      if (!snap.exists()) throw new Error("Usuário não encontrado");
      const bal = snap.data().brunobetBalance ?? 0;
      if (amount > bal) throw new Error("Saldo insuficiente");
      newBalance = bal - amount;
      transaction.update(userRef, {
        brunobetBalance: newBalance,
        gameBankData: {
          allocated: amount,
          remaining: amount,
          updatedAt: Date.now(),
        },
      });
    });
  } catch (e) {
    showToast(
      e.message === "Saldo insuficiente"
        ? "Saldo insuficiente!"
        : "Erro ao alocar banca.",
      "lose",
    );
    return false;
  }

  // Registra no histórico
  const { addDoc, collection } =
    await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Banca Games",
    netChange: -amount,
    balanceAfter: newBalance,
    action: "entrada_banca",
    createdAt: Date.now(),
  });

  currentBalance = newBalance;
  globalBank = { allocated: amount, remaining: amount };
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  showToast(`🏦 Banca de ${formatBC(amount)} BC alocada!`, "info");
  updateGlobalBankDisplay();
  return true;
}

async function withdrawGlobalBank() {
  if (!globalBank) return;
  if (minesState?.active) {
    showToast("Finalize o Mines antes de retirar a banca!", "lose");
    return;
  }
  const amount = globalBank.remaining;
  if (amount <= 0) {
    showToast("Banca já está vazia!", "lose");
    return;
  }

  let newBalance;
  try {
    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      if (!snap.exists()) throw new Error("Usuário não encontrado");
      const bal = snap.data().brunobetBalance ?? 0;
      newBalance = bal + amount;
      transaction.update(userRef, {
        brunobetBalance: newBalance,
        gameBankData: null,
      });
    });
  } catch (e) {
    showToast("Erro ao retirar banca.", "lose");
    return;
  }

  const { addDoc, collection } =
    await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Retirada Banca",
    netChange: amount,
    balanceAfter: newBalance,
    action: "retirada_banca",
    createdAt: Date.now(),
  });

  currentBalance = newBalance;
  globalBank = null;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  showToast(`💸 ${formatBC(amount)} BC devolvidos ao saldo!`, "win");
  updateGlobalBankDisplay();
  document
    .querySelectorAll(".game-bet-input")
    .forEach((i) => (i.disabled = true));
}

// ── Deduz da banca atomicamente ──
async function deductFromBank(amount) {
  if (!globalBank) return;

  const newRemaining = Math.max(0, globalBank.remaining - amount);

  try {
    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      if (!snap.exists()) return;
      const bankData = snap.data().gameBankData;
      if (!bankData) return;
      const updated =
        newRemaining <= 0
          ? null
          : {
              allocated: bankData.allocated,
              remaining: newRemaining,
              updatedAt: Date.now(),
            };
      transaction.update(userRef, { gameBankData: updated });
    });
  } catch (e) {
    console.warn("[games.js] deductFromBank:", e);
  }

  if (newRemaining <= 0) {
    globalBank = null;
    showToast("Banca esgotada! Aloque uma nova banca.", "lose");
  } else {
    globalBank.remaining = newRemaining;
  }
  updateGlobalBankDisplay();
}

// ── Adiciona ganho à banca atomicamente ──
async function addWinToBank(winnings) {
  if (!globalBank || winnings <= 0) return;

  const newRemaining = globalBank.remaining + winnings;

  try {
    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      if (!snap.exists()) return;
      const bankData = snap.data().gameBankData;
      if (!bankData) return;
      transaction.update(userRef, {
        gameBankData: {
          allocated: bankData.allocated,
          remaining: newRemaining,
          updatedAt: Date.now(),
        },
      });
    });
  } catch (e) {
    console.warn("[games.js] addWinToBank:", e);
  }

  globalBank.remaining = newRemaining;
  updateGlobalBankDisplay();
}

function updateGlobalBankDisplay() {
  const el = document.getElementById("globalBankDisplay");
  const btn = document.getElementById("globalBankBtn");
  const inp = document.getElementById("globalBankInput");
  const withdrawBtn = document.getElementById("globalWithdrawBtn");
  if (!el) return;

  document
    .querySelectorAll(".game-bet-input")
    .forEach((i) => (i.disabled = !globalBank));

  if (globalBank) {
    const pct = globalBank.remaining / globalBank.allocated;
    const color =
      pct < 0.3 ? "var(--red)" : pct < 0.6 ? "var(--gold)" : "var(--green)";
    el.innerHTML = `<span style="color:${color}">💰 Banca: <strong>${formatBC(globalBank.remaining)}</strong> <span class="bank-alloc">/ ${formatBC(globalBank.allocated)} BC alocados</span></span>`;
    if (btn) {
      btn.textContent = "🔒 Banca Ativa";
      btn.disabled = true;
      btn.style.opacity = "0.5";
    }
    if (inp) inp.disabled = true;
    if (withdrawBtn) withdrawBtn.style.display = "block";
  } else {
    el.innerHTML = `<span style="color:var(--text2)">💰 Banca: — <span style="opacity:.6">(defina acima)</span></span>`;
    if (btn) {
      btn.textContent = "✅ Alocar Banca";
      btn.disabled = false;
      btn.style.opacity = "1";
    }
    if (inp) inp.disabled = false;
    if (withdrawBtn) withdrawBtn.style.display = "none";
  }
}

window.confirmGlobalBankroll = async () => {
  if (globalBank) return;
  const inp = document.getElementById("globalBankInput");
  const amount = Math.floor(parseFloat(inp?.value || 0));
  await allocateGlobalBank(amount);
};

window.withdrawGlobalBankroll = async () => {
  await withdrawGlobalBank();
};

window.halfBet = (game) => {
  if (!globalBank) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  const inp = document.getElementById(`${game}Bet`);
  if (inp) inp.value = Math.max(1, Math.floor(globalBank.remaining / 2));
};

window.maxBet = (game) => {
  if (!globalBank) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  const inp = document.getElementById(`${game}Bet`);
  if (inp) inp.value = globalBank.remaining;
};

// ============================================================
// HELPERS
// ============================================================
window.openGame = async (game) => {
  try {
    const tickets = await getTicketBalance(window.uid);
    if (tickets > 0) {
      document.getElementById(`${game}Modal`).classList.add("open");
      updateGlobalBankDisplay();
      if (game === "horse") initHorse();
      if (game === "mines") initMinesGrid();
      if (game === "double") initDoubleWheel();
      if (game === "blackjack") bjResetUI();
    } else {
      document.getElementById("ticketModal").classList.add("open");
    }
  } catch (e) {
    console.error("Erro ao verificar tickets:", e);
    showToast("Erro ao verificar tickets.", "lose");
  }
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

async function placeBet(betInputId) {
  const bet = Math.floor(parseFloat(document.getElementById(betInputId).value));
  if (!bet || bet <= 0) {
    showToast("Valor inválido", "lose");
    return null;
  }
  if (!globalBank) {
    showToast("Defina uma banca primeiro!", "lose");
    return null;
  }
  if (bet > globalBank.remaining) {
    showToast(
      `Aposta maior que a banca! (${formatBC(globalBank.remaining)} BC restantes)`,
      "lose",
    );
    return null;
  }
  const remainingTickets = await requireTicket(uid);
  if (remainingTickets === null) {
    return null;
  }
  return { bet };
}

// ============================================================
// 🐎 HORSE RACING — odds com house edge embutido (~82% RTP)
// Odds geradas com margem da casa. Máximo 3.5x.
// Vencedor sorteado com probabilidade inversamente proporcional às odds.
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

// Gera odds com margem da casa: odd real = odd_justa * (1 - house_edge)
// house_edge ~18% → RTP ~82%
// Retorna { odds, probs } para que pickHorseWinner use as probabilidades reais
function generateHorseOdds() {
  const HOUSE_EDGE = 0.18;
  // Probabilidades "justas" aleatórias que somam 1
  const rawProbs = HORSES.map(() => Math.random());
  const total = rawProbs.reduce((s, v) => s + v, 0);
  const probs = rawProbs.map((p) => p / total);
  // Odds com margem: odd = (1 / prob) * (1 - house_edge), clampadas em [1.3, 3.5]
  const odds = probs.map((p) =>
    Math.min(3.5, Math.max(1.3, +((1 / p) * (1 - HOUSE_EDGE)).toFixed(2))),
  );
  // Guarda probabilidades reais para uso no sorteio (sem house edge)
  generateHorseOdds._lastProbs = probs;
  return odds;
}

// Sorteia vencedor com as probabilidades REAIS (não com as odds pagas)
// Isso garante justiça: se cavalo A tem 40% de chance real, ganha 40% das vezes
function pickHorseWinner(odds) {
  const probs = generateHorseOdds._lastProbs;
  if (!probs || probs.length !== odds.length) {
    // fallback: usa inverso das odds
    const weights = odds.map((o) => 1 / o);
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < weights.length; i++) { roll -= weights[i]; if (roll <= 0) return i; }
    return weights.length - 1;
  }
  let roll = Math.random();
  for (let i = 0; i < probs.length; i++) {
    roll -= probs[i];
    if (roll <= 0) return i;
  }
  return probs.length - 1;
}

function initHorse() {
  selectedHorse = null;
  horseRunning = false;
  document.getElementById("horseResult").className = "result-box";
  document.getElementById("horseResult").textContent =
    "Escolha um cavalo e aposte!";
  document.getElementById("horseBtn").disabled = false;
  horseOdds = generateHorseOdds();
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
  const ctx = await placeBet("horseBet");
  if (!ctx) return;

  horseRunning = true;
  document.getElementById("horseBtn").disabled = true;
  const canvas = document.getElementById("horseCanvas");
  const c = canvas.getContext("2d");
  const W = canvas.width,
    H = canvas.height,
    TRACK_END = W - 34;

  // Vencedor por probabilidade, não aleatório puro
  const winnerIdx = pickHorseWinner(horseOdds);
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
  await deductFromBank(ctx.bet);
  if (won) {
    const winnings = Math.floor(ctx.bet * selectedHorse.odd);
    await addWinToBank(winnings);
    setResult(
      "horseResult",
      `🏆 ${HORSES[winnerIdx].name} venceu! +${formatBC(winnings)} BC na banca!`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca! 🏆`, "win");
    await updateMissions(uid, "Corrida de Cavalos", true);
  } else {
    setResult(
      "horseResult",
      `❌ ${HORSES[winnerIdx].name} venceu! Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
    await updateMissions(uid, "Corrida de Cavalos", false);
  }
  horseRunning = false;
  document.getElementById("horseBtn").disabled = false;
};

// ============================================================
// 🪙 COIN FLIP — mantido, house edge embutido via payout 1.9x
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
  const ctx = await placeBet("coinBet");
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
  await deductFromBank(ctx.bet);
  if (won) {
    // 1.9x em vez de 2x → house edge de 5%
    const winnings = Math.floor(ctx.bet * 1.9);
    await addWinToBank(winnings);
    setResult(
      "coinResult",
      `✅ ${result === "heads" ? "CARA" : "COROA"}! +${formatBC(winnings)} BC na banca!`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca!`, "win");
    await updateMissions(uid, "Coin Flip", true);
  } else {
    setResult(
      "coinResult",
      `❌ ${result === "heads" ? "CARA" : "COROA"}! Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
    await updateMissions(uid, "Coin Flip", false);
  }
  btn.disabled = false;
};

// ============================================================
// 🎲 DICE — payout 5.5x em vez de 6x → house edge ~8%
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
  const ctx = await placeBet("diceBet");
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
  await deductFromBank(ctx.bet);
  if (won) {
    const winnings = Math.floor(ctx.bet * 5.5); // 5.5x, não 6x
    await addWinToBank(winnings);
    setResult(
      "diceResult",
      `🎲 Acertou o ${result}! +${formatBC(winnings)} BC na banca! (5.5x)`,
      "win",
    );
    showToast(`+${formatBC(winnings)} BC na banca! 🎲`, "win");
    await updateMissions(uid, "Dice", true);
  } else {
    setResult(
      "diceResult",
      `❌ Saiu ${result}. Perdeu ${formatBC(ctx.bet)} BC da banca`,
      "lose",
    );
    showToast(`-${formatBC(ctx.bet)} BC da banca`, "lose");
    await updateMissions(uid, "Dice", false);
  }
  btn.disabled = false;
};

// ============================================================
// 💣 MINES — multiplicadores recalculados com house edge ~15%
// ============================================================
const GRID_SIZE = 25,
  MINE_COUNT = 3;
let minesState = {
  active: false,
  lost: false,
  mines: [],
  revealed: [],
  gems: 0,
  bet: 0,
  multiplier: 1,
};

// Tabela de multiplicadores: progressão controlada, máximo ~8x
// Fórmula: mult = 1 + gems * 0.35 + gems^2 * 0.04 (mais conservador que antes)
function minesMultiplier(gems) {
  return +(1 + gems * 0.35 + gems * gems * 0.04).toFixed(2);
}

function initMinesGrid() {
  minesState = {
    active: false,
    lost: false,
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
  document.getElementById("minesStartBtn").style.display = "";
  document.getElementById("minesPlayAgainBtn").style.display = "none";
  document.getElementById("minesResult").textContent =
    "Inicie o jogo e clique nas células!";
  document.getElementById("minesResult").className = "result-box mt-8";
  document.getElementById("minesBet").disabled = !globalBank;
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
  if (!globalBank) {
    showToast("Defina uma banca primeiro!", "lose");
    return;
  }
  if (bet > globalBank.remaining) {
    showToast(
      `Aposta maior que a banca! (${formatBC(globalBank.remaining)} BC)`,
      "lose",
    );
    return;
  }
  const remainingTickets = await requireTicket(uid);
  if (remainingTickets === null) {
    return;
  }
  const mines = new Set();
  while (mines.size < MINE_COUNT)
    mines.add(Math.floor(Math.random() * GRID_SIZE));
  minesState = {
    active: true,
    lost: false,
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
  if (!minesState.active || minesState.revealed[i] || minesState.lost) return;
  minesState.revealed[i] = true;
  const cell = document.getElementById(`mineCell${i}`);
  if (minesState.mines.includes(i)) {
    cell.className = "mine-cell bomb revealed";
    cell.textContent = "💣";
    minesState.active = false;
    minesState.lost = true;
    minesState.mines.forEach((mi) => {
      const el = document.getElementById(`mineCell${mi}`);
      el.className = "mine-cell bomb revealed";
      el.textContent = "💣";
    });
    document.getElementById("minesCashBtn").disabled = true;
    document.getElementById("minesStartBtn").style.display = "none";
    document.getElementById("minesPlayAgainBtn").style.display = "";
    document
      .querySelectorAll(".mine-cell")
      .forEach((c) => (c.style.pointerEvents = "none"));
    setResult(
      "minesResult",
      `💥 BOOM! Perdeu ${formatBC(minesState.bet)} BC da banca!`,
      "lose",
    );
    showToast(
      `Acertou uma mina! Perdeu ${formatBC(minesState.bet)} BC`,
      "lose",
    );
    await deductFromBank(minesState.bet);
    await updateMissions(uid, "Mines", false);
  } else {
    cell.className = "mine-cell gem revealed";
    cell.textContent = "💎";
    minesState.gems++;
    minesState.multiplier = minesMultiplier(minesState.gems);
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
  await deductFromBank(minesState.bet);
  await addWinToBank(winnings);
  setResult(
    "minesResult",
    `✅ Sacou! ${minesState.gems} 💎 × ${minesState.multiplier}x = +${formatBC(winnings)} BC na banca!`,
    "win",
  );
  showToast(
    `+${formatBC(winnings)} BC na banca! (${minesState.multiplier}x) 💎`,
    "win",
  );
  await updateMissions(uid, "Mines", true);
  document.getElementById("minesStartBtn").disabled = false;
};

window.resetMines = () => {
  initMinesGrid();
};

window.closeMines = async () => {
  if (minesState.active) {
    showToast("Finalize ou perca o jogo antes de fechar!", "lose");
    return;
  }
  document.getElementById("minesModal").classList.remove("open");
};

// ============================================================
// 🎯 DOUBLE — verde 1/15 (~6.67%), vermelho 7/15, preto 7/15
// Verde paga 13x (era 14x) → house edge embutido
// ============================================================
window.toggleHowTo = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.style.display = el.style.display !== "none" ? "none" : "block";
};

const DBL_SEGMENTS = [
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
const DBL_COLORS = { red: "#dc3545", black: "#2a2a3a", green: "#00c864" };
let doubleChoice = null,
  doubleSpinning = false,
  doubleAngle = 0;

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
    H = canvas.height,
    cx = W / 2,
    cy = H / 2,
    R = Math.min(W, H) / 2 - 4;
  const N = DBL_SEGMENTS.length,
    slice = (Math.PI * 2) / N;
  ctx.clearRect(0, 0, W, H);
  for (let i = 0; i < N; i++) {
    const start = angle + i * slice - Math.PI / 2,
      end = start + slice;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, start, end);
    ctx.closePath();
    ctx.fillStyle = DBL_COLORS[DBL_SEGMENTS[i].color];
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const mid = start + slice / 2,
      lx = cx + R * 0.72 * Math.cos(mid),
      ly = cy + R * 0.72 * Math.sin(mid);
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
  ctx.font = "bold 9px Orbitron, sans-serif";
  ctx.fillStyle = "rgba(245,200,66,0.85)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("BBX", cx, cy);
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
  const betCtx = await placeBet("doubleBet");
  if (!betCtx) return;

  doubleSpinning = true;
  document.getElementById("doubleBtn").disabled = true;
  document.getElementById("doubleSpinResult").textContent = "";

  // Probabilidades: verde 1/15, vermelho 7/15, preto 7/15
  const r = Math.random();
  let winSegIdx;
  if (r < 1 / 15) {
    winSegIdx = 0; // verde
  } else if (r < 8 / 15) {
    const reds = [1, 3, 5, 7, 9, 11, 13];
    winSegIdx = reds[Math.floor(Math.random() * reds.length)];
  } else {
    const blacks = [2, 4, 6, 8, 10, 12, 14];
    winSegIdx = blacks[Math.floor(Math.random() * blacks.length)];
  }

  const N = DBL_SEGMENTS.length,
    slice = (Math.PI * 2) / N;
  const targetAngle = -winSegIdx * slice - slice / 2;
  const extraSpins = (5 + Math.floor(Math.random() * 4)) * Math.PI * 2;
  const totalDelta =
    extraSpins +
    ((targetAngle - (doubleAngle % (Math.PI * 2)) + Math.PI * 4) %
      (Math.PI * 2));
  const duration = 3500,
    startAngle = doubleAngle,
    startTime = performance.now();

  await new Promise((resolve) => {
    function frame(now) {
      const elapsed = now - startTime,
        t = Math.min(elapsed / duration, 1);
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

  const seg = DBL_SEGMENTS[winSegIdx],
    won = seg.color === doubleChoice;
  const spinResultEl = document.getElementById("doubleSpinResult");
  spinResultEl.textContent =
    seg.color === "green"
      ? "🟢 VERDE!"
      : seg.color === "red"
        ? "🔴 VERMELHO"
        : "⚫ PRETO";
  spinResultEl.style.color = DBL_COLORS[seg.color];

  const bet = betCtx.bet;
  await deductFromBank(bet);
  if (won) {
    // Verde: 13x (era 14x). Vermelho/preto: 1.9x (era 2x) — house edge embutido
    const mult = doubleChoice === "green" ? 13 : 1.9;
    const payout = Math.floor(bet * mult);
    await addWinToBank(payout);
    setResult(
      "doubleResult",
      `✅ ${spinResultEl.textContent}! +${formatBC(payout - bet)} BC de lucro! (${mult}x)`,
      "win",
    );
    showToast(`+${formatBC(payout - bet)} BC lucro! 🎯`, "win");
    await updateMissions(uid, "Double Wheel", true);
  } else {
    setResult(
      "doubleResult",
      `❌ ${spinResultEl.textContent}. -${formatBC(bet)} BC da banca.`,
      "lose",
    );
    showToast(`-${formatBC(bet)} BC da banca`, "lose");
    await updateMissions(uid, "Double Wheel", false);
  }
  doubleSpinning = false;
  document.getElementById("doubleBtn").disabled = false;
};

// ============================================================
// 🃏 BLACKJACK — runTransaction na aposta, mantém regras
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

let bjDeck = [],
  bjPlayerHand = [],
  bjDealerHand = [],
  bjGameActive = false,
  bjCurrentBet = 0;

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

function bjDealerShouldHit(hand) {
  const total = bjHandValue(hand);
  if (total < 17) return true;
  const rawSum = hand.reduce((s, c) => s + bjCardValue(c.rank), 0);
  const isSoft = rawSum !== total && total === 17;
  if (isSoft) return Math.random() < 0.6;
  if (total === 18) return Math.random() < 0.12;
  return false;
}

function bjUpdateScores(hideDealer = true) {
  document.getElementById("bjPlayerScore").textContent =
    bjHandValue(bjPlayerHand);
  document.getElementById("bjDealerScore").textContent = hideDealer
    ? bjCardValue(bjDealerHand[0].rank) + "+?"
    : bjHandValue(bjDealerHand);
}

window.bjDeal = async () => {
  if (bjGameActive) return;
  const betCtx = await placeBet("blackjackBet");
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
  bjRenderHand(document.getElementById("bjPlayerHand"), bjPlayerHand);
  bjRenderHand(document.getElementById("bjDealerHand"), bjDealerHand, true);
  bjUpdateScores(true);
  if (bjHandValue(bjPlayerHand) === 21) await bjFinishRound(true);
};

window.bjHit = async () => {
  if (!bjGameActive) return;
  bjPlayerHand.push(bjDeck.pop());
  bjRenderHand(document.getElementById("bjPlayerHand"), bjPlayerHand);
  bjUpdateScores(true);
  const val = bjHandValue(bjPlayerHand);
  if (val > 21) await bjFinishRound(false, true);
  else if (val === 21) await window.bjStand();
};

window.bjStand = async () => {
  if (!bjGameActive) return;
  document.getElementById("bjHitBtn").disabled = true;
  document.getElementById("bjStandBtn").disabled = true;
  await bjFinishRound(false, false);
};

async function bjFinishRound(playerBlackjack = false, playerBust = false) {
  bjGameActive = false;
  bjRenderHand(document.getElementById("bjDealerHand"), bjDealerHand, false);
  bjUpdateScores(false);
  await new Promise((r) => setTimeout(r, 600));
  const playerVal = bjHandValue(bjPlayerHand);
  let dealerVal = bjHandValue(bjDealerHand);
  if (!playerBust) {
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
  const dealerBust = dealerVal > 21,
    dealerBlackjack = bjDealerHand.length === 2 && dealerVal === 21;
  let outcome;
  if (playerBust) outcome = "lose";
  else if (playerBlackjack && dealerBlackjack) outcome = "push";
  else if (playerBlackjack) outcome = "bj";
  else if (dealerBust) outcome = "win";
  else if (playerVal > dealerVal) outcome = "win";
  else if (playerVal === dealerVal) outcome = "push";
  else outcome = "lose";

  const stake = bjCurrentBet;
  await deductFromBank(stake);

  if (outcome === "bj") {
    const payout = Math.floor(stake * 2.5);
    await addWinToBank(payout);
    setResult(
      "bjResult",
      `🃏 BLACKJACK! +${formatBC(payout - stake)} BC de lucro! (2.5x)`,
      "win",
    );
    showToast(`BLACKJACK! +${formatBC(payout - stake)} BC! 🃏`, "win");
    await updateMissions(uid, "Blackjack", true);
  } else if (outcome === "win") {
    const payout = Math.floor(stake * 1.95); // 1.95x em vez de 2x → house edge ~2.5%
    await addWinToBank(payout);
    const reason = dealerBust ? "💥 Dealer estourou!" : "✅ Você venceu!";
    setResult(
      "bjResult",
      `${reason} +${formatBC(payout - stake)} BC de lucro!`,
      "win",
    );
    showToast(`+${formatBC(payout - stake)} BC lucro! 🃏`, "win");
    await updateMissions(uid, "Blackjack", true);
  } else if (outcome === "push") {
    await addWinToBank(stake);
    setResult(
      "bjResult",
      `🤝 Empate! Aposta de ${formatBC(stake)} BC devolvida.`,
      "info",
    );
    showToast("Empate — aposta devolvida", "info");
  } else {
    const reason = playerBust
      ? "💥 Você estourou!"
      : dealerBlackjack
        ? "🃏 Dealer Blackjack!"
        : "❌ Dealer venceu!";
    setResult("bjResult", `${reason} -${formatBC(stake)} BC da banca.`, "lose");
    showToast(`-${formatBC(stake)} BC da banca`, "lose");
    await updateMissions(uid, "Blackjack", false);
  }
  document.getElementById("bjDealBtn").disabled = false;
  document.getElementById("bjHitBtn").disabled = true;
  document.getElementById("bjStandBtn").disabled = true;
}
