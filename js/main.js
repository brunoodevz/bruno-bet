// js/main.js — BrunoBet 2.0
import { auth, db } from "./firebase.js";
import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  getDoc,
  updateDoc,
  addDoc,
  setDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
  increment,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export {
  auth,
  db,
  onAuthStateChanged,
  signOut,
  doc,
  getDoc,
  updateDoc,
  addDoc,
  setDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
  increment,
  runTransaction,
};

// ============================================================
// AUTH GUARD
// ============================================================
export function guardPage(redirectTo = "index.html") {
  document.documentElement.style.visibility = "hidden";

  return new Promise((resolve) => {
    const loader = document.getElementById("loader");
    if (loader) loader.style.display = "flex";

    const SESSION_KEY = "bb_tab_auth";
    const validated = sessionStorage.getItem(SESSION_KEY);

    const proceed = async (user) => {
      if (!user) {
        window.location.replace(redirectTo);
        return;
      }
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (!snap.exists()) {
          await signOut(auth);
          window.location.replace(redirectTo);
          return;
        }
        document.documentElement.style.visibility = "visible";
        window.uid = user.uid;
        resolve({ user, data: snap.data() });
      } catch {
        window.location.replace(redirectTo);
      }
    };

    if (!validated) {
      signOut(auth).finally(() => window.location.replace(redirectTo));
    } else {
      const unsub = onAuthStateChanged(auth, async (user) => {
        unsub();
        await proceed(user);
      });
    }
  });
}

export function markSessionValid() {
  sessionStorage.setItem("bb_tab_auth", "1");
}

// ============================================================
// USER DATA
// ============================================================
export async function getUserData(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

export async function getBetBalance(uid) {
  const data = await getUserData(uid);
  return data?.brunobetBalance ?? 0;
}

// ============================================================
// BET LOGIC — aposta direta, sem banca persistente
// netChange positivo = ganhou, negativo = perdeu
// ============================================================
export async function applyResult(uid, netChange, gameName, details = {}) {
  let newBalance;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");

    const balance = snap.data().brunobetBalance ?? 0;
    newBalance = Math.floor(Math.max(0, balance + netChange));
    transaction.update(userRef, { brunobetBalance: newBalance });
  });

  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName,
    netChange,
    balanceAfter: newBalance,
    ...details,
    createdAt: Date.now(),
  });

  return newBalance;
}

// ============================================================
// HISTORY
// ============================================================
export async function getHistory(uid, lim = 30) {
  const q = query(
    collection(db, "brunobetHistory"),
    where("uid", "==", uid),
    limit(100),
  );
  const snap = await getDocs(q);
  const results = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  results.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return results.slice(0, lim);
}

// ============================================================
// XP & LEVELS (mantido para compatibilidade)
// ============================================================
export const LEVELS = [
  { name: "Bronze", min: 0, max: 500, class: "level-bronze", icon: "🥉" },
  { name: "Prata", min: 500, max: 1500, class: "level-prata", icon: "🥈" },
  { name: "Ouro", min: 1500, max: 4000, class: "level-ouro", icon: "🥇" },
  {
    name: "Diamante",
    min: 4000,
    max: 10000,
    class: "level-diamante",
    icon: "💎",
  },
  { name: "VIP", min: 10000, max: Infinity, class: "level-vip", icon: "👑" },
];

export function getLevel(xp) {
  return LEVELS.find((l) => xp >= l.min && xp < l.max) || LEVELS[0];
}

export function getXPProgress(xp) {
  const lvl = getLevel(xp);
  if (lvl.max === Infinity) return 100;
  return Math.round(((xp - lvl.min) / (lvl.max - lvl.min)) * 100);
}

export async function addXP(uid, amount) {
  await updateDoc(doc(db, "users", uid), { xp: increment(amount) });
}

// ============================================================
// BRUNOGEMS (BG)
// Regras: nunca gerada em jogos. Só via ranking e streak.
// ============================================================

// Crédita BG de forma segura via transaction
export async function creditGems(uid, amount, reason = "sistema") {
  if (amount <= 0) return;
  let newGems;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().brunoGemsBalance ?? 0;
    newGems = current + amount;
    transaction.update(userRef, { brunoGemsBalance: newGems });
  });

  await addDoc(collection(db, "gemsHistory"), {
    uid,
    amount,
    reason,
    createdAt: Date.now(),
  });

  return newGems;
}

// Debita BG de forma segura via transaction
export async function debitGems(uid, amount, reason = "gasto") {
  if (amount <= 0) throw new Error("Valor inválido");
  let newGems;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().brunoGemsBalance ?? 0;
    if (current < amount) throw new Error("BrunoGems insuficientes");
    newGems = current - amount;
    transaction.update(userRef, { brunoGemsBalance: newGems });
  });

  await addDoc(collection(db, "gemsHistory"), {
    uid,
    amount: -amount,
    reason,
    createdAt: Date.now(),
  });

  return newGems;
}

export async function getGemsBalance(uid) {
  const data = await getUserData(uid);
  return data?.brunoGemsBalance ?? 0;
}

// ============================================================
// STREAK DE LOGIN DIÁRIO
// Começa no 2º dia. Ciclo de 7 dias.
// Perde streak ao faltar um dia.
// ============================================================
const STREAK_REWARDS = {
  1: 0,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
};

function todayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function yesterdayDateStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Retorna { streakCount, alreadyClaimed, streakBroken }
// Só lê o estado atual — NÃO avança o streak automaticamente.
export async function processStreak(uid) {
  const today = todayDateStr();
  const yesterday = yesterdayDateStr();

  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) throw new Error("Usuário não encontrado");

  const data = snap.data();
  const lastConfirm = data.lastLoginDate ?? null;
  const currentStreak = data.streakCount ?? 1;

  const alreadyClaimed = lastConfirm === today;

  // Quebrou streak? Se a última confirmação foi antes de ontem (pulou um dia)
  const streakBroken =
    lastConfirm !== null && lastConfirm !== today && lastConfirm !== yesterday;

  return { streakCount: currentStreak, alreadyClaimed, streakBroken };
}

