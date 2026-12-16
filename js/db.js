const DB_NAME = "AtelierBeauteProDB";
const DB_VERSION = 1;
const STORE_NAME = "app_state";
const STORAGE_KEY = "atelier_beaute_pro_v4_data";

export class LocalDatabase {
  constructor() {
    this.db = null;
  }

  loadSync(defaultData) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.clients) && Array.isArray(parsed.services)) {
          if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
          return parsed;
        }
      }
    } catch {}
    return structuredClone(defaultData);
  }

  saveSync(state) {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  async hydrateFromIndexedDB(currentState, onUpdated) {
    if (!("indexedDB" in window)) return;
    try {
      const db = await this._openWithTimeout(350);
      if (!db) return;
      this.db = db;
      const saved = await this._getWithTimeout(db, 350);
      if (saved && Array.isArray(saved.clients) && Array.isArray(saved.services)) {
        if (!Array.isArray(saved.expenses)) saved.expenses = [];
        if (!currentState.updatedAt || (saved.updatedAt && saved.updatedAt > currentState.updatedAt)) {
          this.saveSync(saved);
          onUpdated(saved);
        }
      } else {
        this._putSafe(db, currentState);
      }
    } catch {}
  }

  async persist(state) {
    this.saveSync(state);
    if (!this.db) {
      try {
        this.db = await this._openWithTimeout(300);
      } catch {}
    }
    if (this.db) {
      this._putSafe(this.db, state);
    }
  }

  _openWithTimeout(ms) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) { done = true; resolve(null); }
      }, ms);
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const d = e.target.result;
          if (!d.objectStoreNames.contains(STORE_NAME)) {
            d.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = (e) => {
          if (!done) { done = true; clearTimeout(timer); resolve(e.target.result); }
        };
        req.onerror = () => {
          if (!done) { done = true; clearTimeout(timer); resolve(null); }
        };
      } catch {
        if (!done) { done = true; clearTimeout(timer); resolve(null); }
      }
    });
  }

  _getWithTimeout(db, ms) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) { done = true; resolve(null); }
      }, ms);
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get("root");
        req.onsuccess = () => {
          if (!done) { done = true; clearTimeout(timer); resolve(req.result || null); }
        };
        req.onerror = () => {
          if (!done) { done = true; clearTimeout(timer); resolve(null); }
        };
      } catch {
        if (!done) { done = true; clearTimeout(timer); resolve(null); }
      }
    });
  }

  _putSafe(db, state) {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(state, "root");
    } catch {}
  }
}
