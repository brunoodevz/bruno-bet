// js/sports.js — BrunoBet v2 — Futebol Real + Fictício + Multiplayer
import {
  guardPage,
  formatBC,
  showToast,
  applyResult,
  db,
  doc,
  getDoc,
  updateDoc,
  addDoc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
  orderBy,
  limit,
  serverTimestamp,
  runTransaction,
  requireTicket,
} from "./main.js";
import {
  LEAGUES,
  getAllFixturesForLeague,
  getNext7DaysFixtures,
  parseFixture,
  generateOdds,
  formatKickoff,
} from "./football-api.js";

const { user } = await guardPage();
const uid = user.uid;
let currentBalance = 0;
let currentMode = "real";
let currentLeague = "brasileirao_a";
let currentMultiSub = "real";
let pendingBet = null;
let activeBets = {};
let pollingTimer = null;
let betLocked = false;

// ── username cache ──
const usernameCache = {};
async function getUsername(userId) {
  if (usernameCache[userId]) return usernameCache[userId];
  try {
    const snap = await getDoc(doc(db, "users", userId));
    const name = snap.data()?.username ?? "Jogador";
    usernameCache[userId] = name;
    return name;
  } catch {
    return "Jogador";
  }
}

async function refreshBal() {
  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.data() || {};
  currentBalance = data?.brunobetBalance ?? 0;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  // Update ticket display
  const tickets = data?.ticketBalance ?? 0;
  const headerTickets = document.getElementById("headerTickets");
  if (headerTickets) headerTickets.textContent = `🎟️ ${tickets}`;
  const ticketDisplay = document.getElementById("ticketDisplayGame");
  if (ticketDisplay) ticketDisplay.textContent = `🎟️ ${tickets} BT`;
}
await refreshBal();

async function loadActiveBets() {
  try {
    const q = query(
      collection(db, "brunobetPendingBets"),
      where("uid", "==", uid),
      where("resolved", "==", false),
    );
    const snap = await getDocs(q);
    snap.docs.forEach((d) => {
      activeBets[d.data().fixtureId] = { id: d.id, ...d.data() };
    });
  } catch (e) {
    console.warn("Pending bets:", e);
  }
}
await loadActiveBets();
document.getElementById("loader").style.display = "none";

// ============================================================
// TABS
// ============================================================
window.setMode = (mode) => {
  currentMode = mode;
  document
    .querySelectorAll(".sport-mode-tab")
    .forEach((t) => t.classList.remove("active"));
  document
    .getElementById(
      mode === "real" ? "tabReal" : mode === "fic" ? "tabFic" : "tabMulti",
    )
    .classList.add("active");
  document
    .getElementById("panelReal")
    .classList.toggle("active", mode === "real");
  document
    .getElementById("panelFic")
    .classList.toggle("active", mode === "fic");
  document
    .getElementById("panelMulti")
    .classList.toggle("active", mode === "multi");
  if (mode === "fic") {
    clearInterval(pollingTimer);
    if (!ficState.matches.length) generateFicMatches();
  } else if (mode === "multi") {
    clearInterval(pollingTimer);
    loadRooms();
  } else {
    loadLeague(currentLeague);
    startPolling();
  }
};

window.setMultiSub = (sub) => {
  currentMultiSub = sub;
  document
    .getElementById("mSubReal")
    .classList.toggle("active", sub === "real");
  document.getElementById("mSubFic").classList.toggle("active", sub === "fic");
  loadRooms();
};

window.selectLeague = (lid) => {
  currentLeague = lid;
  document
    .querySelectorAll(".league-tab")
    .forEach((t) => t.classList.remove("active"));
  document.querySelector(`[data-lid="${lid}"]`)?.classList.add("active");
  loadLeague(lid);
};

// ============================================================
// REAL FOOTBALL
// ============================================================
async function loadLeague(lid) {
  const league = LEAGUES[lid];
  if (!league) return;
  setSection("liveGames", renderLoading("Buscando jogos ao vivo…"));
  setSection("upcomingGames", renderLoading("Buscando próximos jogos…"));
  setSection("recentGames", renderLoading("Carregando resultados…"));
  try {
    const { live, upcoming, recent } = await getAllFixturesForLeague(league);
    await checkFinishedBets(
      recent.map(parseFixture).concat(live.map(parseFixture)),
    );
    const parsedLive = live.map(parseFixture);
    const parsedUp = upcoming.map(parseFixture);
    const parsedRec = recent.map(parseFixture);
    setSection(
      "liveGames",
      parsedLive.length
        ? parsedLive
            .map((f) => renderFixtureCard(f, generateOdds(f), true))
            .join("")
        : `<div class="empty-state">Nenhum jogo ao vivo agora 🎮</div>`,
    );
    setSection(
      "upcomingGames",
      parsedUp.length
        ? parsedUp
            .map((f) => renderFixtureCard(f, generateOdds(f), false))
            .join("")
        : `<div class="empty-state">Nenhum jogo programado 📅</div>`,
    );
    setSection(
      "recentGames",
      parsedRec.length
        ? parsedRec.map((f) => renderFixtureCard(f, null, false)).join("")
        : `<div class="empty-state">Nenhum resultado recente ✅</div>`,
    );
  } catch (e) {
    console.error(e);
    setSection(
      "liveGames",
      `<div class="empty-state">⚠️ Erro ao carregar. Tente novamente.</div>`,
    );
    setSection("upcomingGames", "");
    setSection("recentGames", "");
  }
}

async function checkFinishedBets(fixtures) {
  for (const fix of fixtures) {
    if (!fix.isFinished) continue;
    const bet = activeBets[fix.id];
    if (!bet || bet.resolved) continue;
    const hg = fix.homeGoals,
      ag = fix.awayGoals;
    const outcome = hg > ag ? "home" : ag > hg ? "away" : "draw";
    const won = outcome === bet.choice;
    const netChange = won ? Math.floor(bet.amount * bet.odd - bet.amount) : 0;
    if (won) {
      currentBalance = await applyResult(uid, netChange, "Futebol", {
        bet: bet.amount,
        matchup: bet.matchup,
        choice: bet.label,
        odd: bet.odd,
        outcome,
        finalScore: `${hg}-${ag}`,
      });
      document.getElementById("headerBal").textContent =
        `🪙 ${formatBC(currentBalance)}`;
    } else {
      await applyResult(uid, 0, "Futebol", {
        bet: bet.amount,
        matchup: bet.matchup,
        choice: bet.label,
        odd: bet.odd,
        outcome,
        won: false,
        finalScore: `${hg}-${ag}`,
      });
    }
    await updateDoc(doc(db, "brunobetPendingBets", bet.id), {
      resolved: true,
      outcome,
      won,
    });
    delete activeBets[fix.id];
    showToast(
      won
        ? `⚽ Aposta resolvida! +BC ${formatBC(bet.amount * bet.odd)} (${hg}-${ag})`
        : `⚽ Perdeu. Resultado: ${hg}-${ag}`,
      won ? "win" : "lose",
    );
  }
}

function setSection(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}
function renderLoading(msg) {
  return `<div class="loading-placeholder"><div class="spinner spinner-sm"></div> ${msg}</div>`;
}