// Confirma presença manualmente — avança o streak e dá recompensa.
// Retorna { streakCount, gemsEarned, alreadyClaimed, streakBroken }
export async function confirmPresence(uid) {
  const today = todayDateStr();
  const yesterday = yesterdayDateStr();
  let gemsEarned = 0;
  let streakCount = 1;
  let alreadyClaimed = false;
  let streakBroken = false;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");

    const data = snap.data();
    const lastConfirm = data.lastLoginDate ?? null;
    const currentStreak = data.streakCount ?? 1;
    const currentGems = data.brunoGemsBalance ?? 0;

    // Já confirmou hoje
    if (lastConfirm === today) {
      streakCount = currentStreak;
      alreadyClaimed = true;
      return;
    }

    // Calcular novo streak
    let newStreak;
    if (lastConfirm === yesterday) {
      // Confirmou ontem → continua o streak
      newStreak = currentStreak + 1;
      if (newStreak > 7) newStreak = 1; // reinicia ciclo
    } else if (lastConfirm === null) {
      // Primeiro acesso ever
      newStreak = 1;
    } else {
      // Pulou um ou mais dias → streak quebrado, reinicia
      newStreak = 1;
      streakBroken = true;
    }

    streakCount = newStreak;

    const reward = STREAK_REWARDS[newStreak] ?? 0;
    gemsEarned = reward;

    const updates = {
      lastLoginDate: today,
      streakCount: newStreak,
    };
    if (reward > 0) {
      updates.brunoGemsBalance = currentGems + reward;
    }

    transaction.update(userRef, updates);
  });

  if (gemsEarned > 0) {
    await addDoc(collection(db, "gemsHistory"), {
      uid,
      amount: gemsEarned,
      reason: `streak_dia_${streakCount}`,
      createdAt: Date.now(),
    });
  }

  return { streakCount, gemsEarned, alreadyClaimed, streakBroken };
}

// ============================================================
// RANKING SEMANAL POR LUCRO
// Reset toda segunda-feira.
// Recompensas: 1º → 10 BG, 2º-5º → 5 BG, demais → 1 BG
// ============================================================

// Retorna o número da semana (segunda-feira como início)
function getWeekKey() {
  const d = new Date();
  const day = d.getDay(); // 0 = dom, 1 = seg...
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // ajusta para segunda
  const monday = new Date(d.setDate(diff));
  return `${monday.getFullYear()}-W${String(Math.ceil(monday.getDate() / 7)).padStart(2, "0")}-${monday.getMonth()}`;
}

// Salva o saldo inicial da semana (chamado no login de segunda ou 1º login da semana)
export async function ensureWeeklySnapshot(uid) {
  const weekKey = getWeekKey();
  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) return;

  const data = snap.data();
  const savedWeek = data.weeklySnapshotKey ?? null;

  if (savedWeek !== weekKey) {
    // Nova semana — salva saldo atual como base
    await updateDoc(userRef, {
      weeklySnapshotKey: weekKey,
      weeklyStartBalance: data.brunobetBalance ?? 0,
    });
  }
}

// Retorna lucro semanal do usuário
export function getWeeklyProfit(userData) {
  const current = userData.brunobetBalance ?? 0;
  const start = userData.weeklyStartBalance ?? current;
  return current - start;
}

// Leaderboard semanal por lucro
export async function getWeeklyLeaderboard(lim = 20) {
  const snap = await getDocs(query(collection(db, "users"), limit(200)));
  const results = snap.docs.map((d) => {
    const data = { uid: d.id, ...d.data() };
    data.weeklyProfit = getWeeklyProfit(data);
    return data;
  });
  results.sort((a, b) => b.weeklyProfit - a.weeklyProfit);
  return results.slice(0, lim).map((r, i) => ({ rank: i + 1, ...r }));
}

// Distribui BG do ranking (chamado no reset semanal — apenas admin/cron)
export async function distributeWeeklyRewards() {
  const board = await getWeeklyLeaderboard(50);
  for (const entry of board) {
    let gems = 0;
    if (entry.rank === 1) gems = 10;
    else if (entry.rank <= 5) gems = 5;
    else gems = 1;

    if (gems > 0 && entry.weeklyProfit > 0) {
      await creditGems(entry.uid, gems, `ranking_semanal_${entry.rank}º`);
    }
  }
}

// ============================================================
// DAILY MISSIONS
// ============================================================
const MISSIONS_DEF = [
  {
    id: "play3",
    label: "Jogar 3 partidas",
    target: 3,
    reward: 50,
    type: "any",
  },
  {
    id: "play5",
    label: "Jogar 5 partidas",
    target: 5,
    reward: 100,
    type: "any",
  },
  { id: "win1", label: "Ganhar 1 aposta", target: 1, reward: 60, type: "win" },
  {
    id: "play_fortune",
    label: "Jogar Fortune Geovan",
    target: 2,
    reward: 40,
    type: "Fortune Geovan",
  },
  {
    id: "play_mines",
    label: "Jogar Mines 2x",
    target: 2,
    reward: 40,
    type: "Mines",
  },
];

