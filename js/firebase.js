// js/firebase.js — BrunoBet v2
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAj7Rb7YHKk7uWf-_G-thBfDoF_HUtapOM",
  authDomain: "brunosystem-15a53.firebaseapp.com",
  projectId: "brunosystem-15a53",
  storageBucket: "brunosystem-15a53.appspot.com",
  messagingSenderId: "340072955798",
  appId: "1:340072955798:web:7b91816508b73bc852a7b7",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
