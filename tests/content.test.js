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
  // jadi hasil yang benar harus mempertahankan 'linearGradient'. Rantai
  // berhenti pada leluhur pertama yang membuat selector unik.
  assert.equal(hooks.buildSelector(gradient), 'defs > linearGradient');
  assertResolves(document, hooks.buildSelector(gradient), gradient);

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

/* ------------------------------------------------- selector unik & fallback */

/** Selector yang dihasilkan harus menunjuk tepat satu elemen: target itu sendiri. */
function assertResolves(document, selector, el) {
  assert.equal(typeof selector, 'string');
  const list = document.querySelectorAll(selector);
  assert.equal(list.length, 1, 'selector harus cocok tepat satu elemen: ' + selector);
  assert.equal(list[0], el, 'selector harus menunjuk target: ' + selector);
}

/** Bangun pohon uji: map nama -> elemen. */
function buildTree(document, spec) {
  const nodes = {};
  const make = (name, tag, parent) => {
    const el = document.createElement(tag);
    nodes[name] = el;
    parent.appendChild(el);
    return el;
  };
  for (const [name, tag, parentName] of spec) make(name, tag, parentName ? nodes[parentName] : document.body);
  return nodes;
}

test('selector mengutamakan ID dan atribut pengenal yang stabil', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [
    ['outer', 'div', null], ['inner', 'section', 'outer'], ['btn', 'button', 'inner'],
    ['mail', 'input', null], ['hero', 'div', null], ['link', 'a', null]
  ]);
  n.outer.id = 'app';
  n.inner.id = 'inner';
  n.btn.id = 'save';
  n.btn.setAttribute('data-testid', 'save-button');
  n.mail.setAttribute('name', 'email');
  n.hero.className = 'hero-banner';
  n.link.setAttribute('href', '/about');

  // ID sudah unik: tidak perlu leluhur atau atribut lain.
  assert.equal(hooks.buildSelector(n.btn), '#save');
  // Atribut stabil lebih dulu daripada class umum dan struktur.
  assert.equal(hooks.buildSelector(n.mail), '[name="email"]');
  // Class yang hanya dipakai satu elemen di dokumen boleh berdiri sendiri.
  assert.equal(hooks.buildSelector(n.hero), '.hero-banner');
  assert.equal(hooks.buildSelector(n.link), '[href="/about"]');
  for (const name of Object.keys(n)) assertResolves(document, hooks.buildSelector(n[name]), n[name]);
});

test('selector tanpa ID memakai rantai berpenanda dan berhenti saat unik', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [
    ['main', 'main', null], ['card', 'div', 'main'], ['title', 'h3', 'card'], ['text', 'p', 'card'],
    ['other', 'span', 'main']
  ]);
  n.card.className = 'card';
  n.title.className = 'card-title';
  // Class card-title dipakai dua elemen, jadi bukan identitas tunggal.
  n.other.className = 'card-title';
  assert.equal(hooks.buildSelector(n.title), 'div.card > h3.card-title');
  assert.equal(hooks.buildSelector(n.text), 'div.card > p');
  assertResolves(document, hooks.buildSelector(n.title), n.title);
  assertResolves(document, hooks.buildSelector(n.text), n.text);
});

test('banyak elemen dengan class sama tetap menghasilkan selector unik', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [['list', 'ul', null], ['a', 'li', 'list'], ['b', 'li', 'list'], ['c', 'li', 'list']]);
  for (const key of ['a', 'b', 'c']) n[key].className = 'item';

  const selectors = ['a', 'b', 'c'].map((key) => hooks.buildSelector(n[key]));
  assert.deepEqual(selectors, ['ul > li.item:nth-of-type(1)', 'ul > li.item:nth-of-type(2)', 'ul > li.item:nth-of-type(3)']);
  ['a', 'b', 'c'].forEach((key, i) => assertResolves(document, selectors[i], n[key]));
});

test('struktur DOM identik dibedakan lewat posisi, bukan class', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [
    ['wrap', 'div', null],
    ['card1', 'div', 'wrap'], ['t1', 'h3', 'card1'], ['p1', 'p', 'card1'],
    ['card2', 'div', 'wrap'], ['t2', 'h3', 'card2'], ['p2', 'p', 'card2']
  ]);
  for (const key of ['card1', 'card2']) n[key].className = 'card';
  for (const key of ['t1', 't2']) n[key].className = 'card-title';
  for (const key of ['p1', 'p2']) n[key].className = 'card-text';

  // Class card-title dipakai dua elemen, jadi tidak boleh menjadi satu-satunya
  // identitas; posisi saudara yang membedakannya.
  assert.equal(hooks.buildSelector(n.t1), 'div.card:nth-of-type(1) > h3.card-title');
  assert.equal(hooks.buildSelector(n.t2), 'div.card:nth-of-type(2) > h3.card-title');
  for (const key of Object.keys(n)) assertResolves(document, hooks.buildSelector(n[key]), n[key]);
});

test('ID ganda tidak dipakai mentah: selector memakai tag atau struktur', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [['box', 'div', null], ['chip', 'span', null]]);
  n.box.id = 'dup';
  n.chip.id = 'dup';

  // '#dup' cocok dua elemen, jadi ditolak; 'div#dup' hanya cocok satu.
  assert.equal(hooks.buildSelector(n.box), 'div#dup');
  assert.equal(hooks.buildSelector(n.chip), 'span#dup');
  assertResolves(document, hooks.buildSelector(n.box), n.box);
  assertResolves(document, hooks.buildSelector(n.chip), n.chip);

  // Leluhur ber-id ganda juga tidak boleh membuat selector ambigu.
  const m = buildTree(document, [['g1', 'div', null], ['g2', 'div', null], ['c1', 'b', 'g1'], ['c2', 'b', 'g2']]);
  m.g1.id = 'g';
  m.g2.id = 'g';
  for (const key of ['c1', 'c2']) assertResolves(document, hooks.buildSelector(m[key]), m[key]);
  assert.notEqual(hooks.buildSelector(m.c1), hooks.buildSelector(m.c2));
});

test('karakter khusus pada ID, class, dan atribut di-escape dengan benar', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [
    ['colon', 'div', null], ['digit', 'div', null], ['tailwind', 'div', null],
    ['quoted', 'button', null], ['plain', 'span', null]
  ]);
  n.colon.id = 'a:b.c';
  n.digit.id = '123';
  n.tailwind.className = 'w-[138px]';
  n.quoted.setAttribute('data-testid', 'a"b\\c');
  n.plain.className = 'md:flex';

  assert.equal(hooks.buildSelector(n.colon), '#a\\:b\\.c');
  assert.equal(hooks.buildSelector(n.digit), '#\\31 23');
  assert.equal(hooks.buildSelector(n.tailwind), '.w-\\[138px\\]');
  assert.equal(hooks.buildSelector(n.quoted), '[data-testid="a\\"b\\\\c"]');
  // Class khusus yang tidak unik tidak dipakai; rantai memakai class yang
  // di-escape dan tetap diverifikasi.
  const selector = hooks.buildSelector(n.plain);
  assert.ok(selector.indexOf('md\\:flex') >= 0, selector);
  for (const key of Object.keys(n)) assertResolves(document, hooks.buildSelector(n[key]), n[key]);
});

test('fallback escId tanpa CSS.escape menghasilkan selector yang sama', () => {
  const withCss = loadContent();
  const withoutCss = loadContent({ noCssEscape: true });
  const setup = (document) => {
    const n = buildTree(document, [['a', 'div', null], ['b', 'div', null], ['c', 'input', null]]);
    n.a.id = 'a:b.c';
    n.b.id = '123';
    n.c.setAttribute('name', 'x"y');
    return n;
  };
  const first = setup(withCss.document);
  const second = setup(withoutCss.document);
  for (const key of ['a', 'b', 'c']) {
    const selector = withoutCss.hooks.buildSelector(second[key]);
    assert.equal(selector, withCss.hooks.buildSelector(first[key]));
    assertResolves(withoutCss.document, selector, second[key]);
  }
});

