 // ═══════════════════════════════════════════════════════
//  joel-admin.js — BrunoBet
//  Script para DESBLOQUEAR / BLOQUEAR a edição Joel Cassino
//
//  USO: Cole este script no console do Firebase (ou num
//  arquivo temporário) para controlar o acesso.
//
//  FIRESTORE: config/joelCassino → { unlocked: true/false }
// ═══════════════════════════════════════════════════════

import { db, doc, setDoc } from "./firebase.js";

/**
 * Desbloqueia a edição Joel Cassino para todos os usuários.
 * Chame isso no dia da Feira de Conhecimentos.
 */
export async function unlockJoelCassino() {
  await setDoc(doc(db, "config", "joelCassino"), { unlocked: true });
  console.log("✅ Joel Cassino DESBLOQUEADO!");
}

/**
 * Bloqueia novamente a edição Joel Cassino.
 */
export async function lockJoelCassino() {
  await setDoc(doc(db, "config", "joelCassino"), { unlocked: false });
  console.log("🔒 Joel Cassino BLOQUEADO!");
}
