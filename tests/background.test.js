// Uji regresi background.js (service worker). Jalankan: npm test (atau node --test).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadBackground, flush } = require('./helpers/harness.js');

const TAB = { id: 7, windowId: 1, url: 'https://example.test/halaman', active: true };

// Objek dari dalam vm memiliki prototype realm lain, sehingga deepEqual
// ketat menolak objek yang sebenarnya identik. Bulatkan dulu lewat JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

test('captureColor menangkap tab yang aktif sebagai PNG', async () => {
  const bg = loadBackground({ active: true });
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, true);
  assert.equal(result.dataUrl, 'data:image/png;base64,AAAA');
  // Status tab dibaca ulang sebelum dan sesudah tangkapan, bukan mempercayai
  // snapshot sender.tab; jendela tab juga diperiksa.
  assert.deepEqual(bg.calls.tabsGet, [7, 7]);
  assert.deepEqual(bg.calls.windowsGet, [1]);
  assert.equal(bg.calls.capture.length, 1);
  assert.equal(bg.clock.pendingTimers(), 0);
  assert.equal(bg.calls.capture[0].windowId, 1);
  assert.equal(bg.calls.capture[0].options.format, 'png');
});

test('captureColor menolak tab yang tidak aktif tanpa menangkap tab lain', async () => {
  const bg = loadBackground({ active: false });
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /tidak lagi aktif/);
  assert.deepEqual(bg.calls.tabsGet, [7]);
  assert.equal(bg.calls.capture.length, 0);
});

test('captureColor menolak tab yang sudah tidak ada dan halaman yang tidak didukung', async () => {
  const bg = loadBackground();
  bg.state.getRejects = true;
  let result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /tidak tersedia/);
  assert.equal(bg.calls.capture.length, 0);

  result = await bg.hooks.captureColor({ id: 7, windowId: 1, url: 'chrome://extensions' });
  assert.equal(result.ok, false);
  // Halaman yang tidak didukung ditolak sebelum status tab dibaca.
  assert.deepEqual(bg.calls.tabsGet, [7]);

  result = await bg.hooks.captureColor(null);
  assert.equal(result.ok, false);
  assert.equal(bg.calls.capture.length, 0);
});

test('captureColor menolak hasil tangkapan yang bukan PNG', async () => {
  const bg = loadBackground();
  bg.state.captureResult = 'data:image/jpeg;base64,AAAA';
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /PNG/);
});

test('pesan IC_COLOR_CAPTURE memakai tab pengirim dan menghormati status aktif', async () => {
  const bg = loadBackground({ active: false });
  const reply = await new Promise((resolve) => {
    const kept = bg.listeners.message(
      { type: 'IC_COLOR_CAPTURE' },
      { id: 'uji-ekstensi', tab: TAB },
      resolve
    );
    assert.equal(kept, true);
  });
  assert.equal(reply.ok, false);
  assert.equal(bg.calls.capture.length, 0);

  bg.state.active = true;
  const ok = await new Promise((resolve) => {
    bg.listeners.message({ type: 'IC_COLOR_CAPTURE' }, { id: 'uji-ekstensi', tab: TAB }, resolve);
  });
  assert.equal(ok.ok, true);
  assert.equal(bg.calls.capture.length, 1);
});

test('captureColor menolak jendela yang tidak difokuskan atau sudah tidak ada', async () => {
  let bg = loadBackground({ focused: false });
  let result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /Jendela ini tidak lagi aktif/);
  assert.deepEqual(bg.calls.windowsGet, [1]);
  assert.equal(bg.calls.capture.length, 0);

  bg = loadBackground();
  bg.state.windowRejects = true;
  result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /Jendela tab sudah tidak tersedia/);
  assert.equal(bg.calls.capture.length, 0);
});

test('captureColor tidak pernah menangkap tanpa windowId yang jelas', async () => {
  const bg = loadBackground();
  bg.state.tabsSequence = [{ active: true }];
  const result = await bg.hooks.captureColor({ id: 7, url: 'https://example.test/halaman' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Jendela tab tidak diketahui/);
  // captureVisibleTab(undefined) akan menangkap jendela yang sedang aktif.
  assert.equal(bg.calls.capture.length, 0);
});

test('captureColor menolak tab yang ditutup di tengah proses', async () => {
  const bg = loadBackground();
  bg.state.tabsSequence = [
    { active: true, windowId: 1, url: TAB.url },
    new Error('No tab with id')
  ];
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /Tab sudah tidak tersedia/);
  assert.equal(result.dataUrl, undefined);
  // Tangkapan sempat terjadi, tetapi hasilnya dibuang.
  assert.equal(bg.calls.capture.length, 1);
});

