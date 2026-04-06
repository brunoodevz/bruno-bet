// js/sports.js — BrunoBet v2 — Futebol Real + Fictício COMPLETO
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
  collection,
  query,
  where,
  getDocs,
} from "./main.js";
import {
  LEAGUES,
  getAllFixturesForLeague,
  parseFixture,
  generateOdds,
  formatKickoff,
} from "./football-api.js";

const { user } = await guardPage();
const uid = user.uid;
let currentBalance = 0;
let currentMode = "real";
let currentLeague = "brasileirao_a";
let pendingBet = null;
let activeBets = {};
let pollingTimer = null;
let betLocked = false;

async function refreshBal() {
  const snap = await getDoc(doc(db, "users", uid));
  currentBalance = snap.data()?.brunobetBalance ?? 0;
  document.getElementById("headerBal").textContent =
    `🪙 ${formatBC(currentBalance)}`;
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

window.setMode = (mode) => {
  currentMode = mode;
  document
    .querySelectorAll(".sport-mode-tab")
    .forEach((t) => t.classList.remove("active"));
  document
    .getElementById(mode === "real" ? "tabReal" : "tabFic")
    .classList.add("active");
  document
    .getElementById("panelReal")
    .classList.toggle("active", mode === "real");
  document
    .getElementById("panelFic")
    .classList.toggle("active", mode === "fic");
  if (mode === "fic") {
    clearInterval(pollingTimer);
    if (!ficState.matches.length) generateFicMatches();
  } else {
    loadLeague(currentLeague);
    startPolling();
  }
};

window.selectLeague = (lid) => {
  currentLeague = lid;
  document
    .querySelectorAll(".league-tab")
    .forEach((t) => t.classList.remove("active"));
  document.querySelector(`[data-lid="${lid}"]`)?.classList.add("active");
  loadLeague(lid);
};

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
      <button class="odd-btn" onclick='openBetModal(${JSON.stringify(fixData)},"home",${odds.home.odd})'>
        <div class="odd-label">${fix.homeTeam.name.split(" ")[0]}</div><div class="odd-val">${odds.home.odd}×</div>
      </button>
      <button class="odd-btn draw" onclick='openBetModal(${JSON.stringify(fixData)},"draw",${odds.draw.odd})'>
        <div class="odd-label">Empate</div><div class="odd-val">${odds.draw.odd}×</div>
      </button>
      <button class="odd-btn" onclick='openBetModal(${JSON.stringify(fixData)},"away",${odds.away.odd})'>
        <div class="odd-label">${fix.awayTeam.name.split(" ")[0]}</div><div class="odd-val">${odds.away.odd}×</div>
      </button>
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

function openBetUI(matchTitle, choiceLabel, odd) {
  document.getElementById("modalTitle").textContent = "⚽ Fazer Aposta";
  document.getElementById("modalInfo").innerHTML = `
    <div class="modal-match-title">${matchTitle}</div>
    <div class="modal-choice">Escolha: <strong>${choiceLabel}</strong> · <span class="text-gold">${odd}×</span></div>`;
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
// FICTIONAL FOOTBALL — full 90-min realistic simulation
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
  ["Sandro Curió", "Gabriel Breier", "Loba Alfa", "Prof. Sacramento", "NomadeRaiz"],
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
    oddsSection = `
      <div class="odds-row">
        <button class="odd-btn" onclick="openFicBet(${idx},'home',${m.odds.home})">
          <div class="odd-label">${m.home.name.split(" ")[0]}</div>
          <div class="odd-val">${m.odds.home}×</div>
        </button>
        <button class="odd-btn draw" onclick="openFicBet(${idx},'draw',${m.odds.draw})">
          <div class="odd-label">Empate</div>
          <div class="odd-val">${m.odds.draw}×</div>
        </button>
        <button class="odd-btn" onclick="openFicBet(${idx},'away',${m.odds.away})">
          <div class="odd-label">${m.away.name.split(" ")[0]}</div>
          <div class="odd-val">${m.odds.away}×</div>
        </button>
      </div>
      <button class="btn btn-gold btn-full" style="margin-top:10px;font-size:13px;padding:10px;" onclick="startFicMatch(${idx})">
        ▶ INICIAR SEM APOSTA
      </button>`;
  } else if (m.bet && m.status === "open") {
    const choiceLabel =
      m.bet.choice === "home"
        ? m.home.name
        : m.bet.choice === "away"
          ? m.away.name
          : "Empate";
    oddsSection = `
      <div class="pending-bet-banner">⏳ Aposta: <strong>${choiceLabel}</strong> · BC ${formatBC(m.bet.amount)} · ${m.bet.odd}×</div>
      <button class="btn btn-gold btn-full" style="margin-top:10px;font-size:13px;padding:10px;" onclick="startFicMatch(${idx})">
        ▶ INICIAR PARTIDA
      </button>`;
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
            `<div class="fic-event fic-event-${e.type}">
          <span class="fic-event-min">${e.minute}'</span>
          <span class="fic-event-icon">${eventIcon(e.type)}</span>
          <span class="fic-event-desc">${e.desc}</span>
        </div>`,
        )
        .join("")}
      </div>`
    : "";

  const progressHtml =
    m.status === "running" || m.status === "halftime"
      ? `<div class="fic-progress-wrap" style="margin:8px 0 0;"><div class="fic-progress-fill" id="ficProg${idx}" style="width:${Math.min(100, (m.minute / 90) * 100)}%"></div></div>`
      : "";

  return `<div class="fic-match" id="ficCard${idx}">
    <div class="fic-header">
      <span class="fic-badge">⚽ Liga BrunoBet · Rodada ${idx + 1}</span>
      ${statusLabel}
    </div>
    <div class="fic-teams">
      <div class="fic-team">
        <div class="fic-emoji">${m.home.emoji}</div>
        <div class="fic-name">${m.home.name}</div>
        <div style="font-size:9px;color:var(--muted);margin-top:2px;letter-spacing:1px;">${m.home.form}</div>
      </div>
      <div class="fic-score" id="ficScore${idx}">${scoreDisplay}</div>
      <div class="fic-team">
        <div class="fic-emoji">${m.away.emoji}</div>
        <div class="fic-name">${m.away.name}</div>
        <div style="font-size:9px;color:var(--muted);margin-top:2px;letter-spacing:1px;">${m.away.form}</div>
      </div>
    </div>
    ${progressHtml}
    ${eventsHtml}
    ${oddsSection}
  </div>`;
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
    if (m.minute === 46 && m.status === "halftime") {
      m.status = "running";
    }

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

    // Full re-render on events, halftime border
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

  const homeGoals = poissonSample(homeXG);
  const awayGoals = poissonSample(awayXG);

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

  // Yellows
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

  // Red card 8%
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

  // Subs 2nd half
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

  // VAR 12%
  if (Math.random() < 0.12) {
    const min = 15 + Math.floor(Math.random() * 65);
    events.push({
      minute: min,
      type: "var",
      team: "none",
      desc: "Revisão VAR em andamento…",
    });
  }

  // Own goal 4%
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

// Init
loadLeague(currentLeague);
startPolling();
