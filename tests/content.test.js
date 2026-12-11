// Uji regresi content.js (mode salin). Jalankan: npm test (atau node --test).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadContent, makeEvent, SVG_NS } = require('./helpers/harness.js');

const ROOT = path.resolve(__dirname, '..');

function rgb(hex) {
  const raw = hex.replace('#', '');
  return 'rgb(' + parseInt(raw.slice(0, 2), 16) + ', ' + parseInt(raw.slice(2, 4), 16) + ', ' + parseInt(raw.slice(4, 6), 16) + ')';
}

/** Jalankan tailwindClasses() pada elemen dengan computed style tertentu. */
function tailwind(hooks, document, computed) {
  const el = document.createElement('div');
  el.computed = computed || {};
  return hooks.tailwindClasses(el);
}

/* ------------------------------------------------------------ trackCount */

test('trackCount menghitung repeat(n, …) sebagai n track', () => {
  const { hooks } = loadContent();
  assert.equal(hooks.trackCount('repeat(2, 100px) 1fr'), 3);
  assert.equal(hooks.trackCount('1fr repeat(2, 100px)'), 3);
  assert.equal(hooks.trackCount('repeat(3, minmax(0px, 1fr))'), 3);
  assert.equal(hooks.trackCount('100px'), 1);
  assert.equal(hooks.trackCount('minmax(0px, 1fr) minmax(0px, 1fr)'), 2);
  assert.equal(hooks.trackCount('calc(50% - 10px) 1fr'), 2);
  assert.equal(hooks.trackCount('50% 50%'), 2);
});

test('trackCount mengabaikan nama baris [..]', () => {
  const { hooks } = loadContent();
  assert.equal(hooks.trackCount('[a] 100px [b] 100px'), 2);
  assert.equal(hooks.trackCount('[full-start] minmax(0px, 1fr) [full-end]'), 1);
  assert.equal(hooks.trackCount('[a] repeat(2, 1fr) [b]'), 2);
  assert.equal(hooks.trackCount('[a b] 1fr [c d] 2fr'), 2);
});

test('trackCount mengembalikan 0 bila jumlah track tidak tetap', () => {
  const { hooks } = loadContent();
  assert.equal(hooks.trackCount('none'), 0);
  assert.equal(hooks.trackCount(''), 0);
  assert.equal(hooks.trackCount('repeat(auto-fill, minmax(0px, 1fr))'), 0);
  assert.equal(hooks.trackCount('repeat(auto-fit, minmax(120px, 1fr))'), 0);
  assert.equal(hooks.trackCount('repeat(var(--n), 1fr)'), 0);
  assert.equal(hooks.trackCount('subgrid'), 0);
  assert.equal(hooks.trackCount('[a]'), 0);
});

test('grid-cols-* mengikuti jumlah track sebenarnya', () => {
  const { hooks, document } = loadContent();
  const grid = (columns) => tailwind(hooks, document, { display: 'grid', gridTemplateColumns: columns });
  assert.ok(grid('repeat(2, 100px) 1fr').includes('grid-cols-3'));
  assert.ok(grid('[a] 100px [b] 100px').includes('grid-cols-2'));
  assert.ok(grid('repeat(13, minmax(0px, 1fr))').includes('grid-cols-[repeat(13,minmax(0,1fr))]'));
  assert.ok(!grid('repeat(auto-fill, minmax(0px, 1fr))').some((c) => c.indexOf('grid-cols') === 0));
  assert.ok(!grid('none').some((c) => c.indexOf('grid-cols') === 0));
});

/* -------------------------------------------------------------- Tailwind */

test('text-9xl memakai 128px (8rem), bukan 144px', () => {
  const { hooks, document } = loadContent();
  assert.ok(tailwind(hooks, document, { fontSize: '128px' }).includes('text-9xl'));
  assert.ok(tailwind(hooks, document, { fontSize: '96px' }).includes('text-8xl'));
  assert.ok(tailwind(hooks, document, { fontSize: '144px' }).includes('text-[144px]'));
  assert.ok(!tailwind(hooks, document, { fontSize: '144px' }).includes('text-9xl'));
});

