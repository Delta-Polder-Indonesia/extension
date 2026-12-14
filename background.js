/* Inspect Copy - service worker (Manifest V3)
 * Menangani pintasan Alt+Shift+I (panel utama Inspeksi Tools), Alt+Shift+C
 * (Detektor Warna mandiri), klik ikon toolbar, tangkapan piksel PNG, dan
 * badge toolbar.
 *
 * Status TIDAK disimpan di Map: content.js dan color-panel.js adalah sumber
 * kebenaran (ditanya ulang), karena service worker MV3 bisa berhenti saat idle.
 */

// Kunci konkurensi per tab untuk masing-masing alat agar klik/pintasan
// beruntun tidak saling menimpa hasil query yang sama.
const inFlight = new Set();
const colorInFlight = new Set();

// Teks badge toolbar per mode salinan.
const MODE_BADGE = {
  lengkap: 'FUL',
  css: 'CSS',
  tailwind: 'TW',
  html: 'HTM',
  aset: 'AST'
};

const BADGE_OFF = '';
const COLOR_FILES = ['color-data.js', 'color-panel.js'];

function isReadableUrl(url) {
  if (!url) return false;
  return /^https?:\/\//i.test(url) || /^file:\/\//i.test(url);
}

async function setBadge(tabId, text, color) {
  try {
    await chrome.action.setBadgeText({ tabId: tabId, text: text || BADGE_OFF });
    await chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: color || '#00000000' });
    await chrome.action.setBadgeTextColor({ tabId: tabId, color: '#FFFDF7' });
  } catch (err) {
    // Tab mungkin sudah tertutup; abaikan.
  }
}

// Mengembalikan balasan content script, atau null bila tab/script tidak menjawab.
async function ask(tabId, message) {
  try {
    const reply = await chrome.tabs.sendMessage(tabId, message);
    return reply || null;
  } catch (err) {
    return null;
  }
}

async function queryState(tabId) {
  const reply = await ask(tabId, { type: 'IC_QUERY' });
  if (!reply) return null;
  return { active: !!reply.active, mode: reply.mode, panel: !!reply.panel };
}

async function queryColorState(tabId) {
  const reply = await ask(tabId, { type: 'IC_COLOR_QUERY' });
  if (!reply) return null;
  return { open: !!reply.open, busy: !!reply.busy };
}

// Prioritas badge: mode salin aktif > panel utama terbuka > Detektor Warna
// (sedang memilih / terbuka) > kosong. `null` berarti "diketahui kosong",
// `undefined` berarti "tanyakan ke tab".
async function paintBadge(tabId, current, colorCurrent) {
  const inspect = current === undefined ? await queryState(tabId) : current;
  if (inspect && inspect.active) {
    await setBadge(tabId, MODE_BADGE[inspect.mode] || MODE_BADGE.lengkap, '#D8380F');
    return;
  }
  if (inspect && inspect.panel) {
    await setBadge(tabId, 'IC', '#14130F');
    return;
  }
  const color = colorCurrent === undefined ? await queryColorState(tabId) : colorCurrent;
  if (color && (color.open || color.busy)) {
    await setBadge(tabId, color.busy ? 'PICK' : 'CLR', color.busy ? '#D8380F' : '#14130F');
    return;
  }
  await setBadge(tabId, BADGE_OFF, '#00000000');
}

// Content script tidak dipasang otomatis (tanpa content_scripts di manifest):
// content.js + content.css disuntikkan saat pengguna mengaktifkan ekstensi,
// dan hanya bila tab belum memilikinya.
async function injectContent(tabId) {
  let current = await queryState(tabId);
  if (current) return current;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content.js'] });
    await chrome.scripting.insertCSS({ target: { tabId: tabId }, files: ['content.css'] });
    current = await queryState(tabId);
  } catch (err) {
    current = null;
  }
  return current;
}

// Satu injeksi per tab pada satu waktu: klik ikon dan pintasan yang datang
// bersamaan tidak boleh menyuntik dua kali. Kunci dilepas saat injeksi
// selesai, tab dimuat ulang, atau tab ditutup.
const contentInFlight = new Map();