test('selector dibangun ulang mengikuti perubahan DOM', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [['list', 'ul', null], ['first', 'li', 'list']]);
  n.first.className = 'item';
  // Saat class item masih unik di dokumen, selector terpendek adalah class itu.
  const before = hooks.buildSelector(n.first);
  assert.equal(before, '.item');

  // DOM berubah: elemen kembar disisipkan sehingga selector lama tidak unik.
  const clone = document.createElement('li');
  clone.className = 'item';
  n.list.appendChild(clone);
  assert.equal(document.querySelectorAll(before).length, 2);

  // Selector baru tetap menunjuk elemen target, bukan saudara barunya.
  const after = hooks.buildSelector(n.first);
  assert.equal(after, 'ul > li.item:nth-of-type(1)');
  assertResolves(document, after, n.first);
  assertResolves(document, hooks.buildSelector(clone), clone);
});

test('elemen yang tidak terpasang tidak mendapat selector tebakan', () => {
  const { hooks, document } = loadContent();
  const detached = document.createElement('div');
  detached.id = 'lepas';
  detached.className = 'card';
  const parent = document.createElement('section');
  parent.appendChild(detached);

  assert.equal(hooks.buildSelector(detached), null);
  assert.equal(hooks.selectorFailure(detached), 'elemen tidak terpasang di dokumen');
  const identity = hooks.identityBlock(detached);
  assert.ok(identity.includes('(gagal: elemen tidak terpasang di dokumen)'), identity);
  // Baris Selector tidak boleh memuat selector tebakan (label Tag boleh).
  const selectorLine = identity.split('\n').find((line) => line.indexOf('Selector') >= 0);
  assert.ok(!selectorLine.includes('#lepas'), selectorLine);

  // Blok CSS tidak boleh memakai selector yang tidak terbukti.
  const css = hooks.cssRule(detached);
  assert.ok(css.startsWith('/* elemen tidak terpasang di dokumen */\n'), css);
  assert.ok(!css.includes('{'), css);
  assert.ok(css.includes('display: block;'), css);
});

test('setiap elemen terpasang menghasilkan selector yang menunjuk tepat dirinya', () => {
  const { hooks, document } = loadContent();
  const n = buildTree(document, [
    ['root', 'div', null], ['nav', 'nav', 'root'], ['ul', 'ul', 'nav'], ['li1', 'li', 'ul'], ['li2', 'li', 'ul'],
    ['a1', 'a', 'li1'], ['a2', 'a', 'li2'], ['table', 'table', 'root'], ['tbody', 'tbody', 'table'],
    ['tr1', 'tr', 'tbody'], ['tr2', 'tr', 'tbody'], ['td1', 'td', 'tr1'], ['td2', 'td', 'tr2'],
    ['form', 'form', null], ['pw', 'input', 'form'], ['mail', 'input', 'form'], ['area', 'textarea', 'form']
  ]);
  n.root.id = 'app';
  n.ul.className = 'menu flex';
  n.li1.className = 'item';
  n.li2.className = 'item active';
  n.a1.setAttribute('href', '/satu');
  n.a2.setAttribute('href', '/dua');
  n.td1.className = 'w-[138px]';
  n.td2.className = 'w-[138px]';
  n.pw.setAttribute('type', 'password');
  n.mail.setAttribute('name', 'email');
  n.area.className = 'md:flex';

  const all = document.querySelectorAll('*');
  const seen = new Set();
  let checked = 0;
  for (const el of all) {
    if (el.closest && el.closest('[data-ic-ui],[data-ic-color-host]')) continue; // UI ekstensi
    const selector = hooks.buildSelector(el);
    assert.ok(selector, 'selector harus ada untuk <' + el.localName + '>');
    assertResolves(document, selector, el);
    assert.ok(!seen.has(selector), 'selector harus berbeda antar elemen: ' + selector);
    seen.add(selector);
    checked++;
  }
  assert.ok(checked >= 16, 'halaman uji harus memuat seluruh elemen');
});

/* --------------------------------------------- Shadow DOM & iframe (batas) */

/** Pasang elemen di dalam shadow root host (open atau closed). */
function shadowChild(document, host, tag, attrs, root) {
  const shadow = root || host.shadowRoot || host.attachShadow({ mode: 'open' });
  const node = document.createElement(tag);
  for (const name of Object.keys(attrs || {})) node.setAttribute(name, attrs[name]);
  shadow.appendChild(node);
  return node;
}

test('elemen di dalam open shadow root tidak mendapat selector dokumen', () => {
  const { hooks, document } = loadContent();
  const host = withAttrs(document, 'div', { id: 'host' });
  const inner = shadowChild(document, host, 'button', { id: 'didalam', class: 'tombol' });

  assert.equal(inner.isConnected, true);
  assert.equal(hooks.buildSelector(inner), null);
  assert.equal(hooks.selectorFailure(inner), 'elemen berada di dalam shadow root');
  // Selector dokumen tidak pernah menunjuk elemen di dalam shadow root.
  assert.equal(document.querySelectorAll('#didalam').length, 0);
  assert.equal(document.querySelectorAll('.tombol').length, 0);
  // Host tetap mendapat selector dokumen yang terbukti unik.
  assert.equal(hooks.buildSelector(host), '#host');
  assertResolves(document, '#host', host);
});