export function getMissionsDefs() {
  return MISSIONS_DEF;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export async function getMissions(uid) {
  const key = todayKey();
  const ref = doc(db, "brunobetMissions", `${uid}_${key}`);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data().missions;
  const missions = MISSIONS_DEF.map((m) => ({
    ...m,
    progress: 0,
    claimed: false,
  }));
  await setDoc(ref, { uid, date: key, missions });
  return missions;
}

export async function updateMissions(uid, gameName, isWin = false) {
  const key = todayKey();
  const ref = doc(db, "brunobetMissions", `${uid}_${key}`);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const data = snap.data();
  let changed = false;
  const missions = data.missions.map((m) => {
    if (m.claimed || m.progress >= m.target) return m;
    const matches =
      m.type === "any" || m.type === gameName || (m.type === "win" && isWin);
    if (matches) {
      changed = true;
      return { ...m, progress: Math.min(m.target, m.progress + 1) };
    }
    return m;
  });
  if (changed) await updateDoc(ref, { missions });
}

export async function claimMission(uid, missionId) {
  const key = todayKey();
  const missionRef = doc(db, "brunobetMissions", `${uid}_${key}`);
  const userRef = doc(db, "users", uid);
  let reward = 0,
    missionLabel = "",
    newBalance = 0;

  await runTransaction(db, async (transaction) => {
    const [missionSnap, userSnap] = await Promise.all([
      transaction.get(missionRef),
      transaction.get(userRef),
    ]);
    if (!missionSnap.exists()) throw new Error("Missão não encontrada");
    if (!userSnap.exists()) throw new Error("Usuário não encontrado");

    const data = missionSnap.data();
    const idx = data.missions.findIndex((m) => m.id === missionId);
    if (idx < 0) throw new Error("Missão não existe");
    const m = data.missions[idx];
    if (m.claimed) throw new Error("Missão já resgatada");
    if (m.progress < m.target) throw new Error("Missão não concluída");

    reward = m.reward;
    missionLabel = m.label;
    const bal = userSnap.data().brunobetBalance ?? 0;
    newBalance = bal + reward;

    data.missions[idx] = { ...m, claimed: true };
    transaction.update(missionRef, { missions: data.missions });
    transaction.update(userRef, { brunobetBalance: newBalance });
  });

  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Missão",
    netChange: reward,
    balanceAfter: newBalance,
    label: missionLabel,
    createdAt: Date.now(),
  });

  return reward;
}

// ============================================================
// PETS
// ============================================================
export const PETS_DEF = {
  nanno: {
    id: "nanno",
    name: "Nanno",
    rarity: "Raro",
    emoji: "🐱",
    img: "img/pets/nanno.png",
  },
  pet77: {
    id: "pet77",
    name: "77",
    rarity: "Raro",
    emoji: "7️⃣",
    img: "img/pets/77.png",
  },
  // Raro
  livia_rex: {
    id: "livia_rex",
    name: "Livia Rex",
    rarity: "Raro",
    emoji: "👸",
    img: "img/pets/livia-rex.png",
  },
  paulo: {
    id: "paulo",
    name: "Paulo",
    rarity: "Épico",
    emoji: "😎",
    img: "img/pets/paulo.png",
  },
  geovan_normal: {
    id: "geovan_normal",
    name: "Geovan",
    rarity: "Épico",
    emoji: "🟢",
    img: "img/pets/geovan-normal.png",
  },
  // Épico
  joao_chaplin: {
    id: "joao_chaplin",
    name: "João Chaplin",
    rarity: "Épico",
    emoji: "🎩",
    img: "img/pets/joao-chaplin.png",
  },
  gabriel: {
    id: "gabriel",
    name: "Gabriel",
    rarity: "Mítico",
    emoji: "👑",
    img: "img/pets/gabriel.png",
  },
  geovan_rubik: {
    id: "geovan_rubik",
    name: "Geovan Rubik",
    rarity: "Mítico",
    emoji: "🧩",
    img: "img/pets/geovan-rubik.png",
  },
  // Mítico — O único Joel é o Matemático
  joel_matematico: {
    id: "joel_matematico",
    name: "Joel, O Matemático",
    rarity: "Mítico",
    emoji: "🧮",
    img: "img/pets/joel.png",
  },
  // Supremo — único e exclusivo
  bruno_adm: {
    id: "bruno_adm",
    name: "Bruno ADM",
    rarity: "Supremo",
    emoji: "🛡️",
    img: "img/pets/bruno-adm.png",
  },
};

export const RARITY_BONUS = {
  Raro: { label: "+2% BC nas apostas ganhas", multiplier: 1.02 },
  Épico: { label: "+4% BC nas apostas ganhas", multiplier: 1.04 },
  Mítico: { label: "+7% BC nas apostas ganhas", multiplier: 1.07 },
  Supremo: { label: "+15% BC nas apostas ganhas", multiplier: 1.15 },
};

// Compensação quando inventário cheio — NUNCA BG, só BC ou cancelar
export const FULL_INVENTORY_COMP = {
  Raro: { bc: 300 },
  Épico: { bc: 800 },
  Mítico: { bc: 2000 },
  Supremo: { bc: 5000 },
};

// XP Boost: pet equipado dá XP dobrado por 2h após login
export const XP_BOOST_DURATION_MS = 2 * 60 * 60 * 1000;

export async function activateXPBoost(uid) {
  const expiresAt = Date.now() + XP_BOOST_DURATION_MS;
  await updateDoc(doc(db, "users", uid), { xpBoostExpiresAt: expiresAt });
  return expiresAt;
}

export function isXPBoostActive(userData) {
  return Date.now() < (userData?.xpBoostExpiresAt ?? 0);
}

