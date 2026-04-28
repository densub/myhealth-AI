import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';

const useAuthEmulator = process.env.REACT_APP_FIREBASE_USE_AUTH_EMULATOR === 'true';

/**
 * When using the Auth emulator only, you can leave REACT_APP_FIREBASE_* empty;
 * the SDK still needs a config object, so we merge with a demo id (must match
 * .firebaserc default project, e.g. demo-myhealth).
 * @see https://firebase.google.com/docs/emulator-suite/connect_auth
 */
const DEMO_EMULATOR_CONFIG = {
  apiKey: 'emulator-does-not-use-remote-project-key',
  authDomain: 'demo-myhealth.firebaseapp.com',
  projectId: 'demo-myhealth',
  storageBucket: 'demo-myhealth.appspot.com',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:0000000000000000000000',
};

function buildFirebaseConfig() {
  const fromEnv = {
    apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
    authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
    storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.REACT_APP_FIREBASE_APP_ID,
  };

  if (useAuthEmulator) {
    return {
      apiKey: fromEnv.apiKey || DEMO_EMULATOR_CONFIG.apiKey,
      authDomain: fromEnv.authDomain || DEMO_EMULATOR_CONFIG.authDomain,
      projectId: fromEnv.projectId || DEMO_EMULATOR_CONFIG.projectId,
      storageBucket: fromEnv.storageBucket || DEMO_EMULATOR_CONFIG.storageBucket,
      messagingSenderId: fromEnv.messagingSenderId || DEMO_EMULATOR_CONFIG.messagingSenderId,
      appId: fromEnv.appId || DEMO_EMULATOR_CONFIG.appId,
    };
  }
  return fromEnv;
}

const firebaseConfig = buildFirebaseConfig();

const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
const missing = requiredKeys.filter((k) => !firebaseConfig[k]);
if (missing.length) {
  throw new Error(
    `Firebase config missing: ${missing.join(
      ', '
    )}. For local dev with the Auth emulator, set REACT_APP_FIREBASE_USE_AUTH_EMULATOR=true. Otherwise create frontend/.env.local from frontend/.env.example and restart npm start.`
  );
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

if (useAuthEmulator) {
  const url =
    (process.env.REACT_APP_FIREBASE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099').replace(
      /\/$/,
      ''
    );
  const runtime = typeof window !== 'undefined' ? window : {};
  if (!runtime.__myhealthAuthEmulatorConnected) {
    connectAuthEmulator(auth, url, { disableWarnings: true });
    runtime.__myhealthAuthEmulatorConnected = true;
  }
}

export const googleProvider = new GoogleAuthProvider();