async function ensureContent(tabId) {
  const pending = contentInFlight.get(tabId);
  if (pending) return pending;
  const task = injectContent(tabId);
  contentInFlight.set(tabId, task);
  try {
    return await task;
  } finally {
    if (contentInFlight.get(tabId) === task) contentInFlight.delete(tabId);
  }
}

// Detektor Warna dimuat on-demand agar halaman biasa tidak menanggung
// database 745 warna dan sidebar sebelum fitur ini benar-benar dipakai.
async function ensureColorPanel(tabId) {
  let current = await queryColorState(tabId);
  if (current) return current;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: COLOR_FILES });
    current = await queryColorState(tabId);
  } catch (err) {
    current = null;
  }
  return current;
}

// Antrean badge per tab. Dua pembaruan yang tumpang tindih (mis. laporan
// status dari content script dan hasil toggle dari service worker) tidak
// boleh saling menimpa: panggilan terakhir yang menang, sesuai urutan
// permintaan. Entri antrean dihapus saat rantai selesai atau tab ditutup.
const badgeChain = new Map();

function queueBadge(tabId, current, colorCurrent) {
  const previous = badgeChain.get(tabId) || Promise.resolve();
  const next = previous.then(
    () => paintBadge(tabId, current, colorCurrent),
    () => paintBadge(tabId, current, colorCurrent)
  );
  badgeChain.set(tabId, next);
  next.then(
    () => { if (badgeChain.get(tabId) === next) badgeChain.delete(tabId); },
    () => { if (badgeChain.get(tabId) === next) badgeChain.delete(tabId); }
  );
  return next;
}

/**
 * Buka/tutup panel utama (kartu INSPEKSI TOOLS) di tab. Mode salin baru
 * menyala saat tombol "Mulai periksa" di dalam panel diklik.
 * @param {number | undefined} tabId
 * @param {string | undefined} url
 */
async function toggle(tabId, url) {
  if (!tabId) return;

  // URL tab boleh tidak diketahui tanpa izin host; biarkan injeksi yang
  // menentukan. Halaman bawaan browser (chrome://, chrome web store) ditolak
  // lebih dulu bila URL-nya diketahui.
  if (url && !isReadableUrl(url)) {
    await setBadge(tabId, 'N/A', '#8A8474');
    return;
  }

  if (inFlight.has(tabId)) return;
  inFlight.add(tabId);

  try {
    await runToggle(tabId);
  } finally {
    inFlight.delete(tabId);
  }
}

async function runToggle(tabId) {
  // 1. Tanya status aktual lebih dulu (bukan menebak dari cache yang bisa basi).
  let current = await ensureContent(tabId);
  if (!current) {
    await queueBadge(tabId, null, null);
    return;
  }

  // 2. Kirim aksi yang berlawanan dengan status aktual.
  const next = !current.panel;
  const reply = await ask(tabId, { type: 'IC_TOGGLE', open: next });
  if (!reply) {
    await queueBadge(tabId, null, null);
    return;
  }

  await queueBadge(tabId, { active: !!reply.active, mode: reply.mode, panel: !!reply.panel });
}

/**
 * Buka/tutup Detektor Warna mandiri.
 * @param {number | undefined} tabId
 * @param {string | undefined} url
 * @param {boolean} [forceOpen] true bila dipanggil dari tombol panel salin.
 */
async function toggleColor(tabId, url, forceOpen) {
  if (!tabId) return { ok: false, open: false };
  if (url && !isReadableUrl(url)) {
    await setBadge(tabId, 'N/A', '#8A8474');
    return { ok: false, open: false };
  }
  if (colorInFlight.has(tabId)) return { ok: false, open: false, pending: true };

  colorInFlight.add(tabId);
  try {
    return await runColorToggle(tabId, forceOpen);
  } finally {
    colorInFlight.delete(tabId);
  }
}