// ACESSÓRIOS DE CARD
export const ACCESSORIES_DEF = {
  // ── MODELOS ──────────────────────────────────────────
  model_minimal: {
    id: "model_minimal",
    type: "model",
    name: "Minimalista",
    desc: "Design limpo e elegante",
    rarity: "Comum",
    css: "card-model-minimal",
  },
  model_ornate: {
    id: "model_ornate",
    type: "model",
    name: "Ornamentado",
    desc: "Detalhes elaborados e luxuosos",
    rarity: "Raro",
    css: "card-model-ornate",
  },
  model_tech: {
    id: "model_tech",
    type: "model",
    name: "Tech/Futurista",
    desc: "Visual cyberpunk de alta tecnologia",
    rarity: "Épico",
    css: "card-model-tech",
  },
  model_dark: {
    id: "model_dark",
    type: "model",
    name: "Sombrio",
    desc: "Fundo negro com detalhes vermelhos",
    rarity: "Raro",
    css: "card-model-dark",
  },
  model_gold: {
    id: "model_gold",
    type: "model",
    name: "Dourado",
    desc: "Acabamento premium em ouro",
    rarity: "Épico",
    css: "card-model-gold",
  },
  model_neon: {
    id: "model_neon",
    type: "model",
    name: "Neon Rosa 🌸",
    desc: "Brilho rosa neon estilo vaporwave",
    rarity: "Épico",
    css: "card-model-neon",
  },
  model_ice: {
    id: "model_ice",
    type: "model",
    name: "Gelo Ártico 🧊",
    desc: "Transparência azul cristalina",
    rarity: "Raro",
    css: "card-model-ice",
  },
  model_holo: {
    id: "model_holo",
    type: "model",
    name: "Holográfico ✨",
    desc: "Efeito arco-íris iridescente",
    rarity: "Mítico",
    css: "card-model-holo",
  },
  // ── DECORAÇÕES ───────────────────────────────────────
  deco_emblem: {
    id: "deco_emblem",
    type: "deco",
    name: "Emblema ⚜️",
    desc: "Ícone de status no canto do card",
    rarity: "Comum",
    css: "card-deco-emblem",
  },
  deco_border_epic: {
    id: "deco_border_epic",
    type: "deco",
    name: "Borda Épica 💜",
    desc: "Borda animada com aura roxa",
    rarity: "Épico",
    css: "card-deco-border-epic",
  },
  deco_border_mythic: {
    id: "deco_border_mythic",
    type: "deco",
    name: "Borda Mítica 🔥",
    desc: "Borda dourada pulsante com partículas",
    rarity: "Mítico",
    css: "card-deco-border-mythic",
  },
  deco_crown: {
    id: "deco_crown",
    type: "deco",
    name: "Coroa Real 👑",
    desc: "Coroa dourada no topo do card",
    rarity: "Raro",
    css: "card-deco-crown",
  },
  deco_fire: {
    id: "deco_fire",
    type: "deco",
    name: "Chamas 🔥",
    desc: "Efeito de fogo nas bordas",
    rarity: "Épico",
    css: "card-deco-fire",
  },
  deco_stars: {
    id: "deco_stars",
    type: "deco",
    name: "Estrelas ⭐",
    desc: "Partículas de estrelas brilhantes",
    rarity: "Comum",
    css: "card-deco-stars",
  },
  deco_pizza: {
    id: "deco_pizza",
    type: "deco",
    name: "Pizza 🍕",
    desc: "Pet com gosto de pizza. Que combinação.",
    rarity: "Comum",
    css: "card-deco-pizza",
  },
  deco_skull: {
    id: "deco_skull",
    type: "deco",
    name: "Caveira 💀",
    desc: "Pra quem quer intimidar na lootbox",
    rarity: "Raro",
    css: "card-deco-skull",
  },
  deco_rainbow: {
    id: "deco_rainbow",
    type: "deco",
    name: "Arco-Íris 🌈",
    desc: "Borda colorida animada — muito feliz",
    rarity: "Épico",
    css: "card-deco-rainbow",
  },
  deco_alien: {
    id: "deco_alien",
    type: "deco",
    name: "Alien 👽",
    desc: "Vibes extraterrestres no seu card",
    rarity: "Raro",
    css: "card-deco-alien",
  },
  deco_casino: {
    id: "deco_casino",
    type: "deco",
    name: "Casino 🎰",
    desc: "Dados, cartas e slots — pura sorte",
    rarity: "Épico",
    css: "card-deco-casino",
  },
  deco_vip: {
    id: "deco_vip",
    type: "deco",
    name: "VIP 🎖️",
    desc: "Só pra quem é diferenciado",
    rarity: "Mítico",
    css: "card-deco-vip",
  },
};

export const LOOTBOX_ACC_TABLE = {
  // Básica: maioria dinheiro (60%), minoria acessório (40%)
  basic: [
    { type: "bc", weight: 60 },
    { type: "acc", accId: "model_minimal", weight: 14 },
    { type: "acc", accId: "deco_emblem", weight: 10 },
    { type: "acc", accId: "deco_stars", weight: 8 },
    { type: "acc", accId: "deco_pizza", weight: 8 },
  ],
  // Premium: acessório já domina (55%)
  premium: [
    { type: "bc", weight: 45 },
    { type: "acc", accId: "model_minimal", weight: 8 },
    { type: "acc", accId: "model_dark", weight: 10 },
    { type: "acc", accId: "model_ice", weight: 8 },
    { type: "acc", accId: "deco_emblem", weight: 6 },
    { type: "acc", accId: "deco_stars", weight: 6 },
    { type: "acc", accId: "deco_crown", weight: 6 },
    { type: "acc", accId: "deco_pizza", weight: 5 },
    { type: "acc", accId: "deco_skull", weight: 4 },
    { type: "acc", accId: "deco_alien", weight: 2 },
  ],
  // Elite: acessório forte (65%)
  elite: [
    { type: "bc", weight: 35 },
    { type: "acc", accId: "model_ornate", weight: 10 },
    { type: "acc", accId: "model_tech", weight: 9 },
    { type: "acc", accId: "model_gold", weight: 9 },
    { type: "acc", accId: "model_neon", weight: 8 },
    { type: "acc", accId: "deco_border_epic", weight: 8 },
    { type: "acc", accId: "deco_fire", weight: 6 },
    { type: "acc", accId: "deco_rainbow", weight: 6 },
    { type: "acc", accId: "deco_casino", weight: 5 },
    { type: "acc", accId: "deco_alien", weight: 4 },
  ],
  // Master: acessórios raros dominam (70%)
  master: [
    { type: "bc", weight: 30 },
    { type: "acc", accId: "model_tech", weight: 12 },
    { type: "acc", accId: "model_gold", weight: 12 },
    { type: "acc", accId: "model_neon", weight: 10 },
    { type: "acc", accId: "deco_border_epic", weight: 10 },
    { type: "acc", accId: "deco_fire", weight: 8 },
    { type: "acc", accId: "deco_rainbow", weight: 8 },
    { type: "acc", accId: "deco_casino", weight: 6 },
    { type: "acc", accId: "deco_border_mythic", weight: 4 },
  ],
  // Legend: quase só acessórios Épicos/Míticos (80%)
  legend: [
    { type: "bc", weight: 20 },
    { type: "acc", accId: "model_gold", weight: 14 },
    { type: "acc", accId: "model_tech", weight: 12 },
    { type: "acc", accId: "model_holo", weight: 10 },
    { type: "acc", accId: "deco_border_epic", weight: 12 },
    { type: "acc", accId: "deco_fire", weight: 10 },
    { type: "acc", accId: "deco_border_mythic", weight: 10 },
    { type: "acc", accId: "deco_vip", weight: 8 },
    { type: "acc", accId: "deco_casino", weight: 4 },
  ],
};