test('palet Tailwind mencakup 22 palet pada shade 500', () => {
  const { hooks } = loadContent();
  const expected = {
    slate: '#64748b', gray: '#6b7280', zinc: '#71717a', neutral: '#737373', stone: '#78716c',
    red: '#ef4444', orange: '#f97316', amber: '#f59e0b', yellow: '#eab308', lime: '#84cc16',
    green: '#22c55e', emerald: '#10b981', teal: '#14b8a6', cyan: '#06b6d4', sky: '#0ea5e9',
    blue: '#3b82f6', indigo: '#6366f1', violet: '#8b5cf6', purple: '#a855f7', fuchsia: '#d946ef',
    pink: '#ec4899', rose: '#f43f5e'
  };
  for (const name of Object.keys(expected)) {
    assert.equal(hooks.colorClass('bg', rgb(expected[name])), 'bg-' + name + '-500', name);
  }
  assert.equal(Object.keys(expected).length, 22);
});

test('palet Tailwind mencakup shade 950 untuk semua palet', () => {
  const { hooks } = loadContent();
  const expected = {
    slate: '#020617', gray: '#030712', zinc: '#09090b', neutral: '#0a0a0a', stone: '#0c0a09',
    red: '#450a0a', orange: '#431407', amber: '#451a03', yellow: '#422006', lime: '#1a2e05',
    green: '#052e16', emerald: '#022c22', teal: '#042f2e', cyan: '#083344', sky: '#082f49',
    blue: '#172554', indigo: '#1e1b4b', violet: '#2e1065', purple: '#3b0764', fuchsia: '#4a044e',
    pink: '#500724', rose: '#4c0519'
  };
  for (const name of Object.keys(expected)) {
    assert.equal(hooks.colorClass('text', rgb(expected[name])), 'text-' + name + '-950', name);
  }
});

test('warna di luar palet tetap memakai arbitrary value', () => {
  const { hooks, document } = loadContent();
  assert.equal(hooks.colorClass('bg', 'rgb(18, 52, 86)'), 'bg-[#123456]');
  assert.equal(hooks.colorClass('bg', 'rgba(0, 0, 0, 0)'), 'bg-transparent');
  assert.ok(tailwind(hooks, document, { color: 'rgb(59, 130, 246)' }).includes('text-blue-500'));
});

test('flex-grow selain 1 diekspor sebagai arbitrary value', () => {
  const { hooks, document } = loadContent();
  const flex = (grow) => tailwind(hooks, document, { display: 'flex', flexGrow: grow });
  assert.ok(flex('1').includes('grow'));
  assert.ok(flex('2').includes('grow-[2]'));
  assert.ok(!flex('2').includes('grow'));
  assert.ok(flex('0.5').includes('grow-[0.5]'));
  assert.ok(!flex('0').some((c) => c === 'grow' || c.indexOf('grow-') === 0));
});

/* ------------------------------------------------- selector, XPath, UI */

test('selector dan XPath mempertahankan huruf besar-kecil tag SVG', () => {
  const { hooks, document } = loadContent();
  const svg = document.createElementNS(SVG_NS, 'svg');
  const defs = document.createElementNS(SVG_NS, 'defs');
  const gradient = document.createElementNS(SVG_NS, 'linearGradient');
  document.body.appendChild(svg);
  svg.appendChild(defs);
  defs.appendChild(gradient);

  assert.equal(hooks.localTag(gradient), 'linearGradient');
  assert.equal(hooks.shortXPath(gradient), '/html/body/svg/defs/linearGradient');
  // Selector huruf kecil tidak akan cocok dengan elemen SVG di dokumen HTML,
  // jadi hasil yang benar harus mempertahankan 'linearGradient'.
  assert.equal(hooks.buildSelector(gradient), 'body > svg > defs > linearGradient');

  const html = document.createElement('div');
  assert.equal(hooks.localTag(html), 'div');
});

