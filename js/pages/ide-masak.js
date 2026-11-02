// Ide Masak (Recipe Recommendation) Page

import { StorageService } from '../core/storage.js';
import { GeminiService } from '../services/gemini.js';
import { buildPromptRekomendasiMasak } from '../utils/prompts.js';
import { renderHeader } from '../components/header.js';
import { showToast } from '../components/toast.js';
import { ModalService } from '../components/modal.js';
import { openRecipeDetailModal as openRecipeDetailModalComponent, confirmCookingModal } from '../components/recipe-modal.js';
import { store } from '../core/state.js';
import { escapeHtml } from '../utils/format.js';

let isGeneratingRecipes = false;
let isFetchingMore = false;
let selectedCategoryFilter = 'semua';
let selectedFokusBahan = '';
const BATCH_SIZE = 3;
let displayedCount = 3;

const CULINARY_IMAGE_MAP = [
  // 1. Rujak & Buah Segar (Prioritas tinggi untuk olahan buah seperti mangga, rujak, asinan)
  {
    category: 'rujak_buah',
    keywords: ['rujak', 'mangga', 'buah', 'asinan', 'salad buah', 'mango', 'fruit', 'pisang', 'pepaya', 'nanas', 'apel', 'manisan', 'es buah'],
    url: 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=600&auto=format&fit=crop&q=80'
  },
  // 2. Minuman & Jus Buah
  {
    category: 'minuman_dessert',
    keywords: ['jus', 'juice', 'smoothie', 'es ', 'minuman', 'dessert', 'puding', 'wedang'],
    url: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=600&auto=format&fit=crop&q=80'
  },
  // 3. Nasi / Fried Rice
  {
    category: 'nasi_goreng',
    keywords: ['nasi', 'nasi goreng', 'rice'],
    url: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=600&auto=format&fit=crop&q=80'
  },
  // 4. Mie / Bihun / Kwetiau
  {
    category: 'mie_goreng',
    keywords: ['mie', 'mi ', 'bihun', 'kwetiau', 'noodle', 'pasta', 'spaghetti', 'ramen'],
    url: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?w=600&auto=format&fit=crop&q=80'
  },
  // 5. Sup / Soto / Kuah
  {
    category: 'soto_sup',
    keywords: ['sup', 'sop', 'soto', 'kuah', 'sayur asem', 'sayur lodeh', 'rawon', 'bakso', 'gulai', 'kari', 'kaldu'],
    url: 'https://images.unsplash.com/photo-1547592166-23ac45744acd?w=600&auto=format&fit=crop&q=80'
  },
  // 6. Ayam & Unggas
  {
    category: 'ayam_goreng',
    keywords: ['ayam', 'chicken', 'unggas', 'bebek'],
    url: 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?w=600&auto=format&fit=crop&q=80'
  },
  // 7. Daging Sapi & Kambing
  {
    category: 'daging_sapi',
    keywords: ['daging', 'sapi', 'rendang', 'steak', 'beef', 'kambing', 'semur', 'bistik'],
    url: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80'
  },
  // 8. Ikan & Seafood
  {
    category: 'ikan_seafood',
    keywords: ['ikan', 'fish', 'seafood', 'udang', 'cumi', 'tongkol', 'gurame', 'lele', 'nila', 'salmon', 'tenggiri'],
    url: 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?w=600&auto=format&fit=crop&q=80'
  },
  // 9. Telur
  {
    category: 'telur_dadar',
    keywords: ['telur', 'dadar', 'ceplok', 'balado telur', 'egg', 'omelet', 'orik'],
    url: 'https://images.unsplash.com/photo-1525351484163-7529414344d8?w=600&auto=format&fit=crop&q=80'
  },
  // 10. Tahu & Tempe
  {
    category: 'tahu_tempe',
    keywords: ['tahu', 'tempe', 'tofu'],
    url: 'https://images.unsplash.com/photo-1511690656952-34342bb7c2f2?w=600&auto=format&fit=crop&q=80'
  },
  // 11. Sambal & Pedas
  {
    category: 'sambal',
    keywords: ['sambal', 'pedas', 'rica', 'balado', 'chili', 'saus'],
    url: 'https://images.unsplash.com/photo-1628294895950-9805252327bc?w=600&auto=format&fit=crop&q=80'
  },
  // 12. Tumis Sayur & Sayuran Hijau
  {
    category: 'tumis_sayur',
    keywords: ['tumis', 'cah', 'kangkung', 'sawi', 'bayam', 'capcay', 'sayur', 'salad', 'buncis', 'tauge', 'terong', 'brokoli'],
    url: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=600&auto=format&fit=crop&q=80'
  }
];

