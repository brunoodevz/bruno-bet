/* ================================================
   BrunoBet — bloqueio-firebase.js

   Inclua em CADA página do BrunoBet assim:

     <script type="module">
       import "/js/bloqueio-firebase.js";
     </script>

   O módulo já sabe que o app é "BrunoBet" e a
   chave é "brunobet". Não precisa de parâmetros.
   ================================================ */

import {
  initializeApp,
  getApps,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  initializeFirestore,
  getFirestore,
  doc,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAj7Rb7YHKk7uWf-_G-thBfDoF_HUtapOM",
  authDomain: "brunosystem-15a53.firebaseapp.com",
  projectId: "brunosystem-15a53",
  storageBucket: "brunosystem-15a53.appspot.com",
  messagingSenderId: "340072955798",
  appId: "1:340072955798:web:7b91816508b73bc852a7b7",
};

const APP_NAME = "BrunoBet";
const APP_KEY = "brunobet";
const REDIRECT_URL = "/manutencao.html";

(function init() {
  const existingApps = getApps();
  let firebaseApp;

  if (existingApps.length) {
    // App já inicializado (ex: firebase.js carregou antes) — reutiliza o Firestore existente
    firebaseApp = existingApps[0];
    var db = getFirestore(firebaseApp);
  } else {
    // Primeira inicialização nesta página — usa long-polling para evitar QUIC errors
    firebaseApp = initializeApp(FIREBASE_CONFIG);
    var db = initializeFirestore(firebaseApp, {
      experimentalForceLongPolling: true,
    });
  }

  const statusDoc = doc(db, "system_config", "site_status");

  onSnapshot(
    statusDoc,
    (snap) => {
      if (!snap.exists()) return;
      if (snap.data()[APP_KEY] === true) {
        window.location.replace(
          REDIRECT_URL + "?app=" + encodeURIComponent(APP_NAME),
        );
      }
    },
    (err) => {
      console.warn("[BrunoBet bloqueio] Erro:", err.message);
    },
  );
})();