// Uji regresi background.js (service worker). Jalankan: npm test (atau node --test).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadBackground, flush } = require('./helpers/harness.js');

const TAB = { id: 7, windowId: 1, url: 'https://example.test/halaman', active: true };

test('captureColor menangkap tab yang aktif sebagai PNG', async () => {
  const bg = loadBackground({ active: true });
  const result = await bg.hooks.captureColor(TAB);
  assert.equal(result.ok, true);
  assert.equal(result.dataUrl, 'data:image/png;base64,AAAA');
  // Status tab dibaca ulang, bukan mempercayai snapshot sender.tab.
  assert.deepEqual(bg.calls.tabsGet, [7]);
  assert.equal(bg.calls.capture.length, 1);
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