// ============================================================
// LOOTBOXES DE BC — 6 tiers organizados
// ============================================================
export const LOOTBOX_TIERS = [
  {
    id: "basic",
    label: "Caixa Básica",
    cost: 1_000,
    rewards: [
      { amount: 200, weight: 40 },
      { amount: 500, weight: 30 },
      { amount: 800, weight: 18 },
      { amount: 1_500, weight: 10 },
      { amount: 3_000, weight: 2 },
    ],
  },
  {
    id: "premium",
    label: "Caixa Premium",
    cost: 10_000,
    rewards: [
      { amount: 2_000, weight: 40 },
      { amount: 5_000, weight: 30 },
      { amount: 8_000, weight: 18 },
      { amount: 15_000, weight: 10 },
      { amount: 30_000, weight: 2 },
    ],
  },
  {
    id: "elite",
    label: "Caixa Elite",
    cost: 30_000,
    rewards: [
      { amount: 6_000, weight: 38 },
      { amount: 15_000, weight: 28 },
      { amount: 25_000, weight: 18 },
      { amount: 50_000, weight: 12 },
      { amount: 90_000, weight: 4 },
    ],
  },
  {
    id: "master",
    label: "Caixa Master",
    cost: 75_000,
    rewards: [
      { amount: 15_000, weight: 35 },
      { amount: 40_000, weight: 30 },
      { amount: 70_000, weight: 20 },
      { amount: 130_000, weight: 12 },
      { amount: 250_000, weight: 3 },
    ],
  },
  {
    id: "legend",
    label: "Caixa Lendária",
    cost: 200_000,
    rewards: [
      { amount: 40_000, weight: 30 },
      { amount: 100_000, weight: 28 },
      { amount: 180_000, weight: 22 },
      { amount: 350_000, weight: 14 },
      { amount: 700_000, weight: 6 },
    ],
  },
  {
    id: "godbox",
    label: "Caixa Divina",
    cost: 500_000,
    rewards: [
      { amount: 100_000, weight: 25 },
      { amount: 300_000, weight: 28 },
      { amount: 550_000, weight: 25 },
      { amount: 1_000_000, weight: 16 },
      { amount: 2_500_000, weight: 6 },
    ],
  },
];

export async function addAccessory(uid, accId) {
  const accDef = ACCESSORIES_DEF[accId];
  if (!accDef) throw new Error("Acessório inválido");
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const accs = snap.data().accessories ?? [];
    if (!accs.includes(accId))
      transaction.update(userRef, { accessories: [...accs, accId] });
  });
}

export async function equipAccessory(uid, petId, slot, accId) {
  const data = await getUserData(uid);
  const pets = data?.pets ?? [];
  const idx = pets.findIndex((p) => p.id === petId);
  if (idx < 0) throw new Error("Pet não encontrado");
  const field = slot === "model" ? "equippedModel" : "equippedDeco";
  pets[idx][field] = accId;
  await updateDoc(doc(db, "users", uid), { pets });
}

export async function getUserAccessories(uid) {
  const data = await getUserData(uid);
  return data?.accessories ?? [];
}

export async function getUserPets(uid) {
  const data = await getUserData(uid);
  return {
    pets: data?.pets ?? [],
    equippedPet: data?.equippedPet ?? null,
  };
}

// Adiciona pet ao inventário. Se cheio, retorna { full: true, rarity }
export async function addPet(uid, petId) {
  const petDef = PETS_DEF[petId];
  if (!petDef) throw new Error("Pet inválido");

  let result = { success: false, full: false };

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");

    const data = snap.data();
    const pets = data.pets ?? [];

    if (pets.length >= 3) {
      result = { success: false, full: true, rarity: petDef.rarity };
      return;
    }

    const newPet = {
      id: petId,
      name: petDef.name,
      rarity: petDef.rarity,
      emoji: petDef.emoji,
      addedAt: Date.now(),
    };
    const newPets = [...pets, newPet];
    const updates = { pets: newPets };

    // Equipa automaticamente se for o primeiro
    if (pets.length === 0) updates.equippedPet = petId;

    transaction.update(userRef, updates);
    result = { success: true, full: false, pet: newPet };
  });

  return result;
}

export async function equipPet(uid, petId) {
  const data = await getUserData(uid);
  const pets = data?.pets ?? [];
  if (!pets.find((p) => p.id === petId))
    throw new Error("Pet não está no inventário");
  await updateDoc(doc(db, "users", uid), { equippedPet: petId });
}

export async function removePet(uid, petId) {
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const data = snap.data();
    const newPets = (data.pets ?? []).filter((p) => p.id !== petId);
    const updates = { pets: newPets };
    if (data.equippedPet === petId) {
      updates.equippedPet = newPets.length > 0 ? newPets[0].id : null;
    }
    transaction.update(userRef, updates);
  });
}

// Retorna o multiplicador do pet equipado (para apostas)
export async function getEquippedPetBonus(uid) {
  const data = await getUserData(uid);
  const equippedId = data?.equippedPet ?? null;
  if (!equippedId) return 1;
  const petDef = PETS_DEF[equippedId];
  if (!petDef) return 1;
  return RARITY_BONUS[petDef.rarity]?.multiplier ?? 1;
}

function rollLootboxBC(tier) {
  const total = tier.rewards.reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  for (const r of tier.rewards) {
    roll -= r.weight;
    if (roll <= 0) return r.amount;
  }
  return tier.rewards[0].amount;
}

