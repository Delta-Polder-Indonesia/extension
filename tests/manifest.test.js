// Uji manifest.json: ikon ekstensi tersedia dan berdimensi benar. Jalankan: npm test.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Baca dimensi PNG dari header IHDR (tanpa dependensi). */
function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIGNATURE), path.basename(file) + ' bukan berkas PNG');
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('manifest mendeklarasikan ikon 16, 32, 48, dan 128', () => {
  assert.deepEqual(
    Object.keys(manifest.icons).sort((a, b) => Number(a) - Number(b)),
    ['16', '32', '48', '128']
  );
});

test('setiap berkas ikon ada dan berukuran sesuai', () => {
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const file = path.join(ROOT, rel);
    assert.ok(fs.existsSync(file), rel + ' tidak ditemukan');
    assert.deepEqual(pngSize(file), { width: Number(size), height: Number(size) }, rel);
  }
});

test('manifest tidak memperluas izin: tanpa host_permissions dan tanpa content script otomatis', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  // Tidak ada content_scripts (<all_urls>): content.js dan content.css
  // disuntikkan on-demand lewat chrome.scripting saat pengguna mengaktifkan
  // ekstensi, sehingga halaman biasa tidak menjalankan skrip apa pun.
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  // Berkas yang disuntikkan on-demand tetap tersedia di paket.
  for (const file of ['content.js', 'content.css', 'color-data.js', 'color-panel.js', 'background.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' tidak ditemukan');
  }
});

test('ikon toolbar memakai berkas yang sama dengan ikon ekstensi', () => {
  const toolbar = manifest.action.default_icon;
  assert.ok(toolbar && typeof toolbar === 'object', 'action.default_icon belum diisi');
  for (const [size, rel] of Object.entries(toolbar)) {
    assert.equal(rel, manifest.icons[size], 'ukuran ' + size);
  }
});