async function runColorToggle(tabId, forceOpen) {
  // Pastikan jembatan content.js ada agar badge & eksklusi mode salin tetap sinkron,
  // lalu muat modul warna hanya bila belum terpasang di tab ini.
  await ensureContent(tabId);
  const current = await ensureColorPanel(tabId);
  if (!current) {
    await queueBadge(tabId, undefined, null);
    return { ok: false, open: false };
  }

  const next = typeof forceOpen === 'boolean' ? forceOpen : !current.open;
  const reply = await ask(tabId, { type: 'IC_COLOR_TOGGLE', open: next });
  if (!reply) {
    await queueBadge(tabId, undefined, null);
    return { ok: false, open: false };
  }

  const state = { open: !!reply.open, busy: !!reply.busy };
  await queueBadge(tabId, undefined, state);
  return { ok: true, open: state.open, busy: state.busy };
}

// Batas waktu total tangkapan. Lebih pendek dari batas waktu di
// color-panel.js (10 detik) supaya content script selalu menerima balasan
// sebelum ia menyerah.
const CAPTURE_TIMEOUT_MS = 8000;

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

// Status tab saat ini; sender.tab adalah snapshot saat pesan dikirim.
async function readTab(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch (err) {
    throw new Error('Tab sudah tidak tersedia');
  }
}

// Apakah jendela tab sedang difokuskan. null bila API tidak tersedia.
async function readWindowFocused(windowId) {
  if (!chrome.windows || typeof chrome.windows.get !== 'function') return null;
  try {
    const win = await chrome.windows.get(windowId);
    return !!(win && win.focused);
  } catch (err) {
    throw new Error('Jendela tab sudah tidak tersedia');
  }
}

// true hanya bila kedua URL diketahui dan berbeda.
function urlChanged(before, after) {
  return typeof before === 'string' && typeof after === 'string' &&
    before !== '' && after !== '' && before !== after;
}

async function captureActiveTab(tab) {
  // 1. Tab harus masih ada dan menjadi tab aktif di jendelanya.
  const current = await readTab(tab.id);
  if (!current.active) {
    throw new Error('Tab ini tidak lagi aktif — ulangi pemilihan piksel');
  }
  if (typeof current.url === 'string' && current.url && !isReadableUrl(current.url)) {
    throw new Error('Halaman ini tidak mendukung tangkapan piksel');
  }
  if (urlChanged(tab.url, current.url)) {
    throw new Error('Halaman berubah sebelum tangkapan — ulangi pemilihan piksel');
  }

  // 2. Jendela diambil dari data tab terbaru, bukan snapshot. Tanpa windowId,
  //    captureVisibleTab menangkap jendela yang sedang aktif — bisa jendela
  //    lain — jadi tangkapan tanpa windowId yang jelas ditolak.
  const windowId = typeof current.windowId === 'number' ? current.windowId : tab.windowId;
  if (typeof windowId !== 'number') {
    throw new Error('Jendela tab tidak diketahui');
  }
  const focused = await readWindowFocused(windowId);
  if (focused === false) {
    throw new Error('Jendela ini tidak lagi aktif — ulangi pemilihan piksel');
  }

  // 3. captureVisibleTab selalu menangkap tab yang sedang aktif di jendela itu.
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/png') !== 0) {
    throw new Error('Hasil tangkapan bukan PNG yang valid');
  }

  // 4. Periksa ulang: selama tangkapan berjalan tab bisa ditutup, berpindah
  //    jendela, berganti halaman, atau digantikan tab lain. Hasil dari konteks
  //    yang salah tidak boleh dikirim ke content script.
  const after = await readTab(tab.id);
  if (!after.active || after.windowId !== current.windowId || urlChanged(current.url, after.url)) {
    throw new Error('Tab berubah selama tangkapan — ulangi pemilihan piksel');
  }
  return { ok: true, dataUrl: dataUrl };
}

// Tangkapan lossless PNG agar nilai piksel foto tidak bergeser oleh kompresi JPEG.
async function captureColor(tab) {
  if (!tab || (tab.url && !isReadableUrl(tab.url))) {
    return { ok: false, error: 'Halaman ini tidak mendukung tangkapan piksel' };
  }
  try {
    return await withTimeout(
      captureActiveTab(tab),
      CAPTURE_TIMEOUT_MS,
      'Tangkapan melebihi batas waktu — ulangi pemilihan piksel'
    );
  } catch (err) {
    const message = err && err.message ? err.message : String(err || 'Gagal menangkap piksel');
    return { ok: false, error: message };
  }
}

