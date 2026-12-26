// LocalStorage management with schema versioning and default seeds

import { CONFIG } from '../config.js';
import { generateId } from '../utils/uuid.js';
import { FirebaseService } from '../services/firebase.js';

const INITIAL_STOK = {
  version: 2,
  lastUpdated: new Date().toISOString(),
  kulkas: [],
  dapur: []
};

const INITIAL_LOG_MASAK = {
  version: 2,
  entries: []
};

const INITIAL_LOG_BELANJA = {
  version: 2,
  entries: []
};

const INITIAL_SETTINGS = {
  version: 2,
  apiKey: '',
  userName: 'Sari',
  theme: 'light',
  onboardingDone: false
};

let realtimeUnsubscribe = null;
const _cache = new Map();

function getNativePreferences() {
  if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences) {
    return window.Capacitor.Plugins.Preferences;
  }
  return null;
}

/**
 * Lightweight IndexedDB persistence layer (Point 1C: Offline-first)
 * Survives browser cache eviction & stores hundreds of MB without bloat
 */
const IdbStorage = {
  _dbPromise: null,
  getDb() {
    if (typeof window === 'undefined' || !window.indexedDB) return null;
    if (!this._dbPromise) {
      this._dbPromise = new Promise((resolve) => {
        try {
          const req = window.indexedDB.open('dapur_pintar_db', 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('keyval')) {
              db.createObjectStore('keyval');
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    }
    return this._dbPromise;
  },
  async get(key) {
    const db = await this.getDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('keyval', 'readonly');
        const store = tx.objectStore('keyval');
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  },
  async set(key, value) {
    const db = await this.getDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('keyval', 'readwrite');
        const store = tx.objectStore('keyval');
        store.put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  },
  async remove(key) {
    const db = await this.getDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('keyval', 'readwrite');
        const store = tx.objectStore('keyval');
        store.delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }
};

export class StorageService {
  /**
   * Mengambil data dari cache / native Preferences / fallback localStorage.
   * Nilai selalu di-parse (JSON.parse) sebelum dikembalikan.
   */
  static get(key, defaultValue = null) {
    if (_cache.has(key)) {
      return _cache.get(key);
    }
    try {
      const val = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      if (val === null || val === undefined) return defaultValue;
      const parsed = JSON.parse(val);
      _cache.set(key, parsed);
      return parsed;
    } catch (e) {
      console.warn(`[StorageService] Error reading storage for key ${key}:`, e);
      return defaultValue;
    }
  }

  /**
   * Menyimpan data ke in-memory cache, @capacitor/preferences (Native API),
   * dan localStorage (Web API fallback).
   * Nilai selalu di-stringify (JSON.stringify) sebelum disimpan.
   */
  static set(key, value) {
    try {
      _cache.set(key, value);
      const serialized = JSON.stringify(value);

      // Web Fallback
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, serialized);
      }

      // IndexedDB Long-Term Storage (Point 1C: Offline-first)
      IdbStorage.set(key, value);

      // Native Capacitor Preferences API
      const nativePref = getNativePreferences();
      if (nativePref) {
        nativePref.set({ key, value: serialized }).catch(err => {
          console.warn(`[StorageService] Native Preferences set failed for ${key}:`, err);
        });
      }

      return true;
    } catch (e) {
      console.error(`[StorageService] Error saving storage ${key}:`, e);
      return false;
    }
  }

  /**
   * Menghapus kunci dari cache, native Preferences, dan localStorage.
   */
  static remove(key) {
    _cache.delete(key);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
    const nativePref = getNativePreferences();
    if (nativePref) {
      nativePref.remove({ key }).catch(() => {});
    }
  }

  /**
   * Mendapatkan User ID unik perangkat/pengguna saat ini.
   * Jika belum ada, otomatis membuat User ID baru dan menyimpannya.
   */
  static getUserId() {
    let uid = StorageService.get('dapur_pintar_active_user_id');
    if (!uid) {
      // Cek localStorage langsung jika belum di cache
      if (typeof localStorage !== 'undefined') {
        uid = localStorage.getItem('dapur_pintar_active_user_id');
      }
      if (!uid) {
        uid = 'usr_' + generateId().replace(/-/g, '').slice(0, 10);
      }
      StorageService.set('dapur_pintar_active_user_id', uid);
    }
    return uid;
  }

  /**
   * Menetapkan atau mengganti User ID aktif (misal untuk multi-user / tautkan dapur keluarga)
   */
  static setUserId(uid) {
    if (!uid || typeof uid !== 'string') return;
    const clean = uid.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    StorageService.set('dapur_pintar_active_user_id', clean);
    return clean;
  }

  /**
   * Menghasilkan key penyimpanan yang terisolasi per user.
   * Sudah login Google: per-uid Auth agar ganti akun tidak mencampur cache.
   * Belum login: perilaku lama per ID profil lokal.
   */
  static getUserKeyFor(baseKey, authUid) {
    if (authUid) return `${baseKey}_auth_${authUid}`;
    return `${baseKey}_${StorageService.getUserId()}`;
  }

  static getUserKey(baseKey) {
    return StorageService.getUserKeyFor(baseKey, FirebaseService.getCurrentUser()?.uid);
  }

  /** ID pemilik data aktif: uid Auth bila login, ID profil lokal bila belum. */
  static getActiveOwnerId() {
    return FirebaseService.getCurrentUser()?.uid || StorageService.getUserId();
  }

  /**
   * Inisialisasi awal & hidrasi data dari @capacitor/preferences ke memory / fallback
   */
  static async initDefaults() {
    const nativePref = getNativePreferences();

    // 1. Hidrasi User ID dari Native Preferences jika ada
    if (nativePref) {
      try {
        const { value: storedUid } = await nativePref.get({ key: 'dapur_pintar_active_user_id' });
        if (storedUid) {
          try {
            const parsedUid = JSON.parse(storedUid);
            _cache.set('dapur_pintar_active_user_id', parsedUid);
          } catch {
            _cache.set('dapur_pintar_active_user_id', storedUid);
          }
        }
      } catch (e) {
        console.warn('[StorageService] Error hydrating native user id:', e);
      }
    }

    const uid = StorageService.getUserId();
    const stokKey = StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK);
    const masakKey = StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_MASAK);
    const belanjaKey = StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_BELANJA);
    const settingsKey = StorageService.getUserKey(CONFIG.STORAGE_KEYS.SETTINGS);

    const keysToHydrate = [stokKey, masakKey, belanjaKey, settingsKey, CONFIG.STORAGE_KEYS.STOK, CONFIG.STORAGE_KEYS.LOG_MASAK, CONFIG.STORAGE_KEYS.LOG_BELANJA, CONFIG.STORAGE_KEYS.SETTINGS];

    // 2. Hidrasi semua kunci utama dari Native Preferences
    if (nativePref) {
      for (const k of keysToHydrate) {
        try {
          const { value } = await nativePref.get({ key: k });
          if (value !== null && value !== undefined) {
            const parsed = JSON.parse(value);
            _cache.set(k, parsed);
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(k, value);
            }
          }
        } catch (e) {
          console.warn(`[StorageService] Hydration error for key ${k}:`, e);
        }
      }
    }

    // 3. Cek apakah data user sudah ada, jika belum coba migrasi dari legacy key jika ada
    let currentStok = StorageService.get(stokKey);
    if (!currentStok) {
      const legacyStok = StorageService.get(CONFIG.STORAGE_KEYS.STOK);
      if (legacyStok && legacyStok.version && (legacyStok.kulkas?.length > 0 || legacyStok.dapur?.length > 0)) {
        currentStok = { ...legacyStok, userId: uid };
      } else {
        currentStok = { ...INITIAL_STOK, userId: uid };
      }
      StorageService.set(stokKey, currentStok);
    }

    let currentLogMasak = StorageService.get(masakKey);
    if (!currentLogMasak) {
      const legacyMasak = StorageService.get(CONFIG.STORAGE_KEYS.LOG_MASAK);
      currentLogMasak = legacyMasak || { ...INITIAL_LOG_MASAK };
      StorageService.set(masakKey, currentLogMasak);
    }

    let currentLogBelanja = StorageService.get(belanjaKey);
    if (!currentLogBelanja) {
      const legacyBelanja = StorageService.get(CONFIG.STORAGE_KEYS.LOG_BELANJA);
      currentLogBelanja = legacyBelanja || { ...INITIAL_LOG_BELANJA };
      StorageService.set(belanjaKey, currentLogBelanja);
    }

    let currentSettings = StorageService.get(settingsKey);
    if (!currentSettings) {
      const legacySettings = StorageService.get(CONFIG.STORAGE_KEYS.SETTINGS);
      currentSettings = legacySettings || { ...INITIAL_SETTINGS, userId: uid };
      StorageService.set(settingsKey, currentSettings);
    }

    // Pantau status login Google. Callback pertama (login atau belum) yang
    // memicu sinkronisasi cloud + listener realtime, agar jalur yang dipakai
    // (household vs legacy) sesuai status auth yang sebenarnya.
    if (!StorageService._authWatcherRegistered) {
      StorageService._authWatcherRegistered = true;
      FirebaseService.onAuthChange((user) => {
        StorageService.handleAuthChange(user);
      });
    }
  }

  /**
   * Menangani perubahan status login:
   * - Login: siapkan cache lokal per-uid, pastikan household (termasuk migrasi
   *   data legacy pada login pertama), lalu sinkron dari household.
   * - Belum/keluar: kembali ke mode lokal + sinkronisasi legacy seperti semula.
   */
  static async handleAuthChange(user) {
    const seq = (StorageService._authChangeSeq = (StorageService._authChangeSeq || 0) + 1);
    try {
      if (user) {
        StorageService._prepareLocalDataForAuth(user.uid);
        const localData = {
          stok: StorageService.getStok(),
          log_masak: StorageService.getLogMasak(),
          log_belanja: StorageService.getLogBelanja()
        };
        await FirebaseService.ensureHousehold({
          legacyId: StorageService.getUserId(),
          localData
        });
        if (seq !== StorageService._authChangeSeq) return;
        await StorageService.syncFromCloud();
        await StorageService._pullLogsFromCloud(false);
      } else {
        await StorageService.syncFromCloud();
      }
      if (seq !== StorageService._authChangeSeq) return;
      await StorageService.listenToRealtimeSync();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: StorageService.getStok() }));
        window.dispatchEvent(new CustomEvent('dapur-auth-changed', { detail: { user } }));
      }
    } catch (e) {
      console.warn('[StorageService] Gagal menangani perubahan login:', e);
    }
  }

  /**
   * Menyiapkan cache lokal per-uid saat login.
   * Data lokal lama hanya diwariskan ke akun pertama yang login di perangkat ini;
   * akun lain mulai dari kosong lalu terisi dari household-nya, agar data
   * antar-akun di perangkat bersama tidak tercampur.
   */
  static _prepareLocalDataForAuth(authUid) {
    const stokKey = StorageService.getUserKeyFor(CONFIG.STORAGE_KEYS.STOK, authUid);
    if (StorageService.get(stokKey)) return;

    const claimedBy = StorageService.get('dapur_pintar_local_data_claimed_by');
    const pairs = [
      [CONFIG.STORAGE_KEYS.STOK, { ...INITIAL_STOK, userId: authUid }],
      [CONFIG.STORAGE_KEYS.LOG_MASAK, { ...INITIAL_LOG_MASAK }],
      [CONFIG.STORAGE_KEYS.LOG_BELANJA, { ...INITIAL_LOG_BELANJA }],
      [CONFIG.STORAGE_KEYS.SETTINGS, { ...INITIAL_SETTINGS, userId: authUid }]
    ];
    for (const [baseKey, fallback] of pairs) {
      const authKey = StorageService.getUserKeyFor(baseKey, authUid);
      if (StorageService.get(authKey)) continue;
      const legacyValue = (!claimedBy || claimedBy === authUid)
        ? StorageService.get(StorageService.getUserKeyFor(baseKey, null))
        : null;
      StorageService.set(authKey, legacyValue ? { ...legacyValue, userId: authUid } : fallback);
    }
    if (!claimedBy) {
      StorageService.set('dapur_pintar_local_data_claimed_by', authUid);
    }
  }

  /**
   * Menarik log masak/belanja dari cloud.
   * Tanpa force: hanya mengadopsi bila lokal kosong (menghindari kehilangan log lokal).
   * Dengan force (baru gabung household): cloud household jadi sumber kebenaran.
   */
  static async _pullLogsFromCloud(force = false) {
    const legacyId = StorageService.getUserId();
    const targets = [
      ['log_masak', CONFIG.STORAGE_KEYS.LOG_MASAK],
      ['log_belanja', CONFIG.STORAGE_KEYS.LOG_BELANJA]
    ];
    for (const [type, baseKey] of targets) {
      try {
        const cloud = await FirebaseService.fetchLogFromCloud(type, legacyId);
        if (!cloud || !Array.isArray(cloud.entries)) continue;
        const local = StorageService.get(StorageService.getUserKey(baseKey), { entries: [] });
        const localEmpty = !local.entries || local.entries.length === 0;
        if (force || localEmpty) {
          StorageService.set(StorageService.getUserKey(baseKey), cloud);
        }
      } catch (e) {
        console.warn(`[StorageService] Gagal menarik ${type} dari cloud:`, e);
      }
    }
  }

  /** Dipanggil setelah bergabung ke household lain: stok & log mengikuti household baru. */
  static async refreshAfterHouseholdChange() {
    await StorageService.syncFromCloud(true);
    await StorageService._pullLogsFromCloud(true);
    await StorageService.listenToRealtimeSync();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: StorageService.getStok() }));
    }
  }

  static async syncFromCloud(force = false) {
    try {
      const uid = StorageService.getUserId();
      await FirebaseService.init();
      const cloudStok = await FirebaseService.fetchStokFromCloud(uid);
      if (cloudStok && (Array.isArray(cloudStok.kulkas) || Array.isArray(cloudStok.dapur))) {
        const local = StorageService.getStok();
        const cloudTime = new Date(cloudStok.lastUpdated || 0).getTime();
        const localTime = new Date(local.lastUpdated || 0).getTime();
        const localEmpty = (!local.kulkas || local.kulkas.length === 0) && (!local.dapur || local.dapur.length === 0);
        const cloudHasData = (cloudStok.kulkas && cloudStok.kulkas.length > 0) || (cloudStok.dapur && cloudStok.dapur.length > 0);

        if (force || cloudTime > localTime || (localEmpty && cloudHasData)) {
          cloudStok.kulkas = cloudStok.kulkas || [];
          cloudStok.dapur = cloudStok.dapur || [];
          cloudStok.userId = StorageService.getActiveOwnerId();
          StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK), cloudStok);
          console.log(`Stok user [${uid}] berhasil disinkronkan dari Cloud Firestore`);
          window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: cloudStok }));
          return cloudStok;
        }
      }
      return null;
    } catch (e) {
      console.warn('Sync from cloud error:', e);
      return null;
    }
  }

  static async listenToRealtimeSync() {
    try {
      if (typeof realtimeUnsubscribe === 'function') {
        realtimeUnsubscribe();
        realtimeUnsubscribe = null;
      }
      const uid = StorageService.getUserId();
      realtimeUnsubscribe = await FirebaseService.listenToStokChanges((cloudStok) => {
        if (cloudStok && (Array.isArray(cloudStok.kulkas) || Array.isArray(cloudStok.dapur))) {
          cloudStok.kulkas = cloudStok.kulkas || [];
          cloudStok.dapur = cloudStok.dapur || [];
          cloudStok.userId = StorageService.getActiveOwnerId();
          StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK), cloudStok);
          window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: cloudStok }));
        }
      }, uid);
    } catch (e) {
      console.warn('Realtime sync setup error:', e);
    }
  }

  /**
   * Beralih ke User ID lain (misal menautkan ID akun keluarga atau membuat profil baru)
   */
  static async switchUser(newUserId) {
    if (!newUserId || !newUserId.trim()) return false;
    const cleanUid = StorageService.setUserId(newUserId);
    StorageService.initDefaults();
    await StorageService.syncFromCloud(true);
    await StorageService.listenToRealtimeSync();
    window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: StorageService.getStok() }));
    return cleanUid;
  }

  static async clearAllData() {
    const uid = StorageService.getUserId();
    _cache.clear();

    const nativePref = getNativePreferences();
    if (nativePref) {
      try {
        await nativePref.clear();
      } catch (e) {
        console.warn('[StorageService] Error clearing native preferences:', e);
      }
    }

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.clear();
      } catch (e) {
        console.warn('[StorageService] Error clearing localStorage:', e);
      }
    }

    // Set fresh clean defaults
    const emptyStok = { ...INITIAL_STOK, userId: uid };
    const resetSettings = { ...INITIAL_SETTINGS, userId: uid };
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK), emptyStok);
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_MASAK), INITIAL_LOG_MASAK);
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_BELANJA), INITIAL_LOG_BELANJA);
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.SETTINGS), resetSettings);
    StorageService.set('dapur_pintar_active_user_id', uid);

    try {
      await FirebaseService.syncStokToCloud(emptyStok, uid);
    } catch (e) {
      console.warn('[StorageService] Cloud sync clear error:', e);
    }

    window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: emptyStok }));
    return true;
  }

  // Stok CRUD
  static getStok() {
    return StorageService.get(StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK), { ...INITIAL_STOK, userId: StorageService.getActiveOwnerId() });
  }

  static saveStok(stokData) {
    const uid = StorageService.getUserId();
    stokData.lastUpdated = new Date().toISOString();
    stokData.userId = StorageService.getActiveOwnerId();
    const result = StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.STOK), stokData);
    // Background sync to Cloud Firestore per user
    FirebaseService.syncStokToCloud(stokData, uid);
    window.dispatchEvent(new CustomEvent('dapur-stok-synced', { detail: stokData }));
    return result;
  }

  static addItemsToStok(items, targetLocation = 'kulkas') {
    const data = StorageService.getStok();
    const list = targetLocation === 'dapur' ? data.dapur : data.kulkas;

    for (const item of items) {
      const existing = list.find(x => x.nama.toLowerCase().trim() === item.nama.toLowerCase().trim());
      if (existing) {
        if (typeof item.jumlah === 'number' && typeof existing.jumlah === 'number') {
          existing.jumlah += item.jumlah;
        }
        existing.diperbarui = new Date().toISOString();
        if (item.catatan) existing.catatan = item.catatan;
      } else {
        list.push({
          id: item.id || generateId(),
          nama: item.nama,
          jumlah: item.jumlah,
          satuan: item.satuan || 'buah',
          kategori: item.kategori || 'lainnya',
          lokasi: item.lokasi || targetLocation,
          status: item.status || 'Segar',
          statusClass: item.statusClass || 'bg-primary-container/15 text-primary-container',
          yakin: item.yakin !== undefined ? item.yakin : true,
          confidence: item.confidence || 90,
          catatan: item.catatan || '',
          icon: item.icon || (targetLocation === 'dapur' ? 'kitchen' : 'egg'),
          ditambahkan: new Date().toISOString(),
          diperbarui: new Date().toISOString()
        });
      }
    }

    StorageService.saveStok(data);
    return data;
  }

  static updateStokItem(id, updates) {
    const data = StorageService.getStok();
    for (const section of ['kulkas', 'dapur']) {
      const idx = data[section].findIndex(x => x.id === id);
      if (idx !== -1) {
        data[section][idx] = { ...data[section][idx], ...updates, diperbarui: new Date().toISOString() };
        StorageService.saveStok(data);
        return data[section][idx];
      }
    }
    return null;
  }

  static deleteStokItem(id) {
    const data = StorageService.getStok();
    for (const section of ['kulkas', 'dapur']) {
      data[section] = data[section].filter(x => x.id !== id);
    }
    StorageService.saveStok(data);
    return true;
  }

  static kurangiStokMasak(bahanTerpakaiList) {
    const data = StorageService.getStok();
    const berkurang = [];

    for (const bt of bahanTerpakaiList) {
      const targetName = bt.nama.toLowerCase().trim();
      let found = false;

      for (const section of ['kulkas', 'dapur']) {
        const item = data[section].find(x => x.nama.toLowerCase().trim().includes(targetName) || targetName.includes(x.nama.toLowerCase().trim()));
        if (item) {
          found = true;
          if (typeof item.jumlah === 'number' && typeof bt.jumlah === 'number') {
            item.jumlah = Math.max(0, item.jumlah - bt.jumlah);
          }
          item.diperbarui = new Date().toISOString();
          berkurang.push({ nama: item.nama, sisa: item.jumlah, satuan: item.satuan });
          break;
        }
      }
      if (!found) {
        berkurang.push({ nama: bt.nama, sisa: '-', satuan: bt.satuan });
      }
    }

    StorageService.saveStok(data);
    return berkurang;
  }

  // Log Masak
  static getLogMasak() {
    return StorageService.get(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_MASAK), INITIAL_LOG_MASAK);
  }

  static addLogMasak(entry) {
    const uid = StorageService.getUserId();
    const log = StorageService.getLogMasak();
    log.entries.unshift({
      id: generateId(),
      tanggal: new Date().toISOString(),
      ...entry
    });
    log.lastUpdated = new Date().toISOString();
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_MASAK), log);
    FirebaseService.syncLogMasakToCloud(log, uid);
    return log;
  }

  // Log Belanja
  static getLogBelanja() {
    return StorageService.get(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_BELANJA), INITIAL_LOG_BELANJA);
  }

  static addLogBelanja(entry) {
    const uid = StorageService.getUserId();
    const log = StorageService.getLogBelanja();
    log.entries.unshift({
      id: generateId(),
      tanggal: new Date().toISOString(),
      ...entry
    });
    log.lastUpdated = new Date().toISOString();
    StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.LOG_BELANJA), log);
    FirebaseService.syncLogBelanjaToCloud(log, uid);
    return log;
  }

  // Settings
  static getSettings() {
    return StorageService.get(StorageService.getUserKey(CONFIG.STORAGE_KEYS.SETTINGS), { ...INITIAL_SETTINGS, userId: StorageService.getActiveOwnerId() });
  }

  static saveSettings(settings) {
    settings.userId = StorageService.getActiveOwnerId();
    return StorageService.set(StorageService.getUserKey(CONFIG.STORAGE_KEYS.SETTINGS), settings);
  }
}
