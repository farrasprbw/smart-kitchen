// Firebase Service — Cloud Firestore + Auth (Google) + Household untuk Dapur Pintar
//
// Dua mode sinkronisasi selama masa transisi:
// - Belum login: jalur lama, dokumen dapur_pintar_data/user_{legacyId}_{type}.
// - Sudah login Google: data household di households/{householdId}/data/{type},
//   hanya bisa diakses anggota household (lihat firestore.rules.household).
import { CONFIG } from '../config.js';
import { generateId } from '../utils/uuid.js';
import {
  generateInviteCode,
  normalizeInviteCode,
  isValidInviteCode,
  isInviteExpired,
  INVITE_TTL_MS
} from '../utils/household.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.0';
const DATA_TYPES = ['stok', 'log_masak', 'log_belanja'];

let db = null;
let auth = null;
let currentUser = null;
let currentHousehold = null; // { id, name, ownerUid, members, role }
let initPromise = null;
let authReadyPromise = null;
let householdPromise = null;
let syncListeners = [];
let authListeners = [];

function firestoreModule() {
  return import(`${SDK}/firebase-firestore.js`);
}

function authModule() {
  return import(`${SDK}/firebase-auth.js`);
}

export class FirebaseService {
  /**
   * Inisialisasi Firebase App, Firestore, dan Auth.
   * Selalu resolve (tidak reject) agar mode lokal tetap jalan bila offline/CDN gagal.
   */
  static init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (!CONFIG.FIREBASE?.enabled || !CONFIG.FIREBASE?.apiKey) {
        console.log('Firebase sync dinonaktifkan.');
        return null;
      }
      try {
        const { initializeApp } = await import(`${SDK}/firebase-app.js`);
        const { getFirestore } = await firestoreModule();
        const { getAuth, onAuthStateChanged, getRedirectResult } = await authModule();

        const app = initializeApp(CONFIG.FIREBASE);
        db = getFirestore(app);
        auth = getAuth(app);

        // Selesaikan login redirect (fallback popup) bila ada.
        getRedirectResult(auth).catch((err) => {
          console.warn('Gagal menyelesaikan login redirect:', err);
        });

        authReadyPromise = new Promise((resolve) => {
          let first = true;
          onAuthStateChanged(auth, (user) => {
            const previousUid = currentUser?.uid || null;
            currentUser = user || null;
            // Ganti akun (termasuk keluar) harus membuang household akun
            // sebelumnya, agar data dapur akun lama tidak terbawa.
            if ((currentUser?.uid || null) !== previousUid) {
              currentHousehold = null;
              householdPromise = null;
            }
            if (first) {
              first = false;
              resolve(currentUser);
            }
            FirebaseService.notifyAuthListeners(currentUser);
          });
        });
        console.log('Firebase berhasil diinisialisasi untuk dapur-pintar-ai');
        return db;
      } catch (err) {
        console.warn('Gagal menginisialisasi Firebase:', err);
        db = null;
        auth = null;
        return null;
      }
    })();
    return initPromise;
  }

  /** Menunggu status auth pertama diketahui. Resolve null bila belum login/Firebase mati. */
  static async whenAuthReady() {
    await FirebaseService.init();
    if (!authReadyPromise) return null;
    return authReadyPromise;
  }

  static getCurrentUser() {
    return currentUser;
  }

  static getHousehold() {
    return currentHousehold;
  }

  /** Berlangganan perubahan status login. Langsung dipanggil bila status sudah diketahui. */
  static onAuthChange(fn) {
    authListeners.push(fn);
    if (authReadyPromise) {
      authReadyPromise.then((user) => {
        try { fn(user); } catch (e) { console.error(e); }
      });
    } else {
      FirebaseService.init().then(() => {
        if (authReadyPromise) {
          authReadyPromise.then((user) => {
            try { fn(user); } catch (e) { console.error(e); }
          });
        } else {
          try { fn(null); } catch (e) { console.error(e); }
        }
      });
    }
    return () => {
      authListeners = authListeners.filter((l) => l !== fn);
    };
  }

  static notifyAuthListeners(user) {
    authListeners.forEach((listener) => {
      try { listener(user); } catch (e) { console.error(e); }
    });
  }

  /** True bila berjalan di aplikasi native Capacitor (popup Google tidak didukung WebView). */
  static isNativeCapacitor() {
    return typeof window !== 'undefined'
      && !!(window.Capacitor?.isNativePlatform?.() || window.Capacitor?.Plugins?.App);
  }

  /**
   * Masuk dengan Google (web). Popup dulu, fallback redirect bila popup diblokir.
   * Di aplikasi Android (Capacitor) melempar error berkode 'capacitor-unsupported'
   * karena popup Google tidak jalan di WebView; perlu plugin native di tahap berikut.
   */
  static async signInWithGoogle() {
    await FirebaseService.init();
    if (!auth) {
      throw new Error('Firebase tidak tersedia. Periksa koneksi internet lalu coba lagi.');
    }
    if (FirebaseService.isNativeCapacitor()) {
      const err = new Error('Login Google belum didukung di aplikasi Android. Silakan masuk lewat versi web Dapur Pintar; data household yang sama akan tersinkron di sana.');
      err.code = 'capacitor-unsupported';
      throw err;
    }
    const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = await authModule();
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      return result.user;
    } catch (err) {
      if (err?.code === 'auth/popup-blocked'
        || err?.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider);
        return null; // halaman akan berpindah ke Google
      }
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        throw new Error('Login dibatalkan sebelum selesai.');
      }
      if (err?.code === 'auth/unauthorized-domain') {
        throw new Error('Domain ini belum diizinkan untuk login Google. Tambahkan domain di Firebase Console > Authentication > Settings > Authorized domains.');
      }
      throw err;
    }
  }

  static async signOutUser() {
    await FirebaseService.init();
    currentHousehold = null;
    householdPromise = null;
    if (!auth) return;
    const { signOut } = await authModule();
    await signOut(auth);
  }

  /**
   * Memastikan pengguna yang login punya household aktif.
   * Login pertama: membuat household baru dan memigrasikan dokumen legacy
   * dapur_pintar_data/user_{legacyId}_{type} (atau data lokal bila legacy kosong).
   * Dokumen lama TIDAK dihapus (cadangan + rollback selama transisi).
   * @param {{legacyId: string, localData: Object}} options
   */
  static ensureHousehold(options = {}) {
    if (!currentUser) return Promise.resolve(null);
    if (currentHousehold) return Promise.resolve(currentHousehold);
    if (householdPromise) return householdPromise;
    householdPromise = FirebaseService._ensureHousehold(options)
      .catch((err) => {
        householdPromise = null;
        throw err;
      });
    return householdPromise;
  }

  static async _ensureHousehold({ legacyId = 'default', localData = {} } = {}) {
    await FirebaseService.init();
    if (!db || !currentUser) return null;
    const { doc, getDoc, setDoc, runTransaction } = await firestoreModule();
    const uid = currentUser.uid;
    const userRef = doc(db, 'users', uid);

    // Profil pengguna (merge, tidak menimpa householdId yang sudah ada).
    await setDoc(userRef, {
      displayName: currentUser.displayName || '',
      email: currentUser.email || '',
      photoURL: currentUser.photoURL || '',
      lastLoginAt: new Date().toISOString()
    }, { merge: true });

    const userSnap = await getDoc(userRef);
    let householdId = userSnap.exists() ? userSnap.data().householdId : null;
    let created = false;

    if (householdId) {
      const household = await FirebaseService._loadHousehold(householdId);
      if (household) {
        currentHousehold = household;
        // Pemilik: lengkapi dokumen data yang belum ada (mis. migrasi sempat terputus).
        if (household.role === 'owner') {
          await FirebaseService._seedHouseholdData(householdId, legacyId, localData);
        }
        return currentHousehold;
      }
      householdId = null; // household lama hilang/bukan anggota lagi, buat baru di bawah
    }

    // Buat household baru secara atomik agar dua perangkat tidak membuat dua household.
    const newHouseholdId = generateId().replace(/-/g, '').slice(0, 20);
    const now = new Date().toISOString();
    householdId = await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      const existingId = snap.exists() ? snap.data().householdId : null;
      if (existingId) return existingId;
      tx.set(doc(db, 'households', newHouseholdId), {
        name: 'Dapur Keluarga',
        ownerUid: uid,
        members: { [uid]: 'owner' },
        migratedFromLegacyId: legacyId,
        createdAt: now,
        updatedAt: now
      });
      tx.set(userRef, {
        householdId: newHouseholdId,
        migratedFromLegacyId: legacyId,
        migratedAt: now
      }, { merge: true });
      return newHouseholdId;
    });
    created = householdId === newHouseholdId;

    const household = await FirebaseService._loadHousehold(householdId);
    currentHousehold = household;
    if (household && (created || household.role === 'owner')) {
      await FirebaseService._seedHouseholdData(householdId, legacyId, localData);
    }
    return currentHousehold;
  }

  static async _loadHousehold(householdId) {
    const { doc, getDoc } = await firestoreModule();
    const snap = await getDoc(doc(db, 'households', householdId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const role = data.members?.[currentUser?.uid];
    if (!role) return null;
    return { id: householdId, name: data.name || 'Dapur Keluarga', ownerUid: data.ownerUid, members: data.members, role };
  }

  /**
   * Mengisi households/{hid}/data/{type} yang masih kosong dari dokumen legacy,
   * atau dari data lokal bila dokumen legacy tidak ada. Tidak menimpa data yang sudah ada.
   */
  static async _seedHouseholdData(householdId, legacyId, localData) {
    const { doc, getDoc, setDoc } = await firestoreModule();
    for (const type of DATA_TYPES) {
      const targetRef = doc(db, 'households', householdId, 'data', type);
      const targetSnap = await getDoc(targetRef);
      if (targetSnap.exists()) continue;

      let seed = null;
      try {
        const legacySnap = await getDoc(doc(db, 'dapur_pintar_data', FirebaseService.getDocId(legacyId, type)));
        if (legacySnap.exists()) seed = legacySnap.data();
      } catch (err) {
        // Rules ketat sudah aktif / legacy tidak terbaca: lanjut pakai data lokal.
        console.warn(`Migrasi legacy ${type} tidak terbaca, memakai data lokal:`, err);
      }
      if (!seed) seed = localData?.[type] || null;
      if (!seed) continue;

      const { userId, ...rest } = seed;
      await setDoc(targetRef, {
        ...rest,
        migratedFromLegacyId: legacyId,
        updatedBy: currentUser.uid,
        syncedAt: new Date().toISOString()
      });
    }
  }

  /**
   * Membuat kode undangan sekali pakai (hanya owner). Berlaku 7 hari.
   * @returns {Promise<{code: string, expiresAtMs: number}>}
   */
  static async createInvite() {
    await FirebaseService.init();
    if (!db || !currentUser || !currentHousehold) {
      throw new Error('Masuk dengan Google dulu sebelum membuat kode undangan.');
    }
    if (currentHousehold.role !== 'owner') {
      throw new Error('Hanya pemilik dapur yang bisa membuat kode undangan.');
    }
    const { doc, setDoc } = await firestoreModule();
    const code = generateInviteCode();
    const expiresAtMs = Date.now() + INVITE_TTL_MS;
    await setDoc(doc(db, 'invites', code), {
      householdId: currentHousehold.id,
      householdName: currentHousehold.name,
      createdBy: currentUser.uid,
      createdAt: new Date().toISOString(),
      expiresAtMs,
      usedBy: null,
      usedAt: null
    });
    return { code, expiresAtMs };
  }

  /**
   * Bergabung ke household lain memakai kode undangan.
   * Household aktif pengguna beralih ke household tujuan (satu household aktif per akun).
   */
  static async joinHousehold(rawCode) {
    await FirebaseService.init();
    if (!db || !currentUser) {
      throw new Error('Masuk dengan Google dulu sebelum bergabung dengan kode undangan.');
    }
    const code = normalizeInviteCode(rawCode);
    if (!isValidInviteCode(code)) {
      throw new Error('Kode undangan tidak valid. Periksa lagi kodenya (10 karakter).');
    }
    const { doc, runTransaction } = await firestoreModule();
    const uid = currentUser.uid;
    const inviteRef = doc(db, 'invites', code);
    const userRef = doc(db, 'users', uid);

    let householdId;
    try {
      householdId = await runTransaction(db, async (tx) => {
        const inviteSnap = await tx.get(inviteRef);
        if (!inviteSnap.exists()) {
          throw new Error('Kode undangan tidak ditemukan.');
        }
        const invite = inviteSnap.data();
        if (invite.usedBy && invite.usedBy !== uid) {
          throw new Error('Kode undangan sudah dipakai orang lain. Minta kode baru ke pemilik dapur.');
        }
        if (isInviteExpired(invite)) {
          throw new Error('Kode undangan sudah kedaluwarsa. Minta kode baru ke pemilik dapur.');
        }
        // Sudah aktif di dapur tujuan (mis. pemilik memakai kodenya sendiri):
        // tidak perlu transaksi bergabung dan kode tidak dikonsumsi.
        const userSnap = await tx.get(userRef);
        if (userSnap.exists() && userSnap.data().householdId === invite.householdId) {
          return invite.householdId;
        }
        const householdRef = doc(db, 'households', invite.householdId);
        // JANGAN membaca dokumen household di sini: rules hanya mengizinkan
        // get untuk anggota, sedangkan pengguna yang bergabung belum anggota,
        // jadi tx.get(householdRef) selalu permission-denied. Cukup update
        // field members.{uid}; rules memverifikasi undangan lewat getAfter.
        // joinInviteCode dicatat agar rules bisa memverifikasi undangan itu.
        tx.update(householdRef, {
          [`members.${uid}`]: 'member',
          joinInviteCode: code,
          updatedAt: new Date().toISOString()
        });
        if (!invite.usedBy) {
          tx.update(inviteRef, { usedBy: uid, usedAt: new Date().toISOString() });
        }
        tx.set(userRef, { householdId: invite.householdId }, { merge: true });
        return invite.householdId;
      });
    } catch (err) {
      if (err?.code === 'permission-denied' || err?.code === 'not-found') {
        throw new Error('Gagal bergabung. Kode undangan mungkin sudah dipakai, kedaluwarsa, atau dapur tujuannya tidak ada. Minta kode baru ke pemilik dapur.');
      }
      throw err;
    }

    householdPromise = null;
    currentHousehold = await FirebaseService._loadHousehold(householdId);
    return currentHousehold;
  }

  /** Helper document ID legacy yang terisolasi per user lokal. */
  static getDocId(userId, type) {
    const cleanUid = (userId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    return `user_${cleanUid}_${type}`;
  }

  /**
   * Menentukan referensi dokumen data aktif: household bila login,
   * jalur legacy bila belum login.
   */
  static async _dataRef(type, legacyId) {
    await FirebaseService.whenAuthReady();
    if (currentUser && householdPromise) {
      try { await householdPromise; } catch { /* jatuh ke legacy bila household gagal */ }
    }
    const { doc } = await firestoreModule();
    if (currentUser && currentHousehold) {
      return doc(db, 'households', currentHousehold.id, 'data', type);
    }
    return doc(db, 'dapur_pintar_data', FirebaseService.getDocId(legacyId, type));
  }

  static async _syncData(type, data, legacyId) {
    await FirebaseService.init();
    if (!db) return false;
    try {
      const { setDoc } = await firestoreModule();
      const ref = await FirebaseService._dataRef(type, legacyId);
      await setDoc(ref, {
        ...data,
        ...(currentUser && currentHousehold
          ? { updatedBy: currentUser.uid }
          : { userId: legacyId }),
        syncedAt: new Date().toISOString()
      }, { merge: true });
      return true;
    } catch (err) {
      console.warn(`Gagal sync ${type} ke Firestore:`, err);
      FirebaseService.notifyListeners('error', err.message);
      return false;
    }
  }

  static async _fetchData(type, legacyId) {
    await FirebaseService.init();
    if (!db) return null;
    try {
      const { getDoc } = await firestoreModule();
      const ref = await FirebaseService._dataRef(type, legacyId);
      const snapshot = await getDoc(ref);
      return snapshot.exists() ? snapshot.data() : null;
    } catch (err) {
      console.warn(`Gagal membaca ${type} dari Firestore:`, err);
      return null;
    }
  }

  /** Simpan data stok ke Firestore (household bila login, legacy bila belum). */
  static async syncStokToCloud(stokData, legacyId = 'default') {
    const ok = await FirebaseService._syncData('stok', stokData, legacyId);
    if (ok) FirebaseService.notifyListeners('synced', 'Stok berhasil disinkronkan ke Cloud Firestore');
    return ok;
  }

  /** Tarik data stok dari Firestore. */
  static async fetchStokFromCloud(legacyId = 'default') {
    return FirebaseService._fetchData('stok', legacyId);
  }

  /** Tarik log (log_masak/log_belanja) dari Firestore. */
  static async fetchLogFromCloud(type, legacyId = 'default') {
    if (!DATA_TYPES.includes(type) || type === 'stok') return null;
    return FirebaseService._fetchData(type, legacyId);
  }

  /** Simpan log masak ke Firestore. */
  static async syncLogMasakToCloud(logData, legacyId = 'default') {
    return FirebaseService._syncData('log_masak', logData, legacyId);
  }

  /** Simpan log belanja ke Firestore. */
  static async syncLogBelanjaToCloud(logData, legacyId = 'default') {
    return FirebaseService._syncData('log_belanja', logData, legacyId);
  }

  /** Pasang listener perubahan realtime stok dari Firestore. */
  static async listenToStokChanges(callback, legacyId = 'default') {
    await FirebaseService.init();
    if (!db) return () => {};
    try {
      const { onSnapshot } = await firestoreModule();
      const ref = await FirebaseService._dataRef('stok', legacyId);
      return onSnapshot(ref, (snapshot) => {
        if (snapshot.exists()) {
          callback(snapshot.data());
        }
      }, (err) => {
        console.warn('Listener stok Firestore error:', err);
      });
    } catch (err) {
      console.warn('Gagal memasang realtime listener Firestore:', err);
      return () => {};
    }
  }

  static onSyncStatus(fn) {
    syncListeners.push(fn);
    return () => {
      syncListeners = syncListeners.filter((l) => l !== fn);
    };
  }

  static notifyListeners(status, message) {
    syncListeners.forEach((listener) => {
      try { listener(status, message); } catch (e) { console.error(e); }
    });
  }

  /**
   * Mengambil gambar resep dari cache bersama.
   * Login: recipe_cache/{slug}. Belum login: jalur lama recipe_img_{slug}.
   */
  static async getCachedRecipeImage(slug) {
    await FirebaseService.init();
    if (!db) return null;
    try {
      await FirebaseService.whenAuthReady();
      const { doc, getDoc } = await firestoreModule();
      const ref = currentUser
        ? doc(db, 'recipe_cache', slug)
        : doc(db, 'dapur_pintar_data', `recipe_img_${slug}`);
      const snapshot = await getDoc(ref);
      return snapshot.exists() ? (snapshot.data()?.imageUrl || null) : null;
    } catch (err) {
      console.warn('Gagal membaca cache gambar dari Firestore:', err);
      return null;
    }
  }

  /** Menyimpan gambar resep ke cache bersama agar pengguna lain hemat kuota. */
  static async saveCachedRecipeImage(slug, imageUrl, recipeName = '') {
    await FirebaseService.init();
    if (!db || !imageUrl) return false;
    try {
      await FirebaseService.whenAuthReady();
      const { doc, setDoc } = await firestoreModule();
      if (currentUser) {
        await setDoc(doc(db, 'recipe_cache', slug), {
          slug,
          recipeName,
          imageUrl,
          createdBy: currentUser.uid,
          createdAt: new Date().toISOString()
        }, { merge: true });
      } else {
        await setDoc(doc(db, 'dapur_pintar_data', `recipe_img_${slug}`), {
          slug,
          recipeName,
          imageUrl,
          createdAt: new Date().toISOString()
        }, { merge: true });
      }
      return true;
    } catch (err) {
      console.warn('Gagal menyimpan cache gambar ke Firestore:', err);
      return false;
    }
  }
}