test('shortXPath berhenti pada leluhur ber-id dan mengindeks saudara kembar', () => {
  const { hooks, document } = loadContent();
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  const first = document.createElement('span');
  const second = document.createElement('span');
  document.body.appendChild(outer);
  outer.appendChild(inner);
  inner.appendChild(first);
  inner.appendChild(second);

  assert.equal(hooks.shortXPath(first), '/html/body/div/div/span[1]');
  assert.equal(hooks.shortXPath(second), '/html/body/div/div/span[2]');

  outer.id = 'main.1';
  assert.equal(hooks.shortXPath(second), '//*[@id="main.1"]/div/span[2]');

  // id dengan tanda kutip tidak aman untuk XPath -> jalur absolut.
  outer.id = 'we"ird';
  assert.equal(hooks.shortXPath(second), '/html/body/div/div/span[2]');

  assert.equal(hooks.shortXPath(document.createElement('div')), '/div');
});

test('UI_SELECTOR hanya cocok dengan UI ekstensi, bukan [data-ui] halaman', () => {
  const { hooks, document } = loadContent();
  const page = document.createElement('div');
  page.setAttribute('data-ui', '');
  const child = document.createElement('span');
  page.appendChild(child);
  const own = document.createElement('div');
  own.setAttribute('data-ic-ui', '1');
  const host = document.createElement('div');
  host.setAttribute('data-ic-color-host', '');
  document.body.appendChild(page);
  document.body.appendChild(own);
  document.body.appendChild(host);

  assert.equal(hooks.isUiNode(page), false);
  assert.equal(hooks.isUiNode(child), false);
  assert.equal(hooks.isUiNode(own), true);
  assert.equal(hooks.isUiNode(host), true);
});

test('content.css tidak lagi memakai selector [data-ui]', () => {
  const css = fs.readFileSync(path.join(ROOT, 'content.css'), 'utf8');
  assert.ok(!/\[data-ui\]/.test(css));
  assert.ok(/html\.ic-on \[data-ic-ui\]/.test(css));
  assert.ok(/html\.ic-color-picking \[data-ic-color-host\]/.test(css));
});

/* ------------------------------------------------------------- clipboard */

test('fallbackCopy memakai <body> bila ada', () => {
  const { hooks, document } = loadContent();
  const before = document.body.children.length;
  assert.equal(hooks.fallbackCopy('teks uji'), true);
  assert.equal(document.body.children.length, before);
  assert.deepEqual(document.execCommandCalls, ['copy']);
});

test('fallbackCopy memakai documentElement bila dokumen tidak punya <body>', () => {
  const { hooks, document } = loadContent();
  const body = document.body;
  document.body = null;
  const before = document.documentElement.children.length;
  assert.equal(hooks.fallbackCopy('teks uji'), true);
  assert.equal(document.documentElement.children.length, before);
  assert.deepEqual(document.execCommandCalls, ['copy']);
  document.body = body;
});

/* -------------------------------------------- sorotan saat Detektor Warna */

test('sorotan mode salin dilepas selama Detektor Warna memilih', () => {
  const { document, api, window } = loadContent();
  const box = document.querySelector('.ic-box');
  const tip = document.querySelector('.ic-tip');
  const page = document.createElement('div');
  page.rect = { left: 10, top: 20, width: 100, height: 50 };
  const other = document.createElement('p');
  other.rect = { left: 0, top: 0, width: 10, height: 10 };
  document.body.appendChild(page);
  document.body.appendChild(other);

  const hover = (el) => {
    document.dispatch('pointermove', makeEvent('pointermove', { target: el }));
    window.flushFrames();
  };

  api.activate();
  hover(page);
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));

  // Detektor Warna mulai memilih: sorotan dilepas walau kursor tidak bergerak.
  window.__IC_COLOR_PANEL__ = { isPicking: () => true };
  api.releaseOverlay();
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));

  // Pergerakan pointer selama pemilihan tidak memunculkan sorotan lagi.
  hover(other);
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));

  // Setelah pemilihan selesai, sorotan kembali normal.
  window.__IC_COLOR_PANEL__.isPicking = () => false;
  hover(other);
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));
});

/* ------------------------------------------------- panel INSPEKSI TOOLS */