test('shadow root bersarang: batas tetap berlaku dan alasan gagal eksplisit', () => {
  const { hooks, api, document } = loadContent();
  const outerHost = withAttrs(document, 'div', { id: 'luar' });
  const outer = outerHost.attachShadow({ mode: 'open' });
  const innerHost = shadowChild(document, outerHost, 'section', { id: 'tengah' }, outer);
  const inner = innerHost.attachShadow({ mode: 'open' });
  const deep = shadowChild(document, innerHost, 'span', { id: 'dalam' }, inner);

  assert.equal(hooks.buildSelector(deep), null);
  assert.equal(hooks.selectorFailure(deep), 'elemen berada di dalam shadow root');
  // Rantai host: dalam → tengah → luar → dokumen.
  assert.equal(deep.getRootNode().host, innerHost);
  assert.equal(innerHost.getRootNode().host, outerHost);
  assert.equal(outerHost.getRootNode(), document);

  // Laporan menyebut alasan gagalnya, bukan selector tebakan.
  const payload = api.buildPayload(deep, 'lengkap');
  assert.ok(payload.includes('(gagal: elemen berada di dalam shadow root)'), payload);
  assert.ok(!/Selector\s+: #dalam/.test(payload), payload);
  assert.ok(!/Selector\s+: span/.test(payload), payload);
});

test('hover dan klik pada elemen di dalam open shadow root menyasar host', () => {
  const copied = [];
  const { document, api } = loadContent({ clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } });
  const host = withAttrs(document, 'div', { id: 'host', class: 'kartu' });
  const inner = shadowChild(document, host, 'button', { id: 'didalam' });
  inner.textContent = 'Beli';

  api.activate();
  // Event dari dalam shadow root di-retarget ke host; composedPath() memuat
  // elemen asli. Mode salin memakai e.target, jadi yang disalin adalah host.
  const path = [inner, host.shadowRoot, host, document.body, document.documentElement];
  document.dispatch('mousemove', makeEvent('mousemove', { target: host, composedPath: () => path, clientX: 10, clientY: 10 }));
  document.dispatch('click', makeEvent('click', { target: host, composedPath: () => path, clientX: 10, clientY: 10 }));

  assert.equal(copied.length, 1);
  assert.ok(copied[0].includes('<div#host.kartu>'), copied[0]);
  assert.match(copied[0], /Selector\s+: #host/);
  assert.ok(!copied[0].includes('didalam'), copied[0]);
  assert.ok(!copied[0].includes('Beli'), copied[0]);
});

test('closed shadow root tidak dapat diakses dari halaman', () => {
  const { hooks, document } = loadContent();
  const host = withAttrs(document, 'div', { id: 'tertutup' });
  const root = host.attachShadow({ mode: 'closed' });
  const inner = shadowChild(document, host, 'p', { id: 'rahasia' }, root);

  assert.equal(host.shadowRoot, null);
  assert.equal(document.querySelector('#rahasia'), null);
  // Elemen di dalamnya (bila dirujuk lewat API) tetap gagal secara eksplisit.
  assert.equal(hooks.buildSelector(inner), null);
  assert.equal(hooks.selectorFailure(inner), 'elemen berada di dalam shadow root');
  // Host tetap dapat diinspeksi seperti elemen biasa.
  assert.equal(hooks.buildSelector(host), '#tertutup');
});

test('elemen iframe diinspeksi sebagai elemen; dokumen di dalamnya tidak dijangkau', () => {
  const { hooks, document } = loadContent();
  const frame = withAttrs(document, 'iframe', { id: 'bingkai', src: 'https://situs.test/isi', title: 'Bingkai' });

  const selector = hooks.buildSelector(frame);
  assertResolves(document, selector, frame);
  assert.match(hooks.attributeBlock(frame), /src\s+: https:\/\/situs\.test\/isi/);
  // Tidak ada atribut atau konten dokumen iframe yang ikut terbawa.
  assert.ok(!hooks.outerHtml(frame).text.includes('contentDocument'));
});

/* ------------------------------------------------------ atribut sensitif */

/** Buat elemen dengan atribut dan pasang ke dokumen. */
function withAttrs(document, tag, attrs, parent) {
  const node = document.createElement(tag);
  for (const name of Object.keys(attrs || {})) node.setAttribute(name, attrs[name]);
  (parent || document.body).appendChild(node);
  return node;
}

test('nilai input password tidak pernah masuk hasil inspeksi', () => {
  const { hooks, document } = loadContent();
  const pw = withAttrs(document, 'input', { type: 'password', name: 'pw', value: 'rahasia-123', placeholder: 'Kata sandi' });

  const block = hooks.attributeBlock(pw);
  assert.ok(!block.includes('rahasia-123'), block);
  assert.match(block, /value\s+: \(disensor\)/);
  // Nama dan petunjuk kolom tetap tersedia: hanya nilainya yang disensor.
  assert.match(block, /name\s+: pw/);
  assert.match(block, /placeholder\s+: Kata sandi/);

  const html = hooks.outerHtml(pw).text;
  assert.ok(!html.includes('rahasia-123'), html);
  assert.ok(html.includes('value="(disensor)"'), html);
  assert.ok(html.includes('type="password"'), html);
});

test('nilai input text biasa dan input hidden non-rahasia tetap disalin', () => {
  const { hooks, document } = loadContent();
  const city = withAttrs(document, 'input', { type: 'text', name: 'city', value: 'Medan' });
  const step = withAttrs(document, 'input', { type: 'hidden', name: 'step', value: '2' });

  const block = hooks.attributeBlock(city);
  assert.match(block, /value\s+: Medan/);
  assert.ok(hooks.outerHtml(city).text.includes('value="Medan"'));
  assert.match(hooks.attributeBlock(step), /value\s+: 2/);
  assert.ok(hooks.outerHtml(step).text.includes('value="2"'));
});

test('input hidden pembawa token disensor, parameter form tetap utuh', () => {
  const { hooks, document } = loadContent();
  const csrf = withAttrs(document, 'input', { type: 'hidden', name: 'csrf_token', value: 'abc123xyz' });
  const session = withAttrs(document, 'input', { type: 'hidden', name: 'session_id', value: 'sess-987' });

  assert.ok(!hooks.attributeBlock(csrf).includes('abc123xyz'));
  assert.ok(!hooks.outerHtml(csrf).text.includes('abc123xyz'));
  assert.ok(!hooks.attributeBlock(session).includes('sess-987'));
  assert.ok(!hooks.outerHtml(session).text.includes('sess-987'));
});

test('atribut data-token, data-secret, data-password, data-api-key disensor', () => {
  const { hooks, document } = loadContent();
  const el = withAttrs(document, 'div', {
    id: 'kotak',
    'data-token': 'tok-1',
    'data-secret': 'sec-2',
    'data-password': 'pw-3',
    'data-api-key': 'key-4',
    'data-id': '42',
    'data-state': 'open'
  });

  const block = hooks.attributeBlock(el);
  for (const secret of ['tok-1', 'sec-2', 'pw-3', 'key-4']) assert.ok(!block.includes(secret), block);
  for (const name of ['data-token', 'data-secret', 'data-password', 'data-api-key']) {
    assert.match(block, new RegExp(name + '\\s+: \\(disensor\\)'));
  }
  // Atribut data-* non-sensitif tetap tersedia.
  assert.match(block, /data-id\s+: 42/);
  assert.match(block, /data-state\s+: open/);

  const html = hooks.outerHtml(el).text;
  for (const secret of ['tok-1', 'sec-2', 'pw-3', 'key-4']) assert.ok(!html.includes(secret), html);
  assert.ok(html.includes('data-id="42"'), html);
});

test('nama atribut yang mirip tetapi tidak rahasia tidak ikut disensor', () => {
  const { hooks, document } = loadContent();
  assert.equal(hooks.isSecretName('data-author'), false);
  assert.equal(hooks.isSecretName('data-key'), false);
  assert.equal(hooks.isSecretName('data-tokens'), true);
  assert.equal(hooks.isSecretName('data-tokenizer'), false);
  assert.equal(hooks.isSecretName('data-session'), true);
  assert.equal(hooks.isSecretName('data-csrf-token'), true);
  assert.equal(hooks.isSecretName('data-authorization'), true);
  assert.equal(hooks.isSecretName('data-api-key'), true);
  assert.equal(hooks.isSecretName('data-apiKey'), true);
  assert.equal(hooks.isSecretName('data-accessToken'), true);
  assert.equal(hooks.isSecretName('name'), false);
  assert.equal(hooks.isSecretName('aria-label'), false);
  assert.equal(hooks.isSecretName('autocomplete'), false);
  assert.equal(hooks.isSecretName('contenteditable'), false);

  const el = withAttrs(document, 'div', {
    'data-author': 'Budi',
    'data-key': 'item-1',
    'data-tokenizer': 'word',
    title: 'Token diskon'
  });
  const block = hooks.attributeBlock(el);
  assert.match(block, /data-author\s+: Budi/);
  assert.match(block, /data-key\s+: item-1/);
  assert.match(block, /data-tokenizer\s+: word/);
  assert.match(block, /title\s+: Token diskon/);
});

test('nilai berbentuk token disensor walau nama atributnya biasa', () => {
  const { hooks, document } = loadContent();
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const el = withAttrs(document, 'div', {
    'data-config': jwt,
    'data-hash': 'd41d8cd98f00b204e9800998ecf8427e',
    'data-note': 'konfigurasi halaman',
    'data-code': 'ABC-123'
  });
  const block = hooks.attributeBlock(el);
  assert.ok(!block.includes(jwt), block);
  assert.ok(!block.includes('d41d8cd98f00b204e9800998ecf8427e'), block);
  assert.match(block, /data-note\s+: konfigurasi halaman/);
  assert.match(block, /data-code\s+: ABC-123/);

  assert.equal(hooks.looksSecret(jwt), true);
  assert.equal(hooks.looksSecret('Bearer abcdefghijklmnopqrstuvwxyz012345'), true);
  assert.equal(hooks.looksSecret('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), true);
  assert.equal(hooks.looksSecret('AKIAIOSFODNN7EXAMPLE'), true);
  assert.equal(hooks.looksSecret('rahasia-123'), false);
  assert.equal(hooks.looksSecret('ini teks biasa yang cukup panjang'), false);
  assert.equal(hooks.looksSecret('w-[138px]'), false);
});

test('konteks kolom: nama, autocomplete, aria-label, dan placeholder', () => {
  const { hooks, document } = loadContent();
  const cases = [
    { type: 'text', name: 'password', value: 'v1' },
    { type: 'text', name: 'user_password', value: 'v2' },
    { type: 'text', name: 'kode', autocomplete: 'one-time-code', value: 'v3' },
    { type: 'text', name: 'card', autocomplete: 'cc-number', value: 'v4' },
    { type: 'text', name: 'x', 'aria-label': 'Password', value: 'v5' },
    { type: 'text', name: 'y', placeholder: 'Masukkan kata sandi', value: 'v6' },
    { type: 'text', name: 'z', placeholder: 'Kode OTP', value: 'v7' },
    { type: 'text', name: 'cvv', value: 'v8' },
    { type: 'hidden', name: 'csrf', value: 'v9' },
    { type: 'hidden', name: '_csrf', value: 'v10' }
  ];
  for (const attrs of cases) {
    const el = withAttrs(document, 'input', attrs);
    assert.equal(hooks.isSecretField(el), true, JSON.stringify(attrs));
    assert.ok(!hooks.attributeBlock(el).includes(attrs.value), JSON.stringify(attrs));
  }
  const safe = withAttrs(document, 'input', { type: 'email', name: 'email', autocomplete: 'email', value: 'budi@example.test', placeholder: 'Email Anda' });
  assert.equal(hooks.isSecretField(safe), false);
  assert.match(hooks.attributeBlock(safe), /value\s+: budi@example\.test/);
  // Label dan petunjuk bukan rahasia: nilainya tetap disalin.
  assert.match(hooks.attributeBlock(safe), /placeholder\s+: Email Anda/);
});

test('parameter URL bernama rahasia disensor, URL lain tidak berubah', () => {
  const { hooks, document } = loadContent();
  assert.equal(
    hooks.scrubUrl('https://x.test/cb?access_token=abc123&state=ok'),
    'https://x.test/cb?access_token=(disensor)&state=ok'
  );
  assert.equal(
    hooks.scrubUrl('https://cdn.test/a.png?X-Amz-Signature=deadbeef&v=2'),
    'https://cdn.test/a.png?X-Amz-Signature=(disensor)&v=2'
  );
  assert.equal(
    hooks.scrubUrl('https://x.test/#id_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc'),
    'https://x.test/#id_token=(disensor)'
  );
  assert.equal(hooks.scrubUrl('https://user:rahasia@x.test/a'), 'https://user:(disensor)@x.test/a');
  assert.equal(hooks.scrubUrl('https://x.test/a?page=2&sort=asc#top'), 'https://x.test/a?page=2&sort=asc#top');
  assert.equal(hooks.scrubUrl('/lokal/berkas.pdf'), '/lokal/berkas.pdf');

  const link = withAttrs(document, 'a', { href: 'https://x.test/cb?access_token=abc123&state=ok', 'data-id': '1' });
  const block = hooks.attributeBlock(link);
  assert.ok(!block.includes('abc123'), block);
  assert.match(block, /href\s+: https:\/\/x\.test\/cb\?access_token=\(disensor\)&state=ok/);
  assert.ok(!hooks.outerHtml(link).text.includes('abc123'));
});

test('nama parameter terenkode persen dikenali sebagai parameter rahasia', () => {
  const { hooks, document } = loadContent();
  assert.equal(hooks.scrubUrl('https://x.test/a?api%5Fkey=secret123'), 'https://x.test/a?api%5Fkey=(disensor)');
  assert.equal(hooks.scrubUrl('https://x.test/a?%61pi_key=secret123'), 'https://x.test/a?%61pi_key=(disensor)');
  assert.equal(hooks.scrubUrl('https://x.test/a?API%5FKEY=secret123'), 'https://x.test/a?API%5FKEY=(disensor)');
  assert.equal(hooks.scrubUrl('https://x.test/a?access%20token=abc123'), 'https://x.test/a?access%20token=(disensor)');
  // Tanda sama dengan yang terenkode tetap memisahkan nama dan nilai.
  assert.equal(hooks.scrubUrl('https://x.test/a?token%3Dabc123'), 'https://x.test/a?token%3D(disensor)');
  assert.equal(hooks.scrubUrl('https://x.test/a?token%3dabc123'), 'https://x.test/a?token%3d(disensor)');
  // Nama yang tidak rahasia tetap utuh, begitu pula nilai yang memuat %3D.
  assert.equal(hooks.scrubUrl('https://x.test/a?api%5Fversion=2&page%5Fsize=20'), 'https://x.test/a?api%5Fversion=2&page%5Fsize=20');
  assert.equal(hooks.scrubUrl('https://x.test/a?filter=id%3D5'), 'https://x.test/a?filter=id%3D5');

  const link = withAttrs(document, 'a', { href: 'https://x.test/a?api%5Fkey=secret123' });
  const block = hooks.attributeBlock(link);
  assert.ok(!block.includes('secret123'), block);
  assert.match(block, /href\s+: https:\/\/x\.test\/a\?api%5Fkey=\(disensor\)/);
  assert.ok(!hooks.outerHtml(link).text.includes('secret123'));
});

test('parameter rahasia di dalam nilai parameter bersarang ikut disensor', () => {
  const { hooks, document } = loadContent();
  // URL bersarang terenkode: hanya parameter rahasia di dalamnya yang disensor.
  assert.equal(
    hooks.scrubUrl('https://x.test/redirect?next=https%3A%2F%2Fother.test%2Fcallback%3Faccess_token%3Dsecret123'),
    'https://x.test/redirect?next=https%3A%2F%2Fother.test%2Fcallback%3Faccess_token%3D(disensor)'
  );
  // URL bersarang tanpa enkode.
  assert.equal(
    hooks.scrubUrl('https://x.test/redirect?next=https://other.test/callback?access_token=secret123'),
    'https://x.test/redirect?next=https://other.test/callback?access_token=(disensor)'
  );
  // Di dalam fragment; parameter lain tetap utuh.
  assert.equal(
    hooks.scrubUrl('https://x.test/a?page=2#next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3Dsecret123'),
    'https://x.test/a?page=2#next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3D(disensor)'
  );
  // Pemisah & yang terenkode di dalam nilai, dan dua lapis enkode.
  assert.equal(hooks.scrubUrl('https://x.test/a?a=1%26token%3Dsecret123'), 'https://x.test/a?a=1%26token%3D(disensor)');
  assert.equal(
    hooks.scrubUrl('https://x.test/r?next=https%253A%252F%252Fother.test%252Fcb%253Faccess_token%253Dsecret123'),
    'https://x.test/r?next=https%253A%252F%252Fother.test%252Fcb%253Faccess_token%253D(disensor)'
  );
  // Tanda % liar tidak menghalangi pemeriksaan.
  assert.equal(
    hooks.scrubUrl('https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3Dsecret123%'),
    'https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Ftoken%3D(disensor)'
  );
  // Pemisah terenkode di luar nilai parameter: seluruh nilai disensor.
  assert.equal(hooks.scrubUrl('https%3A%2F%2Fother.test%2Fcb%3Faccess_token%3Dsecret123'), '(disensor)');
  assert.equal(hooks.scrubUrl('https://x.test/cb%3Ftoken%3Dabc123?access_token=xyz789'), '(disensor)');

  const link = withAttrs(document, 'a', { href: 'https://x.test/redirect?next=https%3A%2F%2Fother.test%2Fcb%3Faccess_token%3Dsecret123' });
  const block = hooks.attributeBlock(link);
  assert.ok(!block.includes('secret123'), block);
  assert.ok(!hooks.outerHtml(link).text.includes('secret123'));
});

test('nilai parameter bersarang tanpa rahasia tidak mengubah URL', () => {
  const { hooks } = loadContent();
  const urls = [
    'https://x.test/a?page=2&q=secret123',
    'https://x.test/a?next=https://other.test/cb?page=2',
    'https://x.test/a?next=https%3A%2F%2Fother.test%2Fcb%3Fpage%3D2',
    'https://x.test/a?next=/cb?page=2&v=3',
    'https://x.test/a?q=abc?def=ghi',
    'https://x.test/a?q=abc#def=ghi',
    'https://x.test/search?q=what%3Fwhy',
    'https://x.test/a%3Fb/c',
    'https://x.test/a?msg=100%25%26x%3D1',
    'https://x.test:8443/a/b?x=1#top'
  ];
  for (const url of urls) assert.equal(hooks.scrubUrl(url), url, url);
  // URL lain di dalam srcset yang sama tidak ikut berubah.
  assert.equal(
    hooks.scrubUrl('https://x.test/a.png?token=abc 1x, https://x.test/b.png 2x'),
    'https://x.test/a.png?token=(disensor) 1x, https://x.test/b.png 2x'
  );
});

test('URL bersarang diproses sampai lima lapis dan dihentikan tanpa macet', () => {
  const { hooks } = loadContent();
  const nested = 'https://other.test/cb?access_token=secret123';
  const safe = 'https://other.test/cb?access_token=(disensor)';
  const wrap = (url, times) => {
    let out = url;
    for (let i = 0; i < times; i++) out = encodeURIComponent(out);
    return out;
  };

  for (let layers = 1; layers <= 5; layers++) {
    assert.equal(
      hooks.scrubUrl('https://x.test/r?next=' + wrap(nested, layers)),
      'https://x.test/r?next=' + wrap(safe, layers),
      'lapisan ' + layers
    );
  }
  // Di luar batas kedalaman: berhenti dan mengembalikan string.
  const deep = 'https://x.test/r?next=' + wrap(nested, 6);
  assert.doesNotThrow(() => hooks.scrubUrl(deep));
  assert.equal(typeof hooks.scrubUrl(deep), 'string');
});

test('atribut non-sensitif yang diperlukan untuk inspeksi tetap tersedia', () => {
  const { hooks, document } = loadContent();
  const el = withAttrs(document, 'img', {
    id: 'foto',
    class: 'avatar bulat',
    role: 'img',
    src: '/img/foto.png',
    alt: 'Foto profil',
    title: 'Profil',
    'aria-label': 'Foto profil pengguna',
    'data-testid': 'avatar'
  });
  const block = hooks.attributeBlock(el);
  for (const expected of ['id', 'class', 'role', 'src', 'alt', 'title', 'aria-label', 'data-testid']) {
    assert.match(block, new RegExp('\\b' + expected + '\\s+: '));
  }
  assert.ok(block.includes('/img/foto.png'));
  assert.ok(block.includes('Foto profil pengguna'));
});

test('meta csrf-token dan param token disensor; meta deskripsi tetap utuh', () => {
  const { hooks, document } = loadContent();
  const meta = withAttrs(document, 'meta', { name: 'csrf-token', content: 'tok-meta-1' });
  const desc = withAttrs(document, 'meta', { name: 'description', content: 'Halo dunia' });
  const param = withAttrs(document, 'param', { name: 'token', value: 'tok-param-1' });

  assert.ok(!hooks.outerHtml(meta).text.includes('tok-meta-1'));
  assert.ok(hooks.outerHtml(meta).text.includes('content="(disensor)"'));
  assert.ok(hooks.outerHtml(desc).text.includes('content="Halo dunia"'));
  assert.ok(!hooks.outerHtml(param).text.includes('tok-param-1'));
});

test('contenteditable berlabel password: teksnya disensor di keluaran HTML', () => {
  const { hooks, document } = loadContent();
  const secret = withAttrs(document, 'div', { contenteditable: 'true', role: 'textbox', 'aria-label': 'Password' });
  secret.textContent = 'hunter2';
  const note = withAttrs(document, 'div', { contenteditable: 'true', role: 'textbox', 'aria-label': 'Catatan' });
  note.textContent = 'catatan biasa';

  assert.ok(!hooks.outerHtml(secret).text.includes('hunter2'));
  assert.ok(hooks.outerHtml(secret).text.includes('(disensor)'));
  assert.ok(hooks.outerHtml(note).text.includes('catatan biasa'));
  // Elemen asli di halaman tidak berubah.
  assert.equal(secret.textContent, 'hunter2');
});

test('nilai sensitif di elemen bersarang tidak bocor lewat HTML elemen induk', () => {
  const { hooks, document } = loadContent();
  const form = withAttrs(document, 'form', { id: 'login', action: '/masuk' });
  withAttrs(document, 'input', { type: 'password', name: 'pw', value: 'rahasia-123' }, form);
  withAttrs(document, 'input', { type: 'text', name: 'user', value: 'budi' }, form);
  const box = withAttrs(document, 'div', { 'data-token': 'tok-bersarang' }, form);
  box.textContent = 'teks biasa';

  const html = hooks.outerHtml(form).text;
  assert.ok(!html.includes('rahasia-123'), html);
  assert.ok(!html.includes('tok-bersarang'), html);
  assert.ok(html.includes('value="budi"'), html);
  assert.ok(html.includes('teks biasa'), html);
  assert.ok(html.includes('id="login"'), html);
  // Halaman asli tidak dimodifikasi oleh sanitasi.
  assert.equal(form.querySelector('input').getAttribute('value'), 'rahasia-123');
  assert.equal(box.getAttribute('data-token'), 'tok-bersarang');
});

test('textarea kredensial: teks di dalamnya disensor, textarea biasa tetap utuh', () => {
  const { hooks, document } = loadContent();
  const secret = withAttrs(document, 'textarea', { name: 'password' });
  secret.textContent = 'hunter2';
  const note = withAttrs(document, 'textarea', { name: 'catatan' });
  note.textContent = 'catatan biasa';

  assert.ok(!hooks.outerHtml(secret).text.includes('hunter2'));
  assert.ok(hooks.outerHtml(secret).text.includes('(disensor)'));
  assert.ok(hooks.outerHtml(note).text.includes('catatan biasa'));
  assert.equal(secret.textContent, 'hunter2');
});

test('atribut sensitif di dalam SVG disensor pada keluaran aset', () => {
  const { hooks, document } = loadContent();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('data-token', 'tok-svg');
  document.body.appendChild(svg);
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('data-secret', 'sec-svg');
  rect.setAttribute('fill', '#ff0000');
  svg.appendChild(rect);

  const assets = hooks.assetBlock(svg);
  assert.ok(!assets.includes('tok-svg'), assets);
  assert.ok(!assets.includes('sec-svg'), assets);
  assert.ok(assets.includes('fill="#ff0000"'), assets);
  assert.equal(svg.getAttribute('data-token'), 'tok-svg');
});

// --- SVG di dalam HTML yang dipotong ---------------------------------------

/** SVG dengan `count` path; setiap path sekitar 60 karakter. */
function appendSvg(document, parent, count, attrs) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const name of Object.keys(attrs || {})) svg.setAttribute(name, attrs[name]);
  for (let i = 0; i < count; i++) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M' + i + ' ' + '0'.repeat(40));
    svg.appendChild(path);
  }
  parent.appendChild(svg);
  return svg;
}