const DEFAULT_RECIPE_IMAGE = 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&auto=format&fit=crop&q=80';

export function getRecipeImage(nama = '', kataKunci = '') {
  const nameStr = (nama || '').toLowerCase();
  const keyStr = (kataKunci || '').toLowerCase();

  // 1. Cek nama masakan terlebih dahulu (paling spesifik, misal "Rujak Mangga")
  for (const item of CULINARY_IMAGE_MAP) {
    if (item.keywords.some(kw => nameStr.includes(kw))) {
      return item.url;
    }
  }

  // 2. Cek kategori visual eksplisit (misal: "rujak_buah", "tumis_sayur")
  if (keyStr) {
    const directCat = CULINARY_IMAGE_MAP.find(item => item.category === keyStr);
    if (directCat) return directCat.url;

    for (const item of CULINARY_IMAGE_MAP) {
      if (item.keywords.some(kw => keyStr.includes(kw))) {
        return item.url;
      }
    }
  }

  return DEFAULT_RECIPE_IMAGE;
}

export function renderIdeMasakPage() {
  const mainEl = document.getElementById('app-main');
  if (!mainEl) return;

  const settings = StorageService.getSettings();
  const userName = settings?.userName || 'Sari';

  renderHeader({
    type: 'tab',
    title: 'Ide Masak',
    subtitle: `Halo, ${userName}`
  });

  const stokData = StorageService.getStok();
  const kulkasItems = stokData.kulkas || [];
  const dapurItems = stokData.dapur || [];
  const allStok = [...kulkasItems, ...dapurItems];
  const totalBahan = allStok.length;

  // Identify expiring or critical items
  const expiringItems = kulkasItems.filter(i =>
    (i.status && (i.status.includes('Layu') || i.status.includes('Sisa') || i.status.includes('Olah'))) ||
    (i.catatan && (i.catatan.includes('layu') || i.catatan.includes('kering')))
  );

  let currentRecipes = store.getState().generatedRecipes || [];
  let activeSelectedRecipe = null;

  // Pastikan displayedCount minimal BATCH_SIZE
  if (displayedCount < BATCH_SIZE) displayedCount = BATCH_SIZE;

  function renderContent() {
    const visibleRecipes = currentRecipes.slice(0, displayedCount);
    const hasMoreInPool = displayedCount < currentRecipes.length;

    mainEl.innerHTML = `
      <div class="page-enter flex flex-col w-full max-w-md md:max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-32 gap-5">

        <!-- Kitchen Pantry Status & Zero Waste Indicator -->
        <section class="bg-surface-container-lowest rounded-2xl p-4 shadow-sm border border-slate-100 space-y-3 relative overflow-hidden">
          <div class="absolute -right-6 -bottom-6 w-24 h-24 bg-primary-fixed/30 rounded-full blur-2xl pointer-events-none"></div>

          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1.5 text-primary">
              <span class="material-symbols-outlined text-[20px]" style="font-variation-settings: 'FILL' 1;">inventory_2</span>
              <span class="text-[11px] font-bold uppercase tracking-wide">Penyelamat Dapur Pintar</span>
            </div>
            <span class="text-xs ${totalBahan > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'} px-2.5 py-0.5 rounded-full font-bold">
              ${totalBahan} Bahan Siap Pakai
            </span>
          </div>

          <div class="space-y-0.5">
            <h2 class="text-sm font-bold text-slate-900 leading-snug">
              ${totalBahan > 0 ? `Dianalisis dari ${totalBahan} bahan di kulkas & dapurmu` : 'Belum Ada Stok Bahan'}
            </h2>
            <p class="text-xs text-slate-500 leading-relaxed">
              ${totalBahan > 0
        ? `${userName}, mari olah bahan yang butuh perhatian hari ini agar tetap lezat & bebas sampah makanan.`
        : 'Pindai kulkas atau tambah bahan terlebih dahulu untuk membuat ide menu otomatis.'
      }
            </p>
          </div>

          <!-- Zero Waste Rescue Highlight Chip -->
          <div class="bg-amber-50/90 text-amber-900 border border-amber-200/70 rounded-xl p-3 flex items-start gap-2.5 transition active:scale-[0.99]">
            <span class="material-symbols-outlined text-amber-600 text-[20px] flex-shrink-0 mt-0.5" style="font-variation-settings: 'FILL' 1;">eco</span>
            <div class="flex-1 min-w-0">
              <span class="text-xs block font-bold text-amber-950">💡 Status Kesegaran Stok:</span>
              <span class="text-xs text-amber-900/90 leading-relaxed">
                ${expiringItems.length > 0
        ? `Prioritas olah <strong>${expiringItems.map(i => i.nama).slice(0, 2).join(' & ')}</strong> sebelum kesegarannya hilang.`
        : (totalBahan > 0
          ? 'Semua bahan dalam kondisi prima. Rekomendasi disusun berdasarkan variasi nutrisi seimbang.'
          : 'Inventaris kosong. Tambahkan bahan untuk memantau masa simpan dan kesegaran.')
      }
              </span>
            </div>
          </div>
        </section>

        <!-- Recipes Section Header -->
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-base font-bold text-slate-900">Rekomendasi Menu</h2>
            <p class="text-[11px] text-slate-500">Disesuaikan dengan stok nyata saat ini</p>
          </div>
          ${currentRecipes.length > 0 ? `
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                Tampil ${visibleRecipes.length} dari ${currentRecipes.length}
              </span>
              <button id="btn-regenerate-filtered" title="Racik Ulang Menu Sesuai Preferensi" class="h-7 px-2.5 rounded-lg bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-bold text-[11px] flex items-center gap-1 border border-emerald-200 active:scale-95 transition">
                <span class="material-symbols-outlined text-[14px]">refresh</span>
                <span>Racik Ulang</span>
              </button>
            </div>
          ` : ''}
        </div>

        <!-- Filter Preferensi & Fokus Bahan Bar -->
        <div class="bg-white rounded-2xl p-3 border border-slate-100 shadow-xs space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-emerald-800 text-[18px]">tune</span>
              <span>Preferensi Menu:</span>
            </span>
            ${selectedCategoryFilter !== 'semua' || selectedFokusBahan ? `
              <button id="btn-reset-filter" class="text-[11px] font-semibold text-emerald-800 hover:underline">Reset</button>
            ` : ''}
          </div>

          <!-- Category Chips -->
          <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
            ${[
              { id: 'semua', label: '✨ Semua' },
              { id: 'makanan', label: '🍽️ Makanan Utama' },
              { id: 'kuah', label: '🍲 Sup & Kuah' },
              { id: 'minuman', label: '🥤 Minuman' },
              { id: 'camilan', label: '🍰 Camilan' }
            ].map(cat => `
              <button type="button" data-category="${cat.id}" class="category-chip shrink-0 px-3 py-1.5 rounded-full font-bold transition active:scale-95 ${
                selectedCategoryFilter === cat.id
                  ? 'bg-emerald-800 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }">
                ${cat.label}
              </button>
            `).join('')}
          </div>

          <!-- Focus Ingredient Selection -->
          ${allStok.length > 0 ? `
            <div class="pt-0.5 flex items-center gap-2 border-t border-slate-50">
              <label for="select-fokus-bahan" class="text-[11px] font-semibold text-slate-500 shrink-0">Bahan Wajib:</label>
              <select id="select-fokus-bahan" class="flex-1 bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary">
                <option value="">Gunakan bahan secara bebas</option>
                ${allStok.map(b => `<option value="${escapeHtml(b.nama)}" ${selectedFokusBahan === b.nama ? 'selected' : ''}>Wajib olah: ${escapeHtml(b.nama)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
        </div>

        <!-- Recipe Content / Empty State -->
        ${currentRecipes.length === 0 ? `
          <div class="bg-surface-container-lowest rounded-3xl p-6 text-center border border-slate-100 shadow-sm space-y-4">
            <div class="w-16 h-16 rounded-full ${totalBahan > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-400'} flex items-center justify-center mx-auto">
              <span class="material-symbols-outlined text-[32px]">${totalBahan > 0 ? 'skillet' : 'kitchen'}</span>
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-900">
                ${totalBahan > 0 ? 'Siap Meracik Ide Menu Lezat?' : 'Stok Bahan Belum Tersedia'}
              </h3>
              <p class="text-xs text-slate-500 mt-1 leading-relaxed max-w-xs mx-auto">
                ${totalBahan > 0
          ? `Ada ${totalBahan} bahan di kulkasmu. Tekan tombol di bawah untuk membuat rekomendasi menu praktis sesuai stok saat ini.`
          : 'Pindai kulkas dengan kamera atau tambahkan bahan secara manual untuk mendapatkan resep otomatis.'
        }
              </p>
            </div>
            ${totalBahan > 0 ? `
              <!-- Satu Tombol Utama / Primary Button Tanpa Redundansi -->
              <button id="btn-primary-generate" ${isGeneratingRecipes ? 'disabled' : ''} class="w-full h-12 rounded-xl bg-primary text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md hover:bg-emerald-800 active:scale-95 transition ${isGeneratingRecipes ? 'opacity-70 cursor-not-allowed' : ''}">
                ${isGeneratingRecipes
            ? `<span class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span><span>⏳ Meracik menu...</span>`
            : `<span class="material-symbols-outlined text-[18px]">auto_awesome</span><span>Buat Rekomendasi Menu</span>`
          }
              </button>
            ` : `
              <div class="flex items-center gap-2 pt-1">
                <a href="#pindai" class="flex-1 h-11 rounded-xl bg-primary text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition">
                  <span class="material-symbols-outlined text-[18px]">photo_camera</span>
                  <span>Pindai Kulkas</span>
                </a>
                <a href="#beranda" class="flex-1 h-11 rounded-xl bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition">
                  <span class="material-symbols-outlined text-[18px]">inventory_2</span>
                  <span>Input Stok</span>
                </a>
              </div>
            `}
          </div>
        ` : `
          <!-- Recipe List (Infinite Scroll Cards Container) -->
          <div id="recipe-cards-container" class="space-y-4">
            <!-- Hero Card (Kartu Pertama) -->
            ${renderHeroCard(visibleRecipes[0])}

            <!-- Compact Cards (Kartu Berikutnya) -->
            ${visibleRecipes.length > 1 ? `
              <div class="space-y-3 pt-1">
                <h3 class="text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">Alternatif Menu Lain</h3>
                <div id="compact-cards-wrapper" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  ${visibleRecipes.slice(1).map(r => renderCompactCard(r)).join('')}
                </div>
              </div>
            ` : ''}
          </div>

          <!-- Scroll Indicator / Action Section -->
          <div id="infinite-scroll-dock" class="pt-2 flex flex-col items-center gap-2 text-center">
            ${hasMoreInPool ? `
              <div class="py-3 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400 animate-pulse">
                <span class="material-symbols-outlined text-[18px]">arrow_downward</span>
                <span>Gulir ke bawah untuk melihat menu lainnya...</span>
              </div>
            ` : `
              <!-- Semua rekomendasi habis -> Munculkan Tombol 'Cari Rekomendasi Lainnya' -->
              <div class="w-full bg-surface-container-low rounded-2xl p-4 border border-outline-variant/30 flex flex-col items-center gap-2 shadow-xs">
                <p class="text-xs text-slate-600 font-medium">Semua menu rekomendasi telah ditampilkan.</p>
                <button id="btn-fetch-more-recipes" ${isFetchingMore ? 'disabled' : ''} class="w-full h-11 rounded-xl bg-primary text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md hover:bg-emerald-800 active:scale-95 transition ${isFetchingMore ? 'opacity-70 cursor-not-allowed' : ''}">
                  ${isFetchingMore
        ? `<span class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span><span>⏳ Meracik menu baru lainnya...</span>`
        : `<span class="material-symbols-outlined text-[18px]">auto_awesome</span><span>Cari Rekomendasi Lainnya</span>`
      }
                </button>
                <span class="text-[10px] text-slate-400">Sistem akan meracik menu baru tanpa duplikat dengan menu di atas.</span>
              </div>
            `}
          </div>
        `}

      </div>

      <!-- Floating Cooking Dock (Compact, Safe-Area Aware, & Dismissible) -->
      ${activeSelectedRecipe ? `
        <div id="cooking-dock" class="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-40 bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-2xl p-2.5 sm:p-3 shadow-xl max-w-md w-auto">
          <div class="flex items-center justify-between gap-2.5 min-w-0">
            <div class="min-w-0 flex-1">
              <span class="text-[9px] font-bold text-emerald-800 uppercase tracking-wider block">Menu Terpilih</span>
              <h4 id="dock-recipe-title" class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">${activeSelectedRecipe.nama}</h4>
              <p class="text-[10px] text-slate-500 truncate mt-0.5">
                Bahan: ${(activeSelectedRecipe.bahan_terpakai || []).map(b => `${b.nama}`).join(', ')}
              </p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button id="btn-dock-cook" type="button" class="h-9 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs flex items-center gap-1 shadow-sm active:scale-95 transition shrink-0 cursor-pointer">
                <span class="material-symbols-outlined text-[16px]">skillet</span>
                <span>Sudah Masak 🍳</span>
              </button>
              <button id="btn-dock-close" type="button" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition shrink-0 cursor-pointer" title="Sembunyikan">
                <span class="material-symbols-outlined text-[16px]">close</span>
              </button>
            </div>
          </div>
        </div>
      ` : ''}
    `;

    setupEvents();
  }

  function renderHeroCard(recipe) {
    if (!recipe) return '';
    return `
      <div class="bg-white rounded-3xl overflow-hidden border border-slate-100 shadow-md hover:border-slate-200 hover:shadow-lg transition group cursor-pointer recipe-card" data-recipe-id="${recipe.id}">
        <div class="relative w-full h-44 overflow-hidden bg-slate-900">
          <img src="${recipe.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&auto=format&fit=crop&q=80'}"
            alt="${recipe.nama}" class="w-full h-full object-cover">
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-black/30"></div>

          <!-- Badges on Image -->
          <div class="absolute top-3 inset-x-3 flex items-center justify-between">
            <span class="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold backdrop-blur-md shadow-sm">
              ${recipe.badge || '100% Cocok'}
            </span>
            <span class="px-2.5 py-1 rounded-full bg-black/60 text-white text-[10px] font-bold backdrop-blur-md">
              ${recipe.waktu_masak || '15 Menit'} • ${recipe.tingkat_kesulitan || 'Mudah'}
            </span>
          </div>

          <div class="absolute bottom-3 inset-x-3 text-white">
            <h3 class="text-lg font-bold leading-tight drop-shadow-sm">${escapeHtml(recipe.nama)}</h3>
            <p class="text-xs text-white/90 line-clamp-1 mt-0.5">${escapeHtml(recipe.alasan)}</p>
          </div>
        </div>

        <div class="p-4 space-y-3">
          <!-- Ingredients Chips -->
          <div>
            <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Bahan dari Stok:</span>
            <div class="flex flex-wrap gap-1.5">
              ${(recipe.bahan_terpakai || []).map(b => `
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200/60 text-emerald-800 text-xs font-semibold">
                  <span class="material-symbols-outlined text-[14px]">check</span>
                  ${b.nama} (${b.jumlah} ${b.satuan})
                </span>
              `).join('')}
              ${(recipe.bahan_bumbu || []).slice(0, 3).map(b => {
                const bumbuName = typeof b === 'object' && b !== null ? `${b.nama}${b.takaran ? ` (${b.takaran})` : ''}` : b;
                return `
                <span class="inline-flex items-center px-2 py-1 rounded-lg bg-slate-50 text-slate-600 text-[11px] font-medium">
                  + ${bumbuName}
                </span>
                `;
              }).join('')}
            </div>
          </div>

          <!-- 3-Step Preview -->
          <div class="bg-slate-50 rounded-xl p-3 space-y-1.5 text-xs text-slate-700">
            <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Langkah Singkat:</span>
            <ol class="list-decimal list-inside space-y-1 text-slate-600 text-[11px] leading-relaxed">
              ${(recipe.langkah || []).slice(0, 3).map(step => `
                <li class="line-clamp-2">${step}</li>
              `).join('')}
            </ol>
          </div>

          <div class="pt-1 flex items-center gap-2">
            <button class="btn-select-recipe flex-1 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95" data-id="${recipe.id}">
              <span class="material-symbols-outlined text-[18px]">visibility</span>
              <span>Lihat Detail Langkah</span>
            </button>
            <button class="btn-quick-cook h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5 transition active:scale-95 shadow-sm" data-id="${recipe.id}">
              <span class="material-symbols-outlined text-[18px]">done</span>
              <span>Pilih Menu</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderCompactCard(recipe) {
    if (!recipe) return '';
    return `
      <div class="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm hover:border-slate-200 hover:shadow-md transition flex items-start gap-3 group cursor-pointer recipe-card" data-recipe-id="${recipe.id}">
        <div class="w-20 h-20 rounded-xl bg-slate-100 overflow-hidden flex-shrink-0 relative">
          <img src="${recipe.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=80'}"
            alt="${recipe.nama}" class="w-full h-full object-cover">
        </div>

        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="text-[10px] font-bold px-1.5 py-0.2 rounded ${recipe.badgeClass || 'bg-emerald-100 text-emerald-800'}">
              ${recipe.badge || 'Cocok'}
            </span>
            <span class="text-[11px] text-slate-400">• ${recipe.waktu_masak || '15 Menit'}</span>
          </div>

          <h4 class="text-xs font-bold text-slate-900 mt-1 truncate">${recipe.nama}</h4>
          <p class="text-[11px] text-slate-500 line-clamp-1 mt-0.5">${recipe.alasan}</p>

          <div class="mt-2 flex items-center justify-between">
            <span class="text-[10px] text-slate-500 truncate">
              ${(recipe.bahan_terpakai || []).map(b => b.nama).join(', ')}
            </span>
            <button class="btn-select-recipe text-xs font-bold text-emerald-700 hover:text-emerald-800 ml-2 flex-shrink-0" data-id="${recipe.id}">
              Detail →
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function setupEvents() {
    // Click card anywhere opens detail modal
    mainEl.querySelectorAll('.recipe-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-quick-cook')) return;
        const id = card.getAttribute('data-recipe-id');
        const recipe = currentRecipes.find(r => r.id === id);
        if (recipe) {
          activeSelectedRecipe = recipe;
          updateDockUI();
          openRecipeDetailModal(recipe);
        }
      });
    });

    // Select recipe buttons
    mainEl.querySelectorAll('.btn-select-recipe').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.currentTarget.getAttribute('data-id');
        const recipe = currentRecipes.find(r => r.id === id);
        if (recipe) {
          activeSelectedRecipe = recipe;
          updateDockUI();
          openRecipeDetailModal(recipe);
        }
      });
    });

    // Quick cook / select menu
    mainEl.querySelectorAll('.btn-quick-cook').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.currentTarget.getAttribute('data-id');
        const recipe = currentRecipes.find(r => r.id === id);
        if (recipe) {
          activeSelectedRecipe = recipe;
          updateDockUI();
          showToast(`Menu terpilih: ${recipe.nama}`, 'success');
        }
      });
    });

    // Category chips selection
    mainEl.querySelectorAll('.category-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-category');
        if (selectedCategoryFilter !== cat) {
          selectedCategoryFilter = cat;
          renderContent();
        }
      });
    });

    // Focus ingredient selection
    document.getElementById('select-fokus-bahan')?.addEventListener('change', (e) => {
      selectedFokusBahan = e.target.value;
      renderContent();
    });

    // Reset filter button
    document.getElementById('btn-reset-filter')?.addEventListener('click', () => {
      selectedCategoryFilter = 'semua';
      selectedFokusBahan = '';
      renderContent();
    });

    // Helper function to trigger recipe generation
    const handleGenerateRecipes = async () => {
      if (totalBahan === 0) {
        showToast('Stok bahan kosong. Tambahkan atau pindai bahan terlebih dahulu.', 'warning');
        return;
      }

      if (isGeneratingRecipes) return;

      if (!navigator.onLine) {
        showToast('Kamu sedang offline. Meracik menu memerlukan koneksi internet.', 'warning', 4000);
        return;
      }

      isGeneratingRecipes = true;
      renderContent();

      const filterDesc = selectedCategoryFilter !== 'semua' ? `kategori ${selectedCategoryFilter}` : 'semua kategori';
      const fokusDesc = selectedFokusBahan ? ` (Fokus: ${selectedFokusBahan})` : '';

      ModalService.open(`
        <div class="py-3 flex flex-col items-center text-center relative">
          <div class="w-full flex justify-end">
            <button data-close-modal class="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition">
              <span class="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div class="w-16 h-16 rounded-3xl bg-primary text-on-primary flex items-center justify-center animate-bounce shadow-lg mt-1">
            <span class="material-symbols-outlined text-[36px]">restaurant_menu</span>
          </div>

          <h3 class="font-headline-sm text-base font-bold text-on-surface mt-4">⏳ Meracik menu...</h3>
          <p class="text-xs text-on-surface-variant max-w-xs mt-1.5 leading-relaxed">
            Menyesuaikan stok ${totalBahan} bahan untuk ${filterDesc}${fokusDesc}.
          </p>

          <div class="w-full mt-6 flex flex-col gap-2">
            <button data-close-modal type="button" class="w-full h-11 rounded-xl bg-surface-container text-on-surface font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-container-high active:scale-95 transition">
              <span class="material-symbols-outlined text-[16px]">visibility_off</span>
              <span>Lanjut Menjelajah (Tutup Modal)</span>
            </button>
          </div>
        </div>
      `, {
        onClose: () => {
          if (isGeneratingRecipes) {
            showToast('Chef tetap meracik menu di latar belakang...', 'info', 2500);
          }
        }
      });

      try {
        const prompt = buildPromptRekomendasiMasak(allStok, [], {
          kategori: selectedCategoryFilter,
          fokusBahan: selectedFokusBahan
        });
        const result = await GeminiService.generateRecipes(prompt, true);

        ModalService.close();
        isGeneratingRecipes = false;

        if (result.rekomendasi && result.rekomendasi.length > 0) {
          const mappedRecipes = await Promise.all(result.rekomendasi.map(async (r, idx) => {
            const fallbackImg = getRecipeImage(r.nama, r.kategori_visual || r.kata_kunci_gambar);
            let finalImg = fallbackImg;
            try {
              finalImg = await GeminiService.getOrGenerateRecipeImage(r.nama, r.kategori_visual, fallbackImg);
            } catch (imgErr) {
              console.warn('Image resolution error, using fallback:', imgErr);
            }

            return {
              id: `resep-${Date.now()}-${idx + 1}`,
              nama: r.nama,
              isHero: idx === 0,
              badge: r.badge || (idx === 0 ? '100% Cocok' : 'Rekomendasi Cepat'),
              badgeClass: 'bg-emerald-100 text-emerald-800',
              waktu_masak: r.waktu_masak || '15 Menit',
              tingkat_kesulitan: r.tingkat_kesulitan || 'Mudah',
              porsi: r.porsi || '2 Porsi',
              image: finalImg,
              alasan: r.alasan || 'Dibuat khusus dari bahan yang tersedia.',
              bahan_terpakai: r.bahan_terpakai || [],
              bahan_bumbu: r.bahan_bumbu || [{ nama: 'Garam', takaran: 'Secukupnya' }, { nama: 'Minyak goreng', takaran: '2 sdm' }],
              langkah: r.langkah || ['Siapkan bahan', 'Masak hingga matang', 'Sajikan hangat'],
              tips: r.tips || 'Sajikan selagi hangat.'
            };
          }));

          currentRecipes = mappedRecipes;
          activeSelectedRecipe = currentRecipes[0];
          displayedCount = BATCH_SIZE;
          store.setState({ generatedRecipes: currentRecipes });
          showToast('🎉 Rekomendasi menu berhasil diracik!', 'success');
          if (store.getState().activeTab === 'ide-masak') {
            renderContent();
          }
        } else {
          showToast('Tidak ada menu yang cocok. Coba sesuaikan filter kategori atau bahan.', 'info');
          if (store.getState().activeTab === 'ide-masak') {
            renderContent();
          }
        }
      } catch (err) {
        ModalService.close();
        isGeneratingRecipes = false;
        console.error('Recipe generation error:', err);
        showToast('Gagal meracik rekomendasi menu. Silakan coba beberapa saat lagi.', 'error', 4000);
        if (store.getState().activeTab === 'ide-masak') {
          renderContent();
        }
      }
    };

    // Primary & Regenerate Button Handlers
    document.getElementById('btn-primary-generate')?.addEventListener('click', handleGenerateRecipes);
    document.getElementById('btn-regenerate-filtered')?.addEventListener('click', handleGenerateRecipes);

    // "Cari Rekomendasi Lainnya" Button (Saat kartu habis dan ingin menu baru tanpa duplikat)
    document.getElementById('btn-fetch-more-recipes')?.addEventListener('click', async () => {
      if (isFetchingMore || isGeneratingRecipes) return;

      if (!navigator.onLine) {
        showToast('Kamu sedang offline. Rekomendasi menu baru memerlukan koneksi internet.', 'warning', 4000);
        return;
      }

      isFetchingMore = true;
      renderContent();

      try {
        const existingNames = currentRecipes.map(r => r.nama);
        const prompt = buildPromptRekomendasiMasak(allStok, existingNames, {
          kategori: selectedCategoryFilter,
          fokusBahan: selectedFokusBahan
        });
        const result = await GeminiService.generateRecipes(prompt, true);

        isFetchingMore = false;

        if (result.rekomendasi && result.rekomendasi.length > 0) {
          const existingLower = new Set(existingNames.map(n => n.toLowerCase().trim()));
          // Deduplikasi ketat
          const freshList = result.rekomendasi.filter(r => !existingLower.has(r.nama.toLowerCase().trim()));

          if (freshList.length > 0) {
            const mappedNew = await Promise.all(freshList.map(async (r, idx) => {
              const fallbackImg = getRecipeImage(r.nama, r.kategori_visual || r.kata_kunci_gambar);
              let finalImg = fallbackImg;
              try {
                finalImg = await GeminiService.getOrGenerateRecipeImage(r.nama, r.kategori_visual, fallbackImg);
              } catch (imgErr) {
                console.warn('Image resolution error, using fallback:', imgErr);
              }

              return {
                id: `resep-more-${Date.now()}-${idx + 1}`,
                nama: r.nama,
                isHero: false,
                badge: r.badge || 'Variasi Menu Baru',
                badgeClass: 'bg-emerald-100 text-emerald-800',
                waktu_masak: r.waktu_masak || '20 Menit',
                tingkat_kesulitan: r.tingkat_kesulitan || 'Mudah',
                porsi: r.porsi || '2 Porsi',
                image: finalImg,
                alasan: r.alasan || 'Variasi kreasi baru dari stok bahan yang sama.',
                bahan_terpakai: r.bahan_terpakai || [],
                bahan_bumbu: r.bahan_bumbu || [{ nama: 'Garam', takaran: 'Secukupnya' }, { nama: 'Minyak goreng', takaran: '2 sdm' }],
                langkah: r.langkah || ['Siapkan bahan', 'Masak hingga matang', 'Sajikan hangat'],
                tips: r.tips || 'Sajikan selagi hangat.'
              };
            }));

            currentRecipes = [...currentRecipes, ...mappedNew];
            displayedCount += mappedNew.length;
            store.setState({ generatedRecipes: currentRecipes });
            showToast(`✨ ${mappedNew.length} menu variasi baru berhasil ditambahkan!`, 'success');
          } else {
            showToast('Semua variasi utama sudah dicoba oleh Chef.', 'info');
          }
        } else {
          showToast('Tidak ada menu baru tambahan dari bahan saat ini.', 'info');
        }
      } catch (err) {
        isFetchingMore = false;
        console.error('Fetch more recipes error:', err);
        showToast('Gagal memuat rekomendasi lainnya. Coba sesaat lagi.', 'error');
      }

      if (store.getState().activeTab === 'ide-masak') {
        renderContent();
      }
    });

    // Infinite Scroll Handler on #app-main dengan throttle halus & proteksi panggilan ganda
    let isScrollPaginating = false;
    const scrollContainer = document.getElementById('app-main');
    if (scrollContainer) {
      scrollContainer.onscroll = () => {
        if (store.getState().activeTab !== 'ide-masak') return;
        if (displayedCount >= currentRecipes.length) return;
        if (isScrollPaginating || isFetchingMore || isGeneratingRecipes) return;

        const scrollBottom = scrollContainer.scrollTop + scrollContainer.clientHeight;
        const totalHeight = scrollContainer.scrollHeight;

        // Jika user mendekati bagian bawah (toleransi 120px)
        if (scrollBottom >= totalHeight - 120) {
          isScrollPaginating = true;
          const currentScrollPos = scrollContainer.scrollTop;
          displayedCount += BATCH_SIZE;
          renderContent();

          requestAnimationFrame(() => {
            const sc = document.getElementById('app-main');
            if (sc) sc.scrollTop = currentScrollPos;
            setTimeout(() => {
              isScrollPaginating = false;
            }, 300);
          });
        }
      };
    }

    // Cooking Dock Buttons
    document.getElementById('btn-dock-cook')?.addEventListener('click', () => {
      confirmCooking(activeSelectedRecipe);
    });

    document.getElementById('btn-dock-close')?.addEventListener('click', () => {
      activeSelectedRecipe = null;
      renderContent();
    });
  }

  function updateDockUI() {
    renderContent();
  }

  function openRecipeDetailModal(recipe) {
    openRecipeDetailModalComponent(recipe, () => renderIdeMasakPage());
  }

  function confirmCooking(recipe) {
    confirmCookingModal(recipe, () => renderIdeMasakPage());
  }

  renderContent();
}