test('captureColor membuang hasil bila tab berganti selama tangkapan', async () => {
  const bg = loadBackground();
  // Tab pengirim aktif saat pemeriksaan awal, lalu pengguna berpindah tab
  // ketika tangkapan sedang berjalan.
  bg.state.onCapture = () => { bg.state.active = false; };
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /berubah selama tangkapan/);
  assert.equal(result.dataUrl, undefined);
  assert.deepEqual(bg.calls.tabsGet, [7, 7]);
  assert.equal(bg.calls.capture.length, 1);
});

test('captureColor membuang hasil bila tab pindah jendela atau berganti halaman', async () => {
  let bg = loadBackground();
  bg.state.tabsSequence = [
    { active: true, windowId: 1, url: TAB.url },
    { active: true, windowId: 2, url: TAB.url }
  ];
  let result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /berubah selama tangkapan/);
  assert.equal(result.dataUrl, undefined);

  bg = loadBackground();
  bg.state.tabsSequence = [
    { active: true, windowId: 1, url: TAB.url },
    { active: true, windowId: 1, url: 'https://example.test/lain' }
  ];
  result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /berubah selama tangkapan/);
  assert.equal(result.dataUrl, undefined);
});

test('captureColor menolak halaman yang sudah berpindah sebelum tangkapan', async () => {
  const bg = loadBackground();
  bg.state.tabsSequence = [{ active: true, windowId: 1, url: 'chrome://extensions' }];
  let result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /tidak mendukung/);
  assert.equal(bg.calls.capture.length, 0);

  // Halaman juga boleh sudah berubah sejak pesan dikirim.
  const other = loadBackground();
  other.state.tabsSequence = [{ active: true, windowId: 1, url: 'https://example.test/lain' }];
  result = await other.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /berubah sebelum tangkapan/);
  assert.equal(other.calls.capture.length, 0);
});

test('captureColor mengembalikan error bila tangkapan gagal', async () => {
  const bg = loadBackground();
  bg.state.captureRejects = true;
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, false);
  assert.match(result.error, /Capture failed/);
  assert.equal(result.dataUrl, undefined);
});

test('captureColor tidak menggantung bila tangkapan tidak pernah selesai', async () => {
  const bg = loadBackground();
  bg.state.capturePending = true;
  let settled = false;
  const pending = bg.hooks.captureColor(TAB).then((result) => { settled = true; return result; });
  await flush();
  assert.equal(settled, false);
  bg.clock.advance(7999);
  await flush();
  assert.equal(settled, false);
  bg.clock.advance(2);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.match(result.error, /batas waktu/);
  assert.equal(result.dataUrl, undefined);
  // Timer dibersihkan; tidak ada yang menggantung.
  assert.equal(bg.clock.pendingTimers(), 0);
});

test('pesan IC_COLOR_CAPTURE tetap dijawab walau tab sudah tertutup', async () => {
  const bg = loadBackground();
  bg.state.getRejects = true;
  const reply = await new Promise((resolve) => {
    const kept = bg.listeners.message({ type: 'IC_COLOR_CAPTURE' }, { id: 'uji-ekstensi', tab: TAB }, resolve);
    assert.equal(kept, true);
  });
  assert.equal(reply.ok, false);
  assert.match(reply.error, /tidak tersedia/);
  assert.equal(bg.calls.capture.length, 0);
});

test('pesan dan injeksi hanya menyasar frame utama tab', async () => {
  const bg = loadBackground({ contentInstalled: false, colorInstalled: false });
  const tab = { id: 11, url: 'https://example.test/halaman' };
  const sendExtra = [];
  const scriptTargets = [];
  const send = bg.chrome.tabs.sendMessage;
  bg.chrome.tabs.sendMessage = function (...args) {
    sendExtra.push(args.slice(2));
    return send.apply(this, args);
  };
  const execute = bg.chrome.scripting.executeScript;
  bg.chrome.scripting.executeScript = function (options) {
    scriptTargets.push(plain(options.target));
    return execute.call(this, options);
  };

  bg.listeners.action(tab);
  await flush();
  bg.clock.advance(301);
  bg.listeners.command('toggle-color-panel', tab);
  await flush();

  // Tanpa frameId, pesan hanya diterima content script frame utama.
  assert.ok(sendExtra.length > 0);
  assert.ok(sendExtra.every((extra) => extra.length === 0), JSON.stringify(sendExtra));
  // Injeksi tanpa allFrames hanya memasang skrip di frame utama.
  assert.deepEqual(scriptTargets, [{ tabId: 11 }, { tabId: 11 }]);
});