test('SVG ikon di dalam tombol tetap utuh ketika HTML dipotong', () => {
  const { hooks, document, api } = loadContent();
  const button = withAttrs(document, 'button', { type: 'button', class: 'cc-button-component help-support-link', 'aria-label': 'Bantuan & Dukungan' });
  const icon = withAttrs(document, 'span', { class: 'cc-icon-glyph' }, button);
  appendSvg(document, icon, 12, { viewBox: '0 0 24 24', 'data-glyph': 'square-fill-question' });
  const label = withAttrs(document, 'span', { class: 'label' }, button);
  label.textContent = 'Bantuan & Dukungan '.repeat(40);

  const result = hooks.outerHtml(button);
  const text = result.text;

  assert.equal(result.truncated, true);
  assert.ok(result.kept > 500, String(result.kept));
  assert.ok(text.includes('<svg viewBox="0 0 24 24" data-glyph="square-fill-question">'), text);
  assert.ok(text.includes('</svg>'), text);
  assert.equal((text.match(/<svg[\s>/]/g) || []).length, 1);
  assert.equal((text.match(/<\/svg>/g) || []).length, 1);
  // Path terakhir ikut terbawa: SVG tidak dibelah di tengah.
  assert.ok(text.includes('<path d="M11 '), text);
  assert.ok(text.endsWith(' ...'), text);

  const block = hooks.htmlBlock(button);
  assert.ok(block.startsWith('HTML (dipotong, ' + result.kept + '/' + result.raw + ' karakter, SVG utuh)'), block);
  assert.ok(api.buildPayload(button, 'lengkap').includes('</svg>'));
  assert.ok(api.buildPayload(button, 'html').includes('</svg>'));
});