function renderFixtureCard(fix, odds, isLive) {
  const existingBet = activeBets[fix.id];
  const score =
    fix.isFinished || fix.isLive
      ? `${fix.homeGoals} - ${fix.awayGoals}`
      : formatKickoff(fix.date);
  const statusBadge = fix.isLive
    ? `<span class="live-badge">🔴 ${fix.elapsed}'</span>`
    : fix.isFinished
      ? `<span class="fin-badge">FT</span>`
      : `<span class="upcoming-badge">📅</span>`;
  const fixData = JSON.stringify({
    id: fix.id,
    home: fix.homeTeam.name,
    away: fix.awayTeam.name,
  });
  let betSection = "";
  if (existingBet) {
    const choiceLabel =
      existingBet.choice === "home"
        ? fix.homeTeam.name
        : existingBet.choice === "away"
          ? fix.awayTeam.name
          : "Empate";
    betSection = `<div class="pending-bet-banner">⏳ Aposta ativa: <strong>${choiceLabel}</strong> · BC ${formatBC(existingBet.amount)} · ${existingBet.odd}× <span class="pending-result">Aguardando resultado…</span></div>`;
  } else if (odds && !fix.isFinished) {
    betSection = `<div class="odds-row">
      <button class="odd-btn" onclick='openBetModal(${JSON.stringify(fixData)},"home",${odds.home.odd})'><div class="odd-label">${fix.homeTeam.name.split(" ")[0]}</div><div class="odd-val">${odds.home.odd}×</div></button>
      <button class="odd-btn draw" onclick='openBetModal(${JSON.stringify(fixData)},"draw",${odds.draw.odd})'><div class="odd-label">Empate</div><div class="odd-val">${odds.draw.odd}×</div></button>
      <button class="odd-btn" onclick='openBetModal(${JSON.stringify(fixData)},"away",${odds.away.odd})'><div class="odd-label">${fix.awayTeam.name.split(" ")[0]}</div><div class="odd-val">${odds.away.odd}×</div></button>
    </div>`;
  }
  return `<div class="fixture-card${isLive ? " live-card" : ""}">
    <div class="fixture-header"><span class="fixture-league">${fix.leagueName} · ${fix.leagueRound ?? ""}</span>${statusBadge}</div>
    <div class="fixture-teams">
      <div class="team-side"><img src="${fix.homeTeam.logo}" class="team-logo" onerror="this.style.display='none'"/><span class="team-name">${fix.homeTeam.name}</span></div>
      <div class="score-block">${score}</div>
      <div class="team-side away"><img src="${fix.awayTeam.logo}" class="team-logo" onerror="this.style.display='none'"/><span class="team-name">${fix.awayTeam.name}</span></div>
    </div>${betSection}</div>`;
}

function startPolling() {
  clearInterval(pollingTimer);
  pollingTimer = setInterval(() => {
    if (currentMode === "real") loadLeague(currentLeague);
  }, 30000);
}

window.openBetModal = (fixJsonStr, choice, odd) => {
  const fix =
    typeof fixJsonStr === "string" ? JSON.parse(fixJsonStr) : fixJsonStr;
  if (activeBets[fix.id]) {
    showToast("Você já tem uma aposta ativa neste jogo!", "lose");
    return;
  }
  const label =
    choice === "home" ? fix.home : choice === "away" ? fix.away : "Empate";
  pendingBet = { fix, choice, odd, isFic: false, label };
  openBetUI(`${fix.home} vs ${fix.away}`, label, odd);
};

window.openFicBet = (idx, choice, odd) => {
  const m = ficState.matches[idx];
  if (!m || m.status !== "open") return;
  const label =
    choice === "home"
      ? m.home.name
      : choice === "away"
        ? m.away.name
        : "Empate";
  pendingBet = { matchIdx: idx, choice, odd, isFic: true, label };
  openBetUI(
    `${m.home.emoji} ${m.home.name} vs ${m.away.emoji} ${m.away.name}`,
    label,
    odd,
  );
};

window.openBetUI = function openBetUI(matchTitle, choiceLabel, odd) {
  document.getElementById("modalTitle").textContent = "⚽ Fazer Aposta";
  document.getElementById("modalInfo").innerHTML =
    `<div class="modal-match-title">${matchTitle}</div><div class="modal-choice">Escolha: <strong>${choiceLabel}</strong> · <span class="text-gold">${odd}×</span></div>`;
  document.getElementById("betResult").textContent = "Confirme sua aposta!";
  document.getElementById("betResult").className = "result-box mt-12";
  document.getElementById("confirmBetBtn").disabled = false;
  document.getElementById("confirmBetBtn").textContent = "✅ CONFIRMAR APOSTA";
  updatePotential();
  document.getElementById("betModal").classList.add("open");
}

window.setBA = (v) => {
  document.getElementById("betAmount").value = v;
  updatePotential();
};
document.getElementById("betAmount").addEventListener("input", updatePotential);
function updatePotential() {
  if (!pendingBet) return;
  const val = Math.floor(
    parseFloat(document.getElementById("betAmount").value) || 0,
  );
  const el = document.getElementById("potentialWin");
  if (el)
    el.textContent = `Ganho potencial: 🪙 ${formatBC(Math.floor(val * pendingBet.odd))} BC`;
}

window.closeModal = (id) =>
  document.getElementById(id).classList.remove("open");

window.confirmBet = async () => {
  if (!pendingBet || betLocked) return;
  const amount = Math.floor(
    parseFloat(document.getElementById("betAmount").value),
  );
  if (!amount || amount <= 0 || isNaN(amount)) {
    showToast("Valor inválido", "lose");
    return;
  }
  if (amount > currentBalance) {
    showToast("Saldo insuficiente!", "lose");
    return;
  }
  betLocked = true;
  const btn = document.getElementById("confirmBetBtn");
  btn.disabled = true;
  btn.textContent = "Processando…";
  try {
    const remainingTickets = await requireTicket(uid);
    if (remainingTickets === null) {
      betLocked = false;
      btn.disabled = false;
      btn.textContent = "✅ CONFIRMAR APOSTA";
      return;
    }
    if (pendingBet.isFic) await placeFicBet(amount);
    else await placeRealBet(amount);
  } catch (e) {
    console.error(e);
    showToast("Erro ao processar aposta.", "lose");
  }
  betLocked = false;
  btn.disabled = false;
  btn.textContent = "✅ CONFIRMAR APOSTA";
  closeModal("betModal");
};

async function placeRealBet(amount) {
  const { fix, choice, odd, label } = pendingBet;
  const newBal = currentBalance - amount;
  await updateDoc(doc(db, "users", uid), { brunobetBalance: newBal });
  currentBalance = newBal;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  const betDoc = await addDoc(collection(db, "brunobetPendingBets"), {
    uid,
    fixtureId: fix.id,
    matchup: `${fix.home} vs ${fix.away}`,
    choice,
    label,
    odd,
    amount,
    resolved: false,
    createdAt: Date.now(),
  });
  activeBets[fix.id] = {
    id: betDoc.id,
    fixtureId: fix.id,
    matchup: `${fix.home} vs ${fix.away}`,
    choice,
    label,
    odd,
    amount,
    resolved: false,
  };
  showToast(
    `⚽ Aposta registrada! BC ${formatBC(amount)} em ${label}. Resultado ao fim do jogo.`,
    "info",
  );
  loadLeague(currentLeague);
}

// ============================================================
// FICTIONAL FOOTBALL
// ============================================================
const FIC_TEAMS = [
  { name: "Abner FC", emoji: "👨🏻‍🦲", atk: 80, def: 85, form: "VVVDE" },
  { name: "Geovan'S FC", emoji: "🥑", atk: 82, def: 78, form: "VDVVV" },
  { name: "Galã do Amor FC", emoji: "🔥", atk: 88, def: 77, form: "EVVDV" },
  { name: "Edy'S FC", emoji: "👥", atk: 81, def: 79, form: "DDVVE" },
  { name: "Loba Alfa 17 FC", emoji: "🐺", atk: 80, def: 77, form: "VVDVD" },
  { name: "Gordos FC", emoji: "🍔", atk: 70, def: 82, form: "DDEVV" },
  { name: "Math FC", emoji: "➕", atk: 84, def: 79, form: "VVVVD" },
  { name: "Gym FC", emoji: "🏋️", atk: 68, def: 70, form: "EDDVV" },
  { name: "Brainrot FC", emoji: "🐬", atk: 76, def: 75, form: "VDEVV" },
  { name: "Milk FC", emoji: "🥛", atk: 79, def: 73, form: "VVEDD" },
  { name: "Alpha FC", emoji: "🗿", atk: 83, def: 81, form: "VVVDV" },
  { name: "Beta FC", emoji: "🤓", atk: 59, def: 69, form: "DEVDV" },
  { name: "La ele FC", emoji: "🍆", atk: 74, def: 82, form: "EVDVV" },
  { name: "Jumentus FC", emoji: "🫏", atk: 77, def: 71, form: "VVVDE" },
  { name: "Real Madruga FC", emoji: "🧢", atk: 69, def: 68, form: "DDDEV" },
  { name: "Bigode Grosso FC", emoji: "🥸", atk: 73, def: 74, form: "VDVEV" },
];
const SCORER_POOL = [
  ["Abner S.", "Rodrigo Faro", "Tiringa", "Gordão da XJ", "R. Cariani"],
  ["Gilvan T.", "Xandão", "Gaybriel S.", "Edy 1", "Galã do Amor"],
  ["Davi Britto", "Edy 2", "Sergio Sacani", "NINÃO", "Júlio Balestrin"],
  [
    "Sandro Curió",
    "Gabriel Breier",
    "Loba Alfa",
    "Prof. Sacramento",
    "NomadeRaiz",
  ],
];
const ficState = { matches: [], running: {} };