test('pintasan keyboard di-debounce agar tombol yang ditahan tidak memicu berulang', async () => {
  const bg = loadBackground();
  const tab = { id: 3, url: 'https://example.test/halaman' };
  const count = (type) => bg.calls.sendMessage.filter((m) => m.type === type).length;

  bg.listeners.command('toggle-inspect', tab);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.equal(count('IC_TOGGLE'), 1);

  bg.clock.advance(299);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.equal(count('IC_TOGGLE'), 1);

  bg.clock.advance(2);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.equal(count('IC_TOGGLE'), 2);

  // Command lain memiliki debounce sendiri.
  bg.listeners.command('toggle-color-panel', tab);
  bg.listeners.command('toggle-color-panel', tab);
  await flush();
  assert.equal(count('IC_COLOR_TOGGLE'), 1);
});

test('siklus toggle panel utama: awal, buka, tutup, buka lagi, badge, dan klik beruntun', async () => {
  const bg = loadBackground();
  const tab = { id: 5, url: 'https://example.test/halaman' };
  const toggles = () => JSON.parse(JSON.stringify(bg.calls.sendMessage.filter((m) => m.type === 'IC_TOGGLE')));
  const badgeTexts = () => bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text);

  // Keadaan awal: panel tertutup dan belum ada badge.
  assert.equal(bg.state.panel, false);
  assert.deepEqual(badgeTexts(), []);

  // Buka lewat ikon toolbar.
  bg.listeners.action(tab);
  await flush();
  assert.deepEqual(toggles(), [{ type: 'IC_TOGGLE', open: true }]);
  assert.equal(bg.state.panel, true);
  // Panel terbuka tanpa mode salin: badge netral "IC".
  assert.deepEqual(badgeTexts(), ['IC']);

  // Tutup lewat Alt+Shift+I: aksi berlawanan dengan status aktual.
  bg.clock.advance(301);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.deepEqual(toggles(), [
    { type: 'IC_TOGGLE', open: true },
    { type: 'IC_TOGGLE', open: false }
  ]);
  assert.equal(bg.state.panel, false);
  // Panel tertutup: badge dikosongkan.
  assert.deepEqual(badgeTexts(), ['IC', '']);

  // Buka lagi: kembali terbuka dan badge "IC" dipasang lagi.
  bg.clock.advance(301);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.deepEqual(toggles(), [
    { type: 'IC_TOGGLE', open: true },
    { type: 'IC_TOGGLE', open: false },
    { type: 'IC_TOGGLE', open: true }
  ]);
  assert.equal(bg.state.panel, true);
  assert.deepEqual(badgeTexts(), ['IC', '', 'IC']);

  // Klik beruntun saat proses pertama masih berjalan tidak mengirim toggle kedua.
  const before = toggles().length;
  bg.listeners.action(tab);
  bg.listeners.action(tab);
  bg.listeners.action(tab);
  await flush();
  assert.equal(toggles().length, before + 1);
  assert.deepEqual(toggles()[before], { type: 'IC_TOGGLE', open: false });
  assert.equal(bg.state.panel, false);

  // Setelah proses selesai, klik berikutnya diproses lagi.
  bg.listeners.action(tab);
  await flush();
  assert.equal(toggles().length, before + 2);
  assert.deepEqual(toggles()[before + 1], { type: 'IC_TOGGLE', open: true });
  assert.equal(bg.state.panel, true);
  assert.deepEqual(badgeTexts(), ['IC', '', 'IC', '', 'IC']);
});

