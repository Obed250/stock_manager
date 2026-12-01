import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyCi3YFgudM-z2a1AMsp9kYNUvq_mK0mmT8",
  authDomain: "stock-manager-obed250.firebaseapp.com",
  projectId: "stock-manager-obed250",
  storageBucket: "stock-manager-obed250.firebasestorage.app",
  messagingSenderId: "325319599070",
  appId: "1:325319599070:web:f1d9077c1762df4969f34f"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
export const storage = getStorage(app);
