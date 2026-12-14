// Uji regresi color-panel.js (Detektor Warna). Jalankan: npm test (atau node --test).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  loadColorPanel,
  StubDocument,
  makeEvent,
  makeStyleDeclaration,
  styleRule,
  groupRule,
  importRule
} = require('./helpers/harness.js');

// Harness bersama untuk fungsi murni; pengujian UI memakai harness baru.
const shared = loadColorPanel();
const hooks = shared.hooks;
const document = shared.document;
const window = shared.window;

function hexOf(input) {
  const c = hooks.parseColor(input);
  return c ? hooks.formatHex(c) : null;
}

// Nilai dari dalam vm memiliki prototype realm lain, sehingga deepStrictEqual
// menolak objek yang sebenarnya identik. Bulatkan dulu lewat JSON.
function sameValue(actual, expected, message) {
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);
}

/** Tunggu sampai kondisi terpenuhi (debounce simpan preferensi 120 ms). */
async function waitFor(predicate, timeoutMs) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > (timeoutMs || 2000)) throw new Error('waitFor: waktu habis');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Kumpulkan token :root dari daftar stylesheet tiruan. */
function tokensFrom(sheets) {
  const doc = new StubDocument();
  doc.styleSheets = sheets;
  return hooks.collectRootTokens(doc);
}

/* ---------------------------------------------------------- display-p3 */

test('color(display-p3 …) dilinearisasi sebelum perkalian matriks', () => {
  assert.equal(hexOf('color(display-p3 0.5 0.5 0.5)'), '#808080');
  assert.equal(hexOf('color(display-p3 0.2 0.4 0.6)'), '#1B689D');
  assert.equal(hexOf('color(display-p3 1 1 1)'), '#FFFFFF');
  assert.equal(hexOf('color(display-p3 0 0 0)'), '#000000');
  assert.equal(hexOf('color(display-p3 1 0 0)'), '#FF0000');
  assert.equal(hexOf('color(display-p3 0 1 0)'), '#00FF00');
  assert.equal(hexOf('color(display-p3 0 0 1)'), '#0000FF');
});

test('abu-abu Display-P3 sama dengan abu-abu sRGB pada semua tingkat', () => {
  for (const v of ['0.2', '0.4', '0.6', '0.8']) {
    assert.equal(hexOf('color(display-p3 ' + v + ' ' + v + ' ' + v + ')'), hexOf('color(srgb ' + v + ' ' + v + ' ' + v + ')'), v);
  }
  // Setara dengan srgb-linear: 0.5 gamma = 0.21404 linear.
  assert.equal(hexOf('color(display-p3 0.5 0.5 0.5)'), hexOf('color(srgb-linear 0.21404114048223255 0.21404114048223255 0.21404114048223255)'));
});

test('color(display-p3 …) menjaga alfa dan memotong warna di luar gamut', () => {
  sameValue(hooks.parseColor('color(display-p3 0.2 0.4 0.6 / 0.25)'), { r: 27, g: 104, b: 157, a: 0.25 });
  sameValue(hooks.parseColor('color(display-p3 0.2 0.4 0.6 / 25%)'), { r: 27, g: 104, b: 157, a: 0.25 });
  const out = hooks.parseColor('color(display-p3 1.1 -0.1 0.5)');
  sameValue([out.r, out.g, out.b], [255, 0, 127]);
  assert.equal(hooks.parseColor('color(display-p3 0.5 0.5)'), null);
  assert.equal(hooks.parseColor('color(rec2020 0.5 0.5 0.5)'), null);
});

/* --------------------------------------------------------------- oklch */

test('oklch() dikonversi ke sRGB', () => {
  assert.equal(hexOf('oklch(0.7 0.15 30)'), '#ED7665');
  // Referensi CSS Color 4: merah dan biru primer.
  assert.equal(hexOf('oklch(62.8% 0.2577 29.23)'), '#FF0000');
  assert.equal(hexOf('oklch(45.2% 0.3132 264.05)'), '#0000FF');
  assert.equal(hexOf('oklch(0 0 0)'), '#000000');
  assert.equal(hexOf('oklch(1 0 0)'), '#FFFFFF');
  assert.equal(hexOf('oklch(100% 0 0)'), '#FFFFFF');
  assert.equal(hexOf('oklch(0.5 0 0)'), '#636363');
  assert.equal(hexOf('oklch(0.7 0.15 30deg)'), '#ED7665');
  sameValue(hooks.parseColor('oklch(0.7 0.15 30 / 0.5)'), { r: 237, g: 118, b: 101, a: 0.5 });
  assert.equal(hooks.parseColor('oklch(0.7 0.15)'), null);
});

/* -------------------------------------------------------- walkCssRules */

