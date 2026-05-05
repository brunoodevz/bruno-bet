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

  // Limpa overlays especiais anteriores
  const oldOverlay = document.getElementById("dashPetOverlay");
  if (oldOverlay) oldOverlay.remove();
  document.body.style.filter = "";
  document.body.style.background = "";

  const petEl = document.getElementById("equippedPetDisplay");
  const equippedPetId = data.equippedPet;
  if (equippedPetId) {
    const petDef =
      typeof equippedPetId === "string"
        ? PETS_DEF[equippedPetId]
        : PETS_DEF[equippedPetId?.id];

    if (petDef) {
      let cardStyle = "";
      let nameStyle = "";
      let imgStyle = "";
      let extraHTML = "";
      let petImgWrapStyle = "";

      if (equippedPetId === "bruno_adm") {
        // Card suave e bonito — NÍVEL SUPREMO
        cardStyle =
          "background:linear-gradient(135deg,#1a0d00,#3d2200,#0d0800);border:1px solid rgba(255,210,0,0.4);box-shadow:0 0 0 1px rgba(255,190,0,0.2),0 4px 24px rgba(255,180,0,0.2),0 8px 40px rgba(255,140,0,0.1);position:relative;overflow:hidden;";
        nameStyle = "color:#ffd700;text-shadow:0 0 10px rgba(255,200,0,0.55)";
        extraHTML = `<div style="position:absolute;inset:0;pointer-events:none;overflow:hidden">${Array.from(
          { length: 8 },
          (_, i) => {
            const left = (8 + i * 12).toFixed(0);
            const dur = (4 + Math.random() * 4).toFixed(1);
            const delay = (Math.random() * 4).toFixed(1);
            return `<div style="position:absolute;left:${left}%;font-size:${11 + Math.floor(Math.random() * 6)}px;animation:floatUp ${dur}s ease-in ${delay}s infinite;opacity:0.6">🪙</div>`;
          },
        ).join("")}</div>
        <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 30% 50%,rgba(255,200,0,0.07) 0%,transparent 60%);pointer-events:none"></div>`;

        // Overlay de moedas na TELA TODA do dashboard + fundo dourado-ouro
        const overlay = document.createElement("div");
        overlay.id = "dashPetOverlay";
        overlay.style.cssText =
          "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;";
        let coins = "";
        for (let i = 0; i < 10; i++) {
          const left = (2 + Math.random() * 96).toFixed(1);
          const dur = (6 + Math.random() * 7).toFixed(2);
          const size = (11 + Math.random() * 12).toFixed(0);
          const em = i % 5 === 0 ? "💰" : "🪙";
          // Distribui as moedas em posições verticais aleatórias pela tela toda
          // usando delay negativo — assim na abertura da página já aparecem espalhadas
          // em vez de todas surgirem juntas no topo
          const negativeDelay = (-(Math.random() * parseFloat(dur))).toFixed(2);
          coins += `<div style="position:absolute;left:${left}%;top:-40px;font-size:${size}px;animation:dashCoinFall ${dur}s linear ${negativeDelay}s infinite;opacity:0.65">${em}</div>`;
        }
        overlay.innerHTML = `<style>
          @keyframes dashCoinFall{0%{transform:translateY(-40px) rotate(0deg);opacity:0}10%{opacity:0.7}88%{opacity:0.45}100%{transform:translateY(105vh) rotate(340deg);opacity:0}}
          @keyframes supremoGoldPulse{0%,100%{opacity:0.55}50%{opacity:0.75}}
        </style>${coins}
        <div style="position:fixed;inset:0;background:radial-gradient(ellipse at 50% 30%,rgba(255,200,0,0.10) 0%,rgba(218,165,32,0.06) 40%,transparent 70%);pointer-events:none;animation:supremoGoldPulse 4s ease-in-out infinite"></div>
        <div style="position:fixed;inset:0;background:linear-gradient(180deg,rgba(255,180,0,0.04) 0%,rgba(184,134,11,0.07) 50%,rgba(101,67,33,0.05) 100%);pointer-events:none"></div>`;
        document.body.appendChild(overlay);
        // Fundo dourado sutil no body (nível Supremo)
        document.body.style.background =
          "linear-gradient(180deg, #0d0900 0%, #1a1000 30%, #120b00 60%, #0a0700 100%)";
      } else if (equippedPetId === "joao_chaplin") {
        // Card preto e branco com aura no pet
        cardStyle =
          "background:linear-gradient(135deg,#0a0a0a,#1c1c1c,#050505);border:1px solid #444;box-shadow:0 0 0 2px #555,0 4px 20px rgba(255,255,255,0.06);position:relative;overflow:visible;";
        nameStyle = "color:#ccc;font-style:italic";
        imgStyle =
          "filter:grayscale(1) contrast(1.15);position:relative;z-index:2";
        petImgWrapStyle = `position:relative;display:inline-block;`;
        extraHTML = `
          <div style="position:absolute;left:-4px;top:50%;transform:translateY(-50%);width:calc(100% + 8px);height:calc(100% + 8px);top:-4px;left:-4px;border-radius:50%;pointer-events:none;z-index:1">
            <div style="position:absolute;inset:-6px;border-radius:50%;background:radial-gradient(ellipse,rgba(255,255,255,0.18) 0%,rgba(180,180,180,0.06) 50%,transparent 80%);animation:chaplinAura 2.8s ease-in-out infinite"></div>
          </div>`;
        // Filtro B&W no body inteiro do dashboard
        document.body.style.filter = "grayscale(1) contrast(1.04)";
      } else if (equippedPetId === "joel_matematico") {
        cardStyle =
          "background:linear-gradient(135deg,#001833,#003060,#000e22);border:1px solid #1e88e5;box-shadow:0 0 0 2px #2196f3,0 4px 28px rgba(33,150,243,0.35);position:relative;overflow:hidden;";
        nameStyle = "color:#7ecfff;text-shadow:0 0 8px rgba(0,150,255,0.5)";
        const syms = ["∑", "π", "∞", "√", "∂"];
        extraHTML = `<div style="position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:Georgia,serif">${syms.map((s, i) => `<div style="position:absolute;left:${10 + i * 18}%;font-size:11px;color:rgba(126,207,255,0.5);animation:floatUp ${3 + i * 0.4}s ease-in infinite;animation-delay:${i * 0.6}s">${s}</div>`).join("")}</div>`;

        // Overlay de símbolos matemáticos na TELA TODA do dashboard
        const mathOverlay = document.createElement("div");
        mathOverlay.id = "dashPetOverlay";
        mathOverlay.style.cssText =
          "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;font-family:Georgia,serif;";
        const mathSymbols = [
          "∑",
          "∫",
          "π",
          "∞",
          "√",
          "∂",
          "Δ",
          "≈",
          "÷",
          "×",
          "≤",
          "≥",
          "∀",
          "∃",
          "⊕",
          "ℕ",
          "ℝ",
          "∈",
          "∇",
          "∮",
          "α",
          "β",
          "θ",
          "λ",
          "σ",
          "φ",
          "ψ",
          "Ω",
          "γ",
          "μ",
        ];
        let symsHTML = "";
        for (let i = 0; i < 32; i++) {
          const left = (Math.random() * 95).toFixed(1);
          const top = (Math.random() * 95).toFixed(1);
          const delay = (Math.random() * 7).toFixed(2);
          const dur = (5 + Math.random() * 8).toFixed(2);
          const size = (13 + Math.random() * 26).toFixed(0);
          const opacity = (0.04 + Math.random() * 0.11).toFixed(2);
          const sym = mathSymbols[i % mathSymbols.length];
          symsHTML += `<div style="position:absolute;left:${left}%;top:${top}%;font-size:${size}px;opacity:${opacity};color:#7ecfff;animation:dashMathFloat ${dur}s ease-in-out ${delay}s infinite alternate;">${sym}</div>`;
        }
        mathOverlay.innerHTML = `<style>
          @keyframes dashMathFloat{0%{transform:translateY(0px) rotate(-6deg) scale(1)}100%{transform:translateY(-22px) rotate(6deg) scale(1.05)}}
        </style>
        ${symsHTML}
        <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 55% 25%,rgba(0,120,255,0.08) 0%,transparent 65%);"></div>
        <div style="position:absolute;bottom:8%;left:4%;font-size:10px;color:rgba(126,207,255,0.10);font-family:monospace;line-height:1.9">
          f(x)=ax²+bx+c<br>∑ₙ₌₁^∞ 1/n²=π²/6<br>e^(iπ)+1=0<br>∫₋∞^∞ e^(-x²)dx=√π
        </div>`;
        document.body.appendChild(mathOverlay);
      }

      petEl.innerHTML = `
        <style>@keyframes chaplinAura{0%,100%{opacity:0.5;transform:scale(1)}50%{opacity:1;transform:scale(1.1)}}</style>
        <div class="equipped-pet-card-row" style="${cardStyle}">
          ${extraHTML}
          <div style="${petImgWrapStyle}position:relative;">
            <img class="equipped-pet-img" src="${petDef.img}" alt="${petDef.name}" style="${imgStyle};position:relative;z-index:2"/>
          </div>
          <div class="equipped-pet-info" style="position:relative;z-index:2">
            <div class="equipped-pet-name" style="${nameStyle}">${petDef.emoji} ${petDef.name}</div>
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