function rollLootboxDrop(tierId) {
  const table = LOOTBOX_ACC_TABLE[tierId];
  if (!table) return { type: "bc" };
  const total = table.reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  for (const r of table) {
    roll -= r.weight;
    if (roll <= 0) return r;
  }
  return table[0];
}

// Retorna { type, reward?, accId?, accDef?, netChange, newBalance }
export async function openLootbox(uid, tierId) {
  const tier = LOOTBOX_TIERS.find((t) => t.id === tierId);
  if (!tier) throw new Error("Lootbox inválida");

  const drop = rollLootboxDrop(tierId);
  let reward = 0,
    newBalance = 0;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");

    const data = snap.data();
    const bal = data.brunobetBalance ?? 0;
    if (bal < tier.cost) throw new Error("Saldo insuficiente");

    if (drop.type === "bc") {
      reward = rollLootboxBC(tier);
      newBalance = bal - tier.cost + reward;
      transaction.update(userRef, { brunobetBalance: newBalance });
    } else {
      // acessório: apenas debita custo
      reward = 0;
      newBalance = bal - tier.cost;
      const accs = data.accessories ?? [];
      const newAccs = accs.includes(drop.accId) ? accs : [...accs, drop.accId];
      transaction.update(userRef, {
        brunobetBalance: newBalance,
        accessories: newAccs,
      });
    }
  });

  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Lootbox",
    netChange: drop.type === "bc" ? reward - tier.cost : -tier.cost,
    balanceAfter: newBalance,
    lootboxTier: tierId,
    dropType: drop.type,
    reward: drop.type === "bc" ? reward : drop.accId,
    createdAt: Date.now(),
  });

  if (drop.type === "acc") {
    return {
      type: "acc",
      accId: drop.accId,
      accDef: ACCESSORIES_DEF[drop.accId],
      netChange: -tier.cost,
      newBalance,
    };
  }
  return { type: "bc", reward, netChange: reward - tier.cost, newBalance };
}

// ============================================================
// OVOS (BG) — Lootboxes premium
// Preços: 5, 10, 25 BG
// ============================================================
export const EGG_TIERS = [
  {
    id: "egg_basic",
    label: "Ovo Básico",
    cost: 5,
    color: "#4caf50",
    desc: "Foco em Raros, pequena chance de Épico",
    table: [
      { petId: "nanno", weight: 34 },
      { petId: "pet77", weight: 34 },
      { petId: "livia_rex", weight: 18 },
      { petId: "paulo", weight: 10 },
      { petId: "geovan_normal", weight: 4 },
    ],
  },
  {
    id: "egg_advanced",
    label: "Ovo Avançado",
    cost: 10,
    color: "#2196f3",
    desc: "Foco em Épicos, chance de Mítico",
    table: [
      { petId: "nanno", weight: 10 },
      { petId: "pet77", weight: 10 },
      { petId: "livia_rex", weight: 8 },
      { petId: "paulo", weight: 25 },
      { petId: "geovan_normal", weight: 22 },
      { petId: "joao_chaplin", weight: 18 },
      { petId: "gabriel", weight: 5 },
      { petId: "geovan_rubik", weight: 2 },
    ],
  },
  {
    id: "egg_elite",
    label: "Ovo Elite",
    cost: 15,
    color: "#9c27b0",
    desc: "Equilíbrio entre Épico e Mítico",
    table: [
      { petId: "paulo", weight: 22 },
      { petId: "geovan_normal", weight: 22 },
      { petId: "joao_chaplin", weight: 20 },
      { petId: "gabriel", weight: 18 },
      { petId: "geovan_rubik", weight: 10 },
      { petId: "joel_matematico", weight: 8 },
    ],
  },
  {
    id: "egg_supreme",
    label: "Ovo Supremo",
    cost: 25,
    color: "#f44336",
    desc: "Alta chance de Épico/Mítico",
    table: [
      { petId: "paulo", weight: 24 },
      { petId: "geovan_normal", weight: 22 },
      { petId: "joao_chaplin", weight: 20 },
      { petId: "gabriel", weight: 16 },
      { petId: "geovan_rubik", weight: 10 },
      { petId: "joel_matematico", weight: 8 },
    ],
  },
  {
    id: "egg_legendary",
    label: "Ovo Lendário",
    cost: 40,
    color: "#ffc107",
    desc: "Alta chance de Mítico — 4% Bruno ADM 🛡️",
    table: [
      { petId: "paulo", weight: 10 },
      { petId: "geovan_normal", weight: 10 },
      { petId: "joao_chaplin", weight: 8 },
      { petId: "gabriel", weight: 28 },
      { petId: "geovan_rubik", weight: 22 },
      { petId: "joel_matematico", weight: 18 },
      { petId: "bruno_adm", weight: 4 }, // 4% Bruno ADM (SUPREMO)
    ],
  },
  {
    id: "egg_bg",
    label: "Ovo BG Especial",
    cost: 80,
    color: "#e040fb",
    desc: "⚡ 20% de chance de sair Bruno ADM 🛡️ SUPREMO!",
    table: [
      { petId: "gabriel", weight: 40 },
      { petId: "geovan_rubik", weight: 25 },
      { petId: "joel_matematico", weight: 15 },
      { petId: "bruno_adm", weight: 20 }, // 20% Bruno ADM (SUPREMO)
    ],
  },
];

function rollEgg(tier) {
  const total = tier.table.reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  for (const r of tier.table) {
    roll -= r.weight;
    if (roll <= 0) return r.petId;
  }
  return tier.table[0].petId;
}