test('walkCssRules menelusuri aturan grup (@media, @supports, @layer, @container, @scope)', () => {
  const tokens = tokensFrom([
    {
      cssRules: [
        styleRule(':root', { '--a': '#ff0000' }),
        styleRule('.card', { '--ignored': '#00ff00' }),
        groupRule(4, [styleRule(':root', { '--b': '#00ff00' })]),
        groupRule(12, [styleRule('html', { '--c': '#0000ff' })]),
        // Chromium mengembalikan type 0 untuk aturan grup baru.
        groupRule(0, [styleRule(':root', { '--d': '#ffff00' })]),
        groupRule(0, [groupRule(0, [styleRule('html.dark', { '--e': '#00ffff' })])]),
        groupRule(0, [groupRule(4, [styleRule(':root[data-theme="dark"]', { '--f': '#ff00ff' })])]),
        groupRule(19, [styleRule(':root', { '--g': '#123456' })])
      ]
    }
  ]);
  sameValue(tokens.map((t) => t.name), ['--a', '--b', '--c', '--d', '--e', '--f', '--g']);
  sameValue(tokens.map((t) => t.hex), ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#00FFFF', '#FF00FF', '#123456']);
  sameValue(tokens.map((t) => t.selector), [':root', ':root', 'html', ':root', 'html.dark', ':root[data-theme="dark"]', ':root']);
});

test('walkCssRules membaca @import same-origin dan melewati yang lintas asal', () => {
  const imported = { cssRules: [styleRule(':root', { '--from-import': 'rgb(1 2 3)' })] };
  const blocked = importRule(() => {
    const err = new Error('Cannot access rules');
    err.name = 'SecurityError';
    throw err;
  });
  const tokens = tokensFrom([
    { cssRules: [importRule(imported), blocked, styleRule(':root', { '--after': '#123456' })] }
  ]);
  sameValue(tokens.map((t) => t.name), ['--from-import', '--after']);
  assert.equal(tokens[0].hex, '#010203');
});

test('walkCssRules tidak berhenti karena entri null atau grup yang tidak terbaca', () => {
  const unreadable = {
    type: 0,
    get cssRules() {
      throw new Error('tidak dapat dibaca');
    }
  };
  const tokens = tokensFrom([
    { cssRules: [null, styleRule(':root', { '--a': '#111111' }), unreadable, styleRule(':root', { '--b': '#222222' })] },
    { cssRules: [styleRule(':root', { '--c': '#333333' })] }
  ]);
  sameValue(tokens.map((t) => t.name), ['--a', '--b', '--c']);
});

test('walkCssRules membaca token inline <html> dan membatasi jumlah token', () => {
  const doc = new StubDocument();
  doc.documentElement.style = makeStyleDeclaration({ '--inline': '#abcdef' });
  const many = [];
  for (let i = 0; i < 200; i++) many.push(styleRule(':root', { ['--t' + i]: '#000000' }));
  doc.styleSheets = [{ cssRules: many }];
  const tokens = hooks.collectRootTokens(doc);
  assert.equal(tokens.length, 150);
  assert.equal(tokens[0].name, '--inline');
  assert.equal(tokens[0].selector, ':root (inline)');
  assert.equal(tokens[1].name, '--t0');
});

/* ----------------------------------------------------------- ekspor CSS */

test('ekspor CSS menyalin nilai token apa adanya, termasuk yang memuat "*/"', () => {
  const css = hooks.buildCssVariables(
    [],
    [
      { name: '--icon', value: 'url("a*/b.png")' },
      { name: '--ratio', value: 'calc(1px / 2)' }
    ],
    { url: 'https://example.test/a*/b' }
  );
  assert.ok(css.includes('  --icon: url("a*/b.png");'));
  assert.ok(css.includes('  --ratio: calc(1px / 2);'));
  assert.ok(css.trim().endsWith('}'));
  // Komentar kepala tetap aman: '*/' di dalam teks komentar dinetralkan,
  // sehingga satu-satunya '*/' pada bagian kepala adalah penutup komentar.
  const header = css.slice(0, css.indexOf(':root {'));
  assert.ok(header.includes('Sumber: https://example.test/a* /b'));
  assert.equal(header.split('*/').length - 1, 1);
  assert.match(header, /Diekspor: \d{4}-\d{2}-\d{2}T[\d:.]+Z \*\//);
  // Nilai token yang memuat '*/' justru tetap utuh (bukan 'a* /b.png').
  assert.ok(!css.includes('a* /b.png'));
  const body = css.slice(css.indexOf('  /* Token asli :root */'));
  assert.equal(body.split('*/').length - 1, 2);
});

test('ekspor CSS menulis palet dengan nama warna dan jumlah pemakaian', () => {
  const css = hooks.buildCssVariables(
    [{ hex: '#FF0000', count: 3, teks: 2, latar: 1, batas: 0, svg: 0 }],
    null,
    { url: 'https://example.test/' }
  );
  assert.ok(css.includes(':root {'));
  assert.ok(css.includes('  --ic-color-01: #FF0000; /* = Red (W3C) · 3x (teks, latar) */'));
  assert.equal(css.slice(0, css.indexOf(':root {')).split('*/').length - 1, 1);
  assert.ok(css.trim().endsWith('}'));

  const empty = hooks.buildCssVariables([], null, null);
  assert.ok(empty.includes('Belum ada warna untuk diekspor'));
});

test('ekspor CSS melewati nama token tidak valid dan menyimpan duplikat sebagai kandidat', () => {
  const css = hooks.buildCssVariables(
    [],
    [
      { name: '--ok', value: '1' },
      { name: '--ok', value: '2' },
      { name: 'bad', value: '3' },
      { name: '--sp ace', value: '4' },
      { name: '--ok;x', value: '5' }
    ],
    null
  );
  // Tanpa informasi kaskade, deklarasi pertama tetap menjadi deklarasi :root.
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('\n}'));
  assert.ok(rootBlock.includes('\n  --ok: 1;'));
  assert.ok(!rootBlock.includes('--ok: 2;'));
  // Duplikat tidak dibuang: disimpan sebagai kandidat berlabel di luar blok.
  assert.ok(css.includes('/* Deklarasi lain untuk token yang sama'));
  assert.ok(css.includes('   --ok: 2;  <-'));
  // Nama tidak valid tidak pernah diekspor, sebagai deklarasi maupun kandidat.
  assert.ok(!css.includes('bad'));
  assert.ok(!css.includes('--sp ace'));
  assert.ok(!css.includes('--ok;x'));
});

/* ------------------------------------------- kondisi grup & kaskade :root */

/**
 * Kumpulkan token :root dengan stub matchMedia / CSS.supports dan nilai
 * efektif :root (computed) sesuai pilihan penguji.
 */
function tokensWith(sheets, options) {
  const opts = options || {};
  const panel = loadColorPanel(opts);
  const doc = new StubDocument();
  doc.styleSheets = sheets;
  if (opts.computed) doc.documentElement.computed = opts.computed;
  doc.documentElement.matches = typeof opts.matchesRoot === 'function'
    ? opts.matchesRoot
    : (selector) => selector === ':root' || selector === 'html';
  if (opts.inline) doc.documentElement.style = makeStyleDeclaration(opts.inline);
  return panel.hooks.collectRootTokens(doc);
}

test('@media dievaluasi dengan matchMedia; kondisi tidak aktif dilewati', () => {
  const seen = [];
  const tokens = tokensWith([
    {
      cssRules: [
        styleRule(':root', { '--a': '#111111' }),
        groupRule(4, [styleRule(':root', { '--b': '#222222' })], { conditionText: '(min-width: 600px)' }),
        groupRule(4, [styleRule(':root', { '--c': '#333333' })], { conditionText: '(prefers-color-scheme: dark)' }),
        groupRule(4, [styleRule(':root', { '--d': '#444444' })], { conditionText: 'screen' }),
        groupRule(4, [styleRule(':root', { '--e': '#555555' })], { conditionText: '' }),
        groupRule(4, [styleRule(':root', { '--f': '#666666' })], { media: { mediaText: 'print' } })
      ]
    }
  ], { matchMedia: (text) => { seen.push(text); return { matches: text !== '(prefers-color-scheme: dark)' && text !== 'print' }; } });

  sameValue(tokens.map((t) => t.name), ['--a', '--b', '--d', '--e']);
  sameValue(seen, ['(min-width: 600px)', '(prefers-color-scheme: dark)', 'screen', 'print']);
  sameValue(tokens[1].conditions, [{ kind: 'media', text: '(min-width: 600px)', active: true }]);
  // Tanpa kueri, @media selalu berlaku dan matchMedia tidak dipanggil.
  sameValue(tokens[3].conditions, [{ kind: 'media', text: '', active: true }]);
});

test('@supports dievaluasi dengan CSS.supports; kondisi tidak aktif dilewati', () => {
  const seen = [];
  const tokens = tokensWith([
    {
      cssRules: [
        groupRule(12, [styleRule(':root', { '--a': '#111111' })], { conditionText: '(display: grid)' }),
        groupRule(12, [styleRule(':root', { '--b': '#222222' })], { conditionText: '(display: nonsense)' }),
        groupRule(12, [styleRule(':root', { '--c': '#333333' })], { constructor: { name: 'CSSSupportsRule' }, conditionText: 'not (display: grid)' })
      ]
    }
  ], { cssSupports: (text) => { seen.push(text); return text !== '(display: nonsense)'; } });

  sameValue(tokens.map((t) => t.name), ['--a', '--c']);
  sameValue(seen, ['(display: grid)', '(display: nonsense)', 'not (display: grid)']);
  sameValue(tokens[0].conditions, [{ kind: 'supports', text: '(display: grid)', active: true }]);
});

test('@container tidak dievaluasi dengan matchMedia dan tetap menjadi kandidat', () => {
  let mediaCalls = 0;
  const tokens = tokensWith([
    {
      cssRules: [
        groupRule(0, [styleRule(':root', { '--a': '#111111' })], {
          constructor: { name: 'CSSContainerRule' },
          containerName: 'card',
          containerQuery: '(min-width: 400px)',
          conditionText: '(min-width: 400px)'
        }),
        // Tanpa nama konstruktor: dikenali dari properti containerQuery.
        groupRule(0, [styleRule(':root', { '--b': '#222222' })], { containerQuery: '(min-width: 900px)' })
      ]
    }
  ], { matchMedia: () => { mediaCalls++; return { matches: true }; }, computed: { '--a': '#111111', '--b': '#222222' } });

  assert.equal(mediaCalls, 0);
  sameValue(tokens.map((t) => t.name), ['--a', '--b']);
  sameValue(tokens[0].conditions, [{ kind: 'container', text: '(min-width: 400px)', active: null }]);
  assert.equal(tokens[0].effective, null);
  assert.equal(hooks.tokenStatusLabel(tokens[0]), 'kandidat');
});

test('kondisi yang tidak dapat dievaluasi tidak membuat deklarasi dilewati', () => {
  // Tanpa matchMedia dan tanpa CSS.supports.
  const tokens = tokensWith([
    {
      cssRules: [
        groupRule(4, [styleRule(':root', { '--a': '#111111' })], { conditionText: '(min-width: 600px)' }),
        groupRule(12, [styleRule(':root', { '--b': '#222222' })], { conditionText: '(display: grid)' }),
        groupRule(0, [styleRule(':root', { '--c': '#333333' })], { constructor: { name: 'CSSScopeRule' }, start: '(.card)' }),
        groupRule(0, [styleRule(':root', { '--d': '#444444' })], { constructor: { name: 'CSSStartingStyleRule' } })
      ]
    }
  ], { computed: { '--a': '#111111', '--b': '#222222', '--c': '#333333', '--d': '#444444' } });

  sameValue(tokens.map((t) => t.name), ['--a', '--b', '--c', '--d']);
  sameValue(tokens.map((t) => t.effective), [null, null, null, null]);
  sameValue(tokens.map((t) => t.conditions.map((c) => c.kind)), [['media'], ['supports'], ['scope'], ['starting-style']]);
});

test('grup bersarang: kondisi luar yang tidak aktif menutup seluruh isinya', () => {
  let supportsCalls = 0;
  const tokens = tokensWith([
    {
      cssRules: [
        groupRule(4, [
          groupRule(12, [styleRule(':root', { '--x': '#111111' })], { conditionText: '(display: grid)' })
        ], { conditionText: '(prefers-color-scheme: dark)' }),
        groupRule(4, [
          groupRule(12, [styleRule(':root', { '--y': '#222222' })], { conditionText: '(display: grid)' })
        ], { conditionText: 'screen' })
      ]
    }
  ], {
    matchMedia: (text) => ({ matches: text === 'screen' }),
    cssSupports: () => { supportsCalls++; return true; }
  });

  sameValue(tokens.map((t) => t.name), ['--y']);
  // Aturan di dalam @media yang tidak aktif tidak dievaluasi sama sekali.
  assert.equal(supportsCalls, 1);
  sameValue(tokens[0].conditions, [
    { kind: 'media', text: 'screen', active: true },
    { kind: 'supports', text: '(display: grid)', active: true }
  ]);
});

test('@import dengan media tidak aktif dilewati; sumber stylesheet dicatat', () => {
  const dark = { href: 'https://cdn.test/gelap.css', cssRules: [styleRule(':root', { '--gelap': '#000000' })] };
  const light = { href: 'https://cdn.test/terang.css', cssRules: [styleRule(':root', { '--terang': '#ffffff' })] };
  const tokens = tokensWith([
    {
      href: 'https://situs.test/utama.css',
      cssRules: [
        importRule(dark, { media: { mediaText: '(prefers-color-scheme: dark)' } }),
        importRule(light, { media: { mediaText: 'screen' } }),
        importRule({ cssRules: [styleRule(':root', { '--tanpa-media': '#123456' })] })
      ]
    }
  ], { matchMedia: (text) => ({ matches: text === 'screen' }) });

  sameValue(tokens.map((t) => t.name), ['--terang', '--tanpa-media']);
  assert.equal(tokens[0].href, 'https://cdn.test/terang.css');
  assert.equal(tokens[0].sheet, 0);
  sameValue(tokens[0].conditions, [{ kind: 'media', text: 'screen', active: true }]);
  // Tanpa href sendiri, sumber tetap menunjuk stylesheet yang mengimpor.
  assert.equal(tokens[1].href, 'https://situs.test/utama.css');
});

test('deklarasi kembar tidak dibuang; nilai efektif ditentukan oleh kaskade', () => {
  const tokens = tokensWith([
    {
      href: 'https://situs.test/utama.css',
      cssRules: [
        styleRule(':root', { '--bg': '#ffffff' }),
        styleRule(':root', { '--bg': '#000000' }),
        styleRule('html[data-theme="dark"]', { '--bg': '#111111' }, ['--bg']),
        groupRule(0, [styleRule(':root', { '--fg': '#eeeeee' })], { constructor: { name: 'CSSLayerBlockRule' }, name: 'tema' })
      ]
    }
  ], {
    computed: { '--bg': '#111111', '--fg': '#eeeeee' },
    matchesRoot: (selector) => selector === ':root' || selector === 'html' || selector === 'html[data-theme="dark"]'
  });

  // Ketiga deklarasi --bg tetap ada dalam urutan sumber.
  sameValue(tokens.map((t) => t.name), ['--bg', '--bg', '--bg', '--fg']);
  sameValue(tokens.map((t) => t.value), ['#ffffff', '#000000', '#111111', '#eeeeee']);
  sameValue(tokens.map((t) => t.effective), [false, false, true, true]);
  sameValue(tokens.map((t) => t.important), [false, false, true, false]);
  sameValue(tokens.map((t) => t.effectiveValue), ['#111111', '#111111', '#111111', '#eeeeee']);
  sameValue(tokens[3].conditions, [{ kind: 'layer', text: 'tema', active: true }]);
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['tertimpa', 'tertimpa', 'efektif', 'efektif']);
  assert.equal(tokens[0].href, 'https://situs.test/utama.css');
  assert.equal(tokens[0].sheet, 0);
});