/** Salin nilai lintas-realm (vm) agar bisa dibandingkan dengan deepEqual. */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Klik tombol stub: panggil semua listener 'click' yang terpasang. */
function click(el) {
  const list = el.listeners.click || [];
  assert.ok(list.length, 'tombol tidak punya listener klik');
  const ev = makeEvent('click', { target: el });
  for (const entry of list) entry.fn(ev);
  return ev;
}

test('tombol "Mulai periksa" menyalakan mode dan menutup panel otomatis', () => {
  const { document, hooks } = loadContent();
  const panel = document.querySelector('.ic-panel');
  const start = document.querySelector('.ic-start');
  const label = document.querySelector('.ic-start-label');
  assert.equal(label.textContent, 'Mulai periksa');

  click(start);
  assert.equal(hooks.isPanelOpen(), false);
  assert.equal(hooks.isActive(), true);
  assert.ok(document.documentElement.classList.contains('ic-on'));
  assert.ok(!panel.classList.contains('is-visible'));
  assert.equal(label.textContent, 'Hentikan periksa');
  assert.ok(start.classList.contains('is-running'));

  // Saat mode menyala, tombol yang sama berfungsi sebagai "Hentikan periksa".
  hooks.openPanel();
  assert.ok(panel.classList.contains('is-visible'));
  click(start);
  assert.equal(hooks.isActive(), false);
  assert.equal(hooks.isPanelOpen(), true);
  assert.equal(label.textContent, 'Mulai periksa');
  assert.ok(!start.classList.contains('is-running'));
});

test('Alt+Shift+I membuka dan menutup panel tanpa menyalakan mode', () => {
  const { document, hooks } = loadContent();
  const panel = document.querySelector('.ic-panel');
  const key = (props) => document.dispatch('keydown', makeEvent('keydown', props));

  key({ key: 'I', code: 'KeyI', altKey: true, shiftKey: true });
  assert.equal(hooks.isPanelOpen(), true);
  assert.equal(hooks.isActive(), false);
  assert.ok(panel.classList.contains('is-visible'));

  key({ key: 'I', code: 'KeyI', altKey: true, shiftKey: true });
  assert.equal(hooks.isPanelOpen(), false);
  assert.equal(hooks.isActive(), false);
  assert.ok(!panel.classList.contains('is-visible'));
});

test('Escape menghentikan mode; saat mode mati Escape menutup panel', () => {
  const { document, hooks, api } = loadContent();
  const key = () => document.dispatch('keydown', makeEvent('keydown', { key: 'Escape' }));

  hooks.openPanel();
  key();
  assert.equal(hooks.isPanelOpen(), false);
  assert.equal(hooks.isActive(), false);

  api.activate();
  hooks.openPanel();
  key();
  assert.equal(hooks.isActive(), false);
  // Berhenti tidak menutup panel: tombol utama di panel dipakai untuk berhenti.
  assert.equal(hooks.isPanelOpen(), true);
});

