// js/main.js — BrunoBet v2 shared utilities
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
// Uses sessionStorage so user must log in on every new tab/window.
// Firebase IndexedDB persistence is cleared on page load if no
// sessionStorage flag exists — forcing re-login.
// ============================================================
export function guardPage(redirectTo = "index.html") {
  document.documentElement.style.visibility = "hidden";

  return new Promise((resolve) => {
    const loader = document.getElementById("loader");
    if (loader) loader.style.display = "flex";

    // Check sessionStorage flag — if not set this tab session, sign out first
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
        resolve({ user, data: snap.data() });
      } catch {
        window.location.replace(redirectTo);
      }
    };

    if (!validated) {
      // No session flag for this tab — force sign out then redirect
      signOut(auth)
        .then(() => {
          window.location.replace(redirectTo);
        })
        .catch(() => {
          window.location.replace(redirectTo);
        });
    } else {
      const unsubscribe = onAuthStateChanged(auth, async (user) => {
        unsubscribe();
        await proceed(user);
      });
    }
  });
}

// Called after successful login to set the session flag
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
// BET LOGIC
// ============================================================
export async function deductBet(uid, amount) {
  const data = await getUserData(uid);
  const balance = data?.brunobetBalance ?? 0;
  if (balance < amount) throw new Error("Saldo insuficiente");
  await updateDoc(doc(db, "users", uid), { brunobetBalance: balance - amount });
  return balance - amount;
}

export async function applyResult(uid, netChange, gameName, details = {}) {
  const data = await getUserData(uid);
  const balance = data?.brunobetBalance ?? 0;
  const newBalance = Math.floor(Math.max(0, balance + netChange));

  await updateDoc(doc(db, "users", uid), { brunobetBalance: newBalance });

  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName,
    netChange,
    balanceAfter: newBalance,
    ...details,
    createdAt: Date.now(),
  });

  await addXP(uid, netChange > 0 ? 15 : 5);
  await updateMissions(uid, gameName);

  return newBalance;
}

// ============================================================
// HISTORY — WITHOUT orderBy to avoid Firestore index requirement
// We sort client-side instead.
// ============================================================
export async function getHistory(uid, lim = 30) {
  // Use only "where" (no orderBy) to avoid composite index requirement
  const q = query(
    collection(db, "brunobetHistory"),
    where("uid", "==", uid),
    limit(100),
  );
  const snap = await getDocs(q);
  const results = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // Sort client-side by createdAt descending
  results.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return results.slice(0, lim);
}

// ============================================================
// XP & LEVELS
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
    id: "play_football",
    label: "Apostar em futebol",
    target: 1,
    reward: 75,
    type: "Futebol",
  },
  { id: "win1", label: "Ganhar 1 aposta", target: 1, reward: 60, type: "win" },
  {
    id: "play5",
    label: "Jogar 5 partidas",
    target: 5,
    reward: 120,
    type: "any",
  },
  {
    id: "play_slots",
    label: "Jogar Fortune Geovan",
    target: 2,
    reward: 40,
    type: "Fortune Geovan",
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

export async function updateMissions(uid, gameName) {
  const key = todayKey();
  const ref = doc(db, "brunobetMissions", `${uid}_${key}`);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const data = snap.data();
  let changed = false;
  const missions = data.missions.map((m) => {
    if (m.claimed || m.progress >= m.target) return m;
    if (m.type === "any" || m.type === gameName) {
      changed = true;
      return { ...m, progress: Math.min(m.target, m.progress + 1) };
    }
    return m;
  });
  if (changed) await updateDoc(ref, { missions });
}

export async function claimMission(uid, missionId) {
  const key = todayKey();
  const ref = doc(db, "brunobetMissions", `${uid}_${key}`);
  const snap = await getDoc(ref);
  if (!snap.exists()) return false;
  const data = snap.data();
  const idx = data.missions.findIndex((m) => m.id === missionId);
  if (idx < 0) return false;
  const m = data.missions[idx];
  if (m.claimed || m.progress < m.target) return false;
  data.missions[idx] = { ...m, claimed: true };
  await updateDoc(ref, { missions: data.missions });
  const userData = await getUserData(uid);
  const bal = userData?.brunobetBalance ?? 0;
  await updateDoc(doc(db, "users", uid), { brunobetBalance: bal + m.reward });
  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Missão",
    netChange: m.reward,
    balanceAfter: bal + m.reward,
    label: m.label,
    createdAt: Date.now(),
  });
  return m.reward;
}

// ============================================================
// LEADERBOARD — also avoids orderBy + where combo index
// ============================================================
export async function getLeaderboard(lim = 20) {
  const q = query(collection(db, "users"), limit(lim));
  const snap = await getDocs(q);
  const results = snap.docs.map((d, i) => ({ uid: d.id, ...d.data() }));
  results.sort((a, b) => (b.xp || 0) - (a.xp || 0));
  return results.map((r, i) => ({ rank: i + 1, ...r }));
}

// ============================================================
// WALLET TRANSFER
// ============================================================
export async function transferToBrunoBank(uid, amount) {
  const data = await getUserData(uid);
  const betBal = data?.brunobetBalance ?? 0;
  const bankBal = data?.brunobankBalance ?? 0;
  amount = Math.floor(amount);
  if (amount <= 0) throw new Error("Valor inválido");
  if (amount > betBal) throw new Error("Saldo insuficiente");
  await updateDoc(doc(db, "users", uid), {
    brunobetBalance: betBal - amount,
    brunobankBalance: bankBal + amount,
  });
  await addDoc(collection(db, "brunobetHistory"), {
    uid,
    gameName: "Saque",
    netChange: -amount,
    balanceAfter: betBal - amount,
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

export function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString("pt-BR", {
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