test('selector yang tidak cocok dengan <html> saat ini ditandai tidak berlaku', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule('html.dark', { '--bg': '#000000' }), styleRule(':root', { '--fg': '#111111' })] }
  ], { computed: { '--fg': '#111111' } });

  sameValue(tokens.map((t) => t.effective), [false, true]);
  assert.equal(tokens[0].effectiveValue, '');
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['tidak berlaku', 'efektif']);
});

test('nilai efektif yang tidak sama dengan deklarasi mana pun membuat semua kandidat', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--a': 'var(--brand)' }), styleRule(':root', { '--b': 'red' })] }
  ], { computed: { '--a': '#ff0000', '--b': 'red' } });

  // var() sudah disubstitusi browser: tidak ada deklarasi yang dapat dipastikan
  // sebagai pemenang, jadi keduanya tetap kandidat.
  sameValue(tokens.map((t) => t.effective), [null, true]);
  assert.equal(tokens[0].effectiveValue, '#ff0000');
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['kandidat', 'efektif']);
});

test('tanpa kaskade yang dapat dievaluasi, semua deklarasi tetap kandidat', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--a': '#111111' }), styleRule(':root', { '--a': '#222222' })] }
  ], { noComputedCustomProps: true });

  sameValue(tokens.map((t) => t.effective), [null, null]);
  sameValue(tokens.map((t) => t.effectiveValue), [null, null]);
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['kandidat', 'kandidat']);
});

test('gaya inline <html> ikut dievaluasi terhadap nilai efektif', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--a': '#111111' })] }
  ], { inline: { '--a': '#222222' }, computed: { '--a': '#222222' } });

  sameValue(tokens.map((t) => t.selector), [':root (inline)', ':root']);
  sameValue(tokens.map((t) => t.effective), [true, false]);
  assert.equal(tokens[0].sheet, -1);
  assert.equal(hooks.tokenSourceText(tokens[0]), ':root (inline) · gaya inline <html> · efektif');
});