test('HTML tanpa SVG tetap dipotong pada batas 500 karakter', () => {
  const { hooks, document } = loadContent();
  const div = withAttrs(document, 'div', { class: 'panjang' });
  div.textContent = 'x'.repeat(900);
  const open = '<div class="panjang">';

  const result = hooks.outerHtml(div);
  assert.equal(result.truncated, true);
  assert.equal(result.kept, 500);
  assert.equal(result.text, open + 'x'.repeat(500 - open.length) + ' ...');
  assert.ok(hooks.htmlBlock(div).startsWith('HTML (dipotong, 500/'), hooks.htmlBlock(div));
});

test('SVG yang melebihi batas ukuran tetap dipotong dengan catatan', () => {
  const { hooks, document } = loadContent();
  const button = withAttrs(document, 'button', { type: 'button' });
  appendSvg(document, button, 60, { viewBox: '0 0 24 24' });

  const result = hooks.outerHtml(button);
  assert.equal(result.truncated, true);
  assert.ok(result.svgCut > 2000, String(result.svgCut));
  assert.equal(result.kept, 2000 + '<button type="button">'.length);
  assert.ok(!result.text.includes('</svg>'), result.text);

  const block = hooks.htmlBlock(button);
  assert.ok(block.includes('(SVG dipotong, 2000/' + result.svgCut + ' karakter)'), block);
});

