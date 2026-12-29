export { initializeApp } from "firebase/app";
export {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";
export {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from "firebase/firestore";
