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

test('manifest tidak memperluas izin: tanpa host_permissions dan hanya frame utama', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length > 0);
  for (const cs of manifest.content_scripts) {
    // Frame di dalam iframe tidak mendapat content script.
    assert.ok(cs.all_frames !== true, 'all_frames harus tetap false');
    assert.ok(cs.match_about_blank !== true, 'match_about_blank harus tetap false');
    assert.ok(cs.match_origin_as_fallback !== true, 'match_origin_as_fallback harus tetap false');
  }
});

test('ikon toolbar memakai berkas yang sama dengan ikon ekstensi', () => {
  const toolbar = manifest.action.default_icon;
  assert.ok(toolbar && typeof toolbar === 'object', 'action.default_icon belum diisi');
  for (const [size, rel] of Object.entries(toolbar)) {
    assert.equal(rel, manifest.icons[size], 'ukuran ' + size);
  }
});
