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
  confirmPresence,
} from "./main.js";

const STREAK_REWARDS = {
  1: 0,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
};

const { user } = await guardPage();
const uid = user.uid;

// Expõe uid globalmente (segurança duplicada — o módulo inline do dashboard.html também faz isso)
window._bbUid = uid;

// ---- Fetch and display balance + XP ----
async function refreshUI() {
  // Verificar estado do streak (sem avançar automaticamente)
  const streakState = await processStreak(uid);

  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.data() || {};
  const bal = data.brunobetBalance ?? 0;
  const xp = data.xp ?? 0;

  document.getElementById("heroBal").textContent = `🪙 ${formatBC(bal)} BC`;
  document.getElementById("headerBal").textContent = `🪙 ${formatBC(bal)}`;

  const lvl = getLevel(xp);
  const pct = getXPProgress(xp);
  const badge = document.getElementById("levelBadge");
  badge.textContent = `${lvl.icon} ${lvl.name}`;
  badge.className = `level-badge ${lvl.class}`;
  document.getElementById("xpBar").style.width = pct + "%";
  document.getElementById("xpVal").textContent = `${xp} XP`;

  const gems = data.brunoGemsBalance ?? 0;
  const tickets = data.ticketBalance ?? 0;
  document.getElementById("headerGems").textContent = `💎 ${gems}`;
  document.getElementById("gemsVal").textContent = `💎 ${gems} BG`;
  document.getElementById("headerTickets").textContent = `🎟️ ${tickets}`;
  document.getElementById("ticketsVal").textContent = `🎟️ ${tickets} BT`;

  const streak = data.streakCount ?? 1;
  document.getElementById("streakVal").textContent =
    `🔥 ${streak} dia${streak !== 1 ? "s" : ""}`;

  // Atualizar card do streak com gráfico
  updateStreakCard(streak, data.lastLoginDate ?? null);

  const petEl = document.getElementById("equippedPetDisplay");
  const equippedPetId = data.equippedPet;
  if (equippedPetId) {
    const petDef =
      typeof equippedPetId === "string"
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
  const history = await getHistory(uid, 20);
  const container = document.getElementById("recentBets");

  if (!history.length) {
    container.innerHTML = `<div class="text-center text-muted" style="padding:20px">Nenhuma aposta ainda. Vá jogar! 🎮</div>`;
    return;
  }

  let wins = 0,
    losses = 0;

  container.innerHTML = history
    .slice(0, 8)
    .map((h) => {
      const isWin = h.netChange > 0;
      const isNeutral = h.netChange === 0;
      if (isWin) wins++;
      else if (!isNeutral && h.gameName !== "Saque" && h.gameName !== "Missão")
        losses++;

      const icons = {
        "Fortune Geovan": "🎰",
        Crash: "📈",
        "Corrida de Cavalos": "🐎",
        "Coin Flip": "🪙",
        Dice: "🎲",
        Roleta: "🎡",
        Mines: "💣",
        Futebol: "⚽",
        Saque: "💸",
        Missão: "🎯",
      };
      const icon = icons[h.gameName] ?? "🎮";
      const amtClass = isWin ? "win" : isNeutral ? "" : "lose";
      const amtText = isWin
        ? `+${formatBC(h.netChange)}`
        : `${formatBC(h.netChange)}`;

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
    })
    .join("");

  const total = wins + losses;
  document.getElementById("statWins").textContent = wins;
  document.getElementById("statLosses").textContent = losses;
  document.getElementById("statWinRate").textContent =
    total > 0 ? Math.round((wins / total) * 100) + "%" : "—";
}

// ---- Missions ----
async function loadMissions() {
  const missions = await getMissions(uid);
  const container = document.getElementById("missionsContainer");

  container.innerHTML = missions
    .map((m) => {
      const pct = Math.round((m.progress / m.target) * 100);
      const complete = m.progress >= m.target;
      const claimed = m.claimed;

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
        ${
          claimed
            ? `<span class="mission-claimed">✅</span>`
            : complete
              ? `<button class="mission-claim-btn" onclick="claimMissionUI('${m.id}')">RESGATAR</button>`
              : `<span style="font-size:11px;color:var(--muted)">${pct}%</span>`
        }
      </div>
    </div>`;
    })
    .join("");
}

window.claimMissionUI = async (id) => {
  const reward = await claimMission(uid, id);
  if (reward) {
    showToast(`🎯 Missão concluída! +${reward} BC`, "gold");
    await refreshUI();
    await loadMissions();
  }
};

// ---- Streak Card ----
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function updateStreakCard(streakCount, lastLoginDate) {
  const today = todayStr();
  const alreadyConfirmed = lastLoginDate === today;
  const rewards = [0, 2, 3, 4, 5, 6, 7];
  const MAX_H = 100; // altura máxima da barra (px)

  // ── Barras ──────────────────────────────────────────────
  const barsEl = document.getElementById("streakBars");
  const daysEl = document.getElementById("streakDays");
  if (barsEl) {
    barsEl.innerHTML = "";
    if (daysEl) daysEl.innerHTML = "";

    for (let day = 1; day <= 7; day++) {
      const reward = rewards[day - 1];
      const isDone =
        day < streakCount || (day === streakCount && alreadyConfirmed);
      const isCurrent = day === streakCount && !alreadyConfirmed;
      const barH = reward === 0 ? 10 : Math.round((reward / 7) * MAX_H);

      // coluna da barra
      const col = document.createElement("div");
      col.className = "sbar-col";
      col.innerHTML = `
        <span class="sbar-gem">${reward > 0 ? reward + " 💎" : "—"}</span>
        <div class="sbar-track ${isDone ? "done" : isCurrent ? "current" : "idle"}" style="height:${barH}px"></div>
      `;
      barsEl.appendChild(col);

      // label do dia (linha separada)
      if (daysEl) {
        const lbl = document.createElement("div");
        lbl.className = `sbar-day-lbl ${isDone ? "done" : isCurrent ? "current" : ""}`;
        lbl.textContent = day === 7 ? "7 🔥" : day;
        daysEl.appendChild(lbl);
      }
    }
  }

  // ── Próxima recompensa ───────────────────────────────────
  const nextEl = document.getElementById("streakNextReward");
  if (nextEl) {
    if (alreadyConfirmed) {
      const tomorrowReward = rewards[Math.min(streakCount, 6)];
      nextEl.textContent =
        streakCount >= 7
          ? "Ciclo completo! 🔥"
          : `+ ${tomorrowReward} 💎 amanhã`;
    } else {
      const r = rewards[streakCount - 1] ?? 0;
      nextEl.textContent = r > 0 ? `+ ${r} 💎` : "Nenhuma (dia 1)";
    }
  }

  // ── Botão ────────────────────────────────────────────────
  const btn = document.getElementById("confirmPresenceBtn");
  if (!btn) return;
  if (alreadyConfirmed) {
    btn.disabled = true;
    btn.classList.add("confirmed");
    btn.innerHTML = "✅ Presença confirmada";
  } else {
    btn.disabled = false;
    btn.classList.remove("confirmed");
    btn.innerHTML = "📍 Confirmar Presença";
  }

  // ── Badge dia ────────────────────────────────────────────
  const countEl = document.getElementById("streakCount");
  if (countEl) countEl.textContent = streakCount;
}

window.confirmPresenceClick = async () => {
  try {
    const result = await confirmPresence(uid);
    if (result.alreadyClaimed) {
      showToast("Presença já confirmada hoje! ✅", "lose");
    } else if (result.streakBroken) {
      showToast("❌ Streak quebrado! Reiniciando do dia 1...", "lose");
      await refreshUI();
    } else {
      const msg =
        result.gemsEarned > 0
          ? `🔥 Streak dia ${result.streakCount}! +${result.gemsEarned} 💎`
          : `🔥 Streak iniciado! Volte amanhã para ganhar gems.`;
      showToast(msg, result.gemsEarned > 0 ? "gold" : "win");
      await refreshUI();
    }
  } catch (e) {
    console.error("Erro ao confirmar presença:", e);
    showToast("Erro ao confirmar presença.", "lose");
  }
};

// Mantido por retrocompatibilidade
window.claimStreak = window.confirmPresenceClick;

// ---- Init ----
document.getElementById("loader").style.display = "none";
await Promise.all([refreshUI(), loadHistory(), loadMissions()]);