test('SVG yang tidak muat dalam batas total tidak dibelah', () => {
  const { hooks, document } = loadContent();
  const wrap = withAttrs(document, 'div', { class: 'ikon' });
  appendSvg(document, wrap, 24, { viewBox: '0 0 24 24', 'data-glyph': 'ikon-pertama' });
  appendSvg(document, wrap, 24, { viewBox: '0 0 24 24', 'data-glyph': 'ikon-kedua' });

  const result = hooks.outerHtml(wrap);
  const text = result.text;
  assert.equal(result.truncated, true);
  assert.ok(text.includes('data-glyph="ikon-pertama"'), text);
  assert.ok(text.includes('</svg>'), text);
  assert.ok(!text.includes('ikon-kedua'), text);
  assert.equal((text.match(/<svg[\s>/]/g) || []).length, 1);
  assert.equal((text.match(/<\/svg>/g) || []).length, 1);
});

test('SVG bersarang dihitung sebagai satu SVG utuh', () => {
  const { hooks, document } = loadContent();
  const button = withAttrs(document, 'button', { type: 'button' });
  const outer = appendSvg(document, button, 8, { viewBox: '0 0 24 24', 'data-glyph': 'luar' });
  appendSvg(document, outer, 8, { viewBox: '0 0 10 10', 'data-glyph': 'dalam' });
  withAttrs(document, 'span', {}, button).textContent = 'x'.repeat(700);

  const text = hooks.outerHtml(button).text;
  assert.ok(text.includes('data-glyph="dalam"'), text);
  assert.ok(text.includes('</svg></svg>'), text);
  assert.equal((text.match(/<svg[\s>/]/g) || []).length, 2);
  assert.equal((text.match(/<\/svg>/g) || []).length, 2);
});

test('nilai sensitif di dalam SVG yang dipertahankan utuh tetap disensor', () => {
  const { hooks, document } = loadContent();
  const button = withAttrs(document, 'button', { type: 'button' });
  const svg = appendSvg(document, button, 12, { viewBox: '0 0 24 24' });
  // Atribut ini berada setelah batas 500 karakter lama.
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('data-token', 'tok-svg-terlambat');
  rect.setAttribute('data-secret', 'sec-svg-terlambat');
  rect.setAttribute('fill', '#ff0000');
  svg.appendChild(rect);
  withAttrs(document, 'span', {}, button).textContent = 'x'.repeat(700);

  const text = hooks.outerHtml(button).text;
  assert.ok(text.includes('</svg>'), text);
  assert.ok(text.includes('fill="#ff0000"'), text);
  assert.ok(!text.includes('tok-svg-terlambat'), text);
  assert.ok(!text.includes('sec-svg-terlambat'), text);
  assert.equal(rect.getAttribute('data-token'), 'tok-svg-terlambat');
});

test('nilai sensitif tidak dipakai sebagai kandidat selector', () => {
  const { hooks, document } = loadContent();
  const link = withAttrs(document, 'a', { href: 'https://x.test/cb?access_token=abc123', class: 'tautan' });
  const selector = hooks.buildSelector(link);
  assert.ok(!selector.includes('abc123'), selector);
  assert.ok(!selector.includes('access_token'), selector);
  assertResolves(document, selector, link);
});

test('ID dan class berbentuk kredensial tidak bocor melalui selector, XPath, atribut, HTML, atau mode Tailwind', () => {
  const { hooks, document, api } = loadContent();
  const secretId = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  const secretClass = 'ghp_ijklmnopqrstuvwxyz0123456789abcdef';
  const el = withAttrs(document, 'div', { id: secretId, class: 'kartu ' + secretClass });
  const selector = hooks.buildSelector(el);
  const xpath = hooks.shortXPath(el);
  const attrs = hooks.attributeBlock(el);
  const html = hooks.outerHtml(el).text;

  assert.ok(!selector.includes(secretId), selector);
  assert.ok(!xpath.includes(secretId), xpath);
  assert.ok(!attrs.includes(secretId), attrs);
  assert.ok(!attrs.includes(secretClass), attrs);
  assert.ok(attrs.includes('kartu'), attrs);
  assert.ok(!html.includes(secretId), html);
  assert.ok(!html.includes(secretClass), html);
  assertResolves(document, selector, el);

  for (const mode of ['lengkap', 'tailwind', 'css', 'html', 'aset']) {
    const text = api.buildPayload(el, mode);
    assert.ok(!text.includes(secretId), mode + ': ' + text);
    assert.ok(!text.includes(secretClass), mode + ': ' + text);
  }
});

test('nama id dan class yang hanya berbunyi seperti kredensial tetap utuh', () => {
  const { hooks, document, api } = loadContent();
  const el = withAttrs(document, 'div', { id: 'session', class: 'token keyword' });
  const attrs = hooks.attributeBlock(el);
  const html = hooks.outerHtml(el).text;
  const tailwind = api.buildPayload(el, 'tailwind');

  assert.ok(attrs.includes('session'), attrs);
  assert.ok(attrs.includes('token keyword'), attrs);
  assert.ok(html.includes('id="session"'), html);
  assert.ok(html.includes('class="token keyword"'), html);
  assert.equal(hooks.buildSelector(el), '#session');
  assert.ok(tailwind.includes('class bawaan'), tailwind);
  assert.ok(tailwind.includes('token keyword'), tailwind);
});