test('ekspor CSS memakai nilai efektif dan menyimpan deklarasi lain sebagai kandidat', () => {
  const tokens = tokensWith([
    {
      href: 'https://situs.test/utama.css',
      cssRules: [
        styleRule(':root', { '--bg': '#ffffff' }),
        groupRule(4, [styleRule(':root', { '--bg': '#000000' })], { conditionText: '(prefers-color-scheme: dark)' }),
        styleRule('html[data-theme="dark"]', { '--bg': '#111111' }, ['--bg']),
        styleRule(':root', { '--fg': 'var(--brand)' })
      ]
    }
  ], {
    matchMedia: () => ({ matches: false }),
    computed: { '--bg': '#111111', '--fg': '#ff0000' },
    matchesRoot: (selector) => selector === ':root' || selector === 'html' || selector === 'html[data-theme="dark"]'
  });

  const css = hooks.buildCssVariables([], tokens, { url: 'https://situs.test/' });
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('\n}'));
  // Nilai efektif :root yang diekspor; deklarasi yang tidak aktif tidak ikut.
  assert.ok(rootBlock.includes('\n  --bg: #111111;'));
  assert.ok(!rootBlock.includes('#ffffff'));
  assert.ok(!rootBlock.includes('#000000'));
  // Nilai efektif yang tidak berasal dari deklarasi terbaca ditandai.
  assert.ok(rootBlock.includes('\n  --fg: #ff0000; /* nilai efektif :root (dihitung browser) */'));
  // Deklarasi yang tertimpa tetap dicatat sebagai kandidat dengan sumbernya.
  const others = css.slice(css.indexOf('/* Deklarasi lain'));
  assert.ok(others.includes('--bg: #ffffff;  <- :root · https://situs.test/utama.css · tertimpa'));
  // Deklarasi efektif tidak ikut dicatat sebagai kandidat.
  assert.ok(!others.includes('--bg: #111111 !important;'));
  assert.ok(others.includes('--fg: var(--brand);  <- :root · https://situs.test/utama.css · kandidat'));
  assert.ok(others.trim().endsWith('*/'));
  // Blok :root tidak diikuti deklarasi kandidat yang dapat mengubah nilainya.
  assert.ok(!/\n\s*--bg:\s*#ffffff;/.test(css.slice(css.indexOf('\n}') + 2, css.indexOf('/* Deklarasi lain'))));
});

test('ekspor CSS tidak mengekspor token yang tidak berlaku pada :root', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule('html.dark', { '--bg': '#000000' })] }
  ], { computed: {} });

  const css = hooks.buildCssVariables([], tokens, null);
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('\n}'));
  assert.ok(!rootBlock.includes('--bg'));
  assert.ok(css.includes('--bg: #000000;  <- html.dark · stylesheet #1 · tidak berlaku'));
});

test('stylesheet yang tidak dapat dibaca membuat status cascade tetap kandidat', () => {
  const blocked = {};
  Object.defineProperty(blocked, 'cssRules', {
    get() { throw new Error('SecurityError: stylesheet lintas asal'); }
  });
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--visible': '#123456' })] },
    blocked
  ], { computed: { '--visible': '#123456' } });

  sameValue(tokens.map((t) => t.effective), [null]);
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['kandidat']);
});

test('deklarasi :root identik tidak diklaim sebagai pemenang cascade tanpa bukti', () => {
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--same': '#123456' }), styleRule(':root', { '--same': '#123456' })] }
  ], { computed: { '--same': '#123456' } });
  sameValue(tokens.map((t) => t.effective), [null, null]);
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['kandidat', 'kandidat']);
});

test('ekspor palet menyensor URL halaman, URL stylesheet, selector, dan nilai token rahasia', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const pathToken = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const token = {
    name: '--brand-token', value: jwt,
    selector: ':root[data-token="private-value"]#' + pathToken,
    href: 'https://cdn.test/theme.css?access_token=abc123&v=2',
    conditions: [{ kind: 'media', text: '(min-width: 600px)' }],
    important: false, sheet: 0, effective: true, effectiveValue: jwt
  };
  const scan = {
    url: 'https://site.test/page?access_token=page-secret#id_token=fragment-secret',
    title: 'Halaman uji', elementsScanned: 1, truncated: false, colors: [], rootTokens: [token]
  };
  const json = hooks.buildPaletteJson(scan);
  const css = hooks.buildCssVariables([], [token], { url: scan.url });
  const source = hooks.tokenSourceText(token);
  for (const secret of [jwt, 'abc123', 'page-secret', 'fragment-secret', 'private-value', pathToken]) {
    assert.ok(!json.includes(secret), 'JSON membocorkan ' + secret + ': ' + json);
    assert.ok(!css.includes(secret), 'CSS membocorkan ' + secret + ': ' + css);
    assert.ok(!source.includes(secret), 'Sumber membocorkan ' + secret + ': ' + source);
  }
  assert.ok(json.includes('access_token=(disensor)'), json);
  assert.ok(json.includes('id_token=(disensor)'), json);
  assert.ok(css.includes('access_token=(disensor)'), css);
  assert.ok(json.includes('"value": "(disensor)"'), json);
});

test('sanitasi selector CSS menyensor nilai atribut berkutip dan tanpa kutip', () => {
  const selector = ':root[data-token=privatevalue][data-session="private-session"][data-theme=dark]';
  assert.equal(
    hooks.sanitizeCssSelector(selector),
    ':root[data-token=(disensor)][data-session="(disensor)"][data-theme=dark]'
  );

  const pathToken = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const withToken = ':root[data-build=' + pathToken + ']';
  assert.equal(hooks.sanitizeCssSelector(withToken), ':root[data-build=(disensor)]');
});

test('sanitasi URL menyensor token kredensial pada segmen path dan seluruh jalur ekspor', () => {
  const pathToken = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const url = 'https://cdn.test/assets/' + pathToken + '/theme.css?version=2';
  const safeUrl = 'https://cdn.test/assets/(disensor)/theme.css?version=2';

  assert.equal(hooks.sanitizeSourceUrl(url), safeUrl);
  assert.equal(
    hooks.sanitizeSourceUrl('https://cdn.test/api/access_token/short-secret/theme.css'),
    'https://cdn.test/api/access_token/(disensor)/theme.css'
  );

  const token = {
    name: '--theme',
    value: '#123456',
    selector: ':root',
    href: url,
    conditions: [],
    important: false,
    sheet: 0,
    effective: true,
    effectiveValue: '#123456'
  };
  const json = hooks.buildPaletteJson({
    url,
    title: 'Tema',
    elementsScanned: 1,
    truncated: false,
    colors: [],
    rootTokens: [token]
  });
  const css = hooks.buildCssVariables([], [token], { url });
  const source = hooks.tokenSourceText(token);

  for (const output of [json, css, source]) {
    assert.ok(!output.includes(pathToken), output);
    assert.ok(output.includes('(disensor)'), output);
  }
});

test('sanitizeSourceUrl mengenali nama parameter terenkode dan parameter bersarang', () => {
  assert.equal(hooks.sanitizeSourceUrl('https://x.test/a?api%5Fkey=secret123'), 'https://x.test/a?api%5Fkey=(disensor)');
  assert.equal(hooks.sanitizeSourceUrl('https://x.test/a?%61pi_key=secret123'), 'https://x.test/a?%61pi_key=(disensor)');
  assert.equal(hooks.sanitizeSourceUrl('https://x.test/a?token%3Dabc123'), 'https://x.test/a?token%3D(disensor)');
  // URL bersarang terenkode dan tanpa enkode.
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/redirect?next=https%3A%2F%2Fother.test%2Fcallback%3Faccess_token%3Dsecret123'),
    'https://x.test/redirect?next=https%3A%2F%2Fother.test%2Fcallback%3Faccess_token%3D(disensor)'
  );
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/redirect?next=https://other.test/callback?access_token=secret123'),
    'https://x.test/redirect?next=https://other.test/callback?access_token=(disensor)'
  );
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/a?page=2#next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3Dsecret123'),
    'https://x.test/a?page=2#next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3D(disensor)'
  );
  assert.equal(hooks.sanitizeSourceUrl('https://x.test/a?a=1%26token%3Dsecret123'), 'https://x.test/a?a=1%26token%3D(disensor)');
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/r?next=https%253A%252F%252Fother.test%252Fcb%253Faccess_token%253Dsecret123'),
    'https://x.test/r?next=https%253A%252F%252Fother.test%252Fcb%253Faccess_token%253D(disensor)'
  );
  // Tanda % liar tidak menghalangi pemeriksaan.
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3Dsecret123%'),
    'https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3D(disensor)'
  );
  // Segmen path bernama session di dalam nilai bersarang ikut disensor.
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/a?next=https%3A%2F%2Fcdn.test%2Fsession%2Fabc123%2Ftheme.css'),
    'https://x.test/a?next=https%3A%2F%2Fcdn.test%2Fsession%2F(disensor)%2Ftheme.css'
  );
  assert.equal(
    hooks.sanitizeSourceUrl('https://x.test/a?next=https://cdn.test/session/abc123/theme.css'),
    'https://x.test/a?next=https://cdn.test/session/(disensor)/theme.css'
  );
  // Pemisah terenkode di luar nilai parameter: seluruh nilai disensor.
  assert.equal(hooks.sanitizeSourceUrl('https%3A%2F%2Fother.test%2Fcb%3Faccess_token%3Dsecret123'), '(disensor)');
  assert.equal(hooks.sanitizeSourceUrl('https://x.test/cb%3Ftoken%3Dabc123?access_token=xyz789'), '(disensor)');

  const urls = [
    'https://x.test/a?page=2&q=secret123',
    'https://x.test/a?next=https://other.test/cb?page=2',
    'https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Fpage%3D2',
    'https://x.test/a?q=abc?def=ghi',
    'https://x.test/search?q=what%3Fwhy',
    'https://x.test/a%3Fb/c',
    'https://x.test/a?msg=100%25%26x%3D1',
    'https://x.test/a?filter=id%3D5'
  ];
  for (const url of urls) assert.equal(hooks.sanitizeSourceUrl(url), url, url);
});