// Retorna { petId, petDef, inventoryResult }
// Se inventoryResult.full === true, chamar resolveFullInventory
export async function openEgg(uid, tierId) {
  const tier = EGG_TIERS.find((t) => t.id === tierId);
  if (!tier) throw new Error("Ovo inválido");

  // Verificação rápida de saldo e inventário antes de abrir transação
  const userData = await getUserData(uid);
  const currentGems = userData?.brunoGemsBalance ?? 0;
  if (currentGems < tier.cost) throw new Error("BrunoGems insuficientes");

  // Bloqueia abertura se inventário cheio (sem gastar gems)
  const currentPets = userData?.pets ?? [];
  if (currentPets.length >= 3) {
    throw new Error(
      "Sem espaço no inventário! Exclua um pet antes de abrir ovos.",
    );
  }

  const petId = rollEgg(tier);
  const petDef = PETS_DEF[petId];

  // Tudo em uma única transação atômica: sem race condition
  let inventoryResult = { success: false, full: false };
  let newGems = 0;

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const data = snap.data();
    const gems = data.brunoGemsBalance ?? 0;
    if (gems < tier.cost) throw new Error("BrunoGems insuficientes");

    const currentPets = data.pets ?? [];
    const isDuplicate = currentPets.some((p) => p.id === petId);

    if (currentPets.length >= 3 && !isDuplicate) {
      // Inventário cheio — debita BG atomicamente e retorna full
      newGems = gems - tier.cost;
      transaction.update(userRef, { brunoGemsBalance: newGems });
      inventoryResult = { success: false, full: true, rarity: petDef.rarity };
      return;
    }

    if (isDuplicate) {
      // Pet duplicado — debita custo mas reembolsa 3 BG
      newGems = gems - tier.cost + 3;
      transaction.update(userRef, { brunoGemsBalance: newGems });
      inventoryResult = {
        success: false,
        duplicate: true,
        pet: {
          id: petId,
          name: petDef.name,
          rarity: petDef.rarity,
          emoji: petDef.emoji,
        },
      };
      return;
    }

    // Pet novo — adiciona normalmente
    const newPet = {
      id: petId,
      name: petDef.name,
      rarity: petDef.rarity,
      emoji: petDef.emoji,
      addedAt: Date.now(),
    };
    const newPets = [...currentPets, newPet];
    newGems = gems - tier.cost;
    const updates = { brunoGemsBalance: newGems, pets: newPets };
    if (currentPets.length === 0) updates.equippedPet = petId;
    transaction.update(userRef, updates);
    inventoryResult = { success: true, full: false, pet: newPet };
  });

  // Registra no histórico (best-effort)
  try {
    const refund = inventoryResult.duplicate
      ? { Raro: 3, Épico: 10, Mítico: 15 }[inventoryResult.pet.rarity] || 0
      : 0;
    const netChange = refund;
    const labelSuffix = inventoryResult.duplicate
      ? ` [Duplicado - Reembolso ${refund} BG]`
      : "";
    await addDoc(collection(db, "brunobetHistory"), {
      uid,
      gameName: "Ovo",
      netChange,
      label: `Ovo ${tier.label} — ${petDef.name} (${petDef.rarity})${labelSuffix}`,
      gemsCost: tier.cost,
      createdAt: Date.now(),
    });
  } catch (_) {
    /* histórico é best-effort */
  }

  return { petId, petDef, inventoryResult };
}

// Chamado quando inventário está cheio e jogador escolhe compensação
// choice: "bc" | "cancel"
export async function resolveFullInventory(uid, petId, choice) {
  const petDef = PETS_DEF[petId];
  if (!petDef) throw new Error("Pet inválido");
  const comp = FULL_INVENTORY_COMP[petDef.rarity];

  if (choice === "bc") {
    await runTransaction(db, async (transaction) => {
      const userRef = doc(db, "users", uid);
      const snap = await transaction.get(userRef);
      const bal = snap.data().brunobetBalance ?? 0;
      transaction.update(userRef, { brunobetBalance: bal + comp.bc });
    });
    await addDoc(collection(db, "brunobetHistory"), {
      uid,
      gameName: "Ovo (inventário cheio)",
      netChange: comp.bc,
      label: `${petDef.name} convertido em BC`,
      createdAt: Date.now(),
    });
    return { received: comp.bc, type: "bc" };
  }
  // choice === "cancel" — não faz nada, pet é descartado
  return { received: 0, type: "cancel" };
}

// ============================================================
// WALLET TRANSFER
// ============================================================
export async function transferToBrunoBank(uid, amount) {
  amount = Math.floor(amount);
  if (amount <= 0) throw new Error("Valor inválido");

  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const betBal = snap.data().brunobetBalance ?? 0;
    const bankBal = snap.data().brunobankBalance ?? 0;
    if (amount > betBal) throw new Error("Saldo insuficiente");
    transaction.update(userRef, {
      brunobetBalance: betBal - amount,
      brunobankBalance: bankBal + amount,
    });
  });

  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Saque",
    netChange: -amount,
    label: "Transferido para BrunoBank",
    createdAt: Date.now(),
  });
}

// ============================================================
// FORMATTING
// ============================================================
export function formatBC(n) {
  return Math.floor(Number(n)).toLocaleString("pt-BR");
}

export function formatBG(n) {
  return Math.floor(Number(n)).toLocaleString("pt-BR");
}

export function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ============================================================
// LOGOUT
// ============================================================
export async function logout() {
  sessionStorage.removeItem("bb_tab_auth");
  await signOut(auth);
  window.location.href = "index.html";
}

