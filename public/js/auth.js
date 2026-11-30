import {
  getAdditionalUserInfo,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { auth } from "./firebase-config.js";

const googleProvider = new GoogleAuthProvider();
let authCallback = null;
let isVerifyingGoogle = false;

export function subscribeAuth(callback) {
  authCallback = callback;
  return onAuthStateChanged(auth, (user) => {
    if (isVerifyingGoogle) return;
    callback(user);
  });
}

export function signInEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signInGoogle() {
  isVerifyingGoogle = true;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const info = getAdditionalUserInfo(result);
    if (info?.isNewUser) {
      try {
        await result.user.delete();
      } catch {
        await signOut(auth);
      }
      const err = new Error("No such user was found. Please contact the admin for support.");
      err.code = "auth/user-not-found";
      throw err;
    }
    if (authCallback) authCallback(result.user);
    return result;
  } finally {
    isVerifyingGoogle = false;
  }
}

export function logOut() {
  return signOut(auth);
}