window.generateFicMatches = () => {
  Object.values(ficState.running).forEach((id) => clearInterval(id));
  ficState.running = {};
  ficState.matches = [];
  const shuffled = [...FIC_TEAMS].sort(() => Math.random() - 0.5).slice(0, 8);
  for (let i = 0; i < shuffled.length - 1; i += 2) {
    const home = shuffled[i],
      away = shuffled[i + 1];
    const hStr = home.atk * 0.55 + home.def * 0.45 + formScore(home.form) * 3;
    const aStr = away.atk * 0.55 + away.def * 0.45 + formScore(away.form) * 3;
    const tot = hStr + aStr;
    const rawHP = (hStr / tot) * 1.07,
      rawAP = (aStr / tot) * 0.93,
      rawDP = 0.24;
    const norm = rawHP + rawAP + rawDP;
    const homeProb = rawHP / norm,
      awayProb = rawAP / norm,
      drawProb = rawDP / norm;
    const mg = 0.9;
    ficState.matches.push({
      home,
      away,
      homeProb,
      awayProb,
      drawProb,
      odds: {
        home: Math.max(1.05, +(mg / homeProb).toFixed(2)),
        draw: Math.max(1.05, +(mg / drawProb).toFixed(2)),
        away: Math.max(1.05, +(mg / awayProb).toFixed(2)),
      },
      status: "open",
      minute: 0,
      homeGoals: 0,
      awayGoals: 0,
      events: [],
      bet: null,
      scorers: { home: SCORER_POOL[i % 4], away: SCORER_POOL[(i + 1) % 4] },
    });
  }
  renderFicMatches();
};

function formScore(form) {
  return [...form].reduce(
    (acc, c) => acc + (c === "V" ? 3 : c === "E" ? 1 : 0),
    0,
  );
}

function renderFicMatches() {
  const container = document.getElementById("ficGames");
  if (!ficState.matches.length) {
    container.innerHTML = `<div class="empty-state">Clique em "Gerar Partidas" para começar 🎮</div>`;
    return;
  }
  container.innerHTML = ficState.matches
    .map((m, idx) => renderFicCard(m, idx))
    .join("");
}

