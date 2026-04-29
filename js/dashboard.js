// js/dashboard.js
import {
  guardPage,
  formatBC,
  formatDate,
  showToast,
  getHistory,
  getMissions,
  claimMission,
  getLevel,
  getXPProgress,
  db,
  doc,
  getDoc,
  PETS_DEF,
  processStreak,
} from "./main.js";;

const STREAK_REWARDS = {
  1: 5,
  2: 10,
  3: 15,
  4: 20,
  5: 25,
  6: 30,
  7: 50,
};

const { user } = await guardPage();
const uid = user.uid;

// Expõe uid globalmente (segurança duplicada — o módulo inline do dashboard.html também faz isso)
window._bbUid = uid;

// ---- Fetch and display balance + XP ----
async function refreshUI() {
  // Processar streak primeiro
  await processStreak(uid);

  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.data() || {};
  const bal = data.brunobetBalance ?? 0;
  const xp  = data.xp ?? 0;

  document.getElementById("heroBal").textContent   = `🪙 ${formatBC(bal)} BC`;
  document.getElementById("headerBal").textContent = `🪙 ${formatBC(bal)}`;

  const lvl   = getLevel(xp);
  const pct   = getXPProgress(xp);
  const badge = document.getElementById("levelBadge");
  badge.textContent = `${lvl.icon} ${lvl.name}`;
  badge.className   = `level-badge ${lvl.class}`;
  document.getElementById("xpBar").style.width = pct + "%";
  document.getElementById("xpVal").textContent = `${xp} XP`;

  const gems    = data.brunoGemsBalance ?? 0;
  const tickets = data.ticketBalance    ?? 0;
  document.getElementById("headerGems").textContent    = `💎 ${gems}`;
  document.getElementById("gemsVal").textContent       = `💎 ${gems} BG`;
  document.getElementById("headerTickets").textContent = `🎟️ ${tickets}`;
  document.getElementById("ticketsVal").textContent    = `🎟️ ${tickets} BT`;

  const streak = data.loginStreak ?? 1;
  document.getElementById("streakVal").textContent = `🔥 ${streak} dia${streak !== 1 ? 's' : ''}`;

  // Atualizar card do streak
  document.getElementById("streakCount").textContent = streak;
  const nextStreak = streak >= 7 ? 1 : streak + 1;
  const nextReward = STREAK_REWARDS[nextStreak] ?? 5;
  document.getElementById("nextReward").textContent = `${nextReward} BG`;

  const claimBtn = document.getElementById("claimStreakBtn");
  const lastClaim = data.lastStreakClaim ?? 0;
  const today = new Date().toDateString();
  const lastClaimDate = new Date(lastClaim).toDateString();
  if (lastClaimDate === today) {
    claimBtn.disabled = true;
    claimBtn.textContent = "Já resgatado hoje";
  } else {
    claimBtn.disabled = false;
    claimBtn.textContent = "Resgatar Recompensa";
  }

  const petEl = document.getElementById("equippedPetDisplay");
  const equippedPetId = data.equippedPet;
  if (equippedPetId) {
    const petDef = typeof equippedPetId === "string"
      ? PETS_DEF[equippedPetId]
      : PETS_DEF[equippedPetId?.id];

    if (petDef) {
      petEl.innerHTML = `
        <div class="equipped-pet-card-row">
          <img class="equipped-pet-img" src="${petDef.img}" alt="${petDef.name}" />
          <div class="equipped-pet-info">
            <div class="equipped-pet-name">${petDef.emoji} ${petDef.name}</div>
            <div class="equipped-pet-rarity">${petDef.rarity}</div>
          </div>
        </div>
      `;
    } else {
      petEl.textContent = String(equippedPetId);
    }
  } else {
    petEl.textContent = "Nenhum pet equipado";
  }
}

// ---- History + Stats ----
async function loadHistory() {
  const history   = await getHistory(uid, 20);
  const container = document.getElementById("recentBets");

  if (!history.length) {
    container.innerHTML = `<div class="text-center text-muted" style="padding:20px">Nenhuma aposta ainda. Vá jogar! 🎮</div>`;
    return;
  }

  let wins = 0, losses = 0;

  container.innerHTML = history.slice(0, 8).map((h) => {
    const isWin     = h.netChange > 0;
    const isNeutral = h.netChange === 0;
    if (isWin) wins++;
    else if (!isNeutral && h.gameName !== "Saque" && h.gameName !== "Missão") losses++;

    const icons = {
      "Fortune Geovan": "🎰", Crash: "📈", "Corrida de Cavalos": "🐎",
      "Coin Flip": "🪙", Dice: "🎲", Roleta: "🎡", Mines: "💣",
      Futebol: "⚽", Saque: "💸", Missão: "🎯",
    };
    const icon     = icons[h.gameName] ?? "🎮";
    const amtClass = isWin ? "win" : isNeutral ? "" : "lose";
    const amtText  = isWin ? `+${formatBC(h.netChange)}` : `${formatBC(h.netChange)}`;

    return `<div class="history-item">
      <div class="history-left">
        <div class="history-icon">${icon}</div>
        <div>
          <div class="history-name">${h.gameName}</div>
          <div class="history-date">${formatDate(h.createdAt)}</div>
        </div>
      </div>
      <div class="history-amount ${amtClass}">${amtText} BC</div>
    </div>`;
  }).join("");

  const total = wins + losses;
  document.getElementById("statWins").textContent    = wins;
  document.getElementById("statLosses").textContent  = losses;
  document.getElementById("statWinRate").textContent = total > 0 ? Math.round((wins / total) * 100) + "%" : "—";
}

// ---- Missions ----
async function loadMissions() {
  const missions  = await getMissions(uid);
  const container = document.getElementById("missionsContainer");

  container.innerHTML = missions.map((m) => {
    const pct      = Math.round((m.progress / m.target) * 100);
    const complete = m.progress >= m.target;
    const claimed  = m.claimed;

    return `<div class="mission-item">
      <div class="mission-left">
        <div class="mission-label">${m.label}</div>
        <div class="mission-progress-text">${m.progress}/${m.target}</div>
        <div class="mission-bar-wrap">
          <div class="mission-bar" style="width:${pct}%"></div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0">
        <div class="mission-reward">+${m.reward} BC</div>
        ${claimed
          ? `<span class="mission-claimed">✅</span>`
          : complete
            ? `<button class="mission-claim-btn" onclick="claimMissionUI('${m.id}')">RESGATAR</button>`
            : `<span style="font-size:11px;color:var(--muted)">${pct}%</span>`
        }
      </div>
    </div>`;
  }).join("");
}

window.claimMissionUI = async (id) => {
  const reward = await claimMission(uid, id);
  if (reward) {
    showToast(`🎯 Missão concluída! +${reward} BC`, "gold");
    await refreshUI();
    await loadMissions();
  }
};

window.claimStreak = async () => {
  try {
    const result = await processStreak(uid);
    if (result.alreadyClaimed) {
      showToast("Recompensa já resgatada hoje!", "lose");
    } else {
      showToast(`🔥 Streak resgatado! +${result.gemsEarned} BG`, "gold");
      await refreshUI();
    }
  } catch (e) {
    console.error("Erro ao resgatar streak:", e);
    showToast("Erro ao resgatar recompensa.", "lose");
  }
};

// ---- Init ----
document.getElementById("loader").style.display = "none";
await Promise.all([refreshUI(), loadHistory(), loadMissions()]);