test('segmented control memilih mode dan toggle membungkus CSS dengan selector', () => {
  const { document, hooks, api } = loadContent();
  const seg = document.querySelectorAll('.ic-seg-btn');
  assert.deepEqual(seg.map((b) => b.textContent), ['All', 'Tailwind', 'CSS', 'HTML', 'Asset']);
  const sw = document.querySelector('.ic-switch');
  const el = document.createElement('div');
  document.body.appendChild(el);

  assert.equal(hooks.getWrapSelector(), true);
  assert.equal(sw.getAttribute('aria-checked'), 'true');
  assert.match(hooks.cssRule(el), /^body > div \{\n {2}display: block;/);

  click(sw);
  assert.equal(hooks.getWrapSelector(), false);
  assert.equal(sw.getAttribute('aria-checked'), 'false');
  const plain = hooks.cssRule(el);
  assert.ok(!plain.includes('{'));
  assert.match(plain, /^display: block;/);

  click(seg[2]);
  assert.equal(api.getMode(), 'css');
  assert.equal(seg[2].getAttribute('aria-checked'), 'true');
  assert.equal(seg[0].getAttribute('aria-checked'), 'false');
  assert.ok(seg[2].classList.contains('is-active'));
  assert.ok(!seg[0].classList.contains('is-active'));

  // Tombol 1-5 mengikuti urutan segmented control (hanya saat mode menyala).
  api.activate();
  document.dispatch('keydown', makeEvent('keydown', { key: '2', target: el }));
  assert.equal(api.getMode(), 'tailwind');
});

/* ------------------------------------------------------- kartu hover */

test('kartu hover merangkum CSS ke tiga bagian dan melewati nilai bawaan', () => {
  const { hooks, document } = loadContent();
  const el = document.createElement('div');
  document.body.appendChild(el);
  el.computed = {
    display: 'flex',
    boxSizing: 'border-box',
    paddingTop: '8px',
    paddingRight: '0px',
    paddingBottom: '8px',
    paddingLeft: '8px',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontFamily: '"Mona Sans VF", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: '14px',
    lineHeight: '1.5',
    color: 'rgb(240, 246, 252)',
    backgroundColor: 'rgb(21, 27, 35)',
    borderTopWidth: '1.25px',
    borderRightWidth: '1.25px',
    borderBottomWidth: '1.25px',
    borderLeftWidth: '1.25px',
    borderTopStyle: 'solid',
    borderRightStyle: 'solid',
    borderBottomStyle: 'solid',
    borderLeftStyle: 'solid',
    borderTopColor: 'rgb(61, 68, 77)',
    borderRightColor: 'rgb(61, 68, 77)',
    borderBottomColor: 'rgb(61, 68, 77)',
    borderLeftColor: 'rgb(61, 68, 77)',
    borderRadius: '6px 6px 0px 0px'
  };

  const sections = hooks.tipSections(el);
  assert.deepEqual(plain(sections.map((s) => s.label)), ['TATA LETAK', 'TIPOGRAFI', 'KOTAK & EFEK']);
  const rows = (i) => plain(sections[i].rows.map((r) => r.name + ': ' + r.value));
  assert.deepEqual(rows(0), [
    'display: flex',
    'box-sizing: border-box',
    'padding: 8px 0px 8px 8px',
    'justify-content: space-between',
    'align-items: center'
  ]);
  assert.deepEqual(rows(1), [
    'font-family: "Mona Sans VF", -apple-system, …',
    'font-size: 14px',
    'line-height: 1.5',
    'color: #f0f6fc'
  ]);
  assert.deepEqual(rows(2), [
    'background-color: #151b23',
    'border: 1.25px solid #3d444d',
    'border-radius: 6px 6px 0px 0px'
  ]);
  // Warna membawa swatch; nilai teks tidak.
  assert.equal(sections[1].rows[3].swatch, 'rgb(240, 246, 252)');
  assert.equal(sections[0].rows[0].swatch, null);

  // Elemen bawaan: hanya properti yang informatif.
  const bare = document.createElement('span');
  document.body.appendChild(bare);
  const base = hooks.tipSections(bare);
  assert.deepEqual(plain(base[0].rows.map((r) => r.name)), ['display']);
  assert.deepEqual(plain(base[1].rows.map((r) => r.name)), ['font-family', 'font-size', 'line-height', 'color']);
  assert.deepEqual(plain(base[2].rows), []);
});

test('kartu hover muncul saat hover dan disembunyikan selama panel terbuka', () => {
  const { document, hooks, api, window } = loadContent();
  const tip = document.querySelector('.ic-tip');
  const page = document.createElement('div');
  page.rect = { left: 10, top: 20, width: 100, height: 50 };
  const other = document.createElement('p');
  document.body.appendChild(page);
  document.body.appendChild(other);
  const hover = (el) => {
    document.dispatch('pointermove', makeEvent('pointermove', { target: el }));
    window.flushFrames();
  };

  api.activate();
  hover(page);
  assert.ok(tip.classList.contains('is-visible'));
  assert.equal(document.querySelector('.ic-tip-tag').textContent, 'div');
  assert.equal(document.querySelector('.ic-tip-size').textContent, '100 × 50');
  assert.equal(
    document.querySelector('.ic-tip-foot').textContent,
    'Klik: salin All · T: Tailwind · P: sematkan · Esc: berhenti'
  );

  hooks.openPanel();
  assert.ok(!tip.classList.contains('is-visible'));
  hover(other);
  assert.ok(!tip.classList.contains('is-visible'));

  // Menutup panel menampilkan lagi kartu untuk elemen yang sedang disorot.
  hooks.togglePanel();
  assert.ok(tip.classList.contains('is-visible'));
  assert.equal(document.querySelector('.ic-tip-tag').textContent, 'p');
});

test('P menyematkan kartu; T dan C mengganti mode salinan', () => {
  const { document, hooks, api, window } = loadContent();
  const page = document.createElement('div');
  const other = document.createElement('p');
  document.body.appendChild(page);
  document.body.appendChild(other);
  const foot = document.querySelector('.ic-tip-foot');
  const tag = document.querySelector('.ic-tip-tag');
  const key = (k) => document.dispatch('keydown', makeEvent('keydown', { key: k, target: page }));
  const hover = (el) => {
    document.dispatch('pointermove', makeEvent('pointermove', { target: el }));
    window.flushFrames();
  };

  api.activate();
  hover(page);
  key('p');
  assert.equal(hooks.isPinned(), true);
  assert.match(foot.textContent, /P: lepas sematan/);
  hover(other);
  assert.equal(tag.textContent, 'div');

  key('t');
  assert.equal(api.getMode(), 'tailwind');
  assert.equal(foot.textContent, 'Klik: salin Tailwind · C: CSS · P: lepas sematan · Esc: berhenti');
  key('c');
  assert.equal(api.getMode(), 'css');
  assert.equal(foot.textContent, 'Klik: salin CSS · T: Tailwind · P: lepas sematan · Esc: berhenti');

  key('p');
  assert.equal(hooks.isPinned(), false);
  hover(other);
  assert.equal(tag.textContent, 'p');
});

test('pesan IC_TOGGLE membuka panel dan IC_QUERY melaporkan status panel', () => {
  let listener = null;
  const chrome = {
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      sendMessage() {}
    }
  };
  const { hooks } = loadContent({ chrome });
  const send = (msg) => {
    let reply;
    listener(msg, {}, (r) => { reply = r; });
    return JSON.parse(JSON.stringify(reply));
  };

  assert.deepEqual(send({ type: 'IC_QUERY' }), { ok: true, active: false, mode: 'lengkap', panel: false });
  assert.deepEqual(send({ type: 'IC_TOGGLE', open: true }), { ok: true, active: false, mode: 'lengkap', panel: true });
  assert.equal(hooks.isPanelOpen(), true);
  assert.equal(hooks.isActive(), false);
  assert.deepEqual(send({ type: 'IC_TOGGLE', open: false }), { ok: true, active: false, mode: 'lengkap', panel: false });
  assert.equal(hooks.isPanelOpen(), false);
});