function renderFicCard(m, idx) {
  const statusLabel =
    {
      open: `<span class="upcoming-badge">✅ Aberto</span>`,
      running: `<span class="live-badge">⚽ ${m.minute}'</span>`,
      halftime: `<span class="upcoming-badge" style="color:var(--gold);border-color:rgba(245,200,66,0.3);">⏸ INTERVALO</span>`,
      finished: `<span class="fin-badge">FT</span>`,
    }[m.status] ?? "";
  const scoreDisplay =
    m.status === "open"
      ? `<span style="font-size:13px;color:var(--muted);letter-spacing:2px;">VS</span>`
      : `${m.homeGoals}<span style="color:var(--muted);font-size:20px;margin:0 4px;">-</span>${m.awayGoals}`;
  let oddsSection = "";
  if (m.status === "open" && !m.bet) {
    oddsSection = `<div class="odds-row"><button class="odd-btn" onclick="openFicBet(${idx},'home',${m.odds.home})"><div class="odd-label">${m.home.name.split(" ")[0]}</div><div class="odd-val">${m.odds.home}×</div></button><button class="odd-btn draw" onclick="openFicBet(${idx},'draw',${m.odds.draw})"><div class="odd-label">Empate</div><div class="odd-val">${m.odds.draw}×</div></button><button class="odd-btn" onclick="openFicBet(${idx},'away',${m.odds.away})"><div class="odd-label">${m.away.name.split(" ")[0]}</div><div class="odd-val">${m.odds.away}×</div></button></div><button class="btn btn-gold btn-full" style="margin-top:10px;font-size:13px;padding:10px;" onclick="startFicMatch(${idx})">▶ INICIAR SEM APOSTA</button>`;
  } else if (m.bet && m.status === "open") {
    const choiceLabel =
      m.bet.choice === "home"
        ? m.home.name
        : m.bet.choice === "away"
          ? m.away.name
          : "Empate";
    oddsSection = `<div class="pending-bet-banner">⏳ Aposta: <strong>${choiceLabel}</strong> · BC ${formatBC(m.bet.amount)} · ${m.bet.odd}×</div><button class="btn btn-gold btn-full" style="margin-top:10px;font-size:13px;padding:10px;" onclick="startFicMatch(${idx})">▶ INICIAR PARTIDA</button>`;
  } else if (m.bet && m.status === "running") {
    const choiceLabel =
      m.bet.choice === "home"
        ? m.home.name
        : m.bet.choice === "away"
          ? m.away.name
          : "Empate";
    oddsSection = `<div class="pending-bet-banner">⏳ Apostou em <strong>${choiceLabel}</strong> · ${m.bet.odd}×</div>`;
  } else if (m.status === "finished") {
    oddsSection = m.bet
      ? `<div style="margin-top:10px;">${renderBetResult(m)}</div>`
      : "";
  }
  const eventsHtml = m.events.length
    ? `<div class="fic-events-log">${m.events
        .slice(-5)
        .map(
          (e) =>
            `<div class="fic-event fic-event-${e.type}"><span class="fic-event-min">${e.minute}'</span><span class="fic-event-icon">${eventIcon(e.type)}</span><span class="fic-event-desc">${e.desc}</span></div>`,
        )
        .join("")}</div>`
    : "";
  const progressHtml =
    m.status === "running" || m.status === "halftime"
      ? `<div class="fic-progress-wrap" style="margin:8px 0 0;"><div class="fic-progress-fill" id="ficProg${idx}" style="width:${Math.min(100, (m.minute / 90) * 100)}%"></div></div>`
      : "";
  return `<div class="fic-match" id="ficCard${idx}"><div class="fic-header"><span class="fic-badge">⚽ Liga BrunoBet · Rodada ${idx + 1}</span>${statusLabel}</div><div class="fic-teams"><div class="fic-team"><div class="fic-emoji">${m.home.emoji}</div><div class="fic-name">${m.home.name}</div><div style="font-size:9px;color:var(--muted);margin-top:2px;letter-spacing:1px;">${m.home.form}</div></div><div class="fic-score" id="ficScore${idx}">${scoreDisplay}</div><div class="fic-team"><div class="fic-emoji">${m.away.emoji}</div><div class="fic-name">${m.away.name}</div><div style="font-size:9px;color:var(--muted);margin-top:2px;letter-spacing:1px;">${m.away.form}</div></div></div>${progressHtml}${eventsHtml}${oddsSection}</div>`;
}

function renderBetResult(m) {
  const outcome =
    m.homeGoals > m.awayGoals
      ? "home"
      : m.awayGoals > m.homeGoals
        ? "away"
        : "draw";
  const won = outcome === m.bet.choice;
  const winAmt = won ? Math.floor(m.bet.amount * m.bet.odd) : 0;
  const outcomeLabel =
    outcome === "home"
      ? m.home.name
      : outcome === "away"
        ? m.away.name
        : "Empate";
  return won
    ? `<div class="result-box win">🏆 GANHOU! Apostou ${m.bet.label} · +BC ${formatBC(winAmt)}</div>`
    : `<div class="result-box lose">💔 Perdeu. Venceu: ${outcomeLabel} (${m.homeGoals}-${m.awayGoals})</div>`;
}
function eventIcon(type) {
  return (
    {
      goal: "⚽",
      yellow: "🟨",
      red: "🟥",
      sub: "🔄",
      miss: "💨",
      save: "🧤",
      var: "📺",
      penalty: "🎯",
      owngoal: "😬",
    }[type] ?? "•"
  );
}

async function placeFicBet(amount) {
  const { matchIdx, choice, odd, label } = pendingBet;
  const m = ficState.matches[matchIdx];
  if (!m || m.bet) return;
  const newBal = currentBalance - amount;
  await updateDoc(doc(db, "users", uid), { brunobetBalance: newBal });
  currentBalance = newBal;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
  m.bet = { choice, odd, amount, label };
  rerenderCard(matchIdx);
  showToast(
    `⚽ Aposta registrada! ${label} · BC ${formatBC(amount)} · ${odd}×. Inicie a partida!`,
    "info",
  );
}

window.startFicMatch = async (idx) => {
  const m = ficState.matches[idx];
  if (!m || m.status !== "open") return;
  m.status = "running";
  m.minute = 0;
  m.homeGoals = 0;
  m.awayGoals = 0;
  m.events = [];
  rerenderCard(idx);
  const allEvents = generateMatchScript(m);
  let lastEventIdx = 0;
  const TICK_MS = 180;
  ficState.running[idx] = setInterval(async () => {
    m.minute++;
    if (m.minute === 45) {
      m.status = "halftime";
      rerenderCard(idx);
      return;
    }
    if (m.minute === 46 && m.status === "halftime") m.status = "running";
    while (
      lastEventIdx < allEvents.length &&
      allEvents[lastEventIdx].minute <= m.minute
    ) {
      const ev = allEvents[lastEventIdx];
      m.events.push(ev);
      if (ev.type === "goal") {
        if (ev.team === "home") m.homeGoals++;
        else m.awayGoals++;
      } else if (ev.type === "owngoal") {
        if (ev.team === "home") m.awayGoals++;
        else m.homeGoals++;
      }
      lastEventIdx++;
    }
    const scoreEl = document.getElementById(`ficScore${idx}`);
    const progEl = document.getElementById(`ficProg${idx}`);
    if (scoreEl)
      scoreEl.innerHTML = `${m.homeGoals}<span style="color:var(--muted);font-size:20px;margin:0 4px;">-</span>${m.awayGoals}`;
    if (progEl) progEl.style.width = Math.min(100, (m.minute / 90) * 100) + "%";
    const shouldRerender =
      m.minute % 10 === 0 ||
      (lastEventIdx > 0 && allEvents[lastEventIdx - 1]?.minute === m.minute);
    if (shouldRerender) rerenderCard(idx);
    if (m.minute >= 90) {
      clearInterval(ficState.running[idx]);
      delete ficState.running[idx];
      m.status = "finished";
      m.minute = 90;
      if (m.bet) {
        const outcome =
          m.homeGoals > m.awayGoals
            ? "home"
            : m.awayGoals > m.homeGoals
              ? "away"
              : "draw";
        const won = outcome === m.bet.choice;
        const netChange = won
          ? Math.floor(m.bet.amount * m.bet.odd - m.bet.amount)
          : 0;
        if (won) {
          currentBalance = await applyResult(uid, netChange, "Futebol", {
            bet: m.bet.amount,
            matchup: `${m.home.name} vs ${m.away.name}`,
            choice: m.bet.label,
            odd: m.bet.odd,
            outcome,
            finalScore: `${m.homeGoals}-${m.awayGoals}`,
            isFic: true,
          });
          document.getElementById("headerBal").textContent =
            `🪙 ${formatBC(currentBalance)}`;
          showToast(
            `🏆 GANHOU! ${m.bet.label} venceu! +BC ${formatBC(m.bet.amount * m.bet.odd)}`,
            "win",
          );
        } else {
          await applyResult(uid, 0, "Futebol", {
            bet: m.bet.amount,
            matchup: `${m.home.name} vs ${m.away.name}`,
            choice: m.bet.label,
            odd: m.bet.odd,
            outcome,
            won: false,
            finalScore: `${m.homeGoals}-${m.awayGoals}`,
            isFic: true,
          });
          showToast(
            `💔 Perdeu. Placar final: ${m.homeGoals}-${m.awayGoals}`,
            "lose",
          );
        }
      }
      rerenderCard(idx);
    }
  }, TICK_MS);
};

function generateMatchScript(m) {
  const events = [];
  const homeXG = Math.max(
    0.3,
    (m.home.atk / 100) * 2.4 - (m.away.def / 100) * 0.8,
  );
  const awayXG = Math.max(
    0.3,
    (m.away.atk / 100) * 2.0 - (m.home.def / 100) * 0.7,
  );
  const homeGoals = poissonSample(homeXG),
    awayGoals = poissonSample(awayXG);
  for (let i = 0; i < homeGoals; i++) {
    const min = randomMinute();
    const scorer =
      m.scorers.home[Math.floor(Math.random() * m.scorers.home.length)];
    events.push({
      minute: min,
      type: "goal",
      team: "home",
      desc: `${scorer} marca para ${m.home.name}!`,
    });
  }
  for (let i = 0; i < awayGoals; i++) {
    const min = randomMinute();
    const scorer =
      m.scorers.away[Math.floor(Math.random() * m.scorers.away.length)];
    events.push({
      minute: min,
      type: "goal",
      team: "away",
      desc: `${scorer} marca para ${m.away.name}!`,
    });
  }
  const yCount = 1 + Math.floor(Math.random() * 4);
  for (let i = 0; i < yCount; i++) {
    const min = randomMinute();
    const isH = Math.random() < 0.5;
    const pool = isH ? m.scorers.home : m.scorers.away;
    const p = pool[Math.floor(Math.random() * pool.length)];
    const team = isH ? m.home : m.away;
    events.push({
      minute: min,
      type: "yellow",
      team: isH ? "home" : "away",
      desc: `${p} (${team.name}) cartão amarelo`,
    });
  }
  if (Math.random() < 0.08) {
    const min = 25 + Math.floor(Math.random() * 60);
    const isH = Math.random() < 0.5;
    const pool = isH ? m.scorers.home : m.scorers.away;
    const p = pool[Math.floor(Math.random() * pool.length)];
    const team = isH ? m.home : m.away;
    events.push({
      minute: min,
      type: "red",
      team: isH ? "home" : "away",
      desc: `${p} (${team.name}) EXPULSO!`,
    });
  }
  for (let i = 0; i < 2; i++)
    events.push({
      minute: 55 + Math.floor(Math.random() * 30),
      type: "sub",
      team: "home",
      desc: `Substituição ${m.home.name}`,
    });
  for (let i = 0; i < 2; i++)
    events.push({
      minute: 55 + Math.floor(Math.random() * 30),
      type: "sub",
      team: "away",
      desc: `Substituição ${m.away.name}`,
    });
  if (Math.random() < 0.12)
    events.push({
      minute: 15 + Math.floor(Math.random() * 65),
      type: "var",
      team: "none",
      desc: "Revisão VAR em andamento…",
    });
  if (Math.random() < 0.04) {
    const min = randomMinute();
    const isH = Math.random() < 0.5;
    events.push({
      minute: min,
      type: "owngoal",
      team: isH ? "home" : "away",
      desc: `Gol contra! (${isH ? m.home.name : m.away.name})`,
    });
  }
  return events.sort((a, b) => a.minute - b.minute);
}

function poissonSample(lambda) {
  let L = Math.exp(-lambda),
    k = 0,
    p = 1;
  do {
    k++;
    p *= Math.random();
  } while (p > L);
  return k - 1;
}
function randomMinute() {
  const r = Math.random();
  if (r < 0.12) return 1 + Math.floor(Math.random() * 14);
  if (r < 0.3) return 15 + Math.floor(Math.random() * 20);
  if (r < 0.48) return 35 + Math.floor(Math.random() * 10);
  if (r < 0.65) return 46 + Math.floor(Math.random() * 19);
  if (r < 0.88) return 65 + Math.floor(Math.random() * 20);
  return 85 + Math.floor(Math.random() * 5);
}
function rerenderCard(idx) {
  const m = ficState.matches[idx];
  const card = document.getElementById(`ficCard${idx}`);
  if (!card) return;
  const wrapper = document.createElement("div");
  wrapper.innerHTML = renderFicCard(m, idx);
  card.replaceWith(wrapper.firstChild);
}

// ============================================================
// MULTIPLAYER
// ============================================================

// ── Criação de sala ──
window.openCreateRoom = async () => {
  const sub = currentMultiSub;
  const el = document.getElementById("createRoomContent");

  // ── FICTÍCIO ──
  if (sub === "fic") {
    el.innerHTML = `
      <p class="multi-create-hint">⚽ Configure a partida fictícia:</p>
      <div class="multi-team-pick-row">
        <div class="multi-team-col">
          <div class="multi-team-label">🏠 Casa</div>
          <select id="roomHomeTeam" class="input">
            ${FIC_TEAMS.map((t, i) => `<option value="${i}">${t.emoji} ${t.name}</option>`).join("")}
          </select>
        </div>
        <div class="multi-team-vs">VS</div>
        <div class="multi-team-col">
          <div class="multi-team-label">✈️ Fora</div>
          <select id="roomAwayTeam" class="input">
            ${FIC_TEAMS.map((t, i) => `<option value="${i}" ${i === 1 ? "selected" : ""}>${t.emoji} ${t.name}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="input-group mt-12">
        <label>Nome da sala</label>
        <input type="text" id="roomNameInput" placeholder="Ex: Clássico dos Gordos" maxlength="40" />
      </div>
      <div class="input-group mt-12">
        <label>💰 Valor fixo de aposta (BC) — todos pagam esse valor</label>
        <input type="number" id="roomBetAmount" value="50" min="1" placeholder="Ex: 50" />
      </div>
      <div class="input-group mt-12">
        <label>📅 Data e hora de início</label>
        <input type="datetime-local" id="roomStartTime" />
      </div>
      <div style="margin:12px 0;padding:10px 12px;background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.15);border-radius:10px;font-size:12px;color:var(--muted);">
        💡 A partida inicia automaticamente na data/hora definida. Você pode apostar também!
      </div>
      <button class="btn btn-gold btn-full mt-12" onclick="submitCreateRoom('fic')">🏟️ CRIAR SALA</button>`;
    // Set default time to 1 hour from now
    const d = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    document.getElementById("roomStartTime").value =
      `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    document.getElementById("createRoomModal").classList.add("open");

  // ── REAL ──
  } else {
    el.innerHTML = `<div class="loading-placeholder"><div class="spinner spinner-sm"></div> Carregando jogos...</div>`;
    document.getElementById("createRoomModal").classList.add("open");
    try {
      const league = LEAGUES[currentLeague];
      const [{ live }, week7Raw] = await Promise.all([
        getAllFixturesForLeague(league),
        getNext7DaysFixtures(league.id, league.season),
      ]);
      const week7 = week7Raw.map(parseFixture);
      const liveF = live.map(parseFixture);
      const fixtures = [...liveF, ...week7].slice(0, 20);
      if (!fixtures.length) {
        el.innerHTML = `<div class="empty-state">Nenhum jogo disponível nos próximos 7 dias.</div>`;
        return;
      }
      const byDate = {};
      fixtures.forEach((f, i) => {
        const dk = new Date(f.date).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
        if (!byDate[dk]) byDate[dk] = [];
        byDate[dk].push({ f, i });
      });
      const groupedHtml = Object.entries(byDate).map(([date, items]) =>
        `<div style="font-family:'Orbitron',sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:0.1em;color:var(--muted);padding:10px 4px 4px">${date}</div>
        ${items.map(({ f, i }) =>
          `<div class="multi-fix-option" id="mfopt${i}" onclick="selectRoomFixture(${i})">
            <div class="mfo-teams">${f.homeTeam.name} <span>vs</span> ${f.awayTeam.name}</div>
            <div class="mfo-time">${f.isLive ? "🔴 Ao Vivo " + (f.elapsed || "") + "'" : formatKickoff(f.date)}</div>
          </div>`
        ).join("")}`
      ).join("");
      el.innerHTML = `
        <p class="multi-create-hint">Escolha um jogo para a sala:</p>
        <div class="multi-fixture-pick" id="multiFixturePick" style="max-height:240px;overflow-y:auto">
          ${groupedHtml}
        </div>
        <div id="roomFixtureSelected" style="display:none">
          <div class="input-group mt-12">
            <label>Nome da sala</label>
            <input type="text" id="roomNameInput" placeholder="Ex: Quem vai ganhar hoje?" maxlength="40" />
          </div>
          <div class="input-group mt-12">
            <label>💰 Valor fixo de aposta (BC) — todos pagam esse valor</label>
            <input type="number" id="roomBetAmount" value="50" min="1" placeholder="Ex: 50" />
          </div>
          <div style="margin:10px 0;padding:10px 12px;background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.15);border-radius:10px;font-size:12px;color:var(--muted);">
            💡 A partida inicia quando o jogo real começar. Você pode apostar também!
          </div>
          <button class="btn btn-gold btn-full mt-12" onclick="submitCreateRoom('real')">🏟️ CRIAR SALA</button>
        </div>`;
      window._createRoomFixtures = fixtures;
    } catch (e) {
      el.innerHTML = `<div class="empty-state">⚠️ Erro ao carregar jogos.</div>`;
    }
  }
};

window.selectRoomFixture = (i) => {
  document.querySelectorAll(".multi-fix-option").forEach((el, j) =>
    el.classList.toggle("selected", j === i)
  );
  window._selectedRoomFixtureIdx = i;
  document.getElementById("roomFixtureSelected").style.display = "block";
};

window.submitCreateRoom = async (type) => {
  const mySnap = await getDoc(doc(db, "users", uid));
  const myUsername = mySnap.data()?.username ?? "Jogador";
  const roomName = (document.getElementById("roomNameInput")?.value ?? "").trim();
  if (!roomName) { showToast("Dê um nome à sala!", "lose"); return; }

  const betAmountRaw = parseInt(document.getElementById("roomBetAmount")?.value ?? "0");
  if (!betAmountRaw || betAmountRaw <= 0) { showToast("Defina um valor de aposta!", "lose"); return; }

  if (type === "fic") {
    const homeIdx = parseInt(document.getElementById("roomHomeTeam").value);
    const awayIdx = parseInt(document.getElementById("roomAwayTeam").value);
    if (homeIdx === awayIdx) { showToast("Escolha times diferentes!", "lose"); return; }
    const startTimeInput = document.getElementById("roomStartTime").value;
    if (!startTimeInput) { showToast("Defina a data/hora de início!", "lose"); return; }
    const startTs = new Date(startTimeInput).getTime();
    if (startTs <= Date.now()) { showToast("A data/hora deve ser no futuro!", "lose"); return; }

    const home = FIC_TEAMS[homeIdx], away = FIC_TEAMS[awayIdx];
    const hStr = home.atk * 0.55 + home.def * 0.45 + formScore(home.form) * 3;
    const aStr = away.atk * 0.55 + away.def * 0.45 + formScore(away.form) * 3;
    const tot = hStr + aStr;
    const mg = 0.9;
    const rawHP = (hStr / tot) * 1.07, rawAP = (aStr / tot) * 0.93, rawDP = 0.24;
    const norm = rawHP + rawAP + rawDP;
    const odds = {
      home: Math.max(1.05, +( mg / (rawHP / norm)).toFixed(2)),
      draw: Math.max(1.05, +( mg / (rawDP / norm)).toFixed(2)),
      away: Math.max(1.05, +( mg / (rawAP / norm)).toFixed(2)),
    };
    await addDoc(collection(db, "multiRooms"), {
      type: "fic", name: roomName, creatorUid: uid, creatorName: myUsername,
      homeTeam: home.name, homeEmoji: home.emoji, awayTeam: away.name, awayEmoji: away.emoji,
      homeIdx, awayIdx, odds, betAmount: betAmountRaw,
      startAt: startTs, status: "open", bets: {}, pot: 0, result: null, createdAt: Date.now(),
    });
  } else {
    const idx = window._selectedRoomFixtureIdx;
    if (idx == null) { showToast("Selecione um jogo!", "lose"); return; }
    const fix = window._createRoomFixtures[idx];
    await addDoc(collection(db, "multiRooms"), {
      type: "real", name: roomName, creatorUid: uid, creatorName: myUsername,
      fixtureId: fix.id, homeTeam: fix.homeTeam.name, awayTeam: fix.awayTeam.name,
      kickoff: fix.date ?? null, betAmount: betAmountRaw,
      status: "open", bets: {}, pot: 0, createdAt: Date.now(),
    });
  }
  showToast("🏟️ Sala criada!", "win");
  closeModal("createRoomModal");
  loadRooms();
};

// ── Listar salas ──
window.loadRooms = async () => {
  const container = document.getElementById("multiRoomList");
  container.innerHTML = renderLoading("Carregando salas…");
  // Auto-trigger scheduled fic rooms
  await checkScheduledRooms();
  try {
    const q = query(
      collection(db, "multiRooms"),
      where("type", "==", currentMultiSub),
      orderBy("createdAt", "desc"),
      limit(30),
    );
    const snap = await getDocs(q);
    const rooms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!rooms.length) {
      container.innerHTML = `<div class="empty-state">Nenhuma sala ${currentMultiSub === "real" ? "real" : "fictícia"} aberta.<br>Seja o primeiro a criar uma! 🏟️</div>`;
      return;
    }
    container.innerHTML = rooms.map((r) => renderRoomCard(r)).join("");
  } catch (e) {
    console.error(e);
    container.innerHTML = `<div class="empty-state">⚠️ Erro ao carregar salas.</div>`;
  }
};

// Auto-start fic rooms whose scheduled time has passed
async function checkScheduledRooms() {
  try {
    const q = query(
      collection(db, "multiRooms"),
      where("type", "==", "fic"),
      where("status", "==", "open"),
    );
    const snap = await getDocs(q);
    const now = Date.now();
    for (const d of snap.docs) {
      const r = { id: d.id, ...d.data() };
      if (r.startAt && r.startAt <= now && Object.keys(r.bets ?? {}).length > 0) {
        // Auto-start this room
        startMultiRoom(r.id);
      }
    }
  } catch (e) {}
}

function renderRoomCard(r) {
  const betCount = Object.keys(r.bets ?? {}).length;
  const myBet = (r.bets ?? {})[uid];
  const isCreator = r.creatorUid === uid;
  const fixedAmt = r.betAmount ?? "—";
  const now = Date.now();

  const statusBadge =
    r.status === "open"
      ? `<span class="multi-room-badge open">🟢 Aberta</span>`
      : r.status === "running"
        ? `<span class="multi-room-badge running">⚽ Ao vivo</span>`
        : `<span class="multi-room-badge finished">🏁 Encerrada</span>`;

  const matchLine =
    r.type === "fic"
      ? `${r.homeEmoji ?? "⚽"} ${r.homeTeam} <span class="vs-sep">vs</span> ${r.awayEmoji ?? "⚽"} ${r.awayTeam}`
      : `${r.homeTeam} <span class="vs-sep">vs</span> ${r.awayTeam}`;

  const potLine = r.pot > 0 ? `💰 Pote: <strong>${formatBC(r.pot)} BC</strong>` : `💰 Pote: —`;
  const betAmtLine = `💵 Valor fixo: <strong>${formatBC(fixedAmt)} BC</strong>`;

  // Countdown for fic
  let countdownLine = "";
  if (r.type === "fic" && r.startAt && r.status === "open") {
    const diff = r.startAt - now;
    if (diff > 0) {
      const h = Math.floor(diff / 3600000), m = Math.floor((diff % 3600000) / 60000);
      countdownLine = `<div style="font-size:11px;color:#00e5ff;margin-top:4px;">⏰ Inicia em: ${h > 0 ? h + "h " : ""}${m}min</div>`;
    } else {
      countdownLine = `<div style="font-size:11px;color:#f5c842;margin-top:4px;">⏰ Prestes a iniciar…</div>`;
    }
  }

  const myBetLine = myBet
    ? `<div class="multi-my-bet">✅ Sua aposta: <strong>${myBet.label}</strong> · ${formatBC(myBet.amount)} BC</div>`
    : "";

  let resultLine = "";
  if (r.status === "finished" && r.result) {
    const outcome = r.result.outcome;
    const outcomeLabel = outcome === "home" ? r.homeTeam : outcome === "away" ? r.awayTeam : "Empate";
    const score = r.result.score ? ` (${r.result.score})` : "";
    resultLine = `<div class="multi-result-line">🏆 Venceu: <strong>${outcomeLabel}</strong>${score}</div>`;
    if (myBet) {
      const won = myBet.choice === outcome;
      resultLine += won
        ? `<div class="result-box win" style="margin-top:6px;">🏆 Você ganhou! +${formatBC(myBet.payout ?? 0)} BC</div>`
        : `<div class="result-box lose" style="margin-top:6px;">💔 Você perdeu ${formatBC(myBet.amount)} BC</div>`;
    }
  }

  const canBet = r.status === "open" && !myBet;
  const canStart = isCreator && r.type === "fic" && r.status === "open" && betCount > 0 && (!r.startAt || r.startAt <= now);

  return `<div class="multi-room-card" onclick="openRoom('${r.id}')">
    <div class="multi-room-header">
      <span class="multi-room-name">${r.name}</span>
      ${statusBadge}
    </div>
    <div class="multi-room-match">${matchLine}</div>
    ${countdownLine}
    <div class="multi-room-meta">
      <span>👥 ${betCount} aposta${betCount !== 1 ? "s" : ""}</span>
      <span>${betAmtLine}</span>
    </div>
    <div class="multi-room-meta" style="margin-top:2px"><span>${potLine}</span></div>
    ${myBetLine}
    ${resultLine}
    <div class="multi-room-footer">
      <span class="multi-room-creator">por ${r.creatorName}</span>
      ${canBet ? `<span class="multi-room-cta">Apostar →</span>` : ""}
      ${canStart ? `<span class="multi-room-cta">Iniciar →</span>` : ""}
    </div>
  </div>`;
}

// ── Abrir sala ──
window.openRoom = async (roomId) => {
  const roomSnap = await getDoc(doc(db, "multiRooms", roomId));
  if (!roomSnap.exists()) { showToast("Sala não encontrada.", "lose"); return; }
  const r = { id: roomSnap.id, ...roomSnap.data() };
  window._currentRoom = r;
  renderRoomModal(r);
  document.getElementById("roomModal").classList.add("open");
};

function renderRoomModal(r) {
  document.getElementById("roomModalTitle").textContent = `🏟️ ${r.name}`;
  const bets = r.bets ?? {};
  const betCount = Object.keys(bets).length;
  const myBet = bets[uid];
  const isCreator = r.creatorUid === uid;
  const pot = r.pot ?? 0;
  const fixedAmt = r.betAmount ?? 0;
  const now = Date.now();

  // Match header
  const matchHeader =
    r.type === "fic"
      ? `<div class="room-match-box"><span>${r.homeEmoji ?? "⚽"} ${r.homeTeam}</span><span class="room-vs">VS</span><span>${r.awayEmoji ?? "⚽"} ${r.awayTeam}</span></div>`
      : `<div class="room-match-box"><span>${r.homeTeam}</span><span class="room-vs">VS</span><span>${r.awayTeam}</span></div>`;

  // Fixed bet info
  const betInfo = `<div style="text-align:center;padding:8px;margin:8px 0;background:rgba(245,200,66,.08);border:1px solid rgba(245,200,66,.2);border-radius:10px;font-size:12px;color:var(--gold);font-family:'Orbitron',sans-serif;">
    💵 Valor fixo: <strong>${formatBC(fixedAmt)} BC</strong> por aposta
  </div>`;

  // Countdown
  let countdownSection = "";
  if (r.type === "fic" && r.startAt && r.status === "open") {
    const diff = r.startAt - now;
    if (diff > 0) {
      const h = Math.floor(diff / 3600000), m = Math.floor((diff % 3600000) / 60000), s = Math.floor((diff % 60000) / 1000);
      const startDate = new Date(r.startAt).toLocaleString("pt-BR");
      countdownSection = `<div style="text-align:center;padding:10px;margin:8px 0;background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.2);border-radius:10px;">
        <div style="font-size:11px;color:var(--muted);margin-bottom:4px;">⏰ Início agendado</div>
        <div style="font-size:14px;font-weight:700;font-family:'Orbitron',sans-serif;color:#00e5ff;">${startDate}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px;">A partida inicia automaticamente!</div>
      </div>`;
    }
  }

  // Odds row — uses fixed amount
  const odds = r.odds ?? { home: "?", draw: "?", away: "?" };
  const oddsRow =
    r.status === "open" && !myBet
      ? `<div class="room-odds-title">Escolha quem vai ganhar (${formatBC(fixedAmt)} BC):</div>
         <div class="odds-row">
           <button class="odd-btn" onclick="openRoomBet('home',${odds.home})">
             <div class="odd-label">${(r.homeTeam || "").split(" ")[0]}</div>
             <div class="odd-val">${odds.home}×</div>
           </button>
           <button class="odd-btn draw" onclick="openRoomBet('draw',${odds.draw})">
             <div class="odd-label">Empate</div>
             <div class="odd-val">${odds.draw}×</div>
           </button>
           <button class="odd-btn" onclick="openRoomBet('away',${odds.away})">
             <div class="odd-label">${(r.awayTeam || "").split(" ")[0]}</div>
             <div class="odd-val">${odds.away}×</div>
           </button>
         </div>`
      : "";

  // Real type: show real odds or "—"
  const realOddsRow =
    r.type === "real" && r.status === "open" && !myBet
      ? `<div class="room-odds-title">Escolha quem vai ganhar (${formatBC(fixedAmt)} BC):</div>
         <div class="odds-row">
           <button class="odd-btn" onclick="openRoomBet('home',1.9)">
             <div class="odd-label">${(r.homeTeam || "").split(" ")[0]}</div>
             <div class="odd-val">1.9×</div>
           </button>
           <button class="odd-btn draw" onclick="openRoomBet('draw',2.8)">
             <div class="odd-label">Empate</div>
             <div class="odd-val">2.8×</div>
           </button>
           <button class="odd-btn" onclick="openRoomBet('away',1.9)">
             <div class="odd-label">${(r.awayTeam || "").split(" ")[0]}</div>
             <div class="odd-val">1.9×</div>
           </button>
         </div>`
      : "";

  // My bet banner
  const myBetBanner = myBet
    ? `<div class="pending-bet-banner">✅ Sua aposta: <strong>${myBet.label}</strong> · ${formatBC(myBet.amount)} BC · ${myBet.odd}×</div>`
    : "";

  // Result
  let resultSection = "";
  if (r.status === "finished" && r.result) {
    const outcome = r.result.outcome;
    const outcomeLabel = outcome === "home" ? r.homeTeam : outcome === "away" ? r.awayTeam : "Empate";
    const score = r.result.score ? ` — ${r.result.score}` : "";
    resultSection = `<div class="room-result-box"><div class="room-result-label">Resultado Final${score}</div><div class="room-result-winner">🏆 ${outcomeLabel}</div></div>`;
    if (myBet) {
      const won = myBet.choice === outcome;
      resultSection += won
        ? `<div class="result-box win" style="margin-top:8px;">🏆 Você ganhou +${formatBC(myBet.payout ?? 0)} BC!</div>`
        : `<div class="result-box lose" style="margin-top:8px;">💔 Você perdeu ${formatBC(myBet.amount)} BC</div>`;
    }
  }

  // Running simulation
  let simSection = "";
  if (r.status === "running" && r.type === "fic") {
    simSection = `<div class="room-sim-live" id="roomSimDisplay"><div class="spinner spinner-sm" style="margin:0 auto"></div></div>`;
  }

  // Creator controls
  let creatorControls = "";
  if (isCreator && r.type === "fic" && r.status === "open") {
    const canStartNow = !r.startAt || r.startAt <= now;
    if (betCount > 0 && canStartNow) {
      creatorControls = `<button class="btn btn-gold btn-full mt-12" onclick="startMultiRoom('${r.id}')">▶ INICIAR SIMULAÇÃO (${betCount} jogadores)</button>`;
    } else if (betCount === 0) {
      creatorControls = `<div class="empty-state" style="padding:12px 0;">Aguardando jogadores apostarem…</div>`;
    } else {
      // Has bets but time not yet
      const diff = r.startAt - now;
      const h = Math.floor(diff / 3600000), m = Math.floor((diff % 3600000) / 60000);
      creatorControls = `<div class="empty-state" style="padding:12px 0;color:#00e5ff;">⏰ Começa em ${h > 0 ? h + "h " : ""}${m}min automaticamente</div>`;
    }
  }

  // Players list
  const playerLines = Object.values(bets).map((b) => {
    const label = b.choice === "home" ? r.homeTeam : b.choice === "away" ? r.awayTeam : "Empate";
    const isMe = b.uid === uid ? " (você)" : "";
    return `<div class="room-player-row">
      <span class="room-player-name">${b.username ?? "Jogador"}${isMe}</span>
      <span class="room-player-bet">${label} · ${formatBC(b.amount)} BC · ${b.odd}×</span>
    </div>`;
  }).join("");

  document.getElementById("roomModalContent").innerHTML = `
    ${matchHeader}
    ${betInfo}
    ${countdownSection}
    <div class="room-pot-row"><span>👥 ${betCount} jogadores</span><span>💰 Pote: ${formatBC(pot)} BC</span></div>
    ${resultSection}
    ${simSection}
    ${myBetBanner}
    ${r.type === "fic" ? oddsRow : realOddsRow}
    ${creatorControls}
    ${betCount > 0 ? `<div class="room-players-section"><div class="room-players-title">Apostas na sala</div>${playerLines}</div>` : ""}
  `;
}

// ── Apostar em sala (valor fixo) ──
window.openRoomBet = (choice, odd) => {
  const r = window._currentRoom;
  if (!r) return;
  const fixedAmt = r.betAmount ?? 50;
  const label = choice === "home" ? r.homeTeam : choice === "away" ? r.awayTeam : "Empate";
  pendingBet = { isMulti: true, roomId: r.id, choice, odd, label, fixedAmount: fixedAmt };
  // Open bet UI but pre-fill with fixed amount and lock it
  openBetUI(`${r.homeTeam} vs ${r.awayTeam}`, label, odd, fixedAmt);
};

// Override openBetUI to accept optional fixedAmt
const _origOpenBetUI = window.openBetUI;
window.openBetUI = (matchStr, label, odd, fixedAmt) => {
  _origOpenBetUI(matchStr, label, odd);
  if (fixedAmt != null) {
    const inp = document.getElementById("betAmount");
    if (inp) {
      inp.value = fixedAmt;
      inp.readOnly = true;
      inp.style.opacity = "0.7";
      inp.style.cursor = "not-allowed";
    }
    // Update potential win display
    const pw = document.getElementById("potentialWin");
    if (pw) pw.textContent = `Ganho potencial: ${formatBC(Math.floor(fixedAmt * odd))} BC`;
  } else {
    const inp = document.getElementById("betAmount");
    if (inp) { inp.readOnly = false; inp.style.opacity = "1"; inp.style.cursor = ""; }
  }
};

// Override confirmBet to handle multi rooms
const _origConfirmBet = window.confirmBet;
window.confirmBet = async () => {
  if (!pendingBet || betLocked) return;
  let amount;
  if (pendingBet.fixedAmount != null) {
    amount = pendingBet.fixedAmount;
  } else {
    amount = Math.floor(parseFloat(document.getElementById("betAmount").value));
    if (!amount || amount <= 0 || isNaN(amount)) { showToast("Valor inválido", "lose"); return; }
    if (amount > currentBalance) { showToast("Saldo insuficiente!", "lose"); return; }
  }
  if (pendingBet.fixedAmount != null && amount > currentBalance) {
    showToast(`Saldo insuficiente! Você precisa de ${formatBC(amount)} BC.`, "lose"); return;
  }
  betLocked = true;
  const btn = document.getElementById("confirmBetBtn");
  btn.disabled = true;
  btn.textContent = "Processando…";
  try {
    const remainingTickets = await requireTicket(uid);
    if (remainingTickets === null) {
      betLocked = false; btn.disabled = false; btn.textContent = "✅ CONFIRMAR APOSTA"; return;
    }
    if (pendingBet.isMulti) await placeMultiRoomBet(amount);
    else if (pendingBet.isFic) await placeFicBet(amount);
    else await placeRealBet(amount);
  } catch (e) {
    console.error(e);
    showToast("Erro ao processar aposta.", "lose");
  }
  betLocked = false; btn.disabled = false; btn.textContent = "✅ CONFIRMAR APOSTA";
  // Reset betAmount input
  const inp = document.getElementById("betAmount");
  if (inp) { inp.readOnly = false; inp.style.opacity = "1"; inp.style.cursor = ""; }
  closeModal("betModal");
};

async function placeMultiRoomBet(amount) {
  const { roomId, choice, odd, label } = pendingBet;
  const mySnap = await getDoc(doc(db, "users", uid));
  const myUsername = mySnap.data()?.username ?? "Jogador";
  try {
    await runTransaction(db, async (tx) => {
      const roomRef = doc(db, "multiRooms", roomId);
      const userRef = doc(db, "users", uid);
      const roomSnap = await tx.get(roomRef);
      const userSnap = await tx.get(userRef);
      if (!roomSnap.exists()) throw new Error("Sala não encontrada");
      const r = roomSnap.data();
      if (r.status !== "open") throw new Error("Sala não está aberta");
      if ((r.bets ?? {})[uid]) throw new Error("Você já apostou nesta sala");
      const bal = userSnap.data()?.brunobetBalance ?? 0;
      if (bal < amount) throw new Error(`Saldo insuficiente! Você precisa de ${formatBC(amount)} BC`);
      const newBets = {
        ...(r.bets ?? {}),
        [uid]: { uid, username: myUsername, choice, odd, amount, label, payout: 0 },
      };
      const newPot = (r.pot ?? 0) + amount;
      tx.update(roomRef, { bets: newBets, pot: newPot });
      tx.update(userRef, { brunobetBalance: bal - amount });
    });
    currentBalance -= amount;
    document.getElementById("headerBal").textContent = `🪙 ${formatBC(currentBalance)}`;
    showToast(`✅ Aposta registrada! ${label} · ${formatBC(amount)} BC`, "win");
    const fresh = await getDoc(doc(db, "multiRooms", roomId));
    window._currentRoom = { id: fresh.id, ...fresh.data() };
    renderRoomModal(window._currentRoom);
    loadRooms();
  } catch (e) {
    showToast(e.message ?? "Erro ao apostar.", "lose");
    throw e;
  }
}

// ── Iniciar simulação fictícia ──
window.startMultiRoom = async (roomId) => {
  const roomRef = doc(db, "multiRooms", roomId);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) return;
  const r = { id: roomSnap.id, ...roomSnap.data() };
  if (r.status !== "open") return;

  await updateDoc(roomRef, { status: "running" });
  window._currentRoom = { ...r, status: "running" };
  renderRoomModal(window._currentRoom);

  const homeTeam = FIC_TEAMS[r.homeIdx];
  const awayTeam = FIC_TEAMS[r.awayIdx];
  const fakeMatch = {
    home: homeTeam, away: awayTeam, status: "running", minute: 0,
    homeGoals: 0, awayGoals: 0, events: [],
    scorers: { home: SCORER_POOL[r.homeIdx % 4], away: SCORER_POOL[r.awayIdx % 4] },
    odds: r.odds, bet: null,
    homeProb: 0.45, awayProb: 0.35, drawProb: 0.2,
  };
  const allEvents = generateMatchScript(fakeMatch);
  let lastEventIdx = 0;
  const simDisplay = document.getElementById("roomSimDisplay");

  const ticker = setInterval(async () => {
    fakeMatch.minute++;
    if (fakeMatch.minute === 45) {
      if (simDisplay) simDisplay.innerHTML = `<div class="multi-sim-score">⏸ INTERVALO · ${fakeMatch.homeGoals}-${fakeMatch.awayGoals}</div>`;
      return;
    }
    while (lastEventIdx < allEvents.length && allEvents[lastEventIdx].minute <= fakeMatch.minute) {
      const ev = allEvents[lastEventIdx];
      fakeMatch.events.push(ev);
      if (ev.type === "goal") { if (ev.team === "home") fakeMatch.homeGoals++; else fakeMatch.awayGoals++; }
      else if (ev.type === "owngoal") { if (ev.team === "home") fakeMatch.awayGoals++; else fakeMatch.homeGoals++; }
      lastEventIdx++;
    }
    if (simDisplay) {
      const lastEv = fakeMatch.events[fakeMatch.events.length - 1];
      simDisplay.innerHTML = `
        <div class="multi-sim-score">${fakeMatch.minute}' · ${fakeMatch.homeGoals}-${fakeMatch.awayGoals}</div>
        ${lastEv ? `<div class="multi-sim-event">${eventIcon(lastEv.type)} ${lastEv.desc}</div>` : ""}
        <div class="multi-sim-progress"><div style="width:${Math.min(100, (fakeMatch.minute / 90) * 100)}%;height:100%;background:var(--gold);border-radius:4px;transition:width .3s;"></div></div>`;
    }
    if (fakeMatch.minute >= 90) {
      clearInterval(ticker);
      const outcome = fakeMatch.homeGoals > fakeMatch.awayGoals ? "home"
        : fakeMatch.awayGoals > fakeMatch.homeGoals ? "away" : "draw";
      const score = `${fakeMatch.homeGoals}-${fakeMatch.awayGoals}`;
      await resolveMultiRoom(roomId, outcome, score, r);
    }
  }, 180);
};

// ── Resolver sala ──
async function resolveMultiRoom(roomId, outcome, score, r) {
  const roomRef = doc(db, "multiRooms", roomId);
  const bets = r.bets ?? {};
  const winners = Object.entries(bets).filter(([, b]) => b.choice === outcome);
  const totalPot = r.pot ?? 0;
  const winnerStakeTotal = winners.reduce((s, [, b]) => s + b.amount, 0);
  const updatedBets = { ...bets };
  for (const [wUid, b] of winners) {
    const payout = winnerStakeTotal > 0 ? Math.floor((b.amount / winnerStakeTotal) * totalPot * b.odd) : 0;
    updatedBets[wUid] = { ...b, payout };
    try {
      const userRef = doc(db, "users", wUid);
      await runTransaction(db, async (tx) => {
        const uSnap = await tx.get(userRef);
        const bal = uSnap.data()?.brunobetBalance ?? 0;
        tx.update(userRef, { brunobetBalance: bal + payout });
      });
    } catch (e) { console.warn("Payout error for", wUid, e); }
  }
  await updateDoc(roomRef, { status: "finished", result: { outcome, score }, bets: updatedBets });
  const isWinner = bets[uid]?.choice === outcome;
  const myPayout = updatedBets[uid]?.payout ?? 0;
  if (isWinner) {
    currentBalance += myPayout;
    document.getElementById("headerBal").textContent = `🪙 ${formatBC(currentBalance)}`;
    showToast(`🏆 Sala encerrada! Você ganhou +${formatBC(myPayout)} BC!`, "win");
  } else if (bets[uid]) {
    showToast(`💔 Sala encerrada. Você perdeu ${formatBC(bets[uid].amount)} BC.`, "lose");
  }
  const fresh = await getDoc(doc(db, "multiRooms", roomId));
  window._currentRoom = { id: fresh.id, ...fresh.data() };
  renderRoomModal(window._currentRoom);
  loadRooms();
}



// Init
loadLeague(currentLeague);
startPolling();