test('siklus Detektor Warna: injeksi, buka, tutup, buka paksa, dan badge', async () => {
  const bg = loadBackground({ contentInstalled: false, colorInstalled: false });
  const tab = { id: 9, url: 'https://example.test/halaman' };
  const colorToggles = () => JSON.parse(JSON.stringify(bg.calls.sendMessage.filter((m) => m.type === 'IC_COLOR_TOGGLE')));
  const lastBadge = () => {
    const texts = bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text);
    return texts[texts.length - 1];
  };

  // Tab lama tanpa content script: content.js disuntikkan lebih dulu, lalu modul warna.
  bg.listeners.command('toggle-color-panel', tab);
  await flush();
  assert.deepEqual(plain(bg.calls.injected), [['content.js'], ['color-data.js', 'color-panel.js']]);
  assert.deepEqual(colorToggles(), [{ type: 'IC_COLOR_TOGGLE', open: true }]);
  assert.equal(bg.state.colorOpen, true);
  assert.equal(lastBadge(), 'CLR');

  // Tutup.
  bg.clock.advance(301);
  bg.listeners.command('toggle-color-panel', tab);
  await flush();
  assert.deepEqual(colorToggles(), [
    { type: 'IC_COLOR_TOGGLE', open: true },
    { type: 'IC_COLOR_TOGGLE', open: false }
  ]);
  assert.equal(bg.state.colorOpen, false);
  assert.equal(lastBadge(), '');

  // IC_COLOR_OPEN membuka paksa dan selalu dijawab.
  const reply = await new Promise((resolve) => {
    const kept = bg.listeners.message({ type: 'IC_COLOR_OPEN' }, { id: 'uji-ekstensi', tab }, resolve);
    assert.equal(kept, true);
  });
  assert.deepEqual(plain(reply), { ok: true, open: true, busy: false });
  assert.equal(bg.state.colorOpen, true);
  assert.equal(lastBadge(), 'CLR');

  // Pesan beruntun: buka paksa lagi tidak mengubah status dan tidak menyuntik ulang.
  const again = await new Promise((resolve) => {
    bg.listeners.message({ type: 'IC_COLOR_OPEN' }, { id: 'uji-ekstensi', tab }, resolve);
  });
  assert.deepEqual(plain(again), { ok: true, open: true, busy: false });
  assert.equal(bg.calls.injected.length, 2);
  assert.equal(colorToggles().length, 4);

  // Status "sedang memilih" dari content script mengecat badge PICK.
  bg.calls.badge.length = 0;
  bg.listeners.message({ type: 'IC_COLOR_STATE', open: true, busy: true }, { id: 'uji-ekstensi', tab }, () => {});
  await flush();
  assert.deepEqual(bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text), ['PICK']);
});

test('laporan IC_STATE dan IC_MODE mengecat badge sesuai status', async () => {
  const bg = loadBackground();
  const sender = { id: 'uji-ekstensi', tab: TAB };
  const texts = () => bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text);

  bg.listeners.message({ type: 'IC_STATE', active: false, mode: 'lengkap', panel: true }, sender, () => {});
  await flush();
  assert.deepEqual(texts(), ['IC']);

  bg.calls.badge.length = 0;
  bg.listeners.message({ type: 'IC_MODE', active: true, mode: 'tailwind', panel: false }, sender, () => {});
  await flush();
  assert.deepEqual(texts(), ['TW']);

  // Mode mati: laporan mode tidak boleh mengecat badge mode.
  bg.calls.badge.length = 0;
  bg.listeners.message({ type: 'IC_MODE', active: false, mode: 'css', panel: true }, sender, () => {});
  await flush();
  assert.deepEqual(texts(), ['IC']);
});

test('pembaruan badge yang tumpang tindih tidak saling menimpa', async () => {
  const bg = loadBackground();
  let release = null;
  // 'FUL' (panggilan pertama) selesai paling akhir tanpa antrean.
  bg.state.badgeDelay = (o) => (o.text === 'FUL' ? new Promise((resolve) => { release = resolve; }) : Promise.resolve());

  const first = bg.hooks.queueBadge(7, { active: true, mode: 'lengkap', panel: false });
  const second = bg.hooks.queueBadge(7, { active: false, mode: 'lengkap', panel: true });
  await flush();
  // Panggilan kedua menunggu panggilan pertama: belum ada teks 'IC'.
  assert.deepEqual(bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text), ['FUL']);

  release();
  await Promise.all([first, second]);
  const texts = bg.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text);
  assert.deepEqual(texts, ['FUL', 'IC']);
  // Antrean dibersihkan setelah selesai.
  assert.equal(bg.hooks.badgeChain.size, 0);
});

test('antrean badge dilepas saat tab ditutup', async () => {
  const bg = loadBackground();
  let release = null;
  bg.state.badgeDelay = () => new Promise((resolve) => { release = resolve; });
  const pending = bg.hooks.queueBadge(7, { active: true, mode: 'lengkap', panel: false });
  await flush();
  assert.equal(bg.hooks.badgeChain.size, 1);
  bg.listeners.removed(7);
  assert.equal(bg.hooks.badgeChain.size, 0);
  release();
  await pending;
});