test('parameter bersarang pada URL sumber tidak bocor ke JSON, CSS, dan teks sumber', () => {
  const url = 'https://site.test/halaman?next=https%3A%2F%2Fother.test%2Fcb%3Faccess_token%3Dsecret123';
  const token = {
    name: '--theme',
    value: '#123456',
    selector: ':root',
    href: url,
    conditions: [],
    important: false,
    sheet: 0,
    effective: true,
    effectiveValue: '#123456'
  };
  const json = hooks.buildPaletteJson({
    url,
    title: 'Tema',
    elementsScanned: 1,
    truncated: false,
    colors: [],
    rootTokens: [token]
  });
  const css = hooks.buildCssVariables([], [token], { url });
  const source = hooks.tokenSourceText(token);

  for (const output of [json, css, source]) {
    assert.ok(!output.includes('secret123'), output);
    assert.ok(output.includes('(disensor)'), output);
  }
});

test('URL sumber bersarang diproses sampai lima lapis dan dihentikan tanpa macet', () => {
  const nested = 'https://other.test/cb?access_token=secret123';
  const safe = 'https://other.test/cb?access_token=(disensor)';
  const wrap = (url, times) => {
    let out = url;
    for (let i = 0; i < times; i++) out = encodeURIComponent(out);
    return out;
  };

  for (let layers = 1; layers <= 5; layers++) {
    assert.equal(
      hooks.sanitizeSourceUrl('https://x.test/r?next=' + wrap(nested, layers)),
      'https://x.test/r?next=' + wrap(safe, layers),
      'lapisan ' + layers
    );
  }
  const deep = 'https://x.test/r?next=' + wrap(nested, 6);
  assert.doesNotThrow(() => hooks.sanitizeSourceUrl(deep));
  assert.equal(typeof hooks.sanitizeSourceUrl(deep), 'string');
});

test('batas kedalaman aturan CSS menandai cascade tidak lengkap', () => {
  let nested = styleRule(':root', { '--deep': '#123456' });
  for (let i = 0; i < 7; i++) nested = groupRule(0, [nested]);

  const tokens = tokensWith(
    [{ cssRules: [styleRule(':root', { '--deep': '#123456' }), nested] }],
    { computed: { '--deep': '#123456' } }
  );

  sameValue(tokens.map((token) => token.name), ['--deep']);
  sameValue(tokens.map((token) => token.effective), [null]);
  sameValue(tokens.map((token) => hooks.tokenStatusLabel(token)), ['kandidat']);
});

test('sumber tidak lengkap: deklarasi yang nilainya berbeda dari nilai efektif tetap tertimpa', () => {
  const blocked = {};
  Object.defineProperty(blocked, 'cssRules', {
    get() { throw new Error('SecurityError: stylesheet lintas asal'); }
  });
  const tokens = tokensWith([
    { cssRules: [styleRule(':root', { '--bg': '#ffffff' }), styleRule(':root', { '--bg': '#eeeeee' })] },
    blocked
  ], { computed: { '--bg': '#eeeeee' } });

  sameValue(tokens.map((t) => t.effective), [false, null]);
  sameValue(tokens.map((t) => hooks.tokenStatusLabel(t)), ['tertimpa', 'kandidat']);
});

test('nilai token berwarna tidak disensor meskipun namanya menyerupai kredensial', () => {
  const colorToken = {
    name: '--auth-color', value: '#123456', selector: ':root', href: '', conditions: [],
    important: false, sheet: 0, effective: true, effectiveValue: '#123456', hex: '#123456'
  };
  const textToken = {
    name: '--auth-token', value: 'rahasia-pendek', selector: ':root', href: '', conditions: [],
    important: false, sheet: 0, effective: true, effectiveValue: 'rahasia-pendek'
  };
  const scan = {
    url: 'https://site.test/', title: 'Uji', elementsScanned: 1, truncated: false,
    colors: [], rootTokens: [colorToken, textToken]
  };

  const json = hooks.buildPaletteJson(scan);
  const css = hooks.buildCssVariables([], [colorToken, textToken], { url: scan.url });

  assert.ok(json.includes('"name": "--auth-color"'), json);
  assert.ok(json.includes('"value": "#123456"'), json);
  assert.ok(css.includes('--auth-color: #123456;'), css);
  // Nilai non-warna tetap disensor berdasarkan nama token.
  assert.ok(!json.includes('rahasia-pendek'), json);
  assert.ok(!css.includes('rahasia-pendek'), css);
  assert.ok(css.includes('--auth-token: (disensor);'), css);
});

test('selector CSS tidak menyensor id dan class yang hanya bernama seperti kredensial', () => {
  assert.equal(
    hooks.sanitizeCssSelector('html.token#session[data-theme="dark"]'),
    'html.token#session[data-theme="dark"]'
  );
  assert.equal(
    hooks.sanitizeCssSelector('html.ghp_abcdefghijklmnopqrstuvwxyz1234567890'),
    'html.(disensor)'
  );
});

test('UI daftar token menampilkan label status, kondisi, dan sumber', () => {
  const panel = loadColorPanel({ matchMedia: () => ({ matches: true }) });
  const doc = new StubDocument();
  // Stub selector tidak mengimplementasikan pseudo-class :root; tirukan
  // perilaku browser agar tes cascade menguji implementasi, bukan keterbatasan stub.
  doc.documentElement.matches = (selector) => selector === ':root' || selector === 'html';
  doc.styleSheets = [
    {
      href: 'https://situs.test/utama.css',
      cssRules: [
        styleRule(':root', { '--bg': '#ffffff' }),
        groupRule(4, [styleRule(':root', { '--bg': '#000000' })], { conditionText: '(min-width: 600px)' })
      ]
    }
  ];
  doc.documentElement.computed = { '--bg': '#000000' };
  const scan = panel.hooks.scanPagePalette(doc);
  const state = panel.hooks.getState();
  panel.hooks.open();
  state.built = true;
  state.lastScan = scan;
  panel.hooks.renderPalette();
  const html = panel.hooks.getEls().paletBody.innerHTML;

  assert.ok(html.includes('--bg <span class="icc-muted">tertimpa</span>'), html);
  assert.ok(html.includes('--bg <span class="icc-muted">efektif</span>'), html);
  assert.ok(html.includes('#ffffff · :root'), html);
  assert.ok(html.includes('#000000 · :root · @media (min-width: 600px)'), html);
  assert.ok(html.includes('title=":root · https://situs.test/utama.css · tertimpa"'), html);
  assert.ok(html.includes('title=":root · @media (min-width: 600px) · https://situs.test/utama.css · efektif"'), html);
  // Nilai dengan karakter HTML tetap di-escape.
  assert.ok(!html.includes('<script'));
});