/* ------------------------------------------------------ panel diseret */

test('panel dapat diseret dari kepala kartu dan dijepit di dalam viewport', () => {
  const { document, hooks } = loadContent();
  const panel = document.querySelector('.ic-panel');
  const head = document.querySelector('.ic-card-head');
  panel.rect = { left: 821, top: 50, width: 445, height: 500 };
  const fire = (type, x, y, extra) => {
    const ev = makeEvent(type, Object.assign(
      { clientX: x, clientY: y, button: 0, pointerId: 1, target: head },
      extra || {}
    ));
    for (const entry of head.listeners[type] || []) entry.fn(ev);
    return ev;
  };

  hooks.openPanel();
  assert.equal(hooks.getPanelPosition(), null);

  // Klik kanan tidak memulai seret.
  fire('pointerdown', 900, 70, { button: 2 });
  assert.ok(!panel.classList.contains('is-dragging'));

  // Kursor di (900, 70): panel menjaga offset (79, 20) terhadap kursor.
  const down = fire('pointerdown', 900, 70);
  assert.ok(panel.classList.contains('is-dragging'));
  assert.equal(down.defaultPrevented, true);
  fire('pointermove', 300, 200);
  assert.equal(panel.style.left, '221px');
  assert.equal(panel.style.top, '180px');
  assert.equal(panel.style.right, 'auto');
  assert.deepEqual(plain(hooks.getPanelPosition()), { left: 221, top: 180 });

  // Melewati tepi kanan/bawah viewport: dijepit.
  fire('pointermove', 5000, 5000);
  assert.equal(panel.style.left, String(1280 - 445 - 8) + 'px');
  assert.equal(panel.style.top, String(800 - 500 - 8) + 'px');
  // Melewati tepi kiri/atas: dijepit.
  fire('pointermove', -1000, -1000);
  assert.equal(panel.style.left, '8px');
  assert.equal(panel.style.top, '8px');

  fire('pointerup', -1000, -1000);
  assert.ok(!panel.classList.contains('is-dragging'));

  // Setelah dilepas, gerakan kursor tidak lagi memindahkan panel.
  fire('pointermove', 600, 400);
  assert.equal(panel.style.left, '8px');
  assert.equal(panel.style.top, '8px');
});

