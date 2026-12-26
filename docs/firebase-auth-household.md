# Firebase Auth (Google) + Household — Dapur Pintar

Status: ter-merge ke `main` (PR #1), provider Google aktif, rules transisi
terpublish, web ter-deploy. Uji live 26 Des 2026 menemukan bug provisioning:
rule `users/{uid}` menggabungkan `get` dengan validasi `request.resource.data`,
padahal pada operasi get `request.resource` bernilai null sehingga get profil
selalu ditolak dan household tidak pernah dibuat. Perbaikan ada di branch
`fix/household-provisioning`: rule get dipisah, jalur gabung undangan tidak lagi
membaca dokumen household (belum anggota = tidak boleh get), ganti akun
membuang household akun sebelumnya, dan error provisioning tampil di
Pengaturan dengan tombol Coba Lagi. Rules transisi hasil perbaikan harus
di-publish ulang agar provisioning jalan.

## Cara kerja

- **Belum login**: aplikasi berjalan seperti sebelumnya (mode lokal +
  sinkronisasi legacy `dapur_pintar_data/user_{legacyId}_{type}`).
- **Login Google** (Pengaturan > Masuk dengan Google): pengguna mendapat
  household (dapur bersama). Data tersimpan di
  `households/{householdId}/data/{stok,log_masak,log_belanja}` dan hanya bisa
  diakses anggota household menurut rules draft.
- **Login pertama**: household dibuat otomatis dan dokumen legacy
  `user_{legacyId}_stok/log_masak/log_belanja` disalin ke household
  (bila tidak ada, data lokal perangkat dipakai). Dokumen lama tidak dihapus.
  Penanda `migratedFromLegacyId` dicatat di dokumen household dan `users/{uid}`.
- **Undangan keluarga**: owner membuat kode 10 karakter sekali pakai
  (berlaku 7 hari) di Pengaturan. Anggota keluarga login Google lalu memasukkan
  kode di Pengaturan > Gabung. Satu akun punya satu household aktif; bergabung
  mengalihkan household aktif ke dapur tujuan.
- **Cache lokal** dipisah per-uid Auth (`..._auth_{uid}`) agar ganti akun di
  perangkat yang sama tidak mencampur data. Data lokal lama hanya diwariskan ke
  akun pertama yang login di perangkat tersebut.
- **Cache gambar resep**: pengguna login memakai `recipe_cache/{slug}`,
  belum login tetap jalur lama `recipe_img_{slug}` selama transisi.

## Keterbatasan yang diketahui

- Login Google di aplikasi Android (Capacitor) belum didukung karena popup
  Google tidak jalan di WebView. UI menampilkan pesan jujur dan mengarahkan ke
  versi web. Tahap berikut: plugin native (mis. @capacitor-firebase/authentication)
  + pendaftaran SHA-1/SHA-256.
- Log masak/belanja dari cloud hanya diadopsi ke lokal bila lokal kosong,
  kecuali saat baru bergabung ke household (cloud jadi sumber kebenaran).
  Penggabungan (merge) log antar-perangkat belum dilakukan.
- Household lama yang ditinggalkan saat bergabung ke dapur lain tidak dihapus
  otomatis.
- Belum ada UI ganti nama household / mengeluarkan anggota, walau rules sudah
  mengizinkan owner melakukannya.

## Urutan rollout (butuh persetujuan pemilik sebelum tiap langkah eksternal)

1. Firebase Console > Authentication: aktifkan provider Google, tambahkan
   authorized domains (domain web produksi + localhost).
2. Publish rules **transisi**: isi `firestore.rules.household` ditambah blok
   legacy yang ada di bagian bawah file tersebut (hilangkan tanda komentar).
3. Deploy web versi baru; uji login, migrasi, undangan, dan gabung dengan dua
   akun Google berbeda.
4. Rilis APK baru (mode lokal tetap jalan; login diarahkan ke web).
5. Setelah masa transisi dan pengguna termigrasi: publish rules **ketat**
   (`firestore.rules.household` tanpa blok legacy).
6. Bersihkan dokumen legacy `dapur_pintar_data/user_*` secara manual di
   Firebase Console bila sudah yakin tidak dibutuhkan.

Rollback selama transisi: publish kembali `firestore.rules` (darurat).
Dokumen legacy tidak dihapus oleh migrasi, jadi jalur lama tetap utuh.