/* --------------------------------------------------------- palet halaman */

test('scanPagePalette menyertakan <html> dan <body>', () => {
  const doc = new StubDocument();
  doc.documentElement.computed = { backgroundColor: 'rgb(1, 2, 3)' };
  doc.body.computed = { backgroundColor: 'rgb(4, 5, 6)' };
  const div = doc.createElement('div');
  div.computed = { backgroundColor: 'rgb(7, 8, 9)' };
  doc.body.appendChild(div);

  const scan = hooks.scanPagePalette(doc);
  const hexes = scan.colors.map((c) => c.hex);
  assert.ok(hexes.includes('#010203'));
  assert.ok(hexes.includes('#040506'));
  assert.ok(hexes.includes('#070809'));
  assert.equal(scan.elementsScanned, 3);
  assert.equal(scan.totalElements, 3);
});

test('scanPagePalette hanya menghitung warna teks untuk elemen berteks sendiri', () => {
  const doc = new StubDocument();
  const inherited = { color: 'rgb(10, 20, 30)' };
  doc.documentElement.computed = inherited;
  doc.body.computed = inherited;
  const wrapper = doc.createElement('div');
  wrapper.computed = inherited;
  doc.body.appendChild(wrapper);
  const leaf = doc.createElement('span');
  leaf.computed = { color: 'rgb(200, 100, 50)' };
  leaf.appendChild(doc.createTextNode('Teks'));
  wrapper.appendChild(leaf);
  const sibling = doc.createElement('span');
  sibling.computed = inherited;
  sibling.appendChild(doc.createTextNode('Lain'));
  wrapper.appendChild(sibling);
  const blank = doc.createElement('i');
  blank.computed = { color: 'rgb(1, 1, 1)' };
  wrapper.appendChild(blank);
  const whitespace = doc.createElement('em');
  whitespace.computed = { color: 'rgb(2, 2, 2)' };
  whitespace.appendChild(doc.createTextNode('   '));
  wrapper.appendChild(whitespace);

  const byHex = new Map(hooks.scanPagePalette(doc).colors.map((c) => [c.hex, c]));
  // Warna warisan hanya dihitung sekali: pada elemen yang benar-benar berteks.
  assert.equal(byHex.get('#0A141E').teks, 1);
  assert.equal(byHex.get('#C86432').teks, 1);
  // Elemen tanpa teks dan elemen yang hanya berisi spasi tidak dihitung.
  assert.ok(!byHex.has('#010101'));
  assert.ok(!byHex.has('#020202'));
});

test('scanPagePalette mengomposit warna semi-transparan di atas latar efektif', () => {
  const doc = new StubDocument();
  doc.body.computed = { backgroundColor: 'rgb(255, 0, 0)' };
  const panel = doc.createElement('div');
  panel.computed = { backgroundColor: 'rgba(0, 0, 0, 0.5)' };
  doc.body.appendChild(panel);
  const label = doc.createElement('span');
  label.computed = { color: 'rgba(255, 255, 255, 0.5)' };
  label.appendChild(doc.createTextNode('Label'));
  panel.appendChild(label);

  const byHex = new Map(hooks.scanPagePalette(doc).colors.map((c) => [c.hex, c]));
  // Hitam 50% di atas merah, bukan di atas putih.
  assert.equal(byHex.get('#800000').latar, 1);
  assert.ok(!byHex.has('#808080'));
  // Teks putih 50% di atas latar efektif panel (#800000).
  assert.equal(byHex.get('#C08080').teks, 1);
  assert.ok(!byHex.has('#FFFFFF'));
});

/* ------------------------------------------------------ pemetaan piksel */

test('mapPointToImage mematuhi object-fit dan object-position', () => {
  const img = document.createElement('img');
  img.naturalWidth = 200;
  img.naturalHeight = 100;
  img.rect = { left: 0, top: 0, width: 100, height: 100 };

  // fill: 1 px natural = 0.5 px CSS.
  let m = hooks.mapPointToImage(img, 50, 50);
  sameValue([m.x, m.y, m.inside], [100, 50, true]);

  // contain: skala 0.5, gambar 100x50 di tengah vertikal (offset 25).
  img.computed = { objectFit: 'contain' };
  m = hooks.mapPointToImage(img, 50, 50);
  sameValue([m.x, m.y, m.inside], [100, 50, true]);
  assert.equal(hooks.mapPointToImage(img, 50, 10).inside, false);

  // cover: skala 1, gambar 200x100 terpusat (offset x -50) — area yang
  // terlihat adalah natural x 50..150.
  img.computed = { objectFit: 'cover' };
  m = hooks.mapPointToImage(img, 50, 50);
  sameValue([m.x, m.y, m.inside], [100, 50, true]);
  m = hooks.mapPointToImage(img, 5, 50);
  sameValue([m.x, m.y, m.inside], [55, 50, true]);
  assert.equal(hooks.mapPointToImage(img, 150, 50).inside, false);

  // Sintaks 4 nilai: right 10px bottom 20px.
  img.computed = { objectFit: 'contain', objectPosition: 'right 10px bottom 20px' };
  m = hooks.mapPointToImage(img, 80, 40);
  sameValue([m.x, m.y, m.inside], [180, 20, true]);

  // calc() tidak dapat dipetakan: jangan menebak posisi.
  img.computed = { objectFit: 'contain', objectPosition: 'calc(50% - 2px) 0px' };
  assert.equal(hooks.mapPointToImage(img, 50, 50), null);
});

test('sampleSameOrigin membaca satu piksel lewat kanvas 1x1', async () => {
  const img = document.createElement('img');
  img.naturalWidth = 4000;
  img.naturalHeight = 3000;
  img.rect = { left: 0, top: 0, width: 400, height: 300 };
  img.pixelAt = (x, y) => (x === 2000 && y === 1500 ? { r: 0x12, g: 0x34, b: 0x56 } : { r: 0, g: 0, b: 0 });

  const before = document.createdCanvases.length;
  const result = await hooks.sampleSameOrigin(img, 200, 150);
  sameValue(result, { ok: true, hex: '#123456', x: 2000, y: 1500 });

  const canvas = document.createdCanvases[before];
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(canvas.drawCalls.length, 1);
  assert.equal(canvas.drawCalls[0][0], img);
  sameValue(canvas.drawCalls[0].slice(1), [2000, 1500, 1, 1, 0, 0, 1, 1]);
});

test('sampleSameOrigin menolak titik di luar gambar dan kanvas yang tainted', async () => {
  const img = document.createElement('img');
  img.naturalWidth = 100;
  img.naturalHeight = 100;
  img.rect = { left: 0, top: 0, width: 100, height: 100 };
  img.pixelAt = () => ({ r: 1, g: 2, b: 3 });

  sameValue(await hooks.sampleSameOrigin(img, 150, 50), { ok: false, reason: 'outside-image' });
  sameValue(await hooks.sampleSameOrigin(null, 0, 0), { ok: false, reason: 'no-image' });
  sameValue(await hooks.sampleSameOrigin(document.createElement('div'), 0, 0), { ok: false, reason: 'unsupported' });

  img.tainted = true;
  sameValue(await hooks.sampleSameOrigin(img, 50, 50), { ok: false, reason: 'tainted' });
});

