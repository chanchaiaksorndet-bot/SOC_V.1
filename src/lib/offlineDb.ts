import type { OfflineDraft } from '../context/SocStore';

const DB_NAME = 'smart_soc_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const LEGACY_STORAGE_KEY = 'smart_soc_offline_drafts_v1';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'client_id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function loadOfflineDrafts(): Promise<OfflineDraft[]> {
  try {
    const db = await openOfflineDb();
    const existing = await new Promise<OfflineDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineDraft[]) || []);
      req.onerror = () => reject(req.error);
    });

    // Migrate any legacy localStorage drafts seamlessly on first run
    try {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as OfflineDraft[];
        if (Array.isArray(legacy) && legacy.length > 0) {
          const merged = new Map<string, OfflineDraft>();
          for (const d of legacy) merged.set(d.client_id, d);
          for (const d of existing) merged.set(d.client_id, d);
          const all = Array.from(merged.values());
          await saveOfflineDrafts(all);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
          return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
        }
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } catch {
      // Ignore legacy migration errors
    }

    return existing.sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch {
    // Fallback to localStorage if IndexedDB is blocked (e.g. private browsing)
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as OfflineDraft[]) : [];
    } catch {
      return [];
    }
  }
}

export async function saveOfflineDrafts(drafts: OfflineDraft[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const draft of drafts) {
        store.put(draft);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      try {
        const light = drafts.map(({ image_data_url: _img, ...rest }) => rest);
        localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(light));
      } catch {
        // Storage unavailable
      }
    }
  }
}
