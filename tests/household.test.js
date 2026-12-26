import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  generateInviteCode,
  formatInviteCode,
  normalizeInviteCode,
  isValidInviteCode,
  isInviteExpired,
  INVITE_ALPHABET,
  INVITE_CODE_LENGTH
} from '../js/utils/household.js';

// Polyfill localStorage dan window untuk StorageService di Node.js
const store = new Map();
const localStorageMock = {
  getItem(key) { return store.has(key) ? store.get(key) : null; },
  setItem(key, value) { store.set(key, String(value)); },
  removeItem(key) { store.delete(key); },
  clear() { store.clear(); }
};
globalThis.localStorage = localStorageMock;
if (typeof window === 'undefined') {
  globalThis.window = { localStorage: localStorageMock, dispatchEvent() {} };
}

const { StorageService } = await import('../js/core/storage.js');
const { FirebaseService } = await import('../js/services/firebase.js');

describe('Kode undangan household', () => {
  test('generateInviteCode menghasilkan kode valid sepanjang 10 karakter', () => {
    const code = generateInviteCode();
    assert.equal(code.length, INVITE_CODE_LENGTH);
    assert.ok(isValidInviteCode(code));
    assert.ok([...code].every((ch) => INVITE_ALPHABET.includes(ch)));
  });

  test('generateInviteCode deterministik dengan sumber acak dari tes', () => {
    const code = generateInviteCode((n) => new Uint8Array(n).fill(0));
    assert.equal(code, INVITE_ALPHABET[0].repeat(INVITE_CODE_LENGTH));
  });

  test('normalizeInviteCode membersihkan strip, spasi, dan huruf kecil', () => {
    assert.equal(normalizeInviteCode(' k7qx2-m9p4r '), 'K7QX2M9P4R');
    assert.ok(isValidInviteCode('k7qx2-m9p4r'));
  });

  test('isValidInviteCode menolak panjang salah dan karakter ambigu', () => {
    assert.equal(isValidInviteCode('K7QX2'), false);
    assert.equal(isValidInviteCode('K7QX2M9P40'), false); // mengandung 0
    assert.equal(isValidInviteCode(''), false);
    assert.equal(isValidInviteCode(null), false);
  });

  test('formatInviteCode memberi pemisah di tengah', () => {
    assert.equal(formatInviteCode('K7QX2M9P4R'), 'K7QX2-M9P4R');
  });

  test('isInviteExpired memeriksa expiresAtMs', () => {
    const now = 1_700_000_000_000;
    assert.equal(isInviteExpired({ expiresAtMs: now + 1000 }, now), false);
    assert.equal(isInviteExpired({ expiresAtMs: now - 1000 }, now), true);
    assert.equal(isInviteExpired({}, now), true);
    assert.equal(isInviteExpired(null, now), true);
  });
});

describe('Kunci penyimpanan lokal per-uid', () => {
  test('getUserKeyFor memakai uid Auth bila login', () => {
    assert.equal(
      StorageService.getUserKeyFor('dapur_pintar_stok', 'uid123'),
      'dapur_pintar_stok_auth_uid123'
    );
  });

  test('getUserKeyFor tanpa login memakai ID profil lokal (perilaku lama)', () => {
    const legacyId = StorageService.getUserId();
    assert.equal(
      StorageService.getUserKeyFor('dapur_pintar_stok', null),
      `dapur_pintar_stok_${legacyId}`
    );
  });

  test('kunci dua akun berbeda tidak bertabrakan', () => {
    const a = StorageService.getUserKeyFor('dapur_pintar_stok', 'uidA');
    const b = StorageService.getUserKeyFor('dapur_pintar_stok', 'uidB');
    assert.notEqual(a, b);
  });
});

describe('FirebaseService helper legacy', () => {
  test('getDocId membentuk ID dokumen legacy', () => {
    assert.equal(FirebaseService.getDocId('usr_abc123', 'stok'), 'user_usr_abc123_stok');
    assert.equal(FirebaseService.getDocId('usr abc', 'log_masak'), 'user_usr_abc_log_masak');
  });
});
