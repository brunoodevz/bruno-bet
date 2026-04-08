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
  const firebaseApp = getApps().length
    ? getApps()[0]
    : initializeApp(FIREBASE_CONFIG);
  const db = getFirestore(firebaseApp);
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