test('hasil akhir clipboard tidak memuat nilai sensitif pada semua mode', () => {
  const copied = [];
  const { document, api } = loadContent({ clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } });
  const form = withAttrs(document, 'form', { id: 'login' });
  const pw = withAttrs(document, 'input', { type: 'password', name: 'pw', value: 'rahasia-123' }, form);
  withAttrs(document, 'input', { type: 'text', name: 'user', value: 'budi' }, form);
  form.setAttribute('data-token', 'tok-form');
  const secrets = ['rahasia-123', 'tok-form'];

  const modes = ['lengkap', 'css', 'html', 'tailwind', 'aset'];
  api.activate();
  modes.forEach((mode) => {
    api.setMode(mode);
    document.dispatch('click', makeEvent('click', { target: pw, clientX: 5, clientY: 5 }));
  });
  // Klik elemen induk: nilai sensitif di subtree harus tetap disensor.
  modes.forEach((mode) => {
    api.setMode(mode);
    document.dispatch('click', makeEvent('click', { target: form, clientX: 5, clientY: 5 }));
  });
  assert.equal(copied.length, modes.length * 2);
  copied.forEach((text, index) => {
    const label = (index < modes.length ? 'input/' : 'form/') + modes[index % modes.length];
    for (const secret of secrets) assert.ok(!text.includes(secret), label + ': ' + text);
  });
  // Mode lengkap untuk input password: atribut non-sensitif tetap ada.
  assert.match(copied[0], /type\s+: password/);
  assert.match(copied[0], /name\s+: pw/);
  assert.match(copied[0], /value\s+: \(disensor\)/);
  // Mode HTML untuk input password.
  assert.ok(copied[2].includes('<input type="password" name="pw" value="(disensor)">'), copied[2]);
  // Mode lengkap untuk form: data-token disensor, nilai non-sensitif di subtree tetap ada.
  const formLengkap = copied[modes.length];
  assert.match(formLengkap, /data-token\s+: \(disensor\)/);
  assert.ok(formLengkap.includes('id="login"'), formLengkap);
  assert.ok(formLengkap.includes('value="budi"'), formLengkap);
  // Mode HTML untuk form.
  const formHtml = copied[modes.length + 2];
  assert.ok(formHtml.includes('value="(disensor)"'), formHtml);
  assert.ok(formHtml.includes('value="budi"'), formHtml);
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

/* ------------------------------------------ intersep event pointer/touch */

const SWALLOWED = ['pointerdown', 'pointerup', 'mouseup', 'touchstart', 'touchend'];

test('mode inspeksi menahan pointerdown, pointerup, mouseup, touchstart, dan touchend di halaman', () => {
  const { document, api } = loadContent();
  const page = document.createElement('button');
  document.body.appendChild(page);
  // Listener sentuhan wajib non-pasif agar preventDefault benar-benar bekerja.
  for (const type of ['touchstart', 'touchend']) {
    const entries = document.listeners[type];
    assert.equal(entries.length, 1, type);
    assert.equal(entries[0].capture, true, type + ' harus capture');
    assert.equal(entries[0].passive, false, type + ' tidak boleh pasif');
  }

  const seen = [];
  // Listener halaman: capture yang dipasang setelah listener ekstensi, dan bubble.
  for (const type of SWALLOWED) {
    document.addEventListener(type, () => seen.push(type + ':capture'), true);
    document.addEventListener(type, () => seen.push(type + ':bubble'), false);
  }

  api.activate();
  for (const type of SWALLOWED) {
    const ev = document.dispatch(type, makeEvent(type, { target: page }));
    assert.equal(ev.defaultPrevented, true, type + ' harus di-preventDefault');
    assert.equal(ev.immediateStopped, true, type + ' harus stopImmediatePropagation');
    assert.deepEqual(seen, [], type + ' tidak boleh sampai ke listener halaman');
  }
});

test('event pointer/touch tetap lolos saat mode mati, di UI ekstensi, dan saat Detektor Warna memilih', () => {
  const { document, api, window } = loadContent();
  const page = document.createElement('button');
  document.body.appendChild(page);
  const startButton = document.querySelector('.ic-start');
  const seen = [];
  for (const type of SWALLOWED) document.addEventListener(type, () => seen.push(type), false);

  const expectPass = (target, label) => {
    seen.length = 0;
    for (const type of SWALLOWED) {
      const ev = document.dispatch(type, makeEvent(type, { target: target }));
      assert.equal(ev.defaultPrevented, false, label + ': ' + type);
      assert.equal(ev.immediateStopped, false, label + ': ' + type);
    }
    assert.deepEqual(seen, SWALLOWED, label);
  };

  // Mode mati: semua event lolos.
  expectPass(page, 'mode mati');

  api.activate();

  // Di dalam panel ekstensi: event tetap lolos supaya panel bisa dipakai normal.
  expectPass(startButton, 'panel ekstensi');

  // Detektor Warna sedang memilih: mode salin menahan diri.
  window.__IC_COLOR_PANEL__ = { isPicking: () => true };
  expectPass(page, 'Detektor Warna memilih');
});

test('ketukan menyalin dari touchend karena click tidak lagi dikirim setelah touchstart ditahan', () => {
  const copied = [];
  const { document, api } = loadContent({ clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } });
  const page = document.createElement('div');
  page.setAttribute('id', 'kartu');
  document.body.appendChild(page);

  api.activate();
  document.dispatch('touchstart', makeEvent('touchstart', { target: page }));
  assert.equal(copied.length, 0, 'touchstart tidak boleh menyalin');

  document.dispatch('touchend', makeEvent('touchend', { target: page, changedTouches: [{ target: page }] }));
  assert.equal(copied.length, 1);
  assert.match(copied[0], /kartu/);

  // Elemen yang disentuh diambil dari changedTouches.
  const other = document.createElement('span');
  document.body.appendChild(other);
  document.dispatch('touchend', makeEvent('touchend', { target: other, changedTouches: [{ target: page }] }));
  assert.equal(copied.length, 2);
  assert.match(copied[1], /kartu/);

  // Mode mati: sentuhan tidak menyalin.
  api.deactivate();
  document.dispatch('touchend', makeEvent('touchend', { target: page, changedTouches: [{ target: page }] }));
  assert.equal(copied.length, 2);
});

test('injeksi ganda content.js tidak menggandakan listener dan panel', () => {
  const once = loadContent();
  const twice = loadContent({ repeat: 2 });
  for (const type of ['click', 'auxclick', 'pointermove', 'pointerdown', 'pointerup', 'mouseup', 'touchstart', 'touchend', 'keydown', 'mousedown']) {
    assert.equal(twice.document.listeners[type].length, once.document.listeners[type].length, type);
  }
  assert.equal(twice.document.querySelectorAll('.ic-panel').length, 1);
  assert.equal(twice.document.querySelectorAll('.ic-box').length, 1);
  assert.equal(twice.document.querySelectorAll('.ic-tip').length, 1);
});

/* ------------------------------------------------------- klik kanan = tekan */

/** Klik kanan lengkap (pointerdown + pointerup, tombol 2) pada `target`. */
function rightClick(document, target, extra) {
  const props = Object.assign({
    target: target,
    button: 2,
    buttons: 2,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: 12,
    clientY: 34
  }, extra || {});
  const down = document.dispatch('pointerdown', makeEvent('pointerdown', props));
  const up = document.dispatch('pointerup', makeEvent('pointerup', props));
  return { down: down, up: up };
}

test('klik kanan menekan elemen halaman seperti klik kiri tanpa menyalin', () => {
  const copied = [];
  const { document, api } = loadContent({ clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } });
  const button = withAttrs(document, 'button', { id: 'tombol' });
  const seen = [];
  const types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
  for (const type of types) {
    button.addEventListener(type, (e) => {
      seen.push(type + ':' + e.button + ':' + e.clientX + ',' + e.clientY + ':' + e.isTrusted);
    });
  }
  const docClicks = [];
  document.addEventListener('click', () => docClicks.push('doc'), false);

  api.activate();
  const press = rightClick(document, button);
  // Event kanan yang asli ditahan; halaman hanya menerima urutan klik kiri buatan.
  assert.equal(press.down.defaultPrevented, true);
  assert.equal(press.down.immediateStopped, true);
  assert.equal(press.up.defaultPrevented, true);
  assert.equal(press.up.immediateStopped, true);
  assert.deepEqual(seen, [
    'pointerdown:0:12,34:false',
    'mousedown:0:12,34:false',
    'pointerup:0:12,34:false',
    'mouseup:0:12,34:false',
    'click:0:12,34:false'
  ]);
  assert.deepEqual(docClicks, ['doc']);
  assert.equal(copied.length, 0, 'klik kanan tidak boleh menyalin');

  // Klik kiri tetap menyalin dan tidak sampai ke halaman.
  const click = document.dispatch('click', makeEvent('click', { target: button, clientX: 12, clientY: 34 }));
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.immediateStopped, true);
  assert.equal(seen.length, 5);
  assert.deepEqual(docClicks, ['doc']);
  assert.equal(copied.length, 1);
});

test('klik kanan tidak menekan saat mode mati, di panel ekstensi, atau saat Detektor Warna memilih', () => {
  const { document, api, window } = loadContent();
  const button = withAttrs(document, 'button', { id: 'tombol' });
  const startButton = document.querySelector('.ic-start');
  let pressed = 0;
  button.addEventListener('click', () => { pressed++; });

  // Mode mati.
  rightClick(document, button);
  assert.equal(pressed, 0);

  api.activate();

  // Tekan di dalam panel ekstensi, lepas di halaman: bukan klik kanan pada halaman.
  document.dispatch('pointerdown', makeEvent('pointerdown', { target: startButton, button: 2, pointerType: 'mouse' }));
  document.dispatch('pointerup', makeEvent('pointerup', { target: button, button: 2, pointerType: 'mouse' }));
  assert.equal(pressed, 0);

  // Tekan dan lepas di dalam panel ekstensi.
  document.dispatch('pointerdown', makeEvent('pointerdown', { target: startButton, button: 2, pointerType: 'mouse' }));
  document.dispatch('pointerup', makeEvent('pointerup', { target: startButton, button: 2, pointerType: 'mouse' }));
  assert.equal(pressed, 0);

  // Detektor Warna sedang memilih.
  window.__IC_COLOR_PANEL__ = { isPicking: () => true };
  rightClick(document, button);
  assert.equal(pressed, 0);

  // Setelah itu klik kanan kembali menekan.
  delete window.__IC_COLOR_PANEL__;
  rightClick(document, button);
  assert.equal(pressed, 1);
});