test('posisi panel diingat saat ditutup dan dijepit ulang saat jendela mengecil', () => {
  const { document, hooks, window } = loadContent();
  const panel = document.querySelector('.ic-panel');
  const head = document.querySelector('.ic-card-head');
  panel.rect = { left: 100, top: 60, width: 445, height: 500 };
  const fire = (type, x, y) => {
    const ev = makeEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, target: head });
    for (const entry of head.listeners[type] || []) entry.fn(ev);
  };

  hooks.openPanel();
  fire('pointerdown', 150, 80);
  fire('pointermove', 650, 480);
  fire('pointerup', 650, 480);
  // top 460 dijepit ke 292 karena panel setinggi 500 px di viewport 800 px.
  assert.deepEqual(plain(hooks.getPanelPosition()), { left: 600, top: 292 });

  // Ditutup lalu dibuka lagi: posisi terakhir dipakai.
  hooks.closePanel();
  hooks.openPanel();
  assert.equal(panel.style.left, '600px');
  assert.equal(panel.style.top, '292px');

  // Jendela menyempit: posisi dijepit ulang saat panel dibuka.
  window.innerWidth = 500;
  window.innerHeight = 400;
  hooks.closePanel();
  hooks.openPanel();
  assert.equal(panel.style.left, String(500 - 445 - 8) + 'px');
  assert.equal(panel.style.top, '8px');
});

/* ------------------------------------------------------ tanpa badge halaman */

test('tidak ada badge status di halaman saat mode aktif', () => {
  const { document, api, hooks } = loadContent();
  assert.equal(document.querySelector('.ic-badge'), null);
  assert.equal(document.querySelector('.ic-dot'), null);
  assert.equal(document.querySelector('.ic-badge-state'), null);

  api.activate();
  assert.equal(api.isActive(), true);
  assert.equal(document.querySelector('.ic-badge'), null);

  // Panel tetap bisa dibuka tanpa badge (ikon toolbar / Alt+Shift+I).
  hooks.togglePanel();
  assert.equal(hooks.isPanelOpen(), true);
  hooks.closePanel();
  assert.equal(hooks.isPanelOpen(), false);

  api.deactivate();
  assert.equal(document.querySelector('.ic-badge'), null);
});

/* ------------------------------------------------ berhenti total (stop) */