test('sampleSameOrigin memetakan gambar latar dengan background-size/-position/-repeat', async () => {
  const url = 'https://example.test/bg.png';
  shared.images.set(url, {
    width: 100,
    height: 100,
    pixelAt: (x, y) => (x === 50 && y === 50 ? { r: 0x12, g: 0x34, b: 0x56 } : { r: 0, g: 0, b: 0 })
  });
  const el = document.createElement('div');
  el.rect = { left: 100, top: 50, width: 200, height: 100 };
  el.computed = {
    backgroundImage: 'url("' + url + '")',
    backgroundSize: '50px 50px',
    backgroundPosition: '10px 20px',
    backgroundRepeat: 'no-repeat'
  };
  const target = { element: el, url, kind: 'background' };

  // Ubin pertama berukuran 50x50 di (110, 70): titik (135, 95) -> piksel (50, 50).
  let result = await hooks.sampleSameOrigin(target, 135, 95);
  sameValue(result, { ok: true, hex: '#123456', x: 50, y: 50 });

  // no-repeat: titik di luar ubin tidak tertutup gambar.
  sameValue(await hooks.sampleSameOrigin(target, 105, 55), { ok: false, reason: 'outside-image' });

  // repeat: titik di ubin kedua dipetakan secara modulo.
  el.computed.backgroundRepeat = 'repeat';
  result = await hooks.sampleSameOrigin(target, 185, 145);
  sameValue(result, { ok: true, hex: '#123456', x: 50, y: 50 });

  // cover: ubin 200x100 memenuhi kotak, titik (200, 100) -> piksel (50, 50).
  el.computed.backgroundSize = 'cover';
  el.computed.backgroundPosition = '50% 50%';
  result = await hooks.sampleSameOrigin(target, 200, 100);
  sameValue(result, { ok: true, hex: '#123456', x: 50, y: 50 });

  // Ukuran tidak didukung (calc) dan beberapa layer: jangan menebak.
  el.computed.backgroundSize = 'calc(50% - 2px) auto';
  sameValue(await hooks.sampleSameOrigin(target, 200, 100), { ok: false, reason: 'unmapped' });
  el.computed.backgroundSize = 'cover';
  el.computed.backgroundImage = 'url("' + url + '"), url("' + url + '")';
  sameValue(await hooks.sampleSameOrigin(target, 200, 100), { ok: false, reason: 'multi-layer' });
});

test('sampleSameOrigin memuat gambar latar lintas asal secara anonymous', async () => {
  const url = 'https://cdn.example.test/bg.png';
  shared.images.set(url, { width: 10, height: 10, pixelAt: () => ({ r: 9, g: 9, b: 9 }) });
  const created = [];
  const Base = window.Image;
  window.Image = class extends Base {
    constructor() {
      super();
      created.push(this);
    }
  };
  try {
    const el = document.createElement('div');
    el.rect = { left: 0, top: 0, width: 20, height: 20 };
    el.computed = { backgroundImage: 'url("' + url + '")', backgroundSize: 'auto', backgroundPosition: '0px 0px' };
    const result = await hooks.sampleSameOrigin({ element: el, url, kind: 'background' }, 5, 5);
    sameValue(result, { ok: true, hex: '#090909', x: 5, y: 5 });
    assert.equal(created.length, 1);
    assert.equal(created[0].crossOrigin, 'anonymous');

    // Gambar yang gagal dimuat tidak membuat proses memilih macet.
    const missing = { element: el, url: 'https://cdn.example.test/hilang.png', kind: 'background' };
    sameValue(await hooks.sampleSameOrigin(missing, 5, 5), { ok: false, reason: 'bg-load-failed' });
  } finally {
    window.Image = Base;
  }
});

test('sampleViewportCapture memotong satu piksel dari bitmap tangkapan', async () => {
  const bitmap = {
    width: 2560,
    height: 1440,
    closed: false,
    pixelAt(x, y) {
      return x === 1280 && y === 720 ? { r: 0xab, g: 0xcd, b: 0xef } : { r: 0, g: 0, b: 0 };
    },
    close() {
      this.closed = true;
    }
  };
  window.captureBitmap = bitmap;

  const before = document.createdCanvases.length;
  const result = await hooks.sampleViewportCapture('data:image/png;base64,AAAA', 640, 360, { width: 1280, height: 720 });
  sameValue(result, { ok: true, hex: '#ABCDEF', x: 1280, y: 720, bitmapWidth: 2560, bitmapHeight: 1440 });

  const canvas = document.createdCanvases[before];
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(canvas.drawCalls.length, 1);
  assert.equal(canvas.drawCalls[0][0], bitmap);
  sameValue(canvas.drawCalls[0].slice(1), [1280, 720, 1, 1, 0, 0, 1, 1]);
  assert.equal(bitmap.closed, true);
});

/* ------------------------------------------------------------- UI panel */

test('panel memakai shadow root tertutup', () => {
  const panel = loadColorPanel();
  panel.hooks.open();
  const els = panel.hooks.getEls();
  assert.equal(els.shadow.mode, 'closed');
  assert.equal(els.host.shadowRoot, null);
});

test('Esc di dalam input panel tidak menutup panel', () => {
  const panel = loadColorPanel();
  panel.hooks.startPointPick();
  const state = panel.hooks.getState();
  const host = panel.hooks.getEls().host;
  const input = panel.document.createElement('input');

  // Event dari dalam shadow root di-retarget ke host; composedPath()[0]
  // memberi node asli di dalam panel.
  const inInput = makeEvent('keydown', {
    key: 'Escape',
    target: host,
    composedPath: () => [input, host, panel.document.body, panel.document.documentElement]
  });
  panel.document.dispatch('keydown', inInput);
  assert.equal(state.open, true);
  assert.equal(state.picking, 'point');
  assert.equal(inInput.defaultPrevented, false);

  // Dari tombol (bukan input): Esc membatalkan pemilihan.
  const button = panel.document.createElement('button');
  const inButton = makeEvent('keydown', {
    key: 'Escape',
    target: host,
    composedPath: () => [button, host, panel.document.body, panel.document.documentElement]
  });
  panel.document.dispatch('keydown', inButton);
  assert.equal(state.picking, null);
  assert.equal(inButton.defaultPrevented, true);

  // Tanpa pemilihan aktif, Esc menutup panel.
  const closing = makeEvent('keydown', {
    key: 'Escape',
    target: host,
    composedPath: () => [button, host, panel.document.body, panel.document.documentElement]
  });
  panel.document.dispatch('keydown', closing);
  assert.equal(state.open, false);
});

test('klik halaman ditelan selama tangkapan piksel berjalan', () => {
  const panel = loadColorPanel();
  panel.hooks.startPointPick();
  const state = panel.hooks.getState();
  state.busy = 'capture';

  const link = panel.document.createElement('a');
  const click = makeEvent('click', { target: link, clientX: 10, clientY: 10 });
  panel.document.dispatch('click', click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.propagationStopped, true);
  assert.equal(state.current, null);

  const down = makeEvent('mousedown', { target: link });
  panel.document.dispatch('mousedown', down);
  assert.equal(down.defaultPrevented, true);
});

test('memuat riwayat dan memeriksa HEX menyimpan tab aktif', async () => {
  const saved = [];
  const chrome = {
    runtime: { id: 'uji-ekstensi', lastError: null, onMessage: { addListener() {} }, sendMessage() {} },
    storage: {
      local: {
        get: () => Promise.resolve({ icColorHistory: [], icColorPrefs: {} }),
        set: (values) => {
          saved.push(values);
          return Promise.resolve();
        }
      }
    }
  };
  const panel = loadColorPanel({ chrome });
  await panel.hooks.ready;
  panel.hooks.open();
  const state = panel.hooks.getState();
  const root = panel.hooks.getEls().root;
  const clickRoot = (btn) => root.listeners.click[0].fn(makeEvent('click', { target: btn }));

  state.tab = 'riwayat';
  state.history = [{ hex: '#123456', role: 'pipet', source: 'uji', tag: '', ts: 1 }];
  const historyBtn = panel.document.createElement('button');
  historyBtn.setAttribute('data-act', 'history-load');
  historyBtn.setAttribute('data-idx', '0');
  clickRoot(historyBtn);
  assert.equal(state.tab, 'live');
  assert.equal(state.current.hex, '#123456');

  await waitFor(() => saved.length >= 1);
  sameValue(saved.map((v) => v.icColorPrefs.tab), ['live']);

  state.tab = 'basis';
  const hexBtn = panel.document.createElement('button');
  hexBtn.setAttribute('data-act', 'inspect-hex');
  hexBtn.setAttribute('data-hex', '#ABCDEF');
  hexBtn.setAttribute('data-role', 'basis');
  clickRoot(hexBtn);
  assert.equal(state.tab, 'live');
  assert.equal(state.current.hex, '#ABCDEF');

  await waitFor(() => saved.length >= 2);
  sameValue(saved.map((v) => v.icColorPrefs.tab), ['live', 'live']);
});

