import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tes regresi bug provisioning household 26 Des 2026:
// rule users/{uid} menggabungkan get dengan validasi request.resource.data,
// padahal pada operasi get request.resource bernilai null sehingga evaluasi
// error dan get profil selalu permission-denied. Akibatnya profil terbuat
// tetapi household tidak pernah dibuat dan UI nyangkut "Menyiapkan dapur…".

const rules = readFileSync(new URL('../firestore.rules.household', import.meta.url), 'utf8');
const firebaseJs = readFileSync(new URL('../js/services/firebase.js', import.meta.url), 'utf8');
const modalJs = readFileSync(new URL('../js/components/modal.js', import.meta.url), 'utf8');

describe('Rules users/{uid} (regresi provisioning)', () => {
  test('allow get tidak mereferensikan request.resource', () => {
    const usersBlock = rules.match(/match \/users\/\{uid\} \{([\s\S]*?)\n    \}/);
    assert.ok(usersBlock, 'blok match /users/{uid} harus ada');
    const getLine = usersBlock[1].split('\n').find((l) => l.includes('allow get'));
    assert.ok(getLine, 'allow get harus ada');
    assert.ok(!getLine.includes('request.resource'),
      'allow get tidak boleh memakai request.resource (null pada operasi get)');
    assert.ok(!/allow get, create/.test(usersBlock[1]),
      'get tidak boleh digabung dengan create/update dalam satu allow');
  });

  test('validasi householdId tetap ada di create/update', () => {
    assert.match(rules, /allow create, update:[\s\S]*?householdId' in request\.resource\.data/);
  });
});

describe('Jalur gabung undangan (regresi)', () => {
  test('joinHousehold tidak membaca dokumen household sebelum jadi anggota', () => {
    const joinSection = firebaseJs.slice(firebaseJs.indexOf('static async joinHousehold'));
    const joinBody = joinSection
      .slice(0, joinSection.indexOf('/** Helper document ID legacy'))
      .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!joinBody.includes('tx.get(householdRef)'),
      'tx.get(householdRef) selalu permission-denied untuk calon anggota');
    assert.ok(joinBody.includes('[`members.${uid}`]'),
      'gabung harus update field members.{uid} tanpa membaca household');
  });
});

describe('UI error provisioning', () => {
  test('Pengaturan menampilkan error + tombol coba lagi, bukan nyangkut', () => {
    assert.ok(modalJs.includes('btn-retry-household'));
    assert.ok(!modalJs.includes('Menyiapkan dapur…'));
  });
});

// Tes rules sungguhan terhadap Firestore emulator. Dijalankan bila
// FIRESTORE_EMULATOR_HOST terisi, mis.:
//   firebase emulators:exec --only firestore --project demo-dapur \
//     "node --test tests/firestore-rules.test.js"
// Membutuhkan devDependency @firebase/rules-unit-testing + firebase.
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
describe('Rules terhadap emulator', { skip: !emulatorHost && 'FIRESTORE_EMULATOR_HOST tidak terisi' }, () => {
  test('provisioning, undangan, gabung, dan penolakan anon', async () => {
    const { initializeTestEnvironment, assertSucceeds, assertFails } =
      await import('@firebase/rules-unit-testing');
    const { doc, getDoc, setDoc, runTransaction } = await import('firebase/firestore');
    const [host, port] = emulatorHost.split(':');
    const testEnv = await initializeTestEnvironment({
      projectId: 'demo-dapur-pintar-test',
      firestore: { rules, host, port: Number(port) }
    });
    try {
      const uid = 'ownerUid1234567890';
      const bobUid = 'memberUid123456789';
      const alice = testEnv.authenticatedContext(uid).firestore();
      const bob = testEnv.authenticatedContext(bobUid).firestore();
      const anon = testEnv.unauthenticatedContext().firestore();
      const now = new Date().toISOString();
      const hid = 'householdtest1234567';
      const userRef = doc(alice, 'users', uid);

      // Urutan persis FirebaseService._ensureHousehold
      await assertSucceeds(setDoc(userRef, {
        displayName: 'Farras', email: 'f@example.com', photoURL: '', lastLoginAt: now
      }, { merge: true }));
      // Inilah get yang dulu selalu ditolak:
      await assertSucceeds(getDoc(userRef));
      await assertSucceeds(runTransaction(alice, async (tx) => {
        const snap = await tx.get(userRef);
        if (snap.exists() && snap.data().householdId) return snap.data().householdId;
        tx.set(doc(alice, 'households', hid), {
          name: 'Dapur Keluarga', ownerUid: uid, members: { [uid]: 'owner' },
          migratedFromLegacyId: 'usr_test', createdAt: now, updatedAt: now
        });
        tx.set(userRef, { householdId: hid, migratedFromLegacyId: 'usr_test', migratedAt: now }, { merge: true });
        return hid;
      }));
      await assertSucceeds(getDoc(doc(alice, 'households', hid)));
      for (const type of ['stok', 'log_masak', 'log_belanja']) {
        await assertSucceeds(getDoc(doc(alice, 'households', hid, 'data', type)));
        await assertSucceeds(setDoc(doc(alice, 'households', hid, 'data', type), {
          version: 2, entries: [], migratedFromLegacyId: 'usr_test',
          updatedBy: uid, syncedAt: now
        }));
      }

      // Undangan + gabung akun kedua (tanpa membaca household)
      const code = 'ABCD2345EF';
      await assertSucceeds(setDoc(doc(alice, 'invites', code), {
        householdId: hid, householdName: 'Dapur Keluarga', createdBy: uid,
        createdAt: now, expiresAtMs: Date.now() + 7 * 24 * 3600 * 1000,
        usedBy: null, usedAt: null
      }));
      const bobRef = doc(bob, 'users', bobUid);
      await assertSucceeds(setDoc(bobRef, {
        displayName: 'Bob', email: 'b@example.com', photoURL: '', lastLoginAt: now
      }, { merge: true }));
      await assertFails(getDoc(doc(bob, 'households', hid))); // belum anggota
      await assertSucceeds(runTransaction(bob, async (tx) => {
        const inviteRef = doc(bob, 'invites', code);
        const inviteSnap = await tx.get(inviteRef);
        const invite = inviteSnap.data();
        const userSnap = await tx.get(bobRef);
        if (userSnap.exists() && userSnap.data().householdId === invite.householdId) {
          return invite.householdId;
        }
        tx.update(doc(bob, 'households', invite.householdId), {
          [`members.${bobUid}`]: 'member', joinInviteCode: code, updatedAt: now
        });
        tx.update(inviteRef, { usedBy: bobUid, usedAt: now });
        tx.set(bobRef, { householdId: invite.householdId }, { merge: true });
        return invite.householdId;
      }));
      await assertSucceeds(getDoc(doc(bob, 'households', hid, 'data', 'stok')));

      // recipe_cache + penolakan
      await assertSucceeds(setDoc(doc(alice, 'recipe_cache', 'v2_nasi'), {
        slug: 'v2_nasi', recipeName: 'Nasi', imageUrl: 'data:,x', createdBy: uid, createdAt: now
      }, { merge: true }));
      await assertFails(getDoc(doc(anon, 'households', hid)));
      await assertFails(getDoc(doc(anon, 'users', uid)));
      await assertFails(getDoc(doc(bob, 'users', uid)));
    } finally {
      await testEnv.cleanup();
    }
  });
});