// ============================================================
// TOAST
// ============================================================
export function showToast(msg, type = "info") {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.className = `toast show ${type}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3500);
}

// ============================================================
window.closeModal = (id) => {
  document.getElementById(id).classList.remove("open");
};
window.checkTicketAndGo = async (url) => {
  try {
    const tickets = await getTicketBalance(window.uid);
    if (tickets > 0) {
      location.href = url;
    } else {
      // Since modal is not in all pages, show toast
      showToast("Você precisa de 1 BrunoTicket para jogar!", "lose");
      setTimeout(() => (location.href = "wallet.html"), 2000);
    }
  } catch (e) {
    console.error("Erro ao verificar tickets:", e);
    showToast("Erro ao verificar tickets.", "lose");
  }
};

export async function getTicketBalance(uid) {
  const data = await getUserData(uid);
  return data?.ticketBalance ?? 0;
}

export async function consumeTicket(uid) {
  let newBalance;
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().ticketBalance ?? 0;
    if (current < 1) throw new Error("SEM_TICKETS");
    newBalance = current - 1;
    transaction.update(userRef, { ticketBalance: newBalance });
  });
  return newBalance;
}

export async function requireTicket(uid) {
  try {
    const newBalance = await consumeTicket(uid);
    // Show -1 BrunoTicket feedback
    showToast(`🎟️ -1 BrunoTicket | Saldo: ${newBalance} BT`, "info");
    // Update any ticket display elements on the page
    const headerTickets = document.getElementById("headerTickets");
    if (headerTickets) headerTickets.textContent = `🎟️ ${newBalance}`;
    const ticketDisplay = document.getElementById("ticketDisplayGame");
    if (ticketDisplay) ticketDisplay.textContent = `🎟️ ${newBalance} BT`;
    return newBalance;
  } catch (e) {
    if (e?.message === "SEM_TICKETS") {
      showToast(
        "🎟️ Saldo de BrunoTickets insuficiente! Ganhe mais tickets.",
        "lose",
      );
      return null;
    }
    throw e;
  }
}

export async function addTickets(uid, amount, reason = "roleta") {
  if (amount <= 0) throw new Error("Valor inválido");
  let newBalance;
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().ticketBalance ?? 0;
    newBalance = current + amount;
    transaction.update(userRef, { ticketBalance: newBalance });
  });
  return newBalance;
}

// ============================================================
// NONO TICKETS
// ============================================================

export async function getNonoTicketBalance(uid) {
  const data = await getUserData(uid);
  return data?.nonoTicketBalance ?? 0;
}

export async function consumeNonoTicket(uid) {
  let newBalance;
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().nonoTicketBalance ?? 0;
    if (current < 1) throw new Error("SEM_NONO_TICKETS");
    newBalance = current - 1;
    transaction.update(userRef, { nonoTicketBalance: newBalance });
  });
  return newBalance;
}

export async function requireNonoTicket(uid) {
  try {
    const newBalance = await consumeNonoTicket(uid);
    showToast(`🎫 -1 NonoTicket | Saldo: ${newBalance} NT`, "info");
    const nonoTicketDisplay = document.getElementById("nonoTicketDisplayGame");
    if (nonoTicketDisplay)
      nonoTicketDisplay.textContent = `🎫 ${newBalance} NT`;
    return true;
  } catch (e) {
    if (e.message === "SEM_NONO_TICKETS") {
      showToast("🎫 Saldo de NonoTickets insuficiente! Peça ao admin.", "lose");
      return false;
    }
    throw e;
  }
}

export async function addNonoTickets(uid, amount, reason = "admin") {
  if (amount <= 0) throw new Error("Valor inválido");
  let newBalance;
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, "users", uid);
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error("Usuário não encontrado");
    const current = snap.data().nonoTicketBalance ?? 0;
    newBalance = current + amount;
    transaction.update(userRef, { nonoTicketBalance: newBalance });
  });
  return newBalance;
}

// ============================================================
// ROLETAS DIÁRIAS
// ============================================================

const SPIN_BG_PRIZES = [0, 1, 1, 2, 2, 3, 3, 5, 8];
const SPIN_TKT_PRIZES = [2, 2, 3, 3, 5, 5, 8, 10, 15, 20];

function pickPrize(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

const SPIN_BG_CD = 24 * 60 * 60 * 1000;
const SPIN_TKT_CD = 3 * 60 * 60 * 1000;

export async function spinBGWheel(uid) {
  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) throw new Error("Usuário não encontrado");
  const data = snap.data();
  const last = data.lastSpinBG ?? 0;
  const now = Date.now();
  if (now - last < SPIN_BG_CD) {
    const remainMs = SPIN_BG_CD - (now - last);
    throw new Error(`COOLDOWN:${remainMs}`);
  }
  const prizeIdx = Math.floor(Math.random() * SPIN_BG_PRIZES.length);
  const prize = SPIN_BG_PRIZES[prizeIdx];
  let newGems = data.brunoGemsBalance ?? 0;
  await runTransaction(db, async (tx) => {
    const s = await tx.get(userRef);
    const d = s.data();
    newGems = (d.brunoGemsBalance ?? 0) + prize;
    const updates = { lastSpinBG: now };
    if (prize > 0) updates.brunoGemsBalance = newGems;
    tx.update(userRef, updates);
  });
  return { prize, prizeIdx, newGems };
}

export async function spinTicketWheel(uid) {
  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) throw new Error("Usuário não encontrado");
  const data = snap.data();
  const last = data.lastSpinTickets ?? 0;
  const now = Date.now();
  if (now - last < SPIN_TKT_CD) {
    const remainMs = SPIN_TKT_CD - (now - last);
    throw new Error(`COOLDOWN:${remainMs}`);
  }
  const prizeIdx = Math.floor(Math.random() * SPIN_TKT_PRIZES.length);
  const prize = SPIN_TKT_PRIZES[prizeIdx];
  let newTickets = 0;
  await runTransaction(db, async (tx) => {
    const s = await tx.get(userRef);
    const d = s.data();
    newTickets = (d.ticketBalance ?? 0) + prize;
    tx.update(userRef, { ticketBalance: newTickets, lastSpinTickets: now });
  });
  return { prize, prizeIdx, newTickets };
}

export async function getSpinCooldowns(uid) {
  const data = await getUserData(uid);
  const now = Date.now();
  return {
    bgReady: now - (data?.lastSpinBG ?? 0) >= SPIN_BG_CD,
    ticketReady: now - (data?.lastSpinTickets ?? 0) >= SPIN_TKT_CD,
    bgRemainMs: Math.max(0, SPIN_BG_CD - (now - (data?.lastSpinBG ?? 0))),
    tktRemainMs: Math.max(
      0,
      SPIN_TKT_CD - (now - (data?.lastSpinTickets ?? 0)),
    ),
  };
}

export { SPIN_BG_PRIZES, SPIN_TKT_PRIZES };
