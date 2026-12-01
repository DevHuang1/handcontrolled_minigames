/**
 * Local IndexedDB storage for a short (~5-8s) personal voice enrollment clip.
 *
 * The user records one calibration sample speaking their own natural
 * pronunciations of the six Burmese chess pieces. That tiny 16 kHz mono WAV
 * (~80-200 KB) stays strictly on the user's device in IndexedDB and is attached
 * as an inline audio reference when calling Gemini, letting Gemini hear the
 * user's exact voice, tone, and accent before decoding live moves.
 */

export const DEFAULT_ENROLLMENT_PHRASE =
  "မြင်း f3 ကို၊ နိုင် e4 ကို၊ ဘုရင် e1 ကနေ e2၊ မိဖုရား d5 ဖမ်း၊ ဆင် c4၊ ကျီ d1";

const DB_NAME = "sentio-voice-enrollment-v1";
const STORE_NAME = "clips";
const RECORD_KEY = "primary";

export type VoiceEnrollmentRecord = {
  blob: Blob;
  phrase: string;
  savedAt: number;
};

function openEnrollmentDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveVoiceEnrollment(
  blob: Blob,
  phrase: string = DEFAULT_ENROLLMENT_PHRASE,
): Promise<boolean> {
  const db = await openEnrollmentDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: VoiceEnrollmentRecord = {
        blob,
        phrase: phrase.trim() || DEFAULT_ENROLLMENT_PHRASE,
        savedAt: Date.now(),
      };
      store.put(record, RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadVoiceEnrollment(): Promise<VoiceEnrollmentRecord | null> {
  const db = await openEnrollmentDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => {
        const value = req.result as Partial<VoiceEnrollmentRecord> | undefined;
        db.close();
        if (value?.blob instanceof Blob && value.blob.size > 0) {
          resolve({
            blob: value.blob,
            phrase:
              typeof value.phrase === "string" && value.phrase.trim()
                ? value.phrase
                : DEFAULT_ENROLLMENT_PHRASE,
            savedAt:
              typeof value.savedAt === "number" ? value.savedAt : Date.now(),
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearVoiceEnrollment(): Promise<void> {
  const db = await openEnrollmentDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