test('injeksi on-demand: content.js dan content.css disuntikkan saat ekstensi diaktifkan', async () => {
  const bg = loadBackground({ contentInstalled: false, colorInstalled: false });
  const tab = { id: 21, url: 'https://example.test/halaman' };
  const toggles = () => JSON.parse(JSON.stringify(bg.calls.sendMessage.filter((m) => m.type === 'IC_TOGGLE')));

  // Tab baru tidak punya content script sampai pengguna mengaktifkan ekstensi.
  assert.deepEqual(plain(bg.calls.injected), []);
  bg.listeners.action(tab);
  await flush();
  assert.deepEqual(plain(bg.calls.injected), [['content.js']]);
  assert.deepEqual(plain(bg.calls.css), [['content.css']]);
  assert.deepEqual(toggles(), [{ type: 'IC_TOGGLE', open: true }]);

  // Aktivasi berikutnya cukup menanyakan status; tidak ada injeksi kedua.
  bg.clock.advance(301);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.deepEqual(plain(bg.calls.injected), [['content.js']]);
  assert.deepEqual(plain(bg.calls.css), [['content.css']]);
  assert.deepEqual(toggles(), [
    { type: 'IC_TOGGLE', open: true },
    { type: 'IC_TOGGLE', open: false }
  ]);
  assert.equal(bg.hooks.contentInFlight.size, 0);
});

test('guard injeksi: klik ikon dan pintasan warna bersamaan hanya menyuntik content.js sekali', async () => {
  const bg = loadBackground({ contentInstalled: false, colorInstalled: false });
  const tab = { id: 22, url: 'https://example.test/halaman' };

  bg.listeners.action(tab);
  bg.listeners.command('toggle-color-panel', tab);
  await flush();

  assert.deepEqual(plain(bg.calls.injected), [['content.js'], ['color-data.js', 'color-panel.js']]);
  assert.deepEqual(plain(bg.calls.css), [['content.css']]);
  assert.equal(bg.hooks.contentInFlight.size, 0);
});

test('kunci injeksi dilepas saat tab dimuat ulang atau ditutup', async () => {
  const bg = loadBackground({ contentInstalled: false });
  const tab = { id: 23, url: 'https://example.test/halaman' };
  const releases = [];
  bg.chrome.scripting.executeScript = () => new Promise((resolve) => { releases.push(resolve); });

  // Injeksi pertama masih menggantung.
  bg.listeners.action(tab);
  await flush();
  assert.equal(releases.length, 1);
  assert.equal(bg.hooks.contentInFlight.size, 1);

  // Tab dimuat ulang: dokumen lama hilang, kunci dilepas.
  bg.listeners.updated(23, { status: 'loading' });
  assert.equal(bg.hooks.contentInFlight.size, 0);

  // Aktivasi berikutnya memulai injeksi baru untuk dokumen baru.
  bg.clock.advance(301);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.equal(releases.length, 2);
  assert.equal(bg.hooks.contentInFlight.size, 1);

  // Injeksi lama yang selesai belakangan tidak boleh menghapus kunci baru.
  releases[0]();
  await flush();
  assert.equal(bg.hooks.contentInFlight.size, 1);

  releases[1]();
  await flush();
  assert.equal(bg.hooks.contentInFlight.size, 0);

  // Tab ditutup saat injeksi berjalan: kunci dilepas.
  bg.clock.advance(301);
  bg.listeners.command('toggle-inspect', tab);
  await flush();
  assert.equal(bg.hooks.contentInFlight.size, 1);
  bg.listeners.removed(23);
  assert.equal(bg.hooks.contentInFlight.size, 0);
});

test('aktivasi tanpa URL tab tetap mencoba injeksi; halaman bawaan browser ditolak', async () => {
  const bg = loadBackground({ contentInstalled: false });
  // Tanpa izin host, objek tab dari pintasan boleh datang tanpa URL: injeksi
  // yang menentukan apakah halaman bisa diinspeksi.
  bg.listeners.command('toggle-inspect', { id: 31 });
  await flush();
  assert.deepEqual(plain(bg.calls.injected), [['content.js']]);
  assert.equal(bg.state.panel, true);

  // Halaman bawaan browser yang URL-nya diketahui tetap ditolak dengan badge N/A.
  const other = loadBackground({ contentInstalled: false });
  other.listeners.command('toggle-inspect', { id: 32, url: 'chrome://extensions' });
  await flush();
  assert.deepEqual(plain(other.calls.injected), []);
  assert.deepEqual(other.calls.badge.filter((c) => c[0] === 'teks').map((c) => c[1].text), ['N/A']);
});