test('Hentikan periksa: tidak ada frame, timer, atau balasan clipboard yang tersisa', async () => {
  let resolveWrite = null;
  const clipboard = { writeText: () => new Promise((resolve) => { resolveWrite = resolve; }) };
  const { document, api, window } = loadContent({ clipboard });
  const box = document.querySelector('.ic-box');
  const tip = document.querySelector('.ic-tip');
  const toast = document.querySelector('.ic-toast');
  const page = document.createElement('div');
  page.rect = { left: 10, top: 20, width: 100, height: 50 };
  document.body.appendChild(page);

  api.activate();
  document.dispatch('pointermove', makeEvent('pointermove', { target: page }));
  window.flushFrames();
  assert.ok(box.classList.contains('is-visible'));

  // Klik menyalin: promise clipboard belum selesai dan timer "tersalin" berjalan.
  document.dispatch('click', makeEvent('click', { target: page, clientX: 20, clientY: 30 }));
  assert.equal(typeof resolveWrite, 'function');
  assert.ok(window.pendingTimers() >= 1);

  api.deactivate();
  assert.equal(api.isActive(), false);
  assert.equal(window.pendingFrames(), 0);
  assert.equal(window.pendingTimers(), 0);
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));
  assert.ok(!toast.classList.contains('is-visible'));
  assert.ok(!document.documentElement.classList.contains('ic-on'));

  // Balasan clipboard yang datang belakangan tidak memunculkan toast.
  resolveWrite();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(!toast.classList.contains('is-visible'));
  assert.equal(window.pendingTimers(), 0);

  // Scroll dan resize saat mode mati tidak menjadwalkan frame.
  window.dispatch('scroll');
  window.dispatch('resize');
  assert.equal(window.pendingFrames(), 0);
});

test('frame hover yang tertunda dibatalkan saat mode dihentikan', () => {
  const { document, api, window } = loadContent();
  const box = document.querySelector('.ic-box');
  const page = document.createElement('div');
  page.rect = { left: 0, top: 0, width: 10, height: 10 };
  document.body.appendChild(page);

  api.activate();
  document.dispatch('pointermove', makeEvent('pointermove', { target: page }));
  assert.equal(window.pendingFrames(), 1);

  api.deactivate();
  assert.equal(window.pendingFrames(), 0);
  assert.equal(window.flushFrames(), 0);
  assert.ok(!box.classList.contains('is-visible'));
});

test('sorotan kembali saat kursor keluar panel menuju elemen yang sama', () => {
  const { document, api, window } = loadContent();
  const box = document.querySelector('.ic-box');
  const tip = document.querySelector('.ic-tip');
  const panel = document.querySelector('.ic-panel');
  const page = document.createElement('div');
  page.rect = { left: 10, top: 20, width: 100, height: 50 };
  document.body.appendChild(page);
  const hover = (el) => {
    document.dispatch('pointermove', makeEvent('pointermove', { target: el }));
    window.flushFrames();
  };

  api.activate();
  hover(page);
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));

  // Kursor masuk ke panel: sorotan disembunyikan, target terakhir diingat.
  hover(panel);
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));

  // Kursor keluar lagi ke elemen yang sama: sorotan muncul tanpa perlu
  // berpindah ke elemen lain dulu.
  hover(page);
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));
});

test('scroll menggeser sorotan tanpa membangun ulang kartu', () => {
  const { document, api, window } = loadContent();
  const box = document.querySelector('.ic-box');
  const tip = document.querySelector('.ic-tip');
  const page = document.createElement('div');
  page.rect = { left: 10, top: 20, width: 100, height: 50 };
  document.body.appendChild(page);

  api.activate();
  document.dispatch('pointermove', makeEvent('pointermove', { target: page }));
  window.flushFrames();
  const firstRow = document.querySelector('.ic-tip-row');
  assert.equal(box.style.transform, 'translate(10px,20px)');

  // Halaman digulir: beberapa event scroll hanya menghasilkan satu frame.
  page.rect = { left: 10, top: -40, width: 100, height: 50 };
  window.dispatch('scroll');
  window.dispatch('scroll');
  window.dispatch('scroll');
  assert.equal(window.pendingFrames(), 1);
  window.flushFrames();
  assert.equal(window.pendingFrames(), 0);
  assert.equal(box.style.transform, 'translate(10px,-40px)');
  assert.ok(tip.classList.contains('is-visible'));
  // Kartu tidak dirender ulang: node baris pertama tetap sama.
  assert.equal(document.querySelector('.ic-tip-row'), firstRow);

  // Setelah berhenti, scroll tidak menjadwalkan frame.
  api.deactivate();
  window.dispatch('scroll');
  assert.equal(window.pendingFrames(), 0);
});