/* ------------------------------------------------- berhenti total (stop) */

/** Stub chrome: storage lokal kosong; `sendMessage` tidak pernah menjawab. */
function silentChrome(saved) {
  return {
    runtime: { id: 'uji-ekstensi', lastError: null, onMessage: { addListener() {} }, sendMessage() {} },
    storage: {
      local: {
        get: () => Promise.resolve({ icColorHistory: [], icColorPrefs: {} }),
        set: (values) => {
          if (saved) saved.push(values);
          return Promise.resolve();
        }
      }
    }
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('menutup panel membatalkan tangkapan, frame, timer, dan melepas elemen terakhir', async () => {
  const panel = loadColorPanel({ chrome: silentChrome() });
  await panel.hooks.ready;
  panel.hooks.open();
  const state = panel.hooks.getState();
  const els = panel.hooks.getEls();
  const el = panel.document.createElement('div');
  el.rect = { left: 0, top: 0, width: 200, height: 200 };
  panel.document.body.appendChild(el);

  panel.hooks.startPointPick();
  assert.equal(state.picking, 'point');
  assert.ok(panel.document.documentElement.classList.contains('ic-color-picking'));
  panel.hooks.inspectElement(el, { pin: true, record: false });
  assert.equal(state.lastElement, el);

  // Tangkapan viewport yang belum dijawab service worker.
  const pending = panel.hooks.pickPointAt(50, 50, el);
  assert.equal(state.busy, 'capture');
  assert.ok(panel.window.pendingTimers() >= 1);

  panel.hooks.close();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error, 'cancelled');
  assert.equal(state.open, false);
  assert.equal(state.picking, null);
  assert.equal(state.busy, null);
  assert.equal(state.lastElement, null);
  assert.equal(panel.window.pendingTimers(), 0);
  assert.equal(panel.window.pendingFrames(), 0);
  assert.ok(!panel.document.documentElement.classList.contains('ic-color-picking'));
  assert.equal(els.host.hidden, true);
  assert.equal(els.lens.hidden, true);

  // Tidak ada pekerjaan yang muncul belakangan setelah ditutup.
  await tick();
  assert.equal(panel.window.pendingTimers(), 0);
  assert.equal(panel.window.pendingFrames(), 0);
});

test('Esc saat tangkapan berjalan membatalkan permintaan tanpa menutup panel', async () => {
  const panel = loadColorPanel({ chrome: silentChrome() });
  await panel.hooks.ready;
  panel.hooks.open();
  const state = panel.hooks.getState();
  panel.hooks.startPointPick();
  const pending = panel.hooks.pickPointAt(10, 10, panel.document.createElement('div'));
  assert.equal(state.busy, 'capture');

  panel.document.dispatch('keydown', makeEvent('keydown', { key: 'Escape', target: panel.document.body }));
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error, 'cancelled');
  assert.equal(state.open, true);
  assert.equal(state.busy, null);
  assert.equal(state.picking, null);
});

test('tangkapan yang tidak dijawab berakhir karena batas waktu', async () => {
  const panel = loadColorPanel({ chrome: silentChrome() });
  await panel.hooks.ready;
  panel.hooks.open();
  const state = panel.hooks.getState();
  const realSetTimeout = panel.window.setTimeout;
  panel.window.setTimeout = (fn) => realSetTimeout(fn, 5);
  try {
    const result = await panel.hooks.pickPointAt(10, 10, panel.document.createElement('div'));
    assert.equal(result.ok, false);
    assert.match(result.error, /tidak menjawab/);
    assert.equal(state.busy, null);
    assert.equal(panel.window.pendingTimers(), 0);
  } finally {
    panel.window.setTimeout = realSetTimeout;
  }
});

test('pemuatan gambar latar dibatalkan saat pemilihan dihentikan', async () => {
  const panel = loadColorPanel();
  const url = 'https://cdn.example.test/lambat.png';
  panel.images.set(url, { hang: true });
  const el = panel.document.createElement('div');
  el.rect = { left: 0, top: 0, width: 200, height: 100 };
  el.computed = { backgroundImage: 'url("' + url + '")', backgroundSize: 'auto', backgroundPosition: '0px 0px' };
  const target = { element: el, url, kind: 'background' };

  const pending = panel.hooks.sampleSameOrigin(target, 10, 10);
  assert.equal(panel.window.pendingTimers(), 1);
  panel.hooks.stopLiveDetection(true);
  sameValue(await pending, { ok: false, reason: 'bg-load-failed' });
  assert.equal(panel.window.pendingTimers(), 0);
});

test('pemuatan gambar yang menggantung berakhir karena batas waktu', async () => {
  const panel = loadColorPanel();
  const url = 'https://cdn.example.test/gantung.png';
  panel.images.set(url, { hang: true });
  const el = panel.document.createElement('div');
  el.rect = { left: 0, top: 0, width: 200, height: 100 };
  el.computed = { backgroundImage: 'url("' + url + '")', backgroundSize: 'auto', backgroundPosition: '0px 0px' };
  const realSetTimeout = panel.window.setTimeout;
  panel.window.setTimeout = (fn) => realSetTimeout(fn, 5);
  try {
    const result = await panel.hooks.sampleSameOrigin({ element: el, url, kind: 'background' }, 10, 10);
    sameValue(result, { ok: false, reason: 'bg-load-failed' });
    assert.equal(panel.window.pendingTimers(), 0);
  } finally {
    panel.window.setTimeout = realSetTimeout;
  }
});

test('sampleViewportCapture melepas bitmap walau pembacaan piksel gagal', async () => {
  const bitmap = {
    width: 800,
    height: 600,
    closed: false,
    close() {
      this.closed = true;
    }
  };
  window.captureBitmap = bitmap;
  // Tanpa pixelAt, getImageData pada kanvas tiruan melempar.
  const result = await hooks.sampleViewportCapture('data:image/png;base64,AAAA', 10, 10, { width: 800, height: 600 });
  assert.equal(result.ok, false);
  assert.match(result.error, /tidak dapat dibaca/);
  assert.equal(bitmap.closed, true);
});

test('scroll dan resize hanya menjadwalkan satu frame lensa', async () => {
  const panel = loadColorPanel();
  await panel.hooks.ready;
  assert.equal(panel.window.dispatch('scroll'), 1);
  panel.hooks.open();
  panel.window.dispatch('scroll');
  panel.window.dispatch('scroll');
  panel.window.dispatch('resize');
  assert.equal(panel.window.pendingFrames(), 1);
  panel.window.flushFrames();
  assert.equal(panel.window.pendingFrames(), 0);

  panel.hooks.close();
  panel.window.dispatch('scroll');
  panel.window.dispatch('resize');
  assert.equal(panel.window.pendingFrames(), 0);
});

test('preferensi disimpan langsung saat panel ditutup, bukan lewat timer', async () => {
  const saved = [];
  const panel = loadColorPanel({ chrome: silentChrome(saved) });
  await panel.hooks.ready;
  panel.hooks.open();
  panel.hooks.startStyleLive();
  assert.equal(panel.window.pendingTimers(), 1);
  panel.hooks.close();
  assert.equal(panel.window.pendingTimers(), 0);
  await tick();
  assert.equal(saved.length, 1);
  sameValue(saved[0].icColorPrefs, { tab: 'live', side: 'right', collapsed: false, liveMode: 'style' });
});