// Pintasan keyboard global (terdaftar di manifest -> commands).
// Tombol yang ditahan dapat memicu command berulang-ulang; pantulan dalam
// jeda singkat diabaikan agar panel tidak buka-tutup berkali-kali.
const COMMAND_DEBOUNCE_MS = 300;
const lastCommandAt = Object.create(null);

chrome.commands.onCommand.addListener((command, tab) => {
  const now = Date.now();
  const last = lastCommandAt[command];
  if (typeof last === 'number' && now - last < COMMAND_DEBOUNCE_MS) return;
  lastCommandAt[command] = now;

  if (command === 'toggle-inspect') {
    toggle(tab && tab.id, tab && tab.url);
  } else if (command === 'toggle-color-panel') {
    toggleColor(tab && tab.id, tab && tab.url);
  }
});

// Klik ikon toolbar membuka/menutup panel utama.
chrome.action.onClicked.addListener((tab) => {
  toggle(tab && tab.id, tab && tab.url);
});

// Laporan status dari content.js / color-panel.js serta permintaan antar-modul.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  // Hanya terima pesan dari content script ekstensi ini sendiri.
  if (sender.id && sender.id !== chrome.runtime.id) return;
  const tabId = sender.tab && sender.tab.id;
  if (!tabId) return;
  const tabUrl = (sender.tab && sender.tab.url) || sender.url;

  if (msg.type === 'IC_STATE') {
    queueBadge(tabId, { active: !!msg.active, mode: msg.mode, panel: !!msg.panel });
    return;
  }

  if (msg.type === 'IC_MODE') {
    queueBadge(tabId, { active: !!msg.active, mode: msg.mode, panel: !!msg.panel });
    return;
  }

  if (msg.type === 'IC_COLOR_STATE') {
    queueBadge(tabId, undefined, { open: !!msg.open, busy: !!msg.busy });
    return;
  }

  if (msg.type === 'IC_COLOR_OPEN') {
    // Janji yang menolak tetap harus dijawab, supaya content script tidak
    // menunggu balasan yang tidak pernah datang.
    toggleColor(tabId, tabUrl, true).then(sendResponse, () => sendResponse({ ok: false, open: false }));
    return true; // kanal sendResponse dijaga tetap terbuka (asinkron).
  }

  if (msg.type === 'IC_COLOR_CAPTURE') {
    captureColor(sender.tab).then(sendResponse, () => sendResponse({ ok: false, error: 'Tangkapan tab gagal' }));
    return true;
  }
});

// Lepaskan kunci bila tab ditutup saat proses masih berjalan.
chrome.tabs.onRemoved.addListener((tabId) => {
  inFlight.delete(tabId);
  colorInFlight.delete(tabId);
  contentInFlight.delete(tabId);
  badgeChain.delete(tabId);
});

// Reset badge & kunci ketika tab pindah halaman.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    // Dokumen lama (beserta listener content script-nya) sudah hilang: lepas
    // semua kunci tab agar aktivasi berikutnya menyuntik ke dokumen baru.
    inFlight.delete(tabId);
    colorInFlight.delete(tabId);
    contentInFlight.delete(tabId);
    queueBadge(tabId, null, null);
  }
});

/* Hook uji: hanya aktif bila harness memasang globalThis.__IC_TEST__
 * sebelum skrip ini dievaluasi. Tidak diekspos ke halaman web. */
if (globalThis.__IC_TEST__) {
  globalThis.__IC_TEST_HOOKS__ = {
    toggle: toggle,
    inFlight: inFlight,
    contentInFlight: contentInFlight,
    toggleColor: toggleColor,
    colorInFlight: colorInFlight,
    captureColor: captureColor,
    queueBadge: queueBadge,
    badgeChain: badgeChain
  };
}