test('menu konteks halaman ditahan saat mode inspeksi aktif', () => {
  const { document, api } = loadContent();
  const page = withAttrs(document, 'div', { id: 'kartu' });
  const startButton = document.querySelector('.ic-start');
  const seen = [];
  document.addEventListener('contextmenu', () => seen.push('doc'), false);

  // Mode mati: menu konteks halaman tetap muncul.
  let ev = document.dispatch('contextmenu', makeEvent('contextmenu', { target: page }));
  assert.equal(ev.defaultPrevented, false);

  api.activate();
  ev = document.dispatch('contextmenu', makeEvent('contextmenu', { target: page }));
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ev.immediateStopped, true);

  // Di dalam panel ekstensi tetap lolos.
  ev = document.dispatch('contextmenu', makeEvent('contextmenu', { target: startButton }));
  assert.equal(ev.defaultPrevented, false);
  assert.deepEqual(seen, ['doc', 'doc']);
});

test('klik kanan membuka picker native untuk select dan input tanggal', () => {
  const { document, api } = loadContent();
  const select = withAttrs(document, 'select', { id: 'pilihan' });
  const date = withAttrs(document, 'input', { type: 'date', id: 'tanggal' });
  const text = withAttrs(document, 'input', { type: 'text', id: 'teks' });
  const calls = [];
  select.showPicker = () => { calls.push('select'); };
  date.showPicker = () => { calls.push('date'); };
  text.showPicker = () => { calls.push('text'); };

  api.activate();
  rightClick(document, select);
  rightClick(document, date);
  rightClick(document, text);
  assert.deepEqual(calls, ['select', 'date']);

  // Halaman yang mencegah default mousedown tidak mendapat picker native.
  const guarded = withAttrs(document, 'select', { id: 'kustom' });
  guarded.showPicker = () => { calls.push('kustom'); };
  guarded.addEventListener('mousedown', (e) => e.preventDefault());
  rightClick(document, guarded);
  assert.deepEqual(calls, ['select', 'date']);

  // showPicker yang melempar error tidak menghentikan apa pun.
  const broken = withAttrs(document, 'select', { id: 'rusak' });
  broken.showPicker = () => { throw new Error('NotAllowedError'); };
  assert.doesNotThrow(() => rightClick(document, broken));
});

test('sentuhan tidak memicu tekanan: hanya tombol kanan mouse atau pen', () => {
  const { document, api } = loadContent();
  const button = withAttrs(document, 'button', { id: 'tombol' });
  let pressed = 0;
  button.addEventListener('click', () => { pressed++; });

  api.activate();
  const props = { target: button, button: 2, pointerType: 'touch', pointerId: 5 };
  document.dispatch('pointerdown', makeEvent('pointerdown', props));
  document.dispatch('pointerup', makeEvent('pointerup', props));
  assert.equal(pressed, 0);

  // Tekan lama (contextmenu) ditahan tanpa tekanan.
  const ev = document.dispatch('contextmenu', makeEvent('contextmenu', { target: button }));
  assert.equal(ev.defaultPrevented, true);
  assert.equal(pressed, 0);
});

test('klik kanan menekan elemen di dalam shadow DOM', () => {
  const { document, api } = loadContent();
  const host = withAttrs(document, 'div', { id: 'host' });
  const inner = document.createElement('button');
  host.appendChild(inner);
  let pressed = 0;
  inner.addEventListener('click', () => { pressed++; });

  api.activate();
  rightClick(document, host, { composedPath: () => [inner, host, document.body, document.documentElement, document] });
  assert.equal(pressed, 1);
});

test('pointerdown yang dibatalkan halaman membuat mousedown dan mouseup tidak dikirim', () => {
  const { document, api } = loadContent();
  const button = withAttrs(document, 'button', { id: 'tombol' });
  const seen = [];
  button.addEventListener('pointerdown', (e) => { seen.push('pointerdown'); e.preventDefault(); });
  button.addEventListener('mousedown', () => seen.push('mousedown'));
  button.addEventListener('pointerup', () => seen.push('pointerup'));
  button.addEventListener('mouseup', () => seen.push('mouseup'));
  button.addEventListener('click', () => seen.push('click'));

  api.activate();
  rightClick(document, button);
  assert.deepEqual(seen, ['pointerdown', 'pointerup', 'click']);
});

test('klik buatan dari skrip halaman tetap ditahan saat mode inspeksi aktif', () => {
  const { document, api, window } = loadContent();
  const button = withAttrs(document, 'button', { id: 'tombol' });
  let pressed = 0;
  button.addEventListener('click', () => { pressed++; });

  api.activate();
  // Halaman memanggil button.click() sendiri, bukan dari klik kanan ekstensi.
  button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(pressed, 0);
});

/* ------------------------------------------- panel ringkas & latar terkunci */

test('panel utama berukuran ringkas dalam px dan selalu bertema gelap', () => {
  const css = fs.readFileSync(path.join(ROOT, 'content.css'), 'utf8');
  const start = css.indexOf('/* --- Panel utama');
  const end = css.indexOf('/* --- Toast salin');
  assert.ok(start > 0 && end > start, 'bagian panel harus ada');
  const panel = css.slice(start, end);

  const width = /\.ic-panel\s*\{[^}]*?\bwidth:\s*(\d+(?:\.\d+)?)px\s*!important/s.exec(panel);
  assert.ok(width, 'lebar panel harus px');
  assert.ok(Number(width[1]) <= 360, 'lebar panel harus ringkas (<= 360px), dapat ' + width[1] + 'px');

  const sizes = [...panel.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length >= 10, 'ukuran font panel harus ditemukan');
  for (const size of sizes) assert.ok(size <= 16, 'font-size ' + size + 'px terlalu besar untuk panel ringkas');

  // Tidak ada satuan rem/em untuk ukuran panel: font akar halaman tidak boleh
  // mengubah besar panel.
  assert.equal(/\b(width|height|padding|margin|gap|font-size):\s*[\d.]+(rem|em)\b/.test(panel), false);

  assert.match(panel, /\.ic-panel\s*\{[^}]*background:\s*#141416\s*!important/s);
  assert.match(panel, /\.ic-panel\s*\{[^}]*color-scheme:\s*dark\s*!important/s);
  assert.match(css, /\.ic-toast\s*\{[^}]*color-scheme:\s*dark\s*!important/s);
});

test('latar gelap panel dipasang inline dengan !important', () => {
  const { document } = loadContent();
  const panel = document.querySelector('.ic-panel');
  const head = document.querySelector('.ic-card-head');
  const settings = document.querySelector('.ic-settings');
  const tool = document.querySelector('.ic-tool-btn');

  assert.equal(panel.style.getPropertyValue('background'), '#141416');
  assert.equal(panel.style.getPropertyPriority('background'), 'important');
  assert.equal(panel.style.getPropertyValue('color'), '#ffffff');
  assert.equal(panel.style.getPropertyPriority('color'), 'important');
  assert.equal(head.style.getPropertyValue('background'), '#18181b');
  assert.equal(head.style.getPropertyPriority('background'), 'important');
  assert.equal(settings.style.getPropertyValue('background'), '#1e1e21');
  assert.equal(settings.style.getPropertyPriority('background'), 'important');
  // Tombol Detektor Warna tidak dipin supaya efek hover-nya tetap bekerja.
  assert.equal(tool.style.getPropertyValue('background'), '');
});
