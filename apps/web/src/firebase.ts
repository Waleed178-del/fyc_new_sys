import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyCCHwSdVM9GaiTCUNGR5OBon47-F6cRvF8',
  authDomain: 'fyc2026-e0d48.firebaseapp.com',
  projectId: 'fyc2026-e0d48',
  storageBucket: 'fyc2026-e0d48.firebasestorage.app',
  messagingSenderId: '38532405775',
  appId: '1:38532405775:web:ec1d7bde869dea46f5217a',
  measurementId: 'G-BW5CDD4KD8',
};

export const firebaseApp = initializeApp(firebaseConfig);
export const firestoreDb = getFirestore(firebaseApp);
