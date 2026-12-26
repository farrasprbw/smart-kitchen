// Bottom sheet & modal manager with Theme, Export/Import, & Manual Entry
import { formatInviteCode } from '../utils/household.js';
import { escapeHtml } from '../utils/format.js';

export class ModalService {
  static open(contentOrOptions, options = {}) {
    const modalEl = document.getElementById('app-modal');
    if (!modalEl) return;

    let htmlContent = '';
    let onClose = null;
    let onOpen = null;

    if (typeof contentOrOptions === 'object' && contentOrOptions !== null && !(contentOrOptions instanceof HTMLElement)) {
      htmlContent = contentOrOptions.content || '';
      onClose = contentOrOptions.onClose || options.onClose || null;
      onOpen = contentOrOptions.onOpen || options.onOpen || null;
    } else {
      htmlContent = contentOrOptions || '';
      onClose = options.onClose || null;
      onOpen = options.onOpen || null;
    }

    modalEl.innerHTML = `
      <div id="modal-backdrop" class="fixed inset-0 bg-inverse-surface/60 backdrop-blur-sm transition-opacity duration-300"></div>
      <div class="fixed inset-x-0 bottom-0 z-10 max-w-lg mx-auto bg-surface-container-lowest rounded-t-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col transform transition-transform duration-300 ease-out translate-y-0">
        <div class="w-12 h-1.5 rounded-full bg-surface-container-highest mx-auto mt-3 mb-1"></div>
        <div class="overflow-y-auto px-5 pb-8 pt-2 flex-1">
          ${htmlContent}
        </div>
      </div>
    `;

    modalEl.classList.remove('hidden');

    const closeHandler = () => {
      ModalService.close();
      if (onClose) onClose();
    };

    modalEl.querySelector('#modal-backdrop')?.addEventListener('click', closeHandler);
    modalEl.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', closeHandler);
    });

    if (typeof onOpen === 'function') {
      try {
        onOpen();
      } catch (err) {
        console.error('Error in ModalService onOpen:', err);
      }
    }
  }

  static close() {
    const modalEl = document.getElementById('app-modal');
    if (!modalEl) return;
    modalEl.classList.add('hidden');
    modalEl.innerHTML = '';
  }

  // Preset: Settings Modal with Theme, Export/Import, and Clear Data
  static openSettings(onSave = null) {
    Promise.all([
      import('../core/storage.js'),
      import('../services/firebase.js')
    ]).then(([{ StorageService }, { FirebaseService }]) => {
      const settings = StorageService.getSettings();

      const content = `
        <div class="flex items-center justify-between pb-3 border-b border-outline-variant/30">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">settings</span>
            <h2 class="font-headline-sm text-headline-sm text-on-surface">Pengaturan Dapur Pintar</h2>
          </div>
          <button data-close-modal class="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-settings" class="mt-4 space-y-4">
          <!-- Akun Google & Household -->
          <div id="account-section" class="p-3 rounded-2xl bg-surface-container border border-outline-variant/40">
            <span class="text-xs text-on-surface-variant">Memuat status akun…</span>
          </div>

          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Nama Panggilan</label>
            <input type="text" id="setting-user-name" value="${escapeHtml(settings.userName || 'Sari')}"
              class="w-full h-11 px-3.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
          </div>



          <div class="pt-1">
            <button type="submit" class="w-full h-11 rounded-xl bg-primary text-on-primary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition shadow-sm">
              <span class="material-symbols-outlined text-[18px]">check</span>
              <span>Simpan Pengaturan</span>
            </button>
          </div>
        </form>

        <!-- Backup & Restore Data (Export / Import) -->
        <div class="pt-4 border-t border-outline-variant/30 mt-4 space-y-2">
          <label class="block text-xs font-bold text-on-surface">Cadangkan & Pulihkan Stok (JSON)</label>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" id="btn-export-data" class="h-10 px-3 rounded-xl bg-surface-container text-on-surface font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-container-high transition active:scale-95">
              <span class="material-symbols-outlined text-[18px]">download</span>
              <span>Unduh Backup</span>
            </button>
            <label class="h-10 px-3 rounded-xl bg-surface-container text-on-surface font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-container-high transition active:scale-95 cursor-pointer">
              <span class="material-symbols-outlined text-[18px]">upload</span>
              <span>Pulihkan File</span>
              <input type="file" id="input-import-data" accept=".json" class="hidden">
            </label>
          </div>
        </div>

        <!-- Informasi Hukum & Privasi -->
        <div class="pt-4 border-t border-outline-variant/30 mt-4 space-y-2">
          <label class="block text-xs font-bold text-on-surface">Informasi Hukum & Privasi</label>
          <div class="grid grid-cols-2 gap-2">
            <a href="privacy.html" class="h-10 px-3 rounded-xl bg-surface-container text-on-surface font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-container-high transition active:scale-95">
              <span class="material-symbols-outlined text-[18px] text-primary">shield</span>
              <span>Kebijakan Privasi</span>
            </a>
            <a href="terms.html" class="h-10 px-3 rounded-xl bg-surface-container text-on-surface font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-container-high transition active:scale-95">
              <span class="material-symbols-outlined text-[18px] text-primary">gavel</span>
              <span>Syarat & Ketentuan</span>
            </a>
          </div>
        </div>

        <!-- Danger Zone: Hapus Semua Data -->
        <div class="pt-4 border-t border-outline-variant/30 mt-4 space-y-2">
          <div class="flex items-center justify-between">
            <label class="block text-xs font-bold text-red-600">Hapus Semua Data</label>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800">Zona Berbahaya</span>
          </div>
          <p class="text-[11px] text-on-surface-variant">Hapus seluruh data stok bahan makanan, riwayat masak, catatan belanja, dan pengaturan dari penyimpanan native perangkat ini.</p>
          <button type="button" id="btn-reset-all-data" class="w-full h-11 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95">
            <span class="material-symbols-outlined text-[18px]">delete_forever</span>
            <span>Hapus Semua Data</span>
          </button>
        </div>
      `;

      ModalService.open(content);

      // Bagian akun Google & household (dirender async setelah status auth diketahui)
      const renderAccountSection = async () => {
        const section = document.getElementById('account-section');
        if (!section) return;
        const user = await FirebaseService.whenAuthReady();
        if (!document.getElementById('account-section')) return;

        if (!user) {
          const native = FirebaseService.isNativeCapacitor();
          section.innerHTML = `
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="material-symbols-outlined text-[18px] text-primary">person</span>
                <div>
                  <span class="text-xs font-bold text-on-surface block">Mode Lokal</span>
                  <span class="text-[10px] font-mono text-on-surface-variant">${escapeHtml(StorageService.getUserId())}</span>
                </div>
              </div>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Belum Login</span>
            </div>
            <p class="text-[11px] text-on-surface-variant mt-2 leading-relaxed">
              Masuk dengan Google agar stok tersinkron aman dan bisa berbagi dapur dengan keluarga.
              Tanpa login, aplikasi tetap bisa dipakai seperti biasa.
            </p>
            ${native ? '<p class="text-[11px] text-amber-700 mt-1">Login Google belum didukung di aplikasi Android. Silakan masuk lewat versi web Dapur Pintar.</p>' : ''}
            <button type="button" id="btn-login-google" ${native ? 'disabled' : ''}
              class="w-full h-11 mt-3 rounded-xl bg-primary text-on-primary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition shadow-sm disabled:opacity-50">
              <span class="material-symbols-outlined text-[18px]">login</span>
              <span>Masuk dengan Google</span>
            </button>
          `;
          document.getElementById('btn-login-google')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            try {
              await FirebaseService.signInWithGoogle();
              await renderAccountSection();
            } catch (err) {
              alert(err.message || 'Login Google gagal. Coba lagi ya.');
              await renderAccountSection();
            }
          });
          return;
        }

        let household = FirebaseService.getHousehold();
        let householdError = null;
        if (!household) {
          try {
            household = await FirebaseService.ensureHousehold({
              legacyId: StorageService.getUserId(),
              localData: {
                stok: StorageService.getStok(),
                log_masak: StorageService.getLogMasak(),
                log_belanja: StorageService.getLogBelanja()
              }
            });
            if (!household) {
              householdError = new Error('Dapur belum bisa disiapkan. Periksa koneksi internet lalu coba lagi.');
            }
          } catch (err) {
            console.warn('Gagal menyiapkan household:', err);
            householdError = err;
          }
        }
        if (!document.getElementById('account-section')) return;

        const roleLabel = household?.role === 'owner' ? 'Pemilik' : 'Anggota';
        section.innerHTML = `
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2 min-w-0">
              <span class="material-symbols-outlined text-[18px] text-primary">account_circle</span>
              <div class="min-w-0">
                <span class="text-xs font-bold text-on-surface block truncate">${escapeHtml(user.displayName || 'Pengguna Google')}</span>
                <span class="text-[10px] text-on-surface-variant block truncate">${escapeHtml(user.email || '')}</span>
              </div>
            </div>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">Terhubung</span>
          </div>
          <p class="text-[11px] text-on-surface-variant mt-2">
            Dapur: <strong class="text-on-surface">${escapeHtml(household?.name || 'Belum terhubung ke dapur')}</strong>
            ${household ? `· Peran: ${roleLabel}` : ''}
          </p>
          ${householdError ? `
            <div class="mt-2 p-2.5 rounded-xl bg-red-50 border border-red-200">
              <p class="text-[11px] text-red-700 leading-relaxed">
                Gagal menyiapkan dapur${householdError.code ? ` (${escapeHtml(householdError.code)})` : ''}.
                ${householdError.code === 'permission-denied'
                  ? 'Akses ditolak server. Coba lagi sebentar lagi; bila tetap gagal, hubungi pemilik dapur.'
                  : escapeHtml(householdError.message || 'Coba lagi ya.')}
              </p>
              <button type="button" id="btn-retry-household"
                class="w-full h-9 mt-2 rounded-xl bg-red-600 text-white font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition">
                <span class="material-symbols-outlined text-[16px]">refresh</span>
                <span>Coba Lagi</span>
              </button>
            </div>
          ` : ''}
          ${household?.role === 'owner' ? `
            <button type="button" id="btn-create-invite"
              class="w-full h-10 mt-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition">
              <span class="material-symbols-outlined text-[18px] text-primary">group_add</span>
              <span>Buat Kode Undangan Keluarga</span>
            </button>
            <div id="invite-result" class="text-center mt-2"></div>
          ` : ''}
          <div class="flex gap-2 mt-3">
            <input type="text" id="input-invite-code" placeholder="Kode undangan" autocomplete="off"
              class="flex-1 h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs uppercase focus:outline-none focus:ring-2 focus:ring-primary">
            <button type="button" id="btn-join-household"
              class="h-10 px-4 rounded-xl bg-primary text-on-primary font-bold text-xs active:scale-95 transition shadow-sm">Gabung</button>
          </div>
          <p class="text-[10px] text-on-surface-variant mt-1">Bergabung akan mengalihkan dapur aktifmu ke dapur keluarga tujuan kode tersebut.</p>
          <button type="button" id="btn-logout"
            class="w-full h-10 mt-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition">
            <span class="material-symbols-outlined text-[18px]">logout</span>
            <span>Keluar</span>
          </button>
        `;

        document.getElementById('btn-retry-household')?.addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          await renderAccountSection();
        });

        document.getElementById('btn-create-invite')?.addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          try {
            const { code, expiresAtMs } = await FirebaseService.createInvite();
            const resultEl = document.getElementById('invite-result');
            if (resultEl) {
              resultEl.innerHTML = `
                <span class="text-lg font-mono font-bold tracking-widest text-on-surface">${escapeHtml(formatInviteCode(code))}</span>
                <span class="block text-[10px] text-on-surface-variant">Sekali pakai · berlaku sampai ${new Date(expiresAtMs).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
              `;
            }
          } catch (err) {
            alert(err.message || 'Gagal membuat kode undangan.');
          } finally {
            e.currentTarget.disabled = false;
          }
        });

        document.getElementById('btn-join-household')?.addEventListener('click', async (e) => {
          const code = document.getElementById('input-invite-code')?.value || '';
          e.currentTarget.disabled = true;
          try {
            const joined = await FirebaseService.joinHousehold(code);
            await StorageService.refreshAfterHouseholdChange();
            alert(`Berhasil bergabung ke dapur "${joined?.name || 'keluarga'}". Stok dan catatan sekarang mengikuti dapur tersebut.`);
            await renderAccountSection();
          } catch (err) {
            alert(err.message || 'Gagal bergabung. Periksa lagi kode undangannya.');
          } finally {
            e.currentTarget.disabled = false;
          }
        });

        document.getElementById('btn-logout')?.addEventListener('click', async () => {
          try {
            await FirebaseService.signOutUser();
          } catch (err) {
            alert(err.message || 'Gagal keluar. Coba lagi ya.');
          }
          await renderAccountSection();
        });
      };
      renderAccountSection();

      // Submit Settings Form
      document.getElementById('form-settings')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const userName = document.getElementById('setting-user-name').value.trim() || 'Sari';
        StorageService.saveSettings({
          ...settings,
          userName
        });

        ModalService.close();
        if (onSave) onSave({ ...settings, userName });
      });

      // Export JSON
      document.getElementById('btn-export-data')?.addEventListener('click', () => {
        const backupData = {
          stok: StorageService.getStok(),
          logMasak: StorageService.getLogMasak(),
          logBelanja: StorageService.getLogBelanja(),
          settings: StorageService.getSettings(),
          exportedAt: new Date().toISOString()
        };
        const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backupData, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute('href', dataStr);
        downloadAnchor.setAttribute('download', `dapur_pintar_backup_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
      });

      // Import JSON
      document.getElementById('input-import-data')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          try {
            const imported = JSON.parse(event.target.result);
            if (imported.stok) StorageService.saveStok(imported.stok);
            if (imported.logMasak) StorageService.set(CONFIG.STORAGE_KEYS.LOG_MASAK, imported.logMasak);
            if (imported.logBelanja) StorageService.set(CONFIG.STORAGE_KEYS.LOG_BELANJA, imported.logBelanja);
            alert('Data berhasil dipulihkan dari file backup!');
            window.location.reload();
          } catch (err) {
            alert('File backup tidak valid: ' + err.message);
          }
        };
        reader.readAsText(file);
      });

      // Hapus Semua Data dengan Konfirmasi Ganda (Double Confirmation Flow)
      document.getElementById('btn-reset-all-data')?.addEventListener('click', () => {
        ModalService.close();
        setTimeout(() => {
          // Konfirmasi 1 dari 2
          ModalService.open(`
            <div class="py-5 text-center flex flex-col items-center">
              <div class="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <span class="material-symbols-outlined text-[32px]">warning</span>
              </div>
              <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 mt-3">Langkah 1 dari 2</span>
              <h3 class="font-headline-sm text-sm font-bold text-slate-800 mt-2">Hapus Semua Data Aplikasi?</h3>
              <p class="text-xs text-slate-500 mt-1.5 max-w-xs leading-relaxed">
                Tindakan ini akan mengosongkan seluruh stok kulkas, bumbu dapur, log masak, log belanja, serta mereset profil ke kondisi awal.
              </p>
              <div class="flex gap-2 w-full mt-6">
                <button data-close-modal class="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold active:scale-95 transition">Batal</button>
                <button id="btn-next-wipe-confirm" class="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold active:scale-95 transition shadow-sm">
                  Lanjut Hapus &rarr;
                </button>
              </div>
            </div>
          `);

          document.getElementById('btn-next-wipe-confirm')?.addEventListener('click', () => {
            ModalService.close();
            setTimeout(() => {
              // Konfirmasi 2 dari 2 (Final Warning)
              ModalService.open(`
                <div class="py-5 text-center flex flex-col items-center">
                  <div class="w-16 h-16 rounded-3xl bg-red-100 text-red-600 flex items-center justify-center animate-pulse">
                    <span class="material-symbols-outlined text-[36px]">delete_forever</span>
                  </div>
                  <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 mt-3">Konfirmasi Terakhir (2 dari 2)</span>
                  <h3 class="font-headline-sm text-base font-bold text-red-700 mt-2">PERINGATAN PERMANEN</h3>
                  <p class="text-xs text-slate-600 mt-1.5 max-w-xs leading-relaxed">
                    Data yang dihapus dari penyimpanan native <strong>tidak dapat dipulihkan kembali</strong>. Apakah Anda benar-benar yakin ingin menghapus permanen sekarang?
                  </p>
                  <div class="flex flex-col gap-2 w-full mt-6">
                    <button id="btn-final-wipe-action" class="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold active:scale-95 transition shadow-md flex items-center justify-center gap-1.5">
                      <span class="material-symbols-outlined text-[18px]">delete_sweep</span>
                      <span>Ya, Hapus Semua Data Sekarang</span>
                    </button>
                    <button data-close-modal class="w-full py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold active:scale-95 transition">
                      Batalkan Penghapusan
                    </button>
                  </div>
                </div>
              `);

              document.getElementById('btn-final-wipe-action')?.addEventListener('click', async () => {
                await StorageService.clearAllData();
                ModalService.close();
                alert('Semua data berhasil dibersihkan dari perangkat.');
                window.location.hash = '#beranda';
                window.location.reload();
              });
            }, 150);
          });
        }, 150);
      });
    });
  }

  // Preset: Tambah Bahan Manual Modal
  static openAddManualItem(defaultSection = 'kulkas', onSave = null) {
    const content = `
      <div class="flex items-center justify-between pb-3 border-b border-outline-variant/30">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-primary text-[24px]">add_circle</span>
          <h2 class="font-headline-sm text-headline-sm text-on-surface">Tambah Bahan Manual</h2>
        </div>
        <button data-close-modal class="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high">
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>

      <form id="form-add-item" class="mt-4 space-y-3.5">
        <div>
          <label class="block text-xs font-bold text-on-surface mb-1">Nama Bahan *</label>
          <input type="text" id="manual-nama" required placeholder="Misal: Brokoli, Keju Cheddar, Bawang Bombay"
            class="w-full h-11 px-3.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Jumlah</label>
            <input type="number" id="manual-jumlah" value="1" min="0.1" step="any"
              class="w-full h-11 px-3.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Satuan</label>
            <select id="manual-satuan" class="w-full h-11 px-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
              <option value="buah">buah</option>
              <option value="butir">butir</option>
              <option value="ikat">ikat</option>
              <option value="bungkus">bungkus</option>
              <option value="potong">potong</option>
              <option value="liter">liter</option>
              <option value="gram">gram</option>
              <option value="kg">kg</option>
              <option value="botol">botol</option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Lokasi Simpan</label>
            <select id="manual-lokasi" class="w-full h-11 px-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
              <option value="kulkas" ${defaultSection === 'kulkas' ? 'selected' : ''}>Kulkas Utama</option>
              <option value="freezer">Freezer</option>
              <option value="pintu_kulkas">Pintu Kulkas</option>
              <option value="dapur" ${defaultSection === 'dapur' ? 'selected' : ''}>Dapur Kering</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Kategori</label>
            <select id="manual-kategori" class="w-full h-11 px-3 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
              <option value="sayur">Sayur</option>
              <option value="protein">Protein</option>
              <option value="buah">Buah</option>
              <option value="bumbu_dasar">Bumbu</option>
              <option value="bahan_kering">Bahan Kering</option>
              <option value="minuman">Minuman</option>
              <option value="lainnya">Lainnya</option>
            </select>
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-on-surface mb-1">Catatan (opsional)</label>
          <input type="text" id="manual-catatan" placeholder="Misal: Beli di pasar pagi, segera olah"
            class="w-full h-11 px-3.5 rounded-xl bg-surface-container border border-outline-variant text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary">
        </div>

        <div class="pt-2">
          <button type="submit" class="w-full h-11 rounded-xl bg-primary text-on-primary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition shadow-sm">
            <span class="material-symbols-outlined text-[18px]">add</span>
            <span>Simpan Bahan</span>
          </button>
        </div>
      </form>
    `;

    ModalService.open(content);

    document.getElementById('form-add-item')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const nama = document.getElementById('manual-nama').value.trim();
      const jumlah = parseFloat(document.getElementById('manual-jumlah').value) || 1;
      const satuan = document.getElementById('manual-satuan').value;
      const lokasi = document.getElementById('manual-lokasi').value;
      const kategori = document.getElementById('manual-kategori').value;
      const catatan = document.getElementById('manual-catatan').value.trim();

      const item = {
        nama,
        jumlah,
        satuan,
        lokasi,
        kategori,
        catatan,
        yakin: true,
        confidence: 100,
        status: 'Segar',
        statusClass: 'bg-primary-container/15 text-primary-container'
      };

      ModalService.close();
      if (onSave) onSave(item, lokasi === 'dapur' ? 'dapur' : 'kulkas');
    });
  }
}
