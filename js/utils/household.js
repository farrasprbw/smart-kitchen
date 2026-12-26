// Helper murni untuk household & kode undangan (mudah diuji tanpa Firebase)

// Alfabet tanpa karakter ambigu (0/O, 1/I/L) agar kode gampang dibacakan/diketik.
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 10; // 32^10 ≈ 2^50 kemungkinan
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // berlaku 7 hari

/**
 * Membuat kode undangan acak, mis. "K7QX2M9P4R".
 * @param {(n:number)=>Uint8Array} [randomBytes] Sumber acak (untuk tes).
 */
export function generateInviteCode(randomBytes) {
  const bytes = randomBytes
    ? randomBytes(INVITE_CODE_LENGTH)
    : crypto.getRandomValues(new Uint8Array(INVITE_CODE_LENGTH));
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

/** Menampilkan kode dengan pemisah agar mudah dibaca: "K7QX2-M9P4R". */
export function formatInviteCode(code) {
  const clean = normalizeInviteCode(code);
  if (clean.length !== INVITE_CODE_LENGTH) return clean;
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

/** Membersihkan masukan kode dari spasi/strip dan menjadikannya huruf besar. */
export function normalizeInviteCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidInviteCode(input) {
  const clean = normalizeInviteCode(input);
  if (clean.length !== INVITE_CODE_LENGTH) return false;
  return [...clean].every((ch) => INVITE_ALPHABET.includes(ch));
}

/** Undangan dianggap kedaluwarsa bila expiresAtMs sudah lewat dari sekarang. */
export function isInviteExpired(invite, nowMs = Date.now()) {
  if (!invite || typeof invite.expiresAtMs !== 'number') return true;
  return invite.expiresAtMs <= nowMs;
}
