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

  api.activate();
  document.dispatch('pointermove', makeEvent('pointermove', { target: page }));
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));

  // Detektor Warna mulai memilih: sorotan dilepas walau kursor tidak bergerak.
  window.__IC_COLOR_PANEL__ = { isPicking: () => true };
  api.releaseOverlay();
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));

  // Pergerakan pointer selama pemilihan tidak memunculkan sorotan lagi.
  document.dispatch('pointermove', makeEvent('pointermove', { target: other }));
  assert.ok(!box.classList.contains('is-visible'));
  assert.ok(!tip.classList.contains('is-visible'));

  // Setelah pemilihan selesai, sorotan kembali normal.
  window.__IC_COLOR_PANEL__.isPicking = () => false;
  document.dispatch('pointermove', makeEvent('pointermove', { target: other }));
  assert.ok(box.classList.contains('is-visible'));
  assert.ok(tip.classList.contains('is-visible'));
});
