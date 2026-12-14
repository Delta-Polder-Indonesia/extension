/* Inspect Copy — Detektor Warna mandiri (Manifest V3)
 * Dimuat on-demand oleh background.js setelah color-data.js.
 *
 * - Antarmuka terisolasi di Shadow DOM; tidak mewarisi reset Tailwind/Bootstrap
 *   halaman dan tidak membocorkan gaya ke halaman.
 * - Sorotan memakai overlay pointer-events: none; elemen situs tidak pernah
 *   diberi class atau inline style tambahan.
 * - Database 745 nama warna lokal (Alat_Deteksi / Bintang Toba Pro Team, MIT).
 * - Tidak menduplikasi tab Aset & Inspect: keduanya tetap milik mode salin.
 *
 * Gaya visual: lembar kerja teknis flat — tinta #14130F, kertas #FFFDF7/#EFEAE0,
 * sinyal #D8380F, border 1px, sudut tajam, angka tabular. Tanpa gradien neon,
 * glow, blur kaca, atau tumpukan kartu membulat.
 */

(function () {
  'use strict';

  if (window.__icColorPanelInstalled) return;
  window.__icColorPanelInstalled = true;

  var STORAGE_HISTORY = 'icColorHistory';
  var STORAGE_PREFS = 'icColorPrefs';
  var MAX_HISTORY = 50;
  var MAX_SCAN_ELEMENTS = 2500;
  var MAX_ROOT_TOKENS = 150;
  var MAX_DB_ROWS = 120;
  var CAPTURE_COOLDOWN_MS = 650;
  // Batas waktu kerja asinkron: tidak ada permintaan yang menggantung selamanya.
  var IMAGE_TIMEOUT_MS = 8000;
  var CAPTURE_TIMEOUT_MS = 10000;
  var TOAST_MS = 1800;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WHITE = { r: 255, g: 255, b: 255, a: 1 };
  var BLACK = { r: 0, g: 0, b: 0, a: 1 };

  var TABS = [
    { id: 'live', label: 'Live' },
    { id: 'palet', label: 'Palet' },
    { id: 'riwayat', label: 'Riwayat' },
    { id: 'basis', label: 'Basis 745' },
    { id: 'harmoni', label: 'Harmoni' }
  ];

  var ROLE_LABEL = {
    teks: 'Teks',
    latar: 'Latar',
    latarEfektif: 'Latar efektif',
    batas: 'Batas',
    fill: 'SVG fill',
    stroke: 'SVG stroke',
    piksel: 'Piksel foto',
    pipet: 'Pipet layar',
    riwayat: 'Riwayat',
    basis: 'Basis warna',
    palet: 'Palet halaman',
    token: 'Token :root',
    harmoni: 'Harmoni'
  };

  var NAMED = {
    transparent: { r: 0, g: 0, b: 0, a: 0 },
    black: BLACK,
    white: WHITE,
    red: { r: 255, g: 0, b: 0, a: 1 },
    green: { r: 0, g: 128, b: 0, a: 1 },
    blue: { r: 0, g: 0, b: 255, a: 1 },
    yellow: { r: 255, g: 255, b: 0, a: 1 },
    gray: { r: 128, g: 128, b: 128, a: 1 },
    grey: { r: 128, g: 128, b: 128, a: 1 },
    orange: { r: 255, g: 165, b: 0, a: 1 },
    purple: { r: 128, g: 0, b: 128, a: 1 },
    rebeccapurple: { r: 102, g: 51, b: 153, a: 1 }
  };

  /* ===================================================== matematika warna */

  function clamp(n, min, max) {
    return n < min ? min : n > max ? max : n;
  }

  function roundByte(n) {
    return clamp(Math.round(n), 0, 255);
  }

  function hex2(n) {
    var s = roundByte(n).toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
  }

  function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    var raw = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(raw)) {
      raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
    } else if (/^[0-9a-f]{8}$/i.test(raw) && raw.slice(6).toLowerCase() === 'ff') {
      raw = raw.slice(0, 6);
    }
    return /^[0-9a-f]{6}$/i.test(raw) ? '#' + raw.toUpperCase() : null;
  }

  function hexToRgb(hex) {
    var h = normalizeHex(hex);
    if (!h) return null;
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16),
      a: 1
    };
  }

  function formatHex(rgb) {
    if (!rgb) return null;
    return '#' + hex2(rgb.r) + hex2(rgb.g) + hex2(rgb.b);
  }

  function formatAlpha(a) {
    if (a === undefined || a === null || a >= 1) return '';
    return ' / ' + String(Math.round(clamp(a, 0, 1) * 1000) / 1000);
  }

  function formatRgb(rgb) {
    if (!rgb) return '';
    if (rgb.a !== undefined && rgb.a < 1) {
      return 'rgb(' + roundByte(rgb.r) + ' ' + roundByte(rgb.g) + ' ' + roundByte(rgb.b) + formatAlpha(rgb.a) + ')';
    }
    return 'rgb(' + roundByte(rgb.r) + ' ' + roundByte(rgb.g) + ' ' + roundByte(rgb.b) + ')';
  }

  function rgbToHsl(rgb) {
    if (!rgb) return { h: 0, s: 0, l: 0 };
    var r = clamp(rgb.r, 0, 255) / 255;
    var g = clamp(rgb.g, 0, 255) / 255;
    var b = clamp(rgb.b, 0, 255) / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var d = max - min;
    var h = 0;
    var l = (max + min) / 2;
    var s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
    }
    return {
      h: Math.round(h) % 360,
      s: Math.round(clamp(s * 100, 0, 100)),
      l: Math.round(clamp(l * 100, 0, 100))
    };
  }

  function hslToRgb(h, s, l) {
    var hue = ((Number(h) % 360) + 360) % 360;
    var sat = clamp(Number(s) / 100, 0, 1);
    var lig = clamp(Number(l) / 100, 0, 1);
    var c = (1 - Math.abs(2 * lig - 1)) * sat;
    var x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    var m = lig - c / 2;
    var r = 0;
    var g = 0;
    var b = 0;
    if (hue < 60) { r = c; g = x; }
    else if (hue < 120) { r = x; g = c; }
    else if (hue < 180) { g = c; b = x; }
    else if (hue < 240) { g = x; b = c; }
    else if (hue < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: roundByte((r + m) * 255),
      g: roundByte((g + m) * 255),
      b: roundByte((b + m) * 255),
      a: 1
    };
  }

  function hslToHex(h, s, l) {
    return formatHex(hslToRgb(h, s, l));
  }

  function formatHsl(rgb) {
    var hsl = rgbToHsl(rgb);
    return 'hsl(' + hsl.h + ' ' + hsl.s + '% ' + hsl.l + '%' + (rgb && formatAlpha(rgb.a)) + ')';
  }

  function parseNumberOrPercent(token, scale) {
    var t = String(token).trim().toLowerCase();
    if (t === 'none') return 0;
    if (/%$/.test(t)) return (parseFloat(t) / 100) * scale;
    return parseFloat(t);
  }

  function parseAlpha(token) {
    if (token === undefined || token === null || token === '') return 1;
    var t = String(token).trim().toLowerCase();
    if (t === 'none') return 0;
    var n = /%$/.test(t) ? parseFloat(t) / 100 : parseFloat(t);
    return isFinite(n) ? clamp(n, 0, 1) : null;
  }

  function parseHue(token) {
    var t = String(token).trim().toLowerCase();
    var n = parseFloat(t);
    if (!isFinite(n)) return null;
    if (/turn$/.test(t)) n *= 360;
    else if (/rad$/.test(t)) n = (n * 180) / Math.PI;
    else if (/grad$/.test(t)) n *= 0.9;
    return ((n % 360) + 360) % 360;
  }

  function splitArgs(body) {
    var slash = body.split('/');
    var main = slash[0].trim();
    var legacyComma = main.indexOf(',') >= 0;
    var parts = legacyComma ? main.split(',') : main.split(/\s+/);
    parts = parts.map(function (p) { return p.trim(); }).filter(Boolean);
    var alpha;
    if (slash.length > 1) alpha = slash[1].trim();
    // Alfa posisi ke-4 tanpa '/' hanya ada pada sintaks koma lama rgb()/hsl();
    // color(srgb r g b) punya 4 token spasi dan semuanya bukan alfa.
    else if (legacyComma && parts.length > 3) alpha = parts.pop();
    return { parts: parts, alpha: alpha };
  }

  function linearToSrgb(c) {
    c = clamp(c, 0, 1);
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  // Fungsi transfer sRGB untuk kanal 0..1 (gamma-encoded -> linear). Kanal
  // di luar 0..1 (warna di luar gamut) tetap dipetakan lewat ruas linear
  // seperti pada CSS Color 4; pemotongan gamut dilakukan di akhir.
  function gammaToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function srgbToLinear(c) {
    return gammaToLinear(clamp(c / 255, 0, 1));
  }

  // OKLCH (dipakai banyak stylesheet modern, termasuk Tailwind v4) -> sRGB.
  function oklchToRgb(L, C, h, alpha) {
    var rad = (h * Math.PI) / 180;
    var a = C * Math.cos(rad);
    var b = C * Math.sin(rad);
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.291485548 * b;
    var l = l_ * l_ * l_;
    var m = m_ * m_ * m_;
    var s = s_ * s_ * s_;
    var r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    var g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    var bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    return {
      r: roundByte(linearToSrgb(r) * 255),
      g: roundByte(linearToSrgb(g) * 255),
      b: roundByte(linearToSrgb(bl) * 255),
      a: alpha
    };
  }

  // Display-P3 (D65) -> XYZ -> linear sRGB. Kanal color(display-p3 …)
  // memakai fungsi transfer sRGB (gamma-encoded), jadi harus dilinearisasi
  // dulu; tanpa itu abu-abu 50% keluar sebagai #BCBCBC, bukan #808080.
  // Matriks memakai presisi penuh CSS Color 4 supaya sumbu netral tetap
  // netral (pembulatan 8 desimal membuat abu-abu bergeser satu tingkat).
  function p3ToRgb(r, g, b, alpha) {
    var lr0 = gammaToLinear(r);
    var lg0 = gammaToLinear(g);
    var lb0 = gammaToLinear(b);
    var x = 0.4865709486482162 * lr0 + 0.26566769316909306 * lg0 + 0.1982172852343625 * lb0;
    var y = 0.2289745640697488 * lr0 + 0.6917385218365064 * lg0 + 0.079286914093745 * lb0;
    var z = 0.04511338185890264 * lg0 + 1.043944368900976 * lb0;
    var lr = 3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z;
    var lg = -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z;
    var lb = 0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z;
    return {
      r: roundByte(linearToSrgb(lr) * 255),
      g: roundByte(linearToSrgb(lg) * 255),
      b: roundByte(linearToSrgb(lb) * 255),
      a: alpha
    };
  }

  /**
   * Parser warna CSS -> { r, g, b, a } (kanal 0..255, alfa 0..1).
   * Mendukung HEX 3/4/6/8, rgb()/rgba() koma & spasi, hsl()/hsla(),
   * oklch(), color(srgb | srgb-linear | display-p3), serta kata kunci dasar.
   */
  function parseColor(input) {
    if (!input || typeof input !== 'string') return null;
    var str = input.trim().toLowerCase();
    if (!str || str === 'none' || str === 'currentcolor') return null;
    if (Object.prototype.hasOwnProperty.call(NAMED, str)) {
      var named = NAMED[str];
      return { r: named.r, g: named.g, b: named.b, a: named.a };
    }
    if (str[0] === '#') {
      var raw = str.slice(1);
      if (/^[0-9a-f]{3}$|^[0-9a-f]{4}$/.test(raw)) {
        raw = raw.split('').map(function (ch) { return ch + ch; }).join('');
      }
      if (!/^[0-9a-f]{6}$|^[0-9a-f]{8}$/.test(raw)) return null;
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
        a: raw.length === 8 ? Math.round((parseInt(raw.slice(6, 8), 16) / 255) * 1000) / 1000 : 1
      };
    }

    var m = /^([a-z0-9-]+)\(\s*([\s\S]*?)\s*\)$/.exec(str);
    if (!m) return null;
    var fn = m[1];
    var parsed = splitArgs(m[2]);
    var parts = parsed.parts;
    var alpha = parseAlpha(parsed.alpha);
    if (alpha === null) return null;

    if (fn === 'rgb' || fn === 'rgba') {
      if (parts.length !== 3) return null;
      var channels = parts.map(function (p) { return parseNumberOrPercent(p, 255); });
      if (channels.some(function (n) { return !isFinite(n); })) return null;
      return { r: roundByte(channels[0]), g: roundByte(channels[1]), b: roundByte(channels[2]), a: alpha };
    }

    if (fn === 'hsl' || fn === 'hsla') {
      if (parts.length !== 3) return null;
      var hue = parseHue(parts[0]);
      var sat = parseNumberOrPercent(parts[1], 100);
      var lig = parseNumberOrPercent(parts[2], 100);
      if (hue === null || !isFinite(sat) || !isFinite(lig)) return null;
      var rgb = hslToRgb(hue, sat, lig);
      rgb.a = alpha;
      return rgb;
    }

    if (fn === 'oklch') {
      if (parts.length !== 3) return null;
      var L = parseNumberOrPercent(parts[0], 1);
      // Spesifikasi: 100% chroma pada oklch setara 0.4.
      var C = /%$/.test(parts[1]) ? (parseFloat(parts[1]) / 100) * 0.4 : parseFloat(parts[1]);
      var oh = parseHue(parts[2]);
      if (!isFinite(L) || !isFinite(C) || oh === null) return null;
      return oklchToRgb(L, Math.max(0, C), oh, alpha);
    }

    if (fn === 'color') {
      if (parts.length !== 4) return null;
      var space = parts[0];
      var vals = parts.slice(1).map(function (p) { return parseNumberOrPercent(p, 1); });
      if (vals.some(function (n) { return !isFinite(n); })) return null;
      if (space === 'srgb') {
        return {
          r: roundByte(vals[0] * 255),
          g: roundByte(vals[1] * 255),
          b: roundByte(vals[2] * 255),
          a: alpha
        };
      }
      if (space === 'srgb-linear') {
        return {
          r: roundByte(linearToSrgb(vals[0]) * 255),
          g: roundByte(linearToSrgb(vals[1]) * 255),
          b: roundByte(linearToSrgb(vals[2]) * 255),
          a: alpha
        };
      }
      if (space === 'display-p3') return p3ToRgb(vals[0], vals[1], vals[2], alpha);
    }

    return null;
  }

  /** Gabungkan fg di atas bg (alpha compositing standar). */
  function compositeOver(fg, bg) {
    if (!fg) return bg;
    if (!bg) return fg;
    var fa = clamp(fg.a === undefined ? 1 : fg.a, 0, 1);
    var ba = clamp(bg.a === undefined ? 1 : bg.a, 0, 1);
    var outA = fa + ba * (1 - fa);
    if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
    return {
      r: roundByte((fg.r * fa + bg.r * ba * (1 - fa)) / outA),
      g: roundByte((fg.g * fa + bg.g * ba * (1 - fa)) / outA),
      b: roundByte((fg.b * fa + bg.b * ba * (1 - fa)) / outA),
      a: Math.round(outA * 1000) / 1000
    };
  }

  function relativeLuminance(rgb) {
    if (!rgb) return 0;
    var r = srgbToLinear(rgb.r);
    var g = srgbToLinear(rgb.g);
    var b = srgbToLinear(rgb.b);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastRatio(a, b) {
    var ca = typeof a === 'string' ? hexToRgb(a) : a;
    var cb = typeof b === 'string' ? hexToRgb(b) : b;
    if (!ca || !cb) return null;
    var la = relativeLuminance(ca);
    var lb = relativeLuminance(cb);
    var hi = Math.max(la, lb);
    var lo = Math.min(la, lb);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  }

  function contrastInfo(a, b) {
    var ratio = contrastRatio(a, b);
    if (ratio === null) return null;
    return {
      ratio: ratio,
      grade: ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Besar' : 'Gagal',
      normalAA: ratio >= 4.5,
      normalAAA: ratio >= 7,
      largeAA: ratio >= 3
    };
  }

  function harmony(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) return [];
    var hsl = rgbToHsl(rgb);
    return [
      { group: 'Komplementer', items: [{ deg: 180, hex: hslToHex(hsl.h + 180, hsl.s, hsl.l) }] },
      {
        group: 'Analog',
        items: [
          { deg: -30, hex: hslToHex(hsl.h - 30, hsl.s, hsl.l) },
          { deg: 30, hex: hslToHex(hsl.h + 30, hsl.s, hsl.l) }
        ]
      },
      {
        group: 'Triadik',
        items: [
          { deg: 120, hex: hslToHex(hsl.h + 120, hsl.s, hsl.l) },
          { deg: 240, hex: hslToHex(hsl.h + 240, hsl.s, hsl.l) }
        ]
      },
      {
        group: 'Split-komplementer',
        items: [
          { deg: 150, hex: hslToHex(hsl.h + 150, hsl.s, hsl.l) },
          { deg: 210, hex: hslToHex(hsl.h + 210, hsl.s, hsl.l) }
        ]
      },
      {
        group: 'Tetradik',
        items: [
          { deg: 90, hex: hslToHex(hsl.h + 90, hsl.s, hsl.l) },
          { deg: 180, hex: hslToHex(hsl.h + 180, hsl.s, hsl.l) },
          { deg: 270, hex: hslToHex(hsl.h + 270, hsl.s, hsl.l) }
        ]
      }
    ];
  }

  function shades(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) return [];
    var hsl = rgbToHsl(rgb);
    return [90, 75, 60, 50, 40, 25, 12].map(function (l) {
      return { l: l, hex: hslToHex(hsl.h, hsl.s, l) };
    });
  }

  /* ================================================ database nama warna */

  var dbReady = false;
  var dbList = [];
  var exactIndex = Object.create(null);

  function ensureDb() {
    if (dbReady) return;
    dbReady = true;
    var raw = Array.isArray(globalThis.__IC_COLOR_DB__) ? globalThis.__IC_COLOR_DB__ : [];
    for (var i = 0; i < raw.length; i++) {
      var hex = normalizeHex(raw[i][0]);
      var name = String(raw[i][1] || '').trim();
      var rgb = hex ? hexToRgb(hex) : null;
      if (!hex || !name || !rgb) continue;
      var entry = { hex: hex, name: name, r: rgb.r, g: rgb.g, b: rgb.b, lower: name.toLowerCase() };
      dbList.push(entry);
      if (!exactIndex[hex]) exactIndex[hex] = entry;
    }
  }

  function colorDistanceSq(r, g, b, entry) {
    var dr = r - entry.r;
    var dg = g - entry.g;
    var db = b - entry.b;
    return dr * dr + dg * dg + db * db;
  }

  /** '=' bila kode persis ada di tabel, '≈' untuk tetangga RGB terdekat. */
  function matchColor(input) {
    ensureDb();
    var rgb = typeof input === 'string' ? parseColor(input) : input;
    if (!rgb) return { name: 'Warna tidak dikenal', exact: false, refHex: null, distance: null };
    if (rgb.a < 1) rgb = compositeOver(rgb, WHITE);
    var hex = formatHex(rgb);
    var exact = exactIndex[hex];
    if (exact) {
      return { name: exact.name, exact: true, refHex: exact.hex, distance: 0 };
    }
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < dbList.length; i++) {
      var d = colorDistanceSq(rgb.r, rgb.g, rgb.b, dbList[i]);
      if (d < bestD) {
        bestD = d;
        best = dbList[i];
        if (d === 0) break;
      }
    }
    if (!best) return { name: 'Tanpa nama lokal', exact: false, refHex: null, distance: null };
    return {
      name: best.name,
      exact: false,
      refHex: best.hex,
      distance: Math.round(Math.sqrt(bestD) * 100) / 100
    };
  }

  function searchDatabase(query, limit) {
    ensureDb();
    var q = String(query || '').trim().toLowerCase();
    var hexQuery = null;
    if (/^#?[0-9a-f]{1,6}$/i.test(q)) hexQuery = q.replace(/^#/, '');
    var out = [];
    var max = limit || MAX_DB_ROWS;
    // Tanpa query: urutkan dari tabel asli agar stabil & cepat.
    for (var i = 0; i < dbList.length; i++) {
      var e = dbList[i];
      if (!q) {
        out.push(e);
      } else if (hexQuery && e.hex.slice(1).toLowerCase().indexOf(hexQuery) === 0) {
        out.push(e);
      } else if (e.lower.indexOf(q) >= 0 || e.hex.slice(1).toLowerCase() === hexQuery) {
        out.push(e);
      }
      if (out.length >= max) break;
    }
    var total = 0;
    if (out.length < max || !q) {
      total = out.length;
    } else {
      for (var j = 0; j < dbList.length; j++) {
        var item = dbList[j];
        if ((hexQuery && item.hex.slice(1).toLowerCase().indexOf(hexQuery) === 0) ||
            item.lower.indexOf(q) >= 0 || item.hex.slice(1).toLowerCase() === hexQuery) total++;
      }
    }
    return { rows: out, total: q ? Math.max(total, out.length) : dbList.length, dbSize: dbList.length };
  }

  /* =========================================== pembacaan gaya elemen DOM */

  function isExtensionNode(el) {
    if (!el || el.nodeType !== 1) return true;
    if (el.hasAttribute('data-ic-color-host') || el.hasAttribute('data-ic-ui')) return true;
    return !!(el.closest && el.closest('[data-ic-color-host],[data-ic-ui]'));
  }

  function shortTag(el) {
    if (!el || !el.tagName) return '';
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.classList) {
      var added = 0;
      for (var i = 0; i < el.classList.length && added < 2; i++) {
        var c = el.classList[i];
        if (/^[A-Za-z0-9_-]+$/.test(c)) {
          s += '.' + c;
          added++;
        }
      }
    }
    return '<' + s + '>';
  }

  function hasOwnText(el) {
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return !!el.value;
    for (var i = 0; i < el.childNodes.length; i++) {
      var n = el.childNodes[i];
      if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) return true;
    }
    return el.children.length === 0 && !!(el.textContent && el.textContent.trim());
  }

  function hasBackgroundImage(cs) {
    return !!(cs && cs.backgroundImage && cs.backgroundImage !== 'none');
  }

  /**
   * Latar efektif: komposit root -> ... -> el di atas kanvas putih.
   * Area transparan kosong tidak lagi jatuh buta ke warna teks.
   */
  function effectiveBackground(el) {
    var chain = [];
    var cur = el;
    while (cur && cur.nodeType === 1) {
      chain.unshift(cur);
      cur = cur.parentElement;
    }
    var acc = { r: WHITE.r, g: WHITE.g, b: WHITE.b, a: 1 };
    var behind = acc;
    var own = null;
    var source = null;
    var imageOn = false;
    for (var i = 0; i < chain.length; i++) {
      var node = chain[i];
      var cs;
      try {
        cs = window.getComputedStyle(node);
      } catch (err) {
        continue;
      }
      if (cs.display === 'none') continue;
      var c = parseColor(cs.backgroundColor);
      if (node === el) {
        own = c && c.a > 0 ? c : null;
        if (hasBackgroundImage(cs)) imageOn = node;
        // Komposit leluhur sebelum latar milik sendiri: dipakai sebagai dasar
        // komposit latar semi-transparan milik elemen itu sendiri.
        behind = acc;
      }
      if (c && c.a > 0) {
        acc = compositeOver(c, acc);
        source = node;
      }
    }
    // Bila elemen sendiri berlatar (termasuk semi-transparan), acc di akhir loop
    // SUDAH merupakan own di atas rantai leluhur — jangan dikomposit dua kali.
    return {
      rgba: acc,
      hex: formatHex(acc),
      own: own,
      ownHex: own ? formatHex(acc) : null,
      behind: behind,
      source: source,
      sourceTag: source ? shortTag(source) : 'kanvas putih',
      imageElement: imageOn
    };
  }

  var SVG_FILL_TAGS = {
    path: true, rect: true, circle: true, ellipse: true, polygon: true,
    polyline: true, text: true, tspan: true, use: true
  };
  var BORDER_SIDES = [
    { key: 'Top', id: 'atas' },
    { key: 'Right', id: 'kanan' },
    { key: 'Bottom', id: 'bawah' },
    { key: 'Left', id: 'kiri' }
  ];

  function nonNoneColor(value, bg) {
    if (!value || value === 'none' || value.indexOf('url(') === 0) return null;
    var c = parseColor(value);
    if (!c || c.a <= 0) return null;
    return bg ? compositeOver(c, bg) : c;
  }

  /**
   * Rincian kanal warna satu elemen: teks, latar (milik sendiri + efektif),
   * batas per sisi, serta SVG fill/stroke.
   */
  function getElementColors(el) {
    if (!el || el.nodeType !== 1) return null;
    var cs = window.getComputedStyle(el);
    var bg = effectiveBackground(el);
    var textRgba = nonNoneColor(cs.color, bg.rgba);
    var textHex = textRgba ? formatHex(textRgba) : null;
    var textPresent = hasOwnText(el);
    var tag = el.tagName.toLowerCase();
    var isSvg = el.namespaceURI === SVG_NS;

    var borders = [];
    for (var i = 0; i < BORDER_SIDES.length; i++) {
      var side = BORDER_SIDES[i];
      var width = parseFloat(cs['border' + side.key + 'Width']) || 0;
      var style = cs['border' + side.key + 'Style'];
      if (width <= 0 || style === 'none' || style === 'hidden') continue;
      var bc = nonNoneColor(cs['border' + side.key + 'Color'], bg.rgba);
      if (bc) borders.push({ side: side.id, width: width, hex: formatHex(bc) });
    }
    var uniformBorder = null;
    if (borders.length) {
      uniformBorder = borders[0].hex;
      for (var b = 1; b < borders.length; b++) {
        if (borders[b].hex !== uniformBorder) {
          uniformBorder = null;
          break;
        }
      }
    }

    var fillHex = null;
    var strokeHex = null;
    if (isSvg) {
      if (SVG_FILL_TAGS[tag] && tag !== 'polyline') {
        var fc = nonNoneColor(cs.fill, bg.rgba);
        fillHex = fc ? formatHex(fc) : null;
      }
      var sw = parseFloat(cs.strokeWidth);
      if (cs.stroke !== 'none' && (isNaN(sw) || sw > 0)) {
        var sc = nonNoneColor(cs.stroke, bg.rgba);
        strokeHex = sc ? formatHex(sc) : null;
      }
    }

    var channels = [];
    function findChannel(role) {
      for (var k = 0; k < channels.length; k++) if (channels[k].role === role) return channels[k];
      return null;
    }

    if (fillHex) channels.push({ role: 'fill', hex: fillHex });
    if (strokeHex) channels.push({ role: 'stroke', hex: strokeHex });
    // Warna teks hanya menjadi kanal tersendiri bila elemen memang memuat teks
    // (bukan sekadar mewarisi `color` pada wadah transparan kosong).
    if (textHex && textPresent) {
      channels.push({
        role: 'teks',
        hex: textHex,
        note: hasBackgroundImage(cs) ? 'di atas background-image — kontras solid perkiraan' : '',
        compareHex: bg.hex
      });
    }
    if (!isSvg) {
      if (bg.ownHex) {
        channels.push({
          role: 'latar',
          hex: bg.ownHex,
          alpha: bg.own && bg.own.a < 1 ? bg.own.a : 1,
          note: hasBackgroundImage(cs) ? 'punya background-image' : '',
          compareHex: textPresent ? textHex : null
        });
      } else if (!textPresent || !textHex) {
        channels.push({
          role: 'latarEfektif',
          hex: bg.hex,
          note: 'dari ' + bg.sourceTag + (bg.imageElement ? ' · elemen bergambar' : '')
        });
      }
    }
    if (borders.length) {
      channels.push({
        role: 'batas',
        hex: borders[0].hex,
        note: uniformBorder ? borders.length + ' sisi seragam' : borders.map(function (x) { return x.side; }).join(', '),
        borders: borders
      });
    }
    // Sediakan warna teks/::before sebagai kanal cadangan bila elemen kosong.
    if (textHex && !textPresent && !findChannel('teks')) {
      channels.push({ role: 'teks', hex: textHex, note: 'warna teks / ::before', compareHex: bg.hex });
    }
    if (!channels.length) {
      channels.push({ role: 'latarEfektif', hex: bg.hex, note: 'dari ' + bg.sourceTag });
    }

    // Prioritas kanal utama eksplisit — area transparan tanpa teks tidak pernah
    // jatuh ke warna teks hanya karena urutan push di atas.
    var primary;
    if (isSvg) {
      primary = findChannel('fill') || findChannel('stroke') ||
        (textPresent && findChannel('teks')) || findChannel('latarEfektif') || channels[0];
    } else {
      // Latar milik sendiri (mis. tombol/badge) didahulukan lengkap dengan lawan
      // kontras warna teksnya; teks transparan memilih teks; wadah kosong memilih
      // latar efektif — tidak pernah jatuh buta ke `color` warisan.
      primary = findChannel('latar') ||
        (textPresent && textHex ? findChannel('teks') : null) ||
        findChannel('latarEfektif') || findChannel('batas') || findChannel('teks') || channels[0];
    }

    return {
      tag: shortTag(el),
      primaryRole: primary.role,
      primaryHex: primary.hex,
      compareHex: primary.compareHex || null,
      channels: channels,
      text: textHex,
      background: bg,
      borders: borders,
      fill: fillHex,
      stroke: strokeHex
    };
  }

  /* ============================================== pemindaian palet & :root */

  function isRootSelector(selectorText) {
    return String(selectorText || '')
      .split(',')
      .some(function (sel) {
        sel = sel.trim();
        return sel === ':root' || sel === 'html' || /^:root[.[]/.test(sel) || /^html[.[]/.test(sel);
      });
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  // Batas kedalaman penelusuran aturan grup.
  var MAX_RULE_DEPTH = 6;

  function ruleCtorName(rule) {
    try {
      return (rule.constructor && rule.constructor.name) || '';
    } catch (err) {
      return '';
    }
  }

  /**
   * Jenis sebuah aturan CSS. Nomor type tidak dapat diandalkan (Chromium
   * mengembalikan 0 untuk aturan grup baru), jadi nama konstruktor didahulukan
   * lalu ciri propertinya.
   */
  function ruleKind(rule) {
    var type = rule.type;
    var ctor = ruleCtorName(rule);
    // Nama harus persis: CSSStartingStyleRule juga berakhiran 'StyleRule'.
    if (type === 1 || ctor === 'CSSStyleRule') return 'style';
    if (type === 3 || /ImportRule$/.test(ctor)) return 'import';
    if (type === 4 || /MediaRule$/.test(ctor)) return 'media';
    if (type === 12 || /SupportsRule$/.test(ctor)) return 'supports';
    if (/ContainerRule$/.test(ctor)) return 'container';
    if (/LayerBlockRule$/.test(ctor)) return 'layer';
    if (/ScopeRule$/.test(ctor)) return 'scope';
    if (/StartingStyleRule$/.test(ctor)) return 'starting-style';
    if (rule.media) return 'media';
    if (rule.containerQuery !== undefined || rule.containerName !== undefined) return 'container';
    if (rule.start !== undefined || rule.end !== undefined) return 'scope';
    return 'group';
  }

  function evalMedia(view, text) {
    try {
      if (!view || typeof view.matchMedia !== 'function') return null;
      var mql = view.matchMedia(text);
      return !!(mql && mql.matches);
    } catch (err) {
      return null;
    }
  }

  function evalSupports(view, text) {
    try {
      var api = view && view.CSS;
      if (!api || typeof api.supports !== 'function') return null;
      return !!api.supports(text);
    } catch (err) {
      return null;
    }
  }

  /**
   * Kondisi sebuah aturan grup. active: true (aktif), false (tidak aktif),
   * null (tidak dapat dievaluasi).
   */
  function groupCondition(view, rule, kind) {
    var text = '';
    var active = null;
    if (kind === 'media') {
      var media = null;
      if (typeof rule.conditionText === 'string') media = rule.conditionText;
      else if (rule.media && typeof rule.media.mediaText === 'string') media = rule.media.mediaText;
      if (media === null) return { kind: kind, text: '', active: null };
      text = media.trim();
      // @media tanpa kueri selalu berlaku.
      active = text ? evalMedia(view, text) : true;
    } else if (kind === 'supports') {
      text = typeof rule.conditionText === 'string' ? rule.conditionText.trim() : '';
      active = text ? evalSupports(view, text) : null;
    } else if (kind === 'container') {
      // Tidak ada API JavaScript untuk mengevaluasi kueri kontainer
      // (matchMedia() hanya untuk kueri media), jadi deklarasi di dalamnya
      // tetap dibaca sebagai kandidat.
      text = String(rule.containerQuery || rule.conditionText || '').trim();
      active = null;
    } else if (kind === 'layer') {
      // Lapisan kaskade tidak punya kondisi: isinya selalu aktif dan urutan
      // lapisan ikut dihitung browser pada nilai efektif.
      text = String(rule.name || '').trim();
      active = true;
    } else if (kind === 'scope') {
      text = String(rule.start || '').trim();
      active = null;
    } else if (kind === 'starting-style') {
      active = null;
    } else {
      // Aturan grup yang tidak dikenali: kondisinya tidak dapat dievaluasi.
      text = typeof rule.conditionText === 'string' ? rule.conditionText.trim() : '';
      active = null;
    }
    return { kind: kind, text: text, active: active };
  }

  // Kondisi pada @import: kueri media dan supports().
  function importConditions(view, rule) {
    var out = [];
    var media = rule.media;
    if (media && typeof media.mediaText === 'string' && media.mediaText.trim()) {
      out.push({ kind: 'media', text: media.mediaText.trim(), active: evalMedia(view, media.mediaText.trim()) });
    }
    if (typeof rule.supportsText === 'string' && rule.supportsText.trim()) {
      out.push({ kind: 'supports', text: rule.supportsText.trim(), active: evalSupports(view, rule.supportsText.trim()) });
    }
    return out;
  }

  function conditionsInactive(list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].active === false) return true;
    }
    return false;
  }

  function conditionsUnevaluated(list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].active === null) return true;
    }
    return false;
  }

  /**
   * Kumpulkan setiap deklarasi custom property pada sebuah selector :root.
   * Tidak ada deklarasi yang dibuang karena selector dan propertinya sama
   * dengan deklarasi lain: urutan, !important, dan lapisan dicatat, dan
   * penentuan nilai efektif diserahkan pada kaskade browser.
   */
  function collectCustomPropsFromStyle(style, selector, ctx, conditions) {
    if (!style || ctx.list.length >= MAX_ROOT_TOKENS) return;
    for (var i = 0; i < style.length && ctx.list.length < MAX_ROOT_TOKENS; i++) {
      var prop = style[i];
      if (!prop || prop.slice(0, 2) !== '--') continue;
      var value = String(style.getPropertyValue(prop) || '').trim();
      if (!value) continue;
      var important = false;
      try {
        important = String(style.getPropertyPriority(prop) || '') === 'important';
      } catch (err) {
        important = false;
      }
      var rgba = parseColor(value);
      ctx.list.push({
        name: prop,
        value: value,
        selector: selector,
        hex: rgba && rgba.a > 0 ? formatHex(rgba.a < 1 ? compositeOver(rgba, WHITE) : rgba) : null,
        important: important,
        // Sumber stylesheet: -1 = gaya inline <html>, selain itu indeks
        // pada document.styleSheets.
        sheet: ctx.sheet,
        href: ctx.href,
        conditions: conditions.slice(),
        // Diisi resolveRootTokens(): true = sama dengan nilai efektif :root,
        // false = tidak efektif, null = kandidat (kaskade belum dievaluasi).
        effective: null,
        effectiveValue: null
      });
    }
  }

  function walkCssRules(rules, ctx, depth, conditions) {
    if (!rules) return;
    if (depth > MAX_RULE_DEPTH) {
      // Batas kedalaman berarti masih mungkin ada deklarasi yang belum dibaca.
      // Jangan biarkan deklarasi yang terlihat diklaim sebagai pemenang cascade.
      ctx.incomplete = true;
      return;
    }
    if (ctx.list.length >= MAX_ROOT_TOKENS) {
      ctx.truncated = true;
      return;
    }
    for (var i = 0; i < rules.length && ctx.list.length < MAX_ROOT_TOKENS; i++) {
      var rule = rules[i];
      if (!rule) continue;
      // Satu aturan yang gagal dibaca (mis. SecurityError pada stylesheet
      // lintas asal) tidak menghentikan penelusuran aturan lain.
      try {
        var kind = ruleKind(rule);
        if (kind === 'style') {
          if (!isRootSelector(rule.selectorText)) continue;
          var sels = String(rule.selectorText).split(',').map(function (s) { return s.trim(); });
          for (var s = 0; s < sels.length; s++) {
            if (isRootSelector(sels[s])) collectCustomPropsFromStyle(rule.style, sels[s], ctx, conditions);
          }
        } else if (kind === 'import') {
          // @import: stylesheet yang diimpor dapat dibaca bila same-origin/CORS.
          var importedConditions = conditions.concat(importConditions(ctx.view, rule));
          if (conditionsInactive(importedConditions)) continue;
          var imported = rule.styleSheet;
          if (imported && imported.cssRules) {
            var outerHref = ctx.href;
            try {
              if (imported.href) ctx.href = imported.href;
              walkCssRules(imported.cssRules, ctx, depth + 1, importedConditions);
            } finally {
              ctx.href = outerHref;
            }
          }
        } else {
          // @media, @supports, @layer, @container, @scope, @starting-style,
          // dan aturan grup lain. Kondisi dievaluasi dengan API browser; yang
          // tidak aktif dilewati, yang tidak dapat dievaluasi tetap dibaca
          // sebagai kandidat.
          var next = conditions.concat(groupCondition(ctx.view, rule, kind));
          if (conditionsInactive(next)) continue;
          walkCssRules(rule.cssRules, ctx, depth + 1, next);
        }
      } catch (err) {
        // Aturan yang tidak dapat dibaca: lewati, tetapi jangan mengklaim
        // sumber yang terlihat sebagai pemenang cascade secara pasti.
        ctx.incomplete = true;
      }
    }
  }

  // Computed style <html> untuk membaca nilai efektif menurut kaskade browser.
  function rootComputedStyle(ctx) {
    try {
      if (!ctx.doc || !ctx.doc.documentElement || !ctx.view || typeof ctx.view.getComputedStyle !== 'function') return null;
      var cs = ctx.view.getComputedStyle(ctx.doc.documentElement);
      return cs && typeof cs.getPropertyValue === 'function' ? cs : null;
    } catch (err) {
      return null;
    }
  }

  // Apakah selector sebuah deklarasi cocok dengan <html> saat ini: true,
  // false, atau null bila tidak dapat dievaluasi (selector tidak valid atau
  // matches() tidak tersedia).
  function selectorMatchesRoot(ctx, token) {
    if (token.sheet === -1 || token.selector === ':root (inline)') return true;
    var root = ctx.doc && ctx.doc.documentElement;
    if (!root || typeof root.matches !== 'function') return token.selector === ':root' || token.selector === 'html' ? true : null;
    try { return !!root.matches(token.selector); } catch (err) { return null; }
  }

  /**
   * Tandai setiap deklarasi terhadap nilai efektif :root. Kaskade (urutan,
   * spesifisitas, !important, lapisan, kueri media) dievaluasi oleh browser
   * lewat getComputedStyle(); deklarasi yang nilainya tidak sama dengan nilai
   * efektif, atau yang kaskadenya belum dapat dievaluasi, tetap kandidat.
   */
  function resolveRootTokens(ctx) {
    var cs = rootComputedStyle(ctx);
    var cache = Object.create(null);
    var list = ctx.list;
    var selectorMatches = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var name = list[i].name;
      if (!hasOwn(cache, name)) {
        var value = null;
        if (cs) {
          try {
            var raw = cs.getPropertyValue(name);
            value = raw === null || raw === undefined ? '' : String(raw).trim();
          } catch (err) { value = null; }
        }
        cache[name] = value;
      }
      list[i].effectiveValue = cache[name];
      selectorMatches[i] = selectorMatchesRoot(ctx, list[i]);
    }

    // getComputedStyle() dapat mengembalikan nilai hasil substitusi var().
    // Jika tidak ada deklarasi yang nilainya sama dengan hasil komputasi,
    // jangan menyimpulkan semua deklarasi sebagai tertimpa: sumber pemenang
    // mungkin berada pada stylesheet/rule yang tidak terbaca atau nilai
    // deklarasinya telah diselesaikan browser. Dalam keadaan ini semuanya
    // tetap kandidat.
    var hasKnownEffectiveDeclaration = Object.create(null);
    for (i = 0; i < list.length; i++) {
      var candidate = list[i];
      if (selectorMatches[i] === true &&
          !conditionsUnevaluated(candidate.conditions) &&
          candidate.effectiveValue !== null &&
          candidate.effectiveValue !== '' &&
          candidate.value === candidate.effectiveValue) {
        hasKnownEffectiveDeclaration[candidate.name] = true;
      }
    }

    for (i = 0; i < list.length; i++) {
      var tok = list[i];
      var selectorMatch = selectorMatches[i];
      if (selectorMatch === false) tok.effective = false;
      else if (selectorMatch === null || tok.effectiveValue === null || conditionsUnevaluated(tok.conditions)) tok.effective = null;
      else if (tok.effectiveValue === '') tok.effective = false;
      else if (!hasKnownEffectiveDeclaration[tok.name]) tok.effective = null;
      else if (tok.value !== tok.effectiveValue) tok.effective = false;
      // Pemindaian yang tidak lengkap tidak dapat membuktikan deklarasi mana
      // yang menang, tetapi deklarasi yang nilainya berbeda dari nilai efektif
      // pasti bukan pemenang dan tetap tertimpa.
      else if (ctx.incomplete || ctx.truncated) tok.effective = null;
      else {
        // getComputedStyle() tidak mengungkap deklarasi pemenang. Bila ada
        // deklarasi lain dengan nilai identik atau sumber yang belum dapat
        // dievaluasi, jangan mengklaim salah satunya sebagai pemenang.
        var ambiguous = false;
        for (var j = 0; j < list.length; j++) {
          if (j === i || list[j].name !== tok.name || selectorMatches[j] === false) continue;
          if (selectorMatches[j] === null || conditionsUnevaluated(list[j].conditions) || list[j].value === tok.effectiveValue) {
            ambiguous = true;
            break;
          }
        }
        tok.effective = ambiguous ? null : true;
      }
    }
    return list;
  }

  function collectRootTokens(doc) {
    var ctx = {
      doc: doc,
      view: (doc && doc.defaultView) || window,
      list: [],
      sheet: -1,
      href: '',
      incomplete: false,
      truncated: false
    };
    if (doc && doc.documentElement && doc.documentElement.style) {
      collectCustomPropsFromStyle(doc.documentElement.style, ':root (inline)', ctx, []);
    }
    var sheets = (doc && doc.styleSheets) || [];
    for (var i = 0; i < sheets.length && ctx.list.length < MAX_ROOT_TOKENS; i++) {
      ctx.sheet = i;
      try {
        ctx.href = sheets[i].href || '';
      } catch (err) {
        ctx.href = '';
      }
      try {
        walkCssRules(sheets[i].cssRules, ctx, 0, []);
      } catch (err) {
        // Sumber CSS yang tidak terbaca membuat pembuktian pemenang cascade
        // tidak lengkap; deklarasi yang terlihat tetap menjadi kandidat.
        ctx.incomplete = true;
      }
    }
    if (ctx.list.length >= MAX_ROOT_TOKENS) ctx.truncated = true;
    return resolveRootTokens(ctx);
  }

  // Label status untuk UI dan ekspor.
  function tokenStatusLabel(tok) {
    if (!tok || !hasOwn(tok, 'effective')) return '';
    if (tok.effective === true) return 'efektif';
    if (tok.effective === false) return tok.effectiveValue === '' ? 'tidak berlaku' : 'tertimpa';
    return 'kandidat';
  }

  function tokenConditionsText(tok) {
    var list = (tok && tok.conditions) || [];
    var parts = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      parts.push(c.text ? '@' + c.kind + ' ' + sanitizeSourceText(c.text) : '@' + c.kind);
    }
    return parts.join(' · ');
  }

  // Penyaringan sumber ekspor terpisah dari inspeksi DOM. URL halaman dan
  // stylesheet dapat membawa kredensial meskipun tidak berasal dari atribut.
  var SOURCE_REDACTED = '(disensor)';

  function sourceNameTokens(name) {
    return String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  }

  function sourceNameIsSecret(name) {
    var tokens = sourceNameTokens(name);
    var words = { token: 1, secret: 1, password: 1, passwd: 1, auth: 1, authorization: 1, session: 1, csrf: 1, xsrf: 1, credential: 1, credentials: 1, apikey: 1, bearer: 1, signature: 1, sig: 1, privatekey: 1, accesskey: 1, otp: 1, nonce: 1 };
    for (var i = 0; i < tokens.length; i++) {
      if (words[tokens[i]]) return true;
      if (i > 0 && words[tokens[i - 1] + tokens[i]]) return true;
    }
    return /(?:accesstoken|refreshtoken|clientsecret|privatekey|apikey|csrftoken|xsrftoken)s?$/.test(String(name || '').replace(/[^a-z0-9]/gi, '').toLowerCase());
  }

  function sourceLooksSecret(value) {
    var v = String(value || '').trim();
    if (v.length < 16) return false;
    return /eyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/.test(v) ||
      /(?:Bearer|Basic)\s+[\w-.~+/]{16,}=*/i.test(v) ||
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(v) ||
      /^(?:sk|pk|rk)_(?:live|test)_[\w]{10,}$/.test(v) ||
      /^gh[pousr]_[\w]{20,}$/.test(v) ||
      /^github_pat_[\w]{20,}$/.test(v) ||
      /^xox[baprs]-[\w-]{10,}$/.test(v) ||
      /^AKIA[0-9A-Z]{16}$/.test(v) ||
      /^AIza[\w-]{35}$/.test(v) ||
      /^[A-Fa-f0-9]{32,}$/.test(v) ||
      (v.length >= 40 && /^[\w\-+/=]+$/.test(v) && /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v));
  }

  // Batas kedalaman URL bersarang di dalam nilai parameter.
  var MAX_SOURCE_URL_DEPTH = 5;

  // Dekode bagian URL (nama atau nilai parameter). Escape yang tidak valid
  // dibiarkan apa adanya, sehingga satu escape rusak tidak menghalangi
  // pemeriksaan escape lainnya.
  function decodeSourcePart(text) {
    return String(text).replace(/(?:%[0-9a-fA-F]{2})+/g, function (run) {
      try {
        return decodeURIComponent(run);
      } catch (err) {
        return run.replace(/%[0-9a-fA-F]{2}/g, function (one) {
          try {
            return decodeURIComponent(one);
          } catch (err2) {
            return one;
          }
        });
      }
    });
  }

  /**
   * Sensor URL sumber (halaman, stylesheet, atau nilai token). Nama
   * parameter dinormalkan dulu; nilai parameter yang berisi URL lain,
   * terenkode maupun tidak dan boleh berlapis, ikut diperiksa sampai
   * MAX_SOURCE_URL_DEPTH tingkat. Bila pemisah query/fragment di luar nilai
   * parameter masih terenkode dan hasil dekodenya menyimpan parameter
   * rahasia, seluruh nilai disensor.
   */
  function sanitizeSourceUrl(value, depth) {
    var level = depth || 0;
    var text = String(value || '');
    var redactNextPathSegment = false;
    var out = text
      .replace(/([?&#])([^?&#=\s]+?)(=|%3[dD])([^?&#\s]*)/g, function (match, sep, name, eq, raw) {
        var decodedName = decodeSourcePart(name.replace(/\+/g, ' '));
        var decodedValue = decodeSourcePart(raw.replace(/\+/g, ' '));
        if (sourceNameIsSecret(decodedName) || sourceLooksSecret(decodedValue)) return sep + name + eq + SOURCE_REDACTED;
        if (level >= MAX_SOURCE_URL_DEPTH) return match;
        // Nilai tanpa escape persen diperiksa apa adanya supaya bagian
        // lainnya tidak ikut terkodekan ulang.
        var nestedInput = raw.indexOf('%') === -1 ? raw : decodedValue;
        var nested = sanitizeSourceUrl(nestedInput, level + 1);
        if (nested === nestedInput) return match;
        return sep + name + eq + (nestedInput === raw ? nested : encodeURIComponent(nested));
      })
      // Token dapat muncul langsung sebagai segmen path, atau sebagai nilai
      // setelah segmen bernama token/access_token/session dan sejenisnya.
      .replace(/(^|\/)([^/?#\s]+)/g, function (match, slash, segment) {
        var decoded = segment;
        try {
          decoded = decodeURIComponent(segment);
        } catch (err) {
          // Segmen tidak valid sebagai URI: periksa apa adanya.
        }
        var redact = sourceLooksSecret(decoded) || redactNextPathSegment;
        redactNextPathSegment = !redact && sourceNameIsSecret(decoded);
        return redact ? slash + SOURCE_REDACTED : match;
      })
      .replace(/(\/\/[^/?#\s]*:)([^@/?#\s]+)(@)/g, '$1' + SOURCE_REDACTED + '$3');
    if (level >= MAX_SOURCE_URL_DEPTH) return out;
    // Pemisah query/fragment yang masih terenkode (satu atau beberapa lapis,
    // termasuk di luar nilai parameter): periksa hasil dekodenya.
    if (!/%(?:25)*(?:3[fF]|26|23)/.test(out)) return out;
    var decodedText = decodeSourcePart(out);
    if (decodedText === out) return out;
    var inner = sanitizeSourceUrl(decodedText, level + 1);
    if (inner === decodedText) return out;
    // Tingkat teratas bisa berupa URL biasa: jangan mengubah bentuknya,
    // sensor seluruhnya. Di dalam parameter, hasil scrub dikembalikan ke
    // bentuk terenkode.
    return level === 0 ? SOURCE_REDACTED : encodeURIComponent(inner);
  }

  function sanitizeSourceText(value) {
    var text = sanitizeSourceUrl(value);
    if (sourceLooksSecret(text)) return SOURCE_REDACTED;
    return text
      .replace(/((?:Bearer|Basic)\s+)[\w-.~+/]{16,}=*/gi, '$1' + SOURCE_REDACTED)
      .replace(/(eyJ[\w-]{4,}\.eyJ[\w-]{4,}\.)[\w-]*/g, '$1' + SOURCE_REDACTED)
      .replace(/\b(?:gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35})\b/g, SOURCE_REDACTED);
  }

  function sanitizeCssSelector(selector) {
    return String(selector || '')
      .replace(/(\[\s*([^\s~|^$*!=\]]+)\s*(?:[~|^$*]?=)\s*)(?:(["'])(.*?)\3|([^\s\]]+))(\s*[is]?\s*\])/gi, function (match, prefix, name, quote, quotedValue, bareValue, suffix) {
        var value = quote ? quotedValue : bareValue;
        if (!sourceNameIsSecret(name) && !sourceLooksSecret(value)) return match;
        return prefix + (quote ? quote + SOURCE_REDACTED + quote : SOURCE_REDACTED) + suffix;
      })
      // Id dan class dalam selector adalah nama, bukan nilai: hanya yang
      // berbentuk kredensial yang disensor (mis. class berawalan ghp_).
      .replace(/([#.])([A-Za-z0-9_-]{1,})/g, function (match, prefix, value) {
        return sourceLooksSecret(value) ? prefix + SOURCE_REDACTED : match;
      });
  }

  // Nilai warna polos tidak mungkin menjadi kredensial.
  function isPlainColorValue(value) {
    var rgba = parseColor(String(value === null || value === undefined ? '' : value));
    return !!(rgba && rgba.a > 0);
  }

  /**
   * Nilai token untuk ditampilkan dan diekspor. Token yang menghasilkan warna
   * (nilai atau nilai efektifnya berupa warna polos) tidak dapat memuat
   * kredensial, sehingga nama seperti --auth-color atau --token-color tidak
   * membuat warnanya ikut disensor. Untuk nilai lain, nama token dipakai
   * sebagai petunjuk karena kredensial pendek tidak terlihat dari bentuknya.
   */
  function safeTokenValue(token, value) {
    if (!token) return '';
    var raw = value === undefined ? token.value : value;
    if (isPlainColorValue(token.value) || isPlainColorValue(token.effectiveValue)) return raw;
    if (sourceNameIsSecret(token.name) || sourceLooksSecret(raw)) return SOURCE_REDACTED;
    return sanitizeSourceText(raw);
  }

  function safeRootTokenForExport(token) {
    var copy = {};
    Object.keys(token || {}).forEach(function (key) { copy[key] = token[key]; });
    copy.value = safeTokenValue(token);
    if (copy.effectiveValue !== null && copy.effectiveValue !== undefined) {
      copy.effectiveValue = safeTokenValue(token, copy.effectiveValue);
    }
    copy.selector = sanitizeCssSelector(copy.selector);
    copy.href = sanitizeSourceUrl(copy.href);
    copy.conditions = (copy.conditions || []).map(function (condition) {
      var next = {};
      Object.keys(condition || {}).forEach(function (key) { next[key] = condition[key]; });
      if (next.text) next.text = sanitizeSourceText(next.text);
      return next;
    });
    return copy;
  }

  // Keterangan sumber lengkap: selector, !important, kondisi, stylesheet, status.
  function tokenSourceText(tok) {
    var parts = [];
    if (!tok) return '';
    if (tok.selector) parts.push(sanitizeCssSelector(tok.selector));
    if (tok.important) parts.push('!important');
    var conds = tokenConditionsText(tok);
    if (conds) parts.push(conds);
    if (tok.sheet === -1) parts.push('gaya inline <html>');
    else if (tok.href) parts.push(sanitizeSourceUrl(tok.href));
    else if (typeof tok.sheet === 'number') parts.push('stylesheet #' + (tok.sheet + 1));
    var label = tokenStatusLabel(tok);
    if (label) parts.push(label);
    return parts.join(' · ');
  }

  function scanPagePalette(doc, options) {
    doc = doc || document;
    var limit = (options && options.maxElements) || MAX_SCAN_ELEMENTS;
    var map = Object.create(null);
    var scanned = 0;
    var skippedHidden = 0;

    // Sertakan <html> dan <body> sendiri: latar utama halaman sering hanya
    // dideklarasikan di sana dan tidak akan muncul pada querySelectorAll('*').
    var nodes = [];
    if (doc.documentElement) nodes.push(doc.documentElement);
    if (doc.body && doc.body !== doc.documentElement) nodes.push(doc.body);
    var scope = doc.body || doc.documentElement;
    if (scope && scope.querySelectorAll) {
      // querySelectorAll('*') tidak menembus shadow root (terbuka maupun
      // tertutup) dan tidak menjangkau dokumen iframe, jadi warna yang hanya
      // dipakai di dalamnya tidak masuk palet.
      var descendants = scope.querySelectorAll('*');
      for (var n = 0; n < descendants.length; n++) nodes.push(descendants[n]);
    }
    var truncated = nodes.length > limit;

    function bump(raw, role, el, kind) {
      var c = parseColor(raw);
      if (!c || c.a <= 0) return;
      // Warna semi-transparan dikomposit di atas latar efektif elemen (bukan
      // selalu putih) supaya palet mencerminkan warna yang benar-benar tampil.
      // Latar efektif hanya dihitung bila memang ada kanal transparan.
      if (c.a < 1) c = compositeOver(c, effectiveBase(el, kind));
      var hex = formatHex(c);
      var item = map[hex];
      if (!item) {
        item = map[hex] = { hex: hex, count: 0, teks: 0, latar: 0, batas: 0, svg: 0, example: shortTag(el) };
      }
      item.count++;
      item[role]++;
    }

    // Latar efektif dihitung lazily per elemen: hanya kanal semi-transparan
    // yang membutuhkannya. 'behind' = komposit leluhur (dasar latar milik
    // sendiri); 'rgba' = latar efektif termasuk milik sendiri (dasar teks,
    // batas, fill/stroke).
    var effEl = null;
    var effCache = null;
    function effectiveBase(el, kind) {
      if (effEl !== el) {
        effEl = el;
        try {
          effCache = effectiveBackground(el);
        } catch (err) {
          effCache = { rgba: WHITE, behind: WHITE };
        }
      }
      return kind === 'behind' ? effCache.behind : effCache.rgba;
    }

    for (var i = 0; i < nodes.length && scanned < limit; i++) {
      var el = nodes[i];
      var tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'LINK' || tag === 'META') continue;
      if (isExtensionNode(el)) continue;
      scanned++;
      var cs;
      try {
        cs = window.getComputedStyle(el);
      } catch (err) {
        continue;
      }
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
        skippedHidden++;
        continue;
      }
      // Warna teks hanya dihitung bila elemen memang memuat teks sendiri,
      // bukan sekadar mewarisi `color` dari leluhurnya.
      var ownText = hasOwnText(el);
      if (el.namespaceURI === SVG_NS) {
        var lower = tag.toLowerCase();
        if (SVG_FILL_TAGS[lower] && lower !== 'polyline') bump(cs.fill, 'svg', el, 'rgba');
        if (cs.stroke !== 'none') bump(cs.stroke, 'svg', el, 'rgba');
        if (ownText) bump(cs.color, 'teks', el, 'rgba');
        continue;
      }
      if (ownText) bump(cs.color, 'teks', el, 'rgba');
      var bg = parseColor(cs.backgroundColor);
      if (bg && bg.a > 0) bump(cs.backgroundColor, 'latar', el, 'behind');
      for (var s = 0; s < BORDER_SIDES.length; s++) {
        var side = BORDER_SIDES[s].key;
        var w = parseFloat(cs['border' + side + 'Width']) || 0;
        var st = cs['border' + side + 'Style'];
        if (w > 0 && st !== 'none' && st !== 'hidden') bump(cs['border' + side + 'Color'], 'batas', el, 'rgba');
      }
    }

    var colors = Object.keys(map).map(function (hex) { return map[hex]; });
    colors.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return relativeLuminance(hexToRgb(b.hex)) - relativeLuminance(hexToRgb(a.hex));
    });
    for (var c = 0; c < colors.length; c++) {
      var m = matchColor(colors[c].hex);
      colors[c].name = m.name;
      colors[c].exact = m.exact;
    }

    var tokens = collectRootTokens(doc);
    return {
      url: (doc.location && doc.location.href) || '',
      title: doc.title || '',
      scannedAt: new Date().toISOString(),
      elementsScanned: scanned,
      totalElements: nodes.length,
      skippedHidden: skippedHidden,
      truncated: truncated,
      colors: colors,
      rootTokens: tokens,
      tokensTruncated: tokens.length >= MAX_ROOT_TOKENS
    };
  }

  function roleSummary(item) {
    var parts = [];
    if (item.teks) parts.push('teks');
    if (item.latar) parts.push('latar');
    if (item.batas) parts.push('batas');
    if (item.svg) parts.push('svg');
    return parts.join(', ');
  }

  function safeComment(text) {
    return String(text || '').replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ');
  }

  function twoDigit(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function buildCssVariables(colors, tokens, meta) {
    var list = Array.isArray(colors) ? colors : [];
    var lines = [];
    lines.push('/* Inspect Copy — Detektor Warna');
    if (meta && meta.url) lines.push('   Sumber: ' + safeComment(sanitizeSourceUrl(meta.url)));
    lines.push('   Diekspor: ' + new Date().toISOString() + ' */');
    lines.push(':root {');
    if (list.length) {
      lines.push('  /* Palet warna terpakai */');
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        var m = c.name ? { name: c.name, exact: !!c.exact } : matchColor(c.hex);
        var note = (m.exact ? '= ' : '≈ ') + m.name;
        if (c.count) note += ' · ' + c.count + 'x (' + roleSummary(c) + ')';
        lines.push('  --ic-color-' + twoDigit(i + 1) + ': ' + c.hex + '; /* ' + safeComment(note) + ' */');
      }
    } else {
      lines.push('  /* Belum ada warna untuk diekspor */');
    }
    var picked = pickRootTokens(tokens);
    if (picked.primary.length) {
      lines.push('');
      lines.push('  /* Token asli :root */');
      for (var t = 0; t < picked.primary.length; t++) {
        var entry = picked.primary[t];
        // Nilai deklarasi disalin apa adanya: safeComment() mengganti '*/'
        // menjadi '* /' sehingga merusak nilai yang sah (mis. url("a*/b.png")).
        // Nilai dari stylesheet sudah valid sebagai nilai deklarasi; hanya
        // teks komentar yang perlu dinetralkan.
        var entryValue = safeTokenValue(entry);
        lines.push('  ' + entry.name + ': ' + entryValue + ';' +
          (entry.note ? ' /* ' + safeComment(entry.note) + ' */' : ''));
      }
    }
    lines.push('}');
    if (picked.others.length) {
      // Deklarasi lain untuk token yang sama tidak dibuang: dicatat sebagai
      // kandidat di luar blok :root agar tidak mengubah nilai efektif.
      lines.push('');
      lines.push('/* Deklarasi lain untuk token yang sama (kandidat / tidak efektif saat ini), sumber dicatat:');
      for (var o = 0; o < picked.others.length; o++) {
        var other = picked.others[o];
        var otherValue = safeTokenValue(other);
        lines.push('   ' + safeComment(other.name + ': ' + otherValue + ';' +
          (other.important ? ' !important' : '') + '  <- ' + (tokenSourceText(other) || '(tanpa sumber)')));
      }
      lines.push('*/');
    }
    return lines.join('\n');
  }

  /**
   * Pilih satu deklarasi per nama token untuk blok :root: nilai yang sama
   * dengan nilai efektif :root bila ada. Deklarasi lain dikembalikan sebagai
   * kandidat. Token tanpa informasi kaskade (riwayat lama) memakai deklarasi
   * pertama seperti sebelumnya.
   */
  function pickRootTokens(tokens) {
    var primary = [];
    var others = [];
    var groups = Object.create(null);
    var order = [];
    var i;
    for (i = 0; i < (tokens || []).length; i++) {
      var tok = tokens[i];
      if (!tok || !/^--[A-Za-z0-9_-]+$/.test(tok.name)) continue;
      if (!groups[tok.name]) {
        groups[tok.name] = [];
        order.push(tok.name);
      }
      groups[tok.name].push(tok);
    }
    for (i = 0; i < order.length; i++) {
      var candidates = groups[order[i]];
      var chosen = null;
      var note = '';
      var evaluated = false;
      for (var c = 0; c < candidates.length; c++) {
        if (hasOwn(candidates[c], 'effective')) { evaluated = true; break; }
      }
      if (evaluated) {
        // Yang terakhir dalam urutan sumber bila beberapa bernilai identik.
        for (var e = candidates.length - 1; e >= 0; e--) {
          if (candidates[e].effective === true) { chosen = candidates[e]; break; }
        }
        if (!chosen) {
          var effectiveValue = candidates[0].effectiveValue;
          if (typeof effectiveValue === 'string') {
            if (effectiveValue !== '') {
              // Nilai efektif tidak sama dengan deklarasi mana pun (mis. var()
              // sudah disubstitusi): ekspor nilai efektifnya.
              chosen = { name: order[i], value: effectiveValue };
              note = 'nilai efektif :root (dihitung browser)';
            }
            // '' = tidak ada yang berlaku pada :root: semua tetap kandidat.
          } else {
            // Kaskade tidak dapat dievaluasi: pakai deklarasi aktif pertama.
            for (var a = 0; a < candidates.length; a++) {
              if (!conditionsUnevaluated(candidates[a].conditions || [])) { chosen = candidates[a]; break; }
            }
            if (!chosen) chosen = candidates[0];
          }
        }
      } else {
        chosen = candidates[0];
      }
      for (var k = 0; k < candidates.length; k++) {
        if (candidates[k] !== chosen) others.push(candidates[k]);
      }
      if (chosen) primary.push({ name: order[i], value: chosen.value, note: note });
    }
    return { primary: primary, others: others };
  }

  function buildHexList(colors) {
    return (colors || []).map(function (c) { return normalizeHex(c.hex || c) || ''; }).filter(Boolean).join('\n');
  }

  function buildPaletteJson(scan) {
    return JSON.stringify(
      {
        tool: 'Inspect Copy — Detektor Warna',
        exportedAt: new Date().toISOString(),
        url: sanitizeSourceUrl(scan.url),
        title: sanitizeSourceText(scan.title),
        elementsScanned: scan.elementsScanned,
        truncated: !!scan.truncated,
        colors: scan.colors.map(function (c) {
          return {
            hex: c.hex,
            name: c.name || matchColor(c.hex).name,
            exact: !!c.exact,
            count: c.count || 1,
            roles: { teks: c.teks || 0, latar: c.latar || 0, batas: c.batas || 0, svg: c.svg || 0 }
          };
        }),
        rootTokens: (scan.rootTokens || []).map(safeRootTokenForExport)
      },
      null,
      2
    );
  }

  function buildHistoryJson(items) {
    return JSON.stringify(
      {
        tool: 'Inspect Copy — Detektor Warna',
        kind: 'history',
        exportedAt: new Date().toISOString(),
        count: items.length,
        items: items
      },
      null,
      2
    );
  }

  /* ============================================ pemetaan piksel foto */

  // <percentage> | <length> px -> { edge: null, value, unit } atau null.
  function parsePositionOffset(token) {
    var t = String(token).trim().toLowerCase();
    if (/%$/.test(t)) {
      var p = parseFloat(t);
      return isFinite(p) ? { edge: null, value: p, unit: '%' } : null;
    }
    if (/^-?[\d.]+px$/.test(t)) return { edge: null, value: parseFloat(t), unit: 'px' };
    // calc(), var(), satuan lain: tidak dapat dipetakan.
    return null;
  }

  /**
   * background-position / object-position -> { x, y } dengan spesifikasi
   * { edge: 0 | 0.5 | 1 | null, value, unit }. Mendukung sintaks 1–4 nilai
   * (`center`, `10px 20px`, `right 10px bottom 20px`). Mengembalikan null
   * untuk nilai yang tidak dapat dipetakan (calc(), var()) agar pemanggil
   * jatuh ke tangkapan viewport, bukan menebak posisi.
   */
  function parsePosition(value) {
    var parts = String(value === undefined || value === null || value === '' ? '50% 50%' : value)
      .trim().toLowerCase().split(/\s+/).filter(Boolean);
    var x = null;
    var y = null;

    function isEdgeX(t) { return t === 'left' || t === 'right'; }
    function isEdgeY(t) { return t === 'top' || t === 'bottom'; }
    function isKeyword(t) { return isEdgeX(t) || isEdgeY(t) || t === 'center'; }

    var i = 0;
    while (i < parts.length) {
      var t = parts[i];
      var next = parts[i + 1];
      var hasOffset = next !== undefined && !isKeyword(next);
      if (isEdgeX(t) || isEdgeY(t)) {
        var spec = { edge: (t === 'left' || t === 'top') ? 0 : 1, value: 0, unit: 'px' };
        if (hasOffset) {
          var off = parsePositionOffset(next);
          if (!off) return null;
          spec.value = off.value;
          spec.unit = off.unit;
        }
        if (isEdgeX(t)) {
          if (x) return null;
          x = spec;
        } else {
          if (y) return null;
          y = spec;
        }
        i += hasOffset ? 2 : 1;
      } else if (t === 'center') {
        if (!x) x = { edge: 0.5, value: 0, unit: 'px' };
        else if (!y) y = { edge: 0.5, value: 0, unit: 'px' };
        else return null;
        i++;
      } else {
        var o = parsePositionOffset(t);
        if (!o) return null;
        if (!x) x = o;
        else if (!y) y = o;
        else return null;
        i++;
      }
    }
    if (!x) x = { edge: 0.5, value: 0, unit: 'px' };
    if (!y) y = { edge: 0.5, value: 0, unit: 'px' };
    return { x: x, y: y };
  }

  // Offset awal gambar dari tepi kiri/atas area posisi.
  function positionOffset(spec, area, image) {
    if (!spec) return (area - image) * 0.5;
    var free = area - image;
    if (spec.edge === null) return spec.unit === '%' ? free * spec.value / 100 : spec.value;
    if (spec.edge === 0.5) return free * 0.5;
    var d = spec.unit === '%' ? free * spec.value / 100 : spec.value;
    return spec.edge === 0 ? d : free - d;
  }

  /** Petakan klik viewport ke piksel natural <img> dengan mematuhi object-fit. */
  function mapPointToImage(img, clientX, clientY, styleOverride) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;
    var rect = img.getBoundingClientRect();
    var cs = styleOverride || window.getComputedStyle(img);
    var bl = parseFloat(cs.borderLeftWidth) || 0;
    var br = parseFloat(cs.borderRightWidth) || 0;
    var bt = parseFloat(cs.borderTopWidth) || 0;
    var bb = parseFloat(cs.borderBottomWidth) || 0;
    var pl = parseFloat(cs.paddingLeft) || 0;
    var pr = parseFloat(cs.paddingRight) || 0;
    var pt = parseFloat(cs.paddingTop) || 0;
    var pb = parseFloat(cs.paddingBottom) || 0;
    var left = rect.left + bl + pl;
    var top = rect.top + bt + pt;
    var cw = rect.width - bl - br - pl - pr;
    var ch = rect.height - bt - bb - pt - pb;
    var nw = img.naturalWidth;
    var nh = img.naturalHeight;
    if (cw <= 0 || ch <= 0) return null;

    var fit = cs.objectFit || 'fill';
    var containScale = Math.min(cw / nw, ch / nh);
    var scaleX = cw / nw;
    var scaleY = ch / nh;
    var pos = parsePosition(cs.objectPosition);
    if (!pos) return null;
    var scale = 1;
    if (fit === 'contain') scale = containScale;
    else if (fit === 'cover') scale = Math.max(cw / nw, ch / nh);
    else if (fit === 'scale-down') scale = Math.min(1, containScale);
    if (fit !== 'fill') {
      scaleX = scale;
      scaleY = scale;
    }
    var dw = nw * scaleX;
    var dh = nh * scaleY;
    var ox = positionOffset(pos.x, cw, dw);
    var oy = positionOffset(pos.y, ch, dh);
    var nx = (clientX - left - ox) / scaleX;
    var ny = (clientY - top - oy) / scaleY;
    var inside = clientX >= left && clientX <= left + cw && clientY >= top && clientY <= top + ch &&
      nx >= 0 && ny >= 0 && nx < nw && ny < nh;
    return {
      x: clamp(Math.floor(nx), 0, nw - 1),
      y: clamp(Math.floor(ny), 0, nh - 1),
      inside: inside,
      naturalWidth: nw,
      naturalHeight: nh
    };
  }

  function findImageTarget(el) {
    var cur = el;
    var depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4) {
      var tag = cur.tagName;
      if (tag === 'IMG' || tag === 'CANVAS' || tag === 'VIDEO') return cur;
      try {
        var cs = window.getComputedStyle(cur);
        var m = /url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(cs.backgroundImage || '');
        if (m && m[2] && !/^data:image\/svg\+xml/i.test(m[2])) {
          return { element: cur, url: m[2], kind: 'background' };
        }
      } catch (err) { /* abaikan */ }
      cur = cur.parentElement;
      depth++;
    }
    return null;
  }

  // Gambar latar yang sedang dimuat (paling banyak satu). Dibatalkan saat
  // pemilihan dihentikan supaya tidak ada permintaan jaringan yang tertinggal.
  var pendingImage = null;

  function abortPendingImage() {
    if (!pendingImage) return;
    var pending = pendingImage;
    pendingImage = null;
    pending.cancel();
  }

  /**
   * Muat gambar dan tunggu sampai bitmap-nya siap digambar. img.decode()
   * dipakai bila tersedia (menunggu decode penuh), onload menjadi fallback.
   * Pemuatan dibatasi waktu dan dapat dibatalkan lewat abortPendingImage().
   */
  function loadImage(url, crossOrigin) {
    abortPendingImage();
    return new Promise(function (resolve, reject) {
      var img = new Image();
      if (crossOrigin) img.crossOrigin = 'anonymous';
      var settled = false;
      var timer = window.setTimeout(function () {
        settle(false, new Error('Gambar gagal dimuat'));
      }, IMAGE_TIMEOUT_MS);
      function settle(ok, value) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        if (pendingImage && pendingImage.img === img) pendingImage = null;
        if (ok) resolve(value);
        else reject(value);
      }
      pendingImage = {
        img: img,
        cancel: function () {
          // Handler dilepas lebih dulu, lalu src diganti dengan data URL kosong
          // agar browser membatalkan permintaan yang sedang berjalan.
          settle(false, new Error('Gambar dibatalkan'));
          try { img.src = 'data:,'; } catch (err) { /* abaikan */ }
        }
      };
      function loaded() {
        if (!img.naturalWidth || !img.naturalHeight) settle(false, new Error('Gambar kosong'));
        else settle(true, img);
      }
      img.onload = function () {
        if (typeof img.decode === 'function') img.decode().then(loaded, loaded);
        else loaded();
      };
      img.onerror = function () {
        settle(false, new Error('Gambar gagal dimuat'));
      };
      img.src = url;
    });
  }

  /** background-size -> { w, h } dalam px CSS, atau null bila tidak didukung. */
  function parseBackgroundSize(value, areaW, areaH, nw, nh) {
    var text = String(value === undefined || value === null || value === '' ? 'auto' : value).trim().toLowerCase();
    if (!text || text === 'auto') return { w: nw, h: nh };
    if (text === 'cover' || text === 'contain') {
      var s = text === 'cover' ? Math.max(areaW / nw, areaH / nh) : Math.min(areaW / nw, areaH / nh);
      return { w: nw * s, h: nh * s };
    }
    var parts = text.split(/\s+/);
    if (parts.length > 2) return null;

    function length(token, area) {
      if (token === 'auto') return null;
      var num;
      if (/%$/.test(token)) num = area * parseFloat(token) / 100;
      else if (/^[\d.]+px$/.test(token)) num = parseFloat(token);
      else return undefined; // calc(), var(), em, rem: tidak didukung
      return isFinite(num) && num >= 0 ? num : undefined;
    }

    var w = length(parts[0], areaW);
    var h = parts.length > 1 ? length(parts[1], areaH) : null;
    if (w === undefined || h === undefined) return null;
    var ratio = nw / nh;
    if (w === null && h === null) return { w: nw, h: nh };
    if (h === null) return { w: w, h: w / ratio };
    if (w === null) return { w: h * ratio, h: h };
    return { w: w, h: h };
  }

  /**
   * Petakan titik viewport ke piksel natural gambar latar dengan mematuhi
   * background-origin, -size, -position, dan -repeat. Mengembalikan null bila
   * tata letak tidak dapat dipetakan, atau { inside: false } bila titik tidak
   * tertutup ubin gambar (no-repeat) sehingga pemanggil harus memakai tangkapan
   * viewport.
   */
  function mapPointToBackground(el, cs, img, clientX, clientY) {
    var rect = el.getBoundingClientRect();
    var bl = parseFloat(cs.borderLeftWidth) || 0;
    var br = parseFloat(cs.borderRightWidth) || 0;
    var bt = parseFloat(cs.borderTopWidth) || 0;
    var bb = parseFloat(cs.borderBottomWidth) || 0;
    var origin = String(cs.backgroundOrigin || 'padding-box').trim().toLowerCase();
    var left = rect.left;
    var top = rect.top;
    var aw = rect.width;
    var ah = rect.height;
    if (origin !== 'border-box') {
      left += bl;
      top += bt;
      aw -= bl + br;
      ah -= bt + bb;
      if (origin === 'content-box') {
        var pl = parseFloat(cs.paddingLeft) || 0;
        var pr = parseFloat(cs.paddingRight) || 0;
        var pt = parseFloat(cs.paddingTop) || 0;
        var pb = parseFloat(cs.paddingBottom) || 0;
        left += pl;
        top += pt;
        aw -= pl + pr;
        ah -= pt + pb;
      }
    }
    if (!(aw > 0) || !(ah > 0)) return null;
    var nw = img.naturalWidth;
    var nh = img.naturalHeight;
    if (!nw || !nh) return null;
    var size = parseBackgroundSize(cs.backgroundSize, aw, ah, nw, nh);
    if (!size || !(size.w > 0) || !(size.h > 0)) return null;
    var pos = parsePosition(cs.backgroundPosition);
    if (!pos) return null;
    var repeat = String(cs.backgroundRepeat || 'repeat').trim().toLowerCase();
    // space / round mengubah ukuran atau jarak ubin: serahkan ke tangkapan.
    if (!/^(repeat|repeat-x|repeat-y|no-repeat)$/.test(repeat)) return null;

    var px = clientX - (left + positionOffset(pos.x, aw, size.w));
    var py = clientY - (top + positionOffset(pos.y, ah, size.h));
    if (repeat !== 'no-repeat') {
      if (repeat !== 'repeat-y') px = ((px % size.w) + size.w) % size.w;
      if (repeat !== 'repeat-x') py = ((py % size.h) + size.h) % size.h;
    }
    var inside = px >= 0 && py >= 0 && px < size.w && py < size.h;
    return {
      x: clamp(Math.floor((px / size.w) * nw), 0, nw - 1),
      y: clamp(Math.floor((py / size.h) * nh), 0, nh - 1),
      inside: inside,
      tileWidth: size.w,
      tileHeight: size.h
    };
  }

  /**
   * Baca satu piksel sumber melalui kanvas 1x1: hanya piksel yang diklik yang
   * disalin ke kanvas, bukan seluruh gambar (hemat memori untuk foto besar).
   * Kanvas baru dibuat tiap kali karena kanvas yang pernah tainted tetap
   * menolak pembacaan untuk gambar lain.
   */
  function readSourcePixel(source, sx, sy) {
    var canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ok: false, reason: 'no-context' };
    try {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, sx, sy, 1, 1, 0, 0, 1, 1);
      var data = ctx.getImageData(0, 0, 1, 1).data;
      var rgba = { r: data[0], g: data[1], b: data[2], a: Math.round((data[3] / 255) * 1000) / 1000 };
      var flat = rgba.a < 1 ? compositeOver(rgba, WHITE) : rgba;
      return { ok: true, hex: formatHex(flat), x: sx, y: sy };
    } catch (err) {
      if (err && (err.name === 'SecurityError' || /taint|insecure|cross-origin/i.test(err.message || ''))) {
        return { ok: false, reason: 'tainted' };
      }
      return { ok: false, reason: 'read-failed' };
    }
  }

  /**
   * Sampel piksel same-origin tanpa kuota tangkapan. Gambar latar dimuat dulu
   * (img.decode()/onload) lalu dipetakan dengan background-size/-position/-repeat.
   * Mengembalikan { ok: false, reason } bila CORS menolak ('tainted'), titik
   * tidak tertutup gambar, atau tata letak tidak didukung — pemanggil lalu
   * jatuh ke tangkapan viewport.
   */
  async function sampleSameOrigin(target, clientX, clientY) {
    if (!target) return { ok: false, reason: 'no-image' };
    var el = target.element || target;
    var tag = el.tagName;
    var sx;
    var sy;

    if (tag === 'IMG') {
      var mapped = mapPointToImage(el, clientX, clientY);
      if (!mapped) return { ok: false, reason: 'unmapped' };
      if (!mapped.inside) return { ok: false, reason: 'outside-image' };
      sx = mapped.x;
      sy = mapped.y;
    } else if (tag === 'CANVAS') {
      var cr = el.getBoundingClientRect();
      if (!cr.width || !cr.height || !el.width || !el.height) return { ok: false, reason: 'empty-canvas' };
      sx = clamp(Math.floor(((clientX - cr.left) / cr.width) * el.width), 0, el.width - 1);
      sy = clamp(Math.floor(((clientY - cr.top) / cr.height) * el.height), 0, el.height - 1);
    } else if (tag === 'VIDEO') {
      var vr = el.getBoundingClientRect();
      if (!el.videoWidth || !el.videoHeight || !vr.width || !vr.height) return { ok: false, reason: 'video-not-ready' };
      sx = clamp(Math.floor(((clientX - vr.left) / vr.width) * el.videoWidth), 0, el.videoWidth - 1);
      sy = clamp(Math.floor(((clientY - vr.top) / vr.height) * el.videoHeight), 0, el.videoHeight - 1);
    } else if (target.kind === 'background') {
      var cs;
      try {
        cs = window.getComputedStyle(el);
      } catch (err) {
        return { ok: false, reason: 'no-style' };
      }
      // Beberapa layer latar: daftar computed size/position tidak dapat
      // dipasangkan dengan aman ke url pertama.
      if (((cs.backgroundImage || '').match(/url\(/gi) || []).length !== 1) {
        return { ok: false, reason: 'multi-layer' };
      }
      var br = el.getBoundingClientRect();
      if (!br.width || !br.height) return { ok: false, reason: 'empty-box' };
      var crossOrigin = false;
      try {
        crossOrigin = /^https?:\/\//i.test(target.url) && new URL(target.url, document.baseURI).origin !== location.origin;
      } catch (err) {
        crossOrigin = false;
      }
      var img;
      try {
        img = await loadImage(target.url, crossOrigin);
      } catch (err) {
        return { ok: false, reason: 'bg-load-failed' };
      }
      var bg = mapPointToBackground(el, cs, img, clientX, clientY);
      if (!bg) return { ok: false, reason: 'unmapped' };
      if (!bg.inside) return { ok: false, reason: 'outside-image' };
      return readSourcePixel(img, bg.x, bg.y);
    } else {
      return { ok: false, reason: 'unsupported' };
    }

    return readSourcePixel(el, sx, sy);
  }

  function dataUrlToBlob(dataUrl) {
    var comma = dataUrl.indexOf(',');
    if (comma < 0) throw new Error('Data URL tidak valid');
    var bin = atob(dataUrl.slice(comma + 1));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  }

  function loadCaptureImage(dataUrl) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(dataUrlToBlob(dataUrl));
    }
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('Tangkapan PNG tidak dapat didekode')); };
      img.src = dataUrl;
    });
  }

  /** Sampel piksel dari PNG captureVisibleTab (skala DPR/zoom dihitung dari ukuran bitmap). */
  async function sampleViewportCapture(dataUrl, clientX, clientY, viewport) {
    var vw = (viewport && viewport.width) || window.innerWidth;
    var vh = (viewport && viewport.height) || window.innerHeight;
    if (!vw || !vh) return { ok: false, error: 'Ukuran viewport tidak tersedia' };
    var bmp = await loadCaptureImage(dataUrl);
    var w = bmp.width || bmp.naturalWidth;
    var h = bmp.height || bmp.naturalHeight;
    function release() {
      if (bmp.close) bmp.close();
    }
    if (!w || !h) {
      release();
      return { ok: false, error: 'Bitmap tangkapan kosong' };
    }
    var x = clamp(Math.floor((clientX / vw) * w), 0, w - 1);
    var y = clamp(Math.floor((clientY / vh) * h), 0, h - 1);
    // Kanvas 1x1: hanya piksel yang diklik yang disalin dari bitmap tangkapan.
    var canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      release();
      return { ok: false, error: 'Kanvas 2D tidak tersedia' };
    }
    ctx.imageSmoothingEnabled = false;
    var d;
    try {
      ctx.drawImage(bmp, x, y, 1, 1, 0, 0, 1, 1);
      d = ctx.getImageData(0, 0, 1, 1).data;
    } catch (err) {
      return { ok: false, error: 'Piksel tangkapan tidak dapat dibaca' };
    } finally {
      // Bitmap tangkapan berukuran satu viewport: selalu dilepas, juga saat
      // pembacaan gagal, supaya memorinya tidak menunggu pengumpul sampah.
      release();
    }
    var rgba = { r: d[0], g: d[1], b: d[2], a: Math.round((d[3] / 255) * 1000) / 1000 };
    var flat = rgba.a < 1 ? compositeOver(rgba, WHITE) : rgba;
    return { ok: true, hex: formatHex(flat), x: x, y: y, bitmapWidth: w, bitmapHeight: h };
  }

  /* ================================================== validasi & penyimpanan */

  var VALID_ROLES = Object.keys(ROLE_LABEL);

  function sanitizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length && out.length < MAX_HISTORY; i++) {
      var item = raw[i];
      if (!item || typeof item !== 'object') continue;
      var hex = normalizeHex(item.hex);
      if (!hex) continue;
      var role = VALID_ROLES.indexOf(item.role) >= 0 ? item.role : 'piksel';
      var ts = typeof item.ts === 'number' && isFinite(item.ts) ? item.ts : Date.parse(item.ts) || Date.now();
      out.push({
        hex: hex,
        role: role,
        source: String(item.source || '').slice(0, 120),
        tag: String(item.tag || '').slice(0, 120),
        compareHex: normalizeHex(item.compareHex),
        ts: ts
      });
    }
    return out;
  }

  function sanitizePrefs(raw) {
    var prefs = { tab: 'live', side: 'right', collapsed: false, liveMode: 'style' };
    if (!raw || typeof raw !== 'object') return prefs;
    for (var i = 0; i < TABS.length; i++) {
      if (TABS[i].id === raw.tab) prefs.tab = raw.tab;
    }
    if (raw.side === 'left' || raw.side === 'right') prefs.side = raw.side;
    if (typeof raw.collapsed === 'boolean') prefs.collapsed = raw.collapsed;
    if (raw.liveMode === 'style' || raw.liveMode === 'point') prefs.liveMode = raw.liveMode;
    return prefs;
  }

  function storageArea() {
    try {
      return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local ? chrome.storage.local : null;
    } catch (err) {
      return null;
    }
  }

  // Chrome 110+ (minimum ekstensi) mendukung bentuk Promise pada chrome.storage;
  // callback tetap disediakan sebagai cadangan untuk harness lama.
  function storageGet(defaults) {
    var area = storageArea();
    if (!area) return Promise.resolve(defaults);
    try {
      var p = area.get(defaults);
      if (p && typeof p.then === 'function') {
        return p.then(
          function (res) { return res && typeof res === 'object' ? res : defaults; },
          function () { return defaults; }
        );
      }
      if (p && typeof p === 'object') return Promise.resolve(p);
    } catch (err) {
      // Lanjut ke bentuk callback di bawah.
    }
    return new Promise(function (resolve) {
      try {
        area.get(defaults, function (res) {
          var failed = false;
          try { failed = !!chrome.runtime.lastError; } catch (err) { /* noop */ }
          resolve(!failed && res && typeof res === 'object' ? res : defaults);
        });
      } catch (err) {
        resolve(defaults);
      }
    });
  }

  function storageSet(values) {
    var area = storageArea();
    if (!area) return Promise.resolve(false);
    try {
      var p = area.set(values);
      if (p && typeof p.then === 'function') {
        return p.then(function () { return true; }, function () { return false; });
      }
    } catch (err) {
      // Lanjut ke bentuk callback di bawah.
    }
    return new Promise(function (resolve) {
      try {
        area.set(values, function () {
          var failed = false;
          try { failed = !!chrome.runtime.lastError; } catch (err) { /* noop */ }
          resolve(!failed);
        });
      } catch (err) {
        resolve(false);
      }
    });
  }

  /* =================================================================== state */

  var state = {
    open: false,
    built: false,
    tab: 'live',
    side: 'right',
    collapsed: false,
    liveMode: 'style',
    picking: null,        // null | 'style' | 'point'
    pinned: false,
    busy: null,           // null | 'eyedropper' | 'capture'
    current: null,        // { hex, role, source, tag, compareHex, alpha, note, channels, details }
    history: [],
    lastScan: null,
    dbQuery: '',
    compareDraft: '',
    customCompare: null,  // lawan kontras yang dikunci pengguna; terpisah dari lawan otomatis elemen
    harmoniDraft: '',
    lastCaptureAt: 0,
    confirmClear: false
  };

  var els = {};
  var rafId = 0;
  var lensRaf = 0;
  var pendingHover = null;
  var toastTimer = null;
  var prefsTimer = null;
  var eyeSession = 0;
  var captureSession = 0;
  var pickSession = 0;

  function isBusy() {
    return state.busy !== null;
  }

  function isPicking() {
    return state.open && !state.collapsed && (state.picking !== null || state.busy !== null);
  }

  function notifyColorState() {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { type: 'IC_COLOR_STATE', open: state.open, busy: isBusy() || state.picking !== null },
          function () { void chrome.runtime.lastError; }
        );
      }
    } catch (err) {
      // Di luar konteks ekstensi (halaman demo / uji).
    }
  }

  function loadStoredState() {
    var defaults = {};
    defaults[STORAGE_HISTORY] = [];
    defaults[STORAGE_PREFS] = {};
    return storageGet(defaults).then(function (res) {
      state.history = sanitizeHistory(res[STORAGE_HISTORY]);
      var prefs = sanitizePrefs(res[STORAGE_PREFS]);
      state.tab = prefs.tab;
      state.side = prefs.side;
      state.collapsed = prefs.collapsed;
      state.liveMode = prefs.liveMode;
      if (state.built) renderAll();
    });
  }

  /** Tulis preferensi sekarang (debounce 120 ms dibatalkan lebih dulu). */
  function savePrefs() {
    window.clearTimeout(prefsTimer);
    prefsTimer = null;
    // Tunggu pemuatan awal selesai agar nilai bawaan tidak menimpa preferensi tersimpan.
    return storedReady.then(function () {
      var payload = {};
      payload[STORAGE_PREFS] = {
        tab: state.tab,
        side: state.side,
        collapsed: state.collapsed,
        liveMode: state.liveMode
      };
      return storageSet(payload);
    });
  }

  function scheduleSavePrefs() {
    window.clearTimeout(prefsTimer);
    prefsTimer = window.setTimeout(savePrefs, 120);
  }

  function addToHistory(entry) {
    var clean = sanitizeHistory([{
      hex: entry.hex,
      role: entry.role,
      source: entry.source,
      tag: entry.tag,
      compareHex: entry.compareHex,
      ts: Date.now()
    }])[0];
    if (!clean) return;
    var first = state.history[0];
    // Hindari banjir entri identik beruntun dalam 4 detik dari sumber yang sama.
    if (first && first.hex === clean.hex && first.role === clean.role && first.source === clean.source && clean.ts - first.ts < 4000) {
      return;
    }
    state.history = [clean].concat(state.history).slice(0, MAX_HISTORY);
    var payload = {};
    payload[STORAGE_HISTORY] = state.history;
    storageSet(payload);
    if (state.built) renderHistory();
  }

  function clearHistory() {
    state.history = [];
    state.confirmClear = false;
    var payload = {};
    payload[STORAGE_HISTORY] = [];
    storageSet(payload);
    if (state.built) {
      renderHistory();
      showPanelToast('Riwayat warna dikosongkan');
    }
  }

  /* ================================================ clipboard & unduhan */

  function fallbackCopy(text) {
    if (!els.root) return false;
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'icc-clip-area';
    els.root.appendChild(area);
    area.select();
    area.focus();
    var ok;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  function copyValue(text, label) {
    if (!text) return Promise.resolve(false);
    function report(ok) {
      // Balasan clipboard bisa datang setelah panel ditutup: jangan jadwalkan
      // toast untuk panel yang sudah tidak terlihat.
      if (state.open) {
        showPanelToast(ok ? (label || 'Nilai') + ' tersalin' : 'Gagal menyalin — pilih teks lalu salin manual', !ok);
      }
      return ok;
    }
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return report(true); },
        function () { return report(fallbackCopy(text)); }
      );
    }
    return Promise.resolve(report(fallbackCopy(text)));
  }

  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    (els.root || document.body || document.documentElement).appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showPanelToast('Berkas ' + filename + ' diunduh');
  }

  function fileStamp() {
    var d = new Date();
    return d.getFullYear() + twoDigit(d.getMonth() + 1) + twoDigit(d.getDate()) + '-' +
      twoDigit(d.getHours()) + twoDigit(d.getMinutes()) + twoDigit(d.getSeconds());
  }

  /* ============================================== pembaruan warna terpilih */

  function selectColor(entry, options) {
    var hex = normalizeHex(entry && entry.hex);
    if (!hex) return;
    state.current = {
      hex: hex,
      role: entry.role || 'piksel',
      source: entry.source || ROLE_LABEL[entry.role] || 'Detektor',
      tag: entry.tag || '',
      note: entry.note || '',
      alpha: typeof entry.alpha === 'number' ? entry.alpha : 1,
      compareHex: normalizeHex(entry.compareHex) || null,
      channels: entry.channels || null,
      borders: entry.borders || null,
      x: entry.x,
      y: entry.y,
      ts: Date.now()
    };
    state.compareDraft = '';
    if (options && Object.prototype.hasOwnProperty.call(options, 'element')) {
      var el = options.element;
      state.lastElement = el && el.nodeType === 1 && !isExtensionNode(el) ? el : null;
    }
    state.harmoniDraft = hex;
    if (!options || options.pin !== false) state.pinned = true;
    if (!options || options.record !== false) addToHistory(state.current);
    if (state.built) {
      renderLive();
      // Harmoni hanya dibangun ulang bila tabnya sedang terlihat; tab lain
      // dirender penuh oleh renderAll() saat berpindah tab.
      if (state.tab === 'harmoni') renderHarmony();
      renderLens();
    }
  }

  function inspectElement(el, options) {
    if (isExtensionNode(el)) return null;
    var details;
    try {
      details = getElementColors(el);
    } catch (err) {
      return null;
    }
    if (!details) return null;
    var chosenRole = (options && options.role) || details.primaryRole;
    var channel = details.channels.find(function (c) { return c.role === chosenRole; }) || details.channels[0];
    var entry = {
      hex: channel.hex,
      role: channel.role,
      source: 'Gaya elemen · ' + ROLE_LABEL[channel.role],
      tag: details.tag,
      note: channel.note || '',
      alpha: channel.alpha,
      compareHex: channel.compareHex || details.compareHex,
      channels: details.channels,
      borders: details.borders
    };
    var opts = {};
    if (options) {
      for (var key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key)) opts[key] = options[key];
      }
    }
    opts.element = el;
    selectColor(entry, opts);
    return details;
  }

  /* =========================================== kontrol live / pipet / titik */

  function requestFrame(fn) {
    return typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(fn)
      : window.setTimeout(fn, 16);
  }

  function cancelFrame(id) {
    if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id);
    else window.clearTimeout(id);
  }

  function stopLiveDetection(silent) {
    state.picking = null;
    // Batalkan sampling lokal yang masih menunggu gambar latar dimuat, dan
    // tangkapan viewport yang belum dijawab service worker.
    pickSession++;
    abortPendingImage();
    cancelPendingCapture();
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    pendingHover = null;
    if (state.built) {
      document.documentElement.classList.remove('ic-color-picking');
      renderLiveControls();
      renderLens();
    }
    if (!silent) notifyColorState();
  }

  // Saat Detektor Warna mulai memilih, lepas sorotan mode salin (kotak +
  // tooltip) walau kursor tidak bergerak, supaya UI itu tidak ikut tertangkap
  // saat piksel dibaca.
  function releaseCopyOverlay() {
    try {
      var api = window.__IC__;
      if (api && typeof api.releaseOverlay === 'function') api.releaseOverlay();
    } catch (err) {
      // Modul salin tidak terpasang: abaikan.
    }
  }

  function startStyleLive() {
    ensureBuilt();
    // Beralih mode membatalkan pekerjaan milik mode sebelumnya.
    stopLiveDetection(true);
    if (!state.open) openPanel();
    state.collapsed = false;
    state.tab = 'live';
    state.liveMode = 'style';
    state.pinned = false;
    state.picking = 'style';
    releaseCopyOverlay();
    document.documentElement.classList.add('ic-color-picking');
    scheduleSavePrefs();
    renderAll();
    setStatus('Live aktif — arahkan kursor, klik elemen untuk meminang');
    notifyColorState();
  }

  function startPointPick() {
    ensureBuilt();
    // Beralih mode membatalkan pekerjaan milik mode sebelumnya.
    stopLiveDetection(true);
    if (!state.open) openPanel();
    state.collapsed = false;
    state.tab = 'live';
    state.liveMode = 'point';
    state.pinned = false;
    state.picking = 'point';
    releaseCopyOverlay();
    document.documentElement.classList.add('ic-color-picking');
    scheduleSavePrefs();
    renderAll();
    setStatus('Klik titik pada foto / area mana pun · Esc untuk selesai');
    notifyColorState();
  }

  function supportsEyeDropper() {
    return typeof window.EyeDropper === 'function';
  }

  function isAbortError(err) {
    return !!err && (err.name === 'AbortError' || /abort|cancel/i.test(err.message || ''));
  }

  function startEyeDropper() {
    ensureBuilt();
    if (!supportsEyeDropper()) {
      setStatus('EyeDropper tidak tersedia di konteks ini — gunakan Titik foto', true);
      return Promise.resolve(false);
    }
    if (state.busy === 'eyedropper') return Promise.resolve(false);
    stopLiveDetection(true);
    state.pinned = false;
    state.busy = 'eyedropper';
    releaseCopyOverlay();
    var session = ++eyeSession;
    renderLiveControls();
    renderLens();
    setStatus('Pipet layar aktif — klik piksel mana pun · Esc batal');
    notifyColorState();

    var dropper;
    try {
      dropper = new window.EyeDropper();
    } catch (err) {
      state.busy = null;
      renderLiveControls();
      setStatus('Pipet layar gagal dibuka — gunakan Titik foto', true);
      notifyColorState();
      return Promise.resolve(false);
    }

    return dropper.open().then(
      function (result) {
        if (session !== eyeSession) return false;
        state.busy = null;
        var hex = result && normalizeHex(result.sRGBHex);
        if (hex) {
          selectColor({ hex: hex, role: 'pipet', source: 'Pipet layar (EyeDropper)' });
          setStatus('Piksel ' + hex + ' diambil dari layar');
        } else {
          setStatus('Nilai pipet tidak valid', true);
        }
        renderLiveControls();
        renderLens();
        notifyColorState();
        return !!hex;
      },
      function (err) {
        if (session !== eyeSession) return false;
        state.busy = null;
        renderLiveControls();
        renderLens();
        notifyColorState();
        // Escape / batal oleh pengguna adalah aliran normal, bukan kegagalan.
        if (!isAbortError(err)) setStatus('Pipet layar tidak dapat membaca piksel — coba Titik foto', true);
        else setStatus('Pipet dibatalkan');
        return false;
      }
    );
  }

  // Permintaan tangkapan yang belum dijawab (paling banyak satu).
  var pendingCapture = null;

  /** Batalkan tangkapan yang sedang menunggu balasan service worker. */
  function cancelPendingCapture() {
    captureSession++;
    if (state.busy === 'capture') state.busy = null;
    if (!pendingCapture) return;
    var pending = pendingCapture;
    pendingCapture = null;
    pending.finish({ ok: false, error: 'cancelled' });
  }

  function requestViewportCapture() {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = null;
      function finish(reply) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (pendingCapture && pendingCapture.finish === finish) pendingCapture = null;
        resolve(reply);
      }
      timer = window.setTimeout(function () {
        finish({ ok: false, error: 'Service worker tidak menjawab — coba lagi' });
      }, CAPTURE_TIMEOUT_MS);
      pendingCapture = { finish: finish };
      try {
        chrome.runtime.sendMessage({ type: 'IC_COLOR_CAPTURE' }, function (reply) {
          var err = null;
          try { err = chrome.runtime.lastError; } catch (e) { /* noop */ }
          if (err) finish({ ok: false, error: err.message || 'Service worker tidak menjawab' });
          else finish(reply || { ok: false, error: 'Balasan tangkapan kosong' });
        });
      } catch (err) {
        finish({ ok: false, error: 'Tangkapan tab memerlukan konteks ekstensi' });
      }
    });
  }

  async function pickPointAt(clientX, clientY, target) {
    var now = Date.now();
    var pick = ++pickSession;
    var imageTarget = findImageTarget(target);
    var lensTarget = imageTarget
      ? (imageTarget.element || imageTarget)
      : (target && target.nodeType === 1 && !isExtensionNode(target) ? target : null);
    // Coba kanvas same-origin lebih dulu: instan & tidak memakan kuota tangkapan.
    if (imageTarget) {
      // Gambar latar dapat perlu dimuat dulu, jadi hasilnya dibaca asinkron.
      var local = await sampleSameOrigin(imageTarget, clientX, clientY);
      if (pick !== pickSession) return { ok: false, error: 'cancelled' };
      if (local.ok) {
        selectColor({
          hex: local.hex,
          role: 'piksel',
          source: 'Piksel foto · kanvas lokal (' + local.x + ', ' + local.y + ')',
          tag: shortTag(lensTarget),
          x: local.x,
          y: local.y
        }, { element: lensTarget });
        setStatus('Piksel ' + local.hex + ' dari foto (' + local.x + ', ' + local.y + ')');
        return local;
      }
    }

    if (state.busy === 'capture') return { ok: false, error: 'Masih membaca piksel sebelumnya' };
    var wait = CAPTURE_COOLDOWN_MS - (now - state.lastCaptureAt);
    if (wait > 0) {
      setStatus('Jeda kuota tangkapan ' + Math.ceil(wait / 100) / 10 + ' dtk…');
      return { ok: false, error: 'cooldown' };
    }

    state.lastCaptureAt = now;
    state.busy = 'capture';
    var session = ++captureSession;
    // Sembunyikan lensa sorot SEBELUM menangkap agar piksel tidak terkontaminasi UI.
    if (els.lens) els.lens.hidden = true;
    renderLiveControls();
    setStatus('Menangkap piksel PNG lossless…');
    notifyColorState();

    try {
      var reply = await requestViewportCapture();
      if (session !== captureSession) return { ok: false, error: 'cancelled' };
      if (!reply || !reply.ok) {
        var msg = (reply && reply.error) || 'Tangkapan tab gagal';
        if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/i.test(msg)) {
          msg = 'Kuota tangkapan browser habis — tunggu 1 detik atau gunakan Pipet layar';
        } else if (/not available|permission|cannot access/i.test(msg)) {
          msg = 'Tangkapan ditolak browser — gunakan Pipet layar (EyeDropper)';
        }
        setStatus(msg, true);
        return { ok: false, error: msg };
      }
      var sampled = await sampleViewportCapture(reply.dataUrl, clientX, clientY);
      if (session !== captureSession) return { ok: false, error: 'cancelled' };
      if (!sampled.ok) {
        setStatus(sampled.error || 'Piksel tidak terbaca', true);
        return sampled;
      }
      var via = imageTarget ? 'foto (lintas asal aman)' : 'viewport';
      selectColor({
        hex: sampled.hex,
        role: 'piksel',
        source: 'Piksel ' + via + ' (' + Math.round(clientX) + ', ' + Math.round(clientY) + ')',
        tag: lensTarget ? shortTag(lensTarget) : '',
        x: Math.round(clientX),
        y: Math.round(clientY)
      }, { element: lensTarget });
      setStatus('Piksel ' + sampled.hex + ' tersampel dari ' + via);
      return sampled;
    } catch (err) {
      var text = err && err.message ? err.message : 'Gagal membaca tangkapan piksel';
      setStatus(text, true);
      return { ok: false, error: text };
    } finally {
      if (session === captureSession) {
        state.busy = null;
        renderLiveControls();
        renderLens();
        notifyColorState();
      }
    }
  }

  function runPageScan() {
    setStatus('Memindai computed style halaman…');
    var scan;
    try {
      scan = scanPagePalette(document);
    } catch (err) {
      setStatus('Pemindaian gagal: ' + (err && err.message ? err.message : 'galat DOM'), true);
      return null;
    }
    state.lastScan = scan;
    renderPalette();
    var note = scan.elementsScanned + ' elemen · ' + scan.colors.length + ' warna · ' + scan.rootTokens.length + ' token :root';
    if (scan.truncated) note += ' (batas ' + MAX_SCAN_ELEMENTS + ' elemen)';
    setStatus(note);
    return scan;
  }

  /* ============================================ event halaman & panel */

  function eventHitsOwnUi(e) {
    if (els.host && e.composedPath && e.composedPath().indexOf(els.host) >= 0) return true;
    var t = e.target;
    if (t === els.host) return true;
    return !!(t && t.nodeType === 1 && isExtensionNode(t));
  }

  function onDocPointerMove(e) {
    // Hanya saat benar-benar memilih (bukan saat pipet native atau tangkapan
    // sedang berjalan): tidak ada frame yang dijadwalkan di luar kondisi itu.
    if (!state.open || state.collapsed || state.busy || !state.picking) return;
    if (eventHitsOwnUi(e)) return;
    pendingHover = { target: e.target, x: e.clientX, y: e.clientY };
    if (rafId) return;
    // Paling banyak satu pembaruan per frame; target terakhir menang.
    rafId = requestFrame(function () {
      rafId = 0;
      var item = pendingHover;
      if (!item || !state.picking || state.busy) return;
      if (state.picking === 'point') {
        // Posisi terakhir disimpan di pendingHover supaya renderLens() dapat
        // memindahkannya saat halaman digulir.
        updatePointLens(item.x, item.y);
        return;
      }
      if (state.picking !== 'style' || state.pinned) return;
      pendingHover = null;
      if (!item.target || item.target.nodeType !== 1) return;
      inspectElement(item.target, { pin: false, record: false });
      updateElementLens(item.target);
    });
  }

  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  function onDocClick(e) {
    if (!state.open || state.collapsed || !state.picking) return;
    if (eventHitsOwnUi(e)) return;
    if (state.busy) {
      // Pembacaan piksel masih berjalan: klik di halaman ditelan agar tautan
      // dan tombol halaman tidak ikut terpicu di tengah proses.
      swallow(e);
      return;
    }
    swallow(e);
    if (!e.target || e.target.nodeType !== 1) return;
    if (state.picking === 'style') {
      inspectElement(e.target, { pin: true, record: true });
      stopLiveDetection(true);
      state.pinned = true;
      updateElementLens(e.target);
      renderLive();
      setStatus('Dipinang dari ' + shortTag(e.target) + ' — klik Gaya elemen untuk lanjut live');
      notifyColorState();
    } else if (state.picking === 'point') {
      pickPointAt(e.clientX, e.clientY, e.target).catch(function (err) {
        setStatus(err && err.message ? err.message : 'Gagal membaca piksel', true);
      });
    }
  }

  function onDocMouseDown(e) {
    if (!state.open || state.collapsed || !state.picking) return;
    // Selama memilih (termasuk saat tangkapan piksel masih berjalan) event
    // pointer di halaman ditelan agar halaman tidak bereaksi.
    if (!eventHitsOwnUi(e)) swallow(e);
  }

  function onDocKeyDown(e) {
    // Fallback hanya untuk konteks non-ekstensi (demo); di ekstensi nyata
    // Alt+Shift+C ditangani oleh chrome.commands agar tidak terjadi toggle ganda.
    // Pemeriksaan konteks hanya dilakukan bila kombinasinya memang ditekan,
    // sehingga tombol lain nyaris tanpa biaya saat panel tertutup.
    if (e.altKey && e.shiftKey && (e.code === 'KeyC' || e.key === 'C' || e.key === 'c')) {
      var hasExt = false;
      try { hasExt = !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id); } catch (err) { /* noop */ }
      if (!hasExt) {
        e.preventDefault();
        e.stopPropagation();
        togglePanel();
        return;
      }
    }

    if (!state.open) return;
    if (e.key === 'Escape') {
      // Escape pada pipet native ditangani EyeDropper sebagai AbortError.
      if (state.busy === 'eyedropper') return;
      var inOwn = eventHitsOwnUi(e);
      // e.target di-retarget ke host untuk event dari dalam Shadow DOM, sehingga
      // input di dalam panel terbaca sebagai host. composedPath()[0] memberi node
      // asli: Esc di dalam input panel mengosongkan input, bukan menutup panel.
      var origin = e.composedPath && e.composedPath().length ? e.composedPath()[0] : e.target;
      if (!inOwn || !isTextInput(origin)) {
        e.preventDefault();
        e.stopPropagation();
        if (state.busy === 'capture' || state.picking) {
          // stopLiveDetection() membatalkan tangkapan dan gambar yang masih dimuat.
          stopLiveDetection(true);
          setStatus('Pemilihan dibatalkan');
          notifyColorState();
        } else {
          closePanel();
        }
      }
    }
  }

  function isTextInput(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || !!node.isContentEditable;
  }

  function onViewportChange() {
    if (!state.built || !state.open) return;
    if (lensRaf) return;
    lensRaf = requestFrame(function () {
      lensRaf = 0;
      renderLens();
    });
  }

  document.addEventListener('pointermove', onDocPointerMove, true);
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('mousedown', onDocMouseDown, true);
  document.addEventListener('auxclick', function (e) {
    if (state.open && state.picking && !eventHitsOwnUi(e)) swallow(e);
  }, true);
  document.addEventListener('keydown', onDocKeyDown, true);
  window.addEventListener('resize', onViewportChange, true);
  window.addEventListener('scroll', onViewportChange, true);

  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg) return;
      if (msg.type === 'IC_COLOR_QUERY') {
        sendResponse({ ok: true, open: state.open, busy: isBusy() || state.picking !== null });
        return;
      }
      if (msg.type === 'IC_COLOR_TOGGLE') {
        if (typeof msg.open === 'boolean') {
          if (msg.open) openPanel();
          else closePanel();
        } else {
          togglePanel();
        }
        sendResponse({ ok: true, open: state.open, busy: isBusy() || state.picking !== null });
      }
    });
  } catch (err) {
    // Bukan konteks ekstensi.
  }

  var storedReady = loadStoredState();

  /* ===================================================== gaya Shadow DOM */

  var CSS_TEXT = [
    ':host { all: initial; }',
    '*, *::before, *::after { box-sizing: border-box; }',
    '[hidden] { display: none !important; }',
    '.icc-mono { font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
    'button, input { font: inherit; border-radius: 0; }',
    'button { cursor: pointer; }',
    'button:disabled { cursor: not-allowed; opacity: .5; }',
    'button:focus-visible, input:focus-visible { outline: 2px solid #d8380f; outline-offset: -2px; }',

    /* --- Panel dok kiri/kanan --- */
    '.icc-panel {',
    '  position: fixed; top: 0; bottom: 0; right: 0; width: 340px; max-width: 100vw;',
    '  display: flex; flex-direction: column; background: #fffdf7; color: #14130f;',
    '  border: 0; border-left: 1px solid #14130f; box-shadow: none;',
    '  font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;',
    '  font-size: 11px; line-height: 1.4; font-variant-numeric: tabular-nums;',
    '  letter-spacing: 0; text-align: left; pointer-events: auto; z-index: 2147483647;',
    '  color-scheme: light;',
    '}',
    '.icc-panel.side-left { right: auto; left: 0; border-left: 0; border-right: 1px solid #14130f; }',

    /* --- Kepala alat --- */
    '.icc-head {',
    '  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;',
    '  min-height: 44px; padding: 8px 10px; background: #14130f; color: #efeae0;',
    '  border-bottom: 2px solid #d8380f;',
    '}',
    '.icc-brand { display: flex; align-items: center; gap: 8px; min-width: 0; }',
    '.icc-mark { width: 10px; height: 18px; flex: none; background: #d8380f; border-top: 6px solid #f0c020; }',
    '.icc-title { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #fffdf7; }',
    '.icc-sub { margin-top: 2px; font-size: 8.5px; letter-spacing: .08em; color: #a8a296; text-transform: uppercase; }',
    '.icc-head-actions { display: flex; align-items: center; gap: 4px; flex: none; }',
    '.icc-icon-btn {',
    '  width: 25px; height: 25px; padding: 0; display: inline-flex; align-items: center; justify-content: center;',
    '  background: transparent; color: #efeae0; border: 1px solid #46433a;',
    '}',
    '.icc-icon-btn:hover { background: #2a2821; border-color: #a8a296; color: #fffdf7; }',
    '.icc-icon-btn:focus-visible { outline-color: #f0c020; }',
    '.icc-icon-btn svg { width: 13px; height: 13px; display: block; }',

    /* --- Bilah tab --- */
    '.icc-tabs { flex: none; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); background: #efeae0; border-bottom: 1px solid #14130f; }',
    '.icc-tab {',
    '  position: relative; min-height: 31px; padding: 6px 3px; background: #efeae0; color: #514d43;',
    '  border: 0; border-right: 1px solid rgba(20,19,15,.16); font-size: 9.5px; font-weight: 600;',
    '  letter-spacing: .02em; white-space: nowrap;',
    '}',
    '.icc-tab:last-child { border-right: 0; }',
    '.icc-tab:hover { background: #e5dfd2; color: #14130f; }',
    '.icc-tab[aria-selected="true"] { background: #fffdf7; color: #14130f; box-shadow: inset 0 -2px 0 #d8380f; }',
    '.icc-count { margin-left: 3px; color: #d8380f; font-size: 8.5px; }',

    /* --- Bilah status instrumen --- */
    '.icc-status {',
    '  flex: none; display: flex; align-items: center; gap: 7px; min-height: 26px; padding: 5px 10px;',
    '  background: #f7f3ea; border-bottom: 1px solid rgba(20,19,15,.18); font-size: 9px; color: #514d43;',
    '}',
    '.icc-led { flex: none; width: 6px; height: 6px; background: #8a8474; }',
    '.icc-status.is-live .icc-led { background: #d8380f; }',
    '.icc-status.is-error { color: #a8250a; }',
    '.icc-status.is-error .icc-led { background: #a8250a; }',
    '.icc-status-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

    /* --- Badan gulir --- */
    '.icc-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; background: #fffdf7; }',
    '.icc-view { padding: 10px; }',
    '.icc-kicker { margin: 0 0 6px; color: #6a6558; font-size: 8.5px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; }',
    '.icc-section { padding-top: 10px; margin-top: 10px; border-top: 1px solid #14130f; }',
    '.icc-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }',
    '.icc-section-head .icc-kicker { margin: 0; }',
    '.icc-muted { color: #6a6558; }',
    '.icc-small { font-size: 9px; }',

    /* --- Tombol datar --- */
    '.icc-btn {',
    '  display: inline-flex; align-items: center; justify-content: center; gap: 5px;',
    '  min-height: 27px; padding: 5px 8px; background: #fffdf7; color: #14130f;',
    '  border: 1px solid #14130f; font-size: 9.5px; font-weight: 600; line-height: 1.2;',
    '  letter-spacing: .03em; text-align: center;',
    '}',
    '.icc-btn:hover:not(:disabled) { background: #efeae0; }',
    '.icc-btn svg { width: 12px; height: 12px; flex: none; }',
    '.icc-btn-ink { background: #14130f; color: #efeae0; }',
    '.icc-btn-ink:hover:not(:disabled) { background: #d8380f; border-color: #d8380f; color: #fffdf7; }',
    '.icc-btn-ink:focus-visible { outline-color: #f0c020; }',
    '.icc-btn.is-on { background: #d8380f; border-color: #b92d0a; color: #fffdf7; }',
    '.icc-btn-quiet { border-color: rgba(20,19,15,.28); background: transparent; font-weight: 500; color: #3d3a31; }',
    '.icc-btn-quiet:hover:not(:disabled) { border-color: #14130f; background: #efeae0; color: #14130f; }',
    '.icc-btn-sm { min-height: 23px; padding: 3px 6px; font-size: 8.5px; }',
    '.icc-btn-danger { color: #fffdf7; background: #a8250a; border-color: #a8250a; }',
    '.icc-btn-danger:hover:not(:disabled) { background: #861c06; }',
    '.icc-row-actions { display: flex; flex-wrap: wrap; gap: 5px; }',
    '.icc-row-actions > .icc-btn { flex: 1 1 auto; }',

    /* --- Pemilih mode deteksi --- */
    '.icc-pickbar { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-bottom: 10px; }',
    '.icc-pickbar .icc-btn-wide { grid-column: 1 / -1; }',

    /* --- Pembacaan warna utama --- */
    '.icc-hero { display: grid; grid-template-columns: 64px minmax(0, 1fr); border: 1px solid #14130f; background: #fffdf7; }',
    '.icc-hero-swatch {',
    '  position: relative; min-height: 64px; border-right: 1px solid #14130f;',
    '  background-color: #fff; background-image: repeating-conic-gradient(#e2ddd0 0% 25%, #fffdf7 0% 50%);',
    '  background-size: 12px 12px;',
    '}',
    '.icc-hero-fill { position: absolute; inset: 0; }',
    '.icc-hero-meta { padding: 7px 9px; min-width: 0; }',
    '.icc-match-kind { font-size: 8.5px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: #6a6558; }',
    '.icc-match-kind.exact { color: #2f6f4e; }',
    '.icc-match-kind.near { color: #d8380f; }',
    '.icc-color-name { margin: 2px 0 3px; font-size: 13px; font-weight: 700; line-height: 1.2; color: #14130f; overflow-wrap: anywhere; }',
    '.icc-ref { font-size: 9px; color: #514d43; }',
    '.icc-origin { margin-top: 5px; padding-top: 4px; border-top: 1px dotted rgba(20,19,15,.25); font-size: 8.5px; color: #6a6558; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',

    /* --- Tabel nilai klik-untuk-salin --- */
    '.icc-values { border: 1px solid #14130f; border-top: 0; }',
    '.icc-value {',
    '  display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; align-items: center; gap: 8px;',
    '  width: 100%; padding: 6px 8px; background: #fffdf7; color: #14130f; border: 0;',
    '  border-bottom: 1px solid rgba(20,19,15,.14); text-align: left; font-size: 10.5px;',
    '}',
    '.icc-value:last-child { border-bottom: 0; }',
    '.icc-value:hover { background: #efeae0; }',
    '.icc-value-key { font-size: 8.5px; font-weight: 700; letter-spacing: .1em; color: #6a6558; }',
    '.icc-value-code { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.icc-copy-hint { font-size: 8px; letter-spacing: .08em; text-transform: uppercase; color: #8a8474; }',
    '.icc-value:hover .icc-copy-hint { color: #d8380f; }',

    /* --- Daftar kanal / palet / riwayat / basis --- */
    '.icc-list { border: 1px solid rgba(20,19,15,.22); }',
    '.icc-item {',
    '  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 34px; padding: 5px 7px;',
    '  background: #fffdf7; color: #14130f; border: 0; border-bottom: 1px solid rgba(20,19,15,.12); text-align: left;',
    '}',
    '.icc-item:last-child { border-bottom: 0; }',
    '.icc-item:hover { background: #efeae0; }',
    '.icc-item.is-active { background: #f7ede8; box-shadow: inset 3px 0 0 #d8380f; }',
    '.icc-item-open {',
    '  display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; margin: 0; padding: 0;',
    '  background: transparent; color: inherit; border: 0; font: inherit; text-align: left; cursor: pointer;',
    '}',
    '.icc-item-open:focus-visible { outline: 2px solid #d8380f; outline-offset: 2px; }',
    '.icc-sw-empty { display: inline-flex; align-items: center; justify-content: center; background: #efeae0; color: #8a8474; font-size: 9px; }',
    '.icc-mb-8 { margin-bottom: 8px; }',
    '.icc-mt-6 { margin-top: 6px; }',
    '.icc-mt-8 { margin-top: 8px; }',
    '.icc-h-strip-tones { flex-wrap: nowrap; gap: 4px; }',
    '.icc-chip.icc-chip-tone { min-width: 0; flex: 1 1 0; }',
    '.icc-chip.icc-chip-tone .icc-chip-meta { padding: 3px 2px; text-align: center; }',
    '.icc-sw-btn { width: 18px; height: 18px; padding: 0; border: 0; background: transparent; }',
    '.icc-sw-27 { width: 27px; height: 27px; }',
    '.icc-sw-lens { width: 11px; height: 11px; }',
    '.icc-sw { display: inline-block; flex: none; width: 18px; height: 18px; border: 1px solid #14130f; }',
    '.icc-sw-sm { width: 13px; height: 13px; }',
    '.icc-item-main { flex: 1 1 auto; min-width: 0; }',
    '.icc-item-title { display: block; font-size: 10px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.icc-item-sub { display: block; margin-top: 1px; font-size: 8.5px; color: #6a6558; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.icc-item-hex { flex: none; font-size: 9.5px; font-weight: 600; }',
    '.icc-item-n { flex: none; min-width: 30px; text-align: right; font-size: 9px; color: #d8380f; font-weight: 700; }',
    '.icc-mini-copy {',
    '  flex: none; width: 22px; height: 22px; padding: 0; display: inline-flex; align-items: center; justify-content: center;',
    '  background: transparent; color: #6a6558; border: 1px solid transparent;',
    '}',
    '.icc-mini-copy:hover { color: #14130f; border-color: #14130f; background: #fffdf7; }',
    '.icc-mini-copy svg { width: 11px; height: 11px; }',
    '.icc-token-name { font-weight: 600; color: #2b4c7e; }',
    '.icc-token-val { font-family: inherit; }',

    /* --- Kontras WCAG --- */
    '.icc-compare { display: flex; gap: 5px; margin-bottom: 6px; }',
    '.icc-input {',
    '  min-width: 0; width: 100%; height: 27px; padding: 4px 7px; background: #fffdf7; color: #14130f;',
    '  border: 1px solid #14130f; font-size: 10px; font-variant-numeric: tabular-nums;',
    '}',
    '.icc-input::placeholder { color: #8a8474; }',
    '.icc-wcag { border: 1px solid rgba(20,19,15,.22); }',
    '.icc-wcag-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 6px; padding: 6px 7px; border-bottom: 1px solid rgba(20,19,15,.12); }',
    '.icc-wcag-row:last-child { border-bottom: 0; }',
    '.icc-wcag-against { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 9px; color: #3d3a31; }',
    '.icc-ratio { font-size: 10.5px; font-weight: 700; }',
    '.icc-grade { padding: 1px 4px; border: 1px solid currentColor; font-size: 8px; font-weight: 700; letter-spacing: .05em; white-space: nowrap; }',
    '.icc-grade.ok { color: #2f6f4e; }',
    '.icc-grade.large { color: #8a5a00; }',
    '.icc-grade.fail { color: #a8250a; }',
    '.icc-wcag-note { margin-top: 5px; font-size: 8.5px; color: #6a6558; }',

    /* --- Harmoni --- */
    '.icc-h-group { padding: 6px 0 8px; border-top: 1px solid rgba(20,19,15,.14); }',
    '.icc-h-group:first-of-type { border-top: 0; padding-top: 2px; }',
    '.icc-h-head { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 5px; font-size: 9px; color: #514d43; }',
    '.icc-h-strip { display: flex; gap: 5px; flex-wrap: wrap; }',
    '.icc-chip { flex: 1 1 58px; min-width: 58px; padding: 0; border: 1px solid #14130f; background: #fffdf7; text-align: left; }',
    '.icc-chip:hover { outline: 2px solid #d8380f; outline-offset: -2px; }',
    '.icc-chip-color { display: block; height: 24px; border-bottom: 1px solid #14130f; }',
    '.icc-chip-meta { display: block; padding: 3px 4px; font-size: 8px; line-height: 1.25; }',
    '.icc-chip-deg { display: block; color: #6a6558; }',

    /* --- Pencarian & kosong --- */
    '.icc-search-row { display: flex; gap: 5px; margin-bottom: 6px; }',
    '.icc-empty { padding: 12px 9px; border: 1px dashed rgba(20,19,15,.3); color: #6a6558; font-size: 9.5px; background: #faf7f0; }',
    '.icc-attrib { margin-top: 8px; font-size: 8px; line-height: 1.45; color: #8a8474; }',
    '.icc-more { margin-top: 6px; font-size: 8.5px; color: #6a6558; }',

    /* --- Kaki panel --- */
    '.icc-foot {',
    '  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 6px;',
    '  padding: 5px 10px; background: #efeae0; border-top: 1px solid #14130f;',
    '  font-size: 8px; color: #6a6558; letter-spacing: .03em;',
    '}',

    /* --- Rel ringkas saat dilipat --- */
    /* Sudut bawah: panel salin (kanan, top 50px) menempati sudut kanan atas,
       jadi rel tidak boleh di sana. */
    '.icc-rail {',
    '  position: fixed; bottom: 14px; right: 14px; display: inline-flex; align-items: center; gap: 7px;',
    '  height: 28px; padding: 0 9px; background: #14130f; color: #efeae0; border: 1px solid #14130f;',
    '  font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;',
    '  font-size: 9px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; pointer-events: auto;',
    '  z-index: 2147483647;',
    '}',
    '.icc-rail.side-left { right: auto; left: 14px; }',
    '.icc-rail:hover { background: #2a2821; }',
    '.icc-rail:focus-visible { outline: 2px solid #f0c020; outline-offset: -2px; }',
    '.icc-rail-sw { width: 10px; height: 10px; border: 1px solid #fffdf7; background: #d8380f; }',

    /* --- Lensa sorot non-destruktif --- */
    '.icc-lens { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }',
    '.icc-box {',
    '  position: fixed; top: 0; left: 0; border: 1px solid #d8380f; background: rgba(216,56,15,.05);',
    '  outline: 1px solid rgba(255,253,247,.92); outline-offset: -2px;',
    '}',
    '.icc-box.is-pinned { border-style: dashed; background: transparent; }',
    '.icc-cross { position: fixed; top: 0; left: 0; width: 21px; height: 21px; margin: -10px 0 0 -10px; }',
    '.icc-cross::before, .icc-cross::after { content: ""; position: absolute; background: #d8380f; }',
    /* Celah 5px di pusat agar piksel tepat di bawah kursor tidak tertutup garis. */
    '.icc-cross::before { left: 10px; top: 0; width: 1px; height: 8px; box-shadow: 0 13px 0 #d8380f; }',
    '.icc-cross::after { top: 10px; left: 0; height: 1px; width: 8px; box-shadow: 13px 0 0 #d8380f; }',
    '.icc-lens-tag {',
    '  position: fixed; top: 0; left: 0; display: inline-flex; align-items: center; gap: 6px; max-width: 320px;',
    '  padding: 4px 7px; background: #fffdf7; color: #14130f; border: 1px solid #14130f; border-left: 3px solid #d8380f;',
    '  font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;',
    '  font-size: 10px; font-weight: 500; line-height: 1.3; white-space: nowrap;',
    '}',
    '.icc-lens-tag .icc-sw { width: 11px; height: 11px; }',
    '.icc-lens-dim { color: #6a6558; }',

    /* --- Toast internal --- */
    '.icc-toast {',
    '  position: fixed; bottom: 30px; right: 12px; max-width: 310px; padding: 8px 10px;',
    '  background: #14130f; color: #efeae0; border: 1px solid #14130f; border-left: 3px solid #d8380f;',
    '  font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;',
    '  font-size: 10px; line-height: 1.35; pointer-events: none; z-index: 2147483647;',
    '}',
    '.icc-panel.side-left ~ .icc-toast { right: auto; left: 12px; }',
    '.icc-toast.is-error { border-left-color: #f0c020; }',
    '.icc-clip-area { position: fixed; top: -1000px; left: -1000px; width: 1px; height: 1px; opacity: 0; }',

    '@media (max-width: 420px) { .icc-panel { width: 100vw; } }',
    '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; } }'
  ].join('\n');

  var ICONS = {
    dock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M10.5 2.5v11M7.5 6 5.5 8l2 2"/></svg>',
    dockLeft: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M5.5 2.5v11M8.5 6l2 2-2 2"/></svg>',
    collapse: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3.5 8h9"/></svg>',
    close: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="5" y="5" width="8" height="8"/><path d="M11 5V3H3v8h2"/></svg>',
    pipette: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="m9.5 4.5 2-2 2 2-2 2M10.5 3.5l2 2M8.5 5.5 3 11v2h2l5.5-5.5M7 7l2 2"/></svg>',
    cursor: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/><rect x="6" y="6" width="4" height="4"/></svg>'
  };

  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function attachStyles(shadow) {
    try {
      if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS_TEXT);
        shadow.adoptedStyleSheets = [sheet];
        return;
      }
    } catch (err) {
      // jsdom / peramban lama: gunakan <style> di bawah.
    }
    var style = document.createElement('style');
    style.textContent = CSS_TEXT;
    shadow.appendChild(style);
  }

  function ensureBuilt() {
    if (state.built) {
      ensureHostAttached();
      return;
    }
    state.built = true;

    var host = document.createElement('div');
    host.id = 'ic-color-root';
    host.setAttribute('data-ic-color-host', '');
    host.setAttribute('data-ic-ui', '1');
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    // Shadow root tertutup: skrip halaman tidak dapat membaca atau memodifikasi
    // UI ekstensi lewat host.shadowRoot (yang tetap null). Referensi shadow
    // disimpan di els, yang privat di dalam closure ini.
    var shadow = host.attachShadow({ mode: 'closed' });
    attachStyles(shadow);

    var root = document.createElement('div');
    root.className = 'icc-root';
    root.innerHTML =
      '<div class="icc-lens" hidden aria-hidden="true">' +
        '<div class="icc-box" hidden></div>' +
        '<div class="icc-cross" hidden></div>' +
        '<div class="icc-lens-tag"></div>' +
      '</div>' +
      '<button type="button" class="icc-rail" data-act="expand" hidden aria-expanded="false">' +
        '<span class="icc-rail-sw"></span><span>Detektor Warna</span>' +
      '</button>' +
      '<aside class="icc-panel" aria-label="Detektor Warna">' +
        '<header class="icc-head">' +
          '<div class="icc-brand">' +
            '<span class="icc-mark" aria-hidden="true"></span>' +
            '<div>' +
              '<h2 class="icc-title">Detektor Warna</h2>' +
              '<div class="icc-sub">Mandiri · <span data-bind="db-size">745</span> nama lokal</div>' +
            '</div>' +
          '</div>' +
          '<div class="icc-head-actions">' +
            '<button type="button" class="icc-icon-btn" data-act="side" title="Pindahkan sisi panel" aria-label="Pindahkan panel ke sisi lain"></button>' +
            '<button type="button" class="icc-icon-btn" data-act="collapse" title="Lipat ke bilah ringkas" aria-label="Lipat panel">' + ICONS.collapse + '</button>' +
            '<button type="button" class="icc-icon-btn" data-act="close" title="Tutup Detektor Warna (Alt+Shift+C)" aria-label="Tutup Detektor Warna">' + ICONS.close + '</button>' +
          '</div>' +
        '</header>' +
        '<nav class="icc-tabs" role="tablist" aria-label="Bagian Detektor Warna"></nav>' +
        '<div class="icc-status" role="status"><span class="icc-led" aria-hidden="true"></span><span class="icc-status-text">Siap — pilih mode deteksi</span></div>' +
        '<main class="icc-body">' +
          '<section class="icc-view" data-view="live" role="tabpanel" aria-label="Deteksi langsung">' +
            '<div class="icc-pickbar">' +
              '<button type="button" class="icc-btn" data-act="mode-style" aria-pressed="false">' + ICONS.cursor + '<span>Gaya elemen</span></button>' +
              '<button type="button" class="icc-btn" data-act="mode-point" aria-pressed="false">' + ICONS.cursor + '<span>Titik foto</span></button>' +
              '<button type="button" class="icc-btn icc-btn-wide" data-act="eyedropper">' + ICONS.pipette + '<span data-bind="eye-label">Pipet layar (EyeDropper)</span></button>' +
            '</div>' +
            '<div data-bind="live-readout"></div>' +
          '</section>' +
          '<section class="icc-view" data-view="palet" role="tabpanel" aria-label="Palet halaman" hidden>' +
            '<div class="icc-row-actions icc-mb-8">' +
              '<button type="button" class="icc-btn icc-btn-ink" data-act="scan">Pindai halaman</button>' +
              '<button type="button" class="icc-btn icc-btn-quiet" data-act="scan-export" data-fmt="css" disabled>CSS var</button>' +
              '<button type="button" class="icc-btn icc-btn-quiet" data-act="scan-export" data-fmt="json" disabled>JSON</button>' +
              '<button type="button" class="icc-btn icc-btn-quiet" data-act="scan-export" data-fmt="hex" disabled>HEX</button>' +
            '</div>' +
            '<div data-bind="palet-body"></div>' +
          '</section>' +
          '<section class="icc-view" data-view="riwayat" role="tabpanel" aria-label="Riwayat warna" hidden>' +
            '<div data-bind="history-body"></div>' +
          '</section>' +
          '<section class="icc-view" data-view="basis" role="tabpanel" aria-label="Basis 745 warna" hidden>' +
            '<div class="icc-search-row">' +
              '<input type="search" class="icc-input" data-field="db-query" placeholder="Cari nama atau awalan #HEX…" aria-label="Cari nama atau kode warna" autocomplete="off" spellcheck="false">' +
              '<button type="button" class="icc-btn icc-btn-quiet" data-act="db-clear">Reset</button>' +
            '</div>' +
            '<div data-bind="basis-body"></div>' +
          '</section>' +
          '<section class="icc-view" data-view="harmoni" role="tabpanel" aria-label="Harmoni warna" hidden>' +
            '<div data-bind="harmony-body"></div>' +
          '</section>' +
        '</main>' +
        '<footer class="icc-foot">' +
          '<span>Alt+Shift+C buka/tutup · Esc batal</span>' +
          '<span>Lokal · tanpa jaringan</span>' +
        '</footer>' +
      '</aside>' +
      '<div class="icc-toast" role="status" aria-live="polite" hidden></div>';

    shadow.appendChild(root);
    (document.documentElement || document.body).appendChild(host);

    els.host = host;
    els.shadow = shadow;
    els.root = root;
    els.lens = root.querySelector('.icc-lens');
    els.lensBox = root.querySelector('.icc-box');
    els.lensCross = root.querySelector('.icc-cross');
    els.lensTag = root.querySelector('.icc-lens-tag');
    els.rail = root.querySelector('.icc-rail');
    els.panel = root.querySelector('.icc-panel');
    els.tabs = root.querySelector('.icc-tabs');
    els.status = root.querySelector('.icc-status');
    els.statusText = root.querySelector('.icc-status-text');
    els.liveReadout = root.querySelector('[data-bind="live-readout"]');
    els.paletBody = root.querySelector('[data-bind="palet-body"]');
    els.historyBody = root.querySelector('[data-bind="history-body"]');
    els.basisBody = root.querySelector('[data-bind="basis-body"]');
    els.harmonyBody = root.querySelector('[data-bind="harmony-body"]');
    els.dbInput = root.querySelector('[data-field="db-query"]');
    els.toast = root.querySelector('.icc-toast');
    ensureDb();
    root.querySelector('[data-bind="db-size"]').textContent = String(dbList.length || 745);

    root.addEventListener('click', onRootClick);
    root.addEventListener('input', onRootInput);
    root.addEventListener('keydown', onRootKeyDown);
    root.addEventListener('submit', onRootSubmit);
    els.tabs.addEventListener('keydown', onTabsKeyDown);

    buildTabs();
    setStatus('Siap — pilih Gaya elemen, Titik foto, atau Pipet layar');
    renderAll();
  }

  function ensureHostAttached() {
    if (els.host && !els.host.isConnected) {
      (document.documentElement || document.body).appendChild(els.host);
    }
  }

  function buildTabs() {
    els.tabs.innerHTML = TABS.map(function (t) {
      var extra = t.id === 'riwayat' ? '<span class="icc-count" data-bind="hist-count">' + state.history.length + '</span>' : '';
      return '<button type="button" role="tab" id="icc-tab-' + t.id + '" class="icc-tab" data-act="tab" data-tab="' + t.id + '" aria-controls="icc-view-' + t.id + '">' +
        esc(t.label) + extra + '</button>';
    }).join('');
    var views = els.root.querySelectorAll('[data-view]');
    for (var i = 0; i < views.length; i++) {
      var id = views[i].getAttribute('data-view');
      views[i].id = 'icc-view-' + id;
      views[i].setAttribute('aria-labelledby', 'icc-tab-' + id);
    }
  }

  function setStatus(text, isError) {
    if (!els.statusText) return;
    els.statusText.textContent = text || '';
    els.statusText.title = text || '';
    els.status.classList.toggle('is-error', !!isError);
    var active = !!(state.picking || state.busy);
    els.status.classList.toggle('is-live', active && !isError);
  }

  function showPanelToast(text, isError) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.toggle('is-error', !!isError);
    els.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      if (els.toast) els.toast.hidden = true;
    }, TOAST_MS);
  }

  /* ============================================================ render UI */

  function renderAll() {
    if (!state.built) return;
    ensureHostAttached();
    els.host.hidden = !state.open;
    els.panel.hidden = !state.open || state.collapsed;
    els.rail.hidden = !state.open || !state.collapsed;
    els.panel.classList.toggle('side-left', state.side === 'left');
    els.rail.classList.toggle('side-left', state.side === 'left');
    els.rail.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true');

    var sideBtn = els.root.querySelector('[data-act="side"]');
    sideBtn.innerHTML = state.side === 'right' ? ICONS.dockLeft : ICONS.dock;
    sideBtn.title = state.side === 'right' ? 'Pindahkan panel ke kiri' : 'Pindahkan panel ke kanan';

    var railHex = state.current ? state.current.hex : '#D8380F';
    var railSw = els.rail.querySelector('.icc-rail-sw');
    railSw.style.backgroundColor = railHex;

    var tabBtns = els.tabs.querySelectorAll('[data-tab]');
    for (var i = 0; i < tabBtns.length; i++) {
      var on = tabBtns[i].getAttribute('data-tab') === state.tab;
      tabBtns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      tabBtns[i].tabIndex = on ? 0 : -1;
    }
    var views = els.root.querySelectorAll('[data-view]');
    for (var v = 0; v < views.length; v++) {
      views[v].hidden = views[v].getAttribute('data-view') !== state.tab;
    }

    renderLive();
    if (state.tab === 'palet') renderPalette();
    renderHistory();
    if (state.tab === 'basis') renderDatabase();
    renderHarmony();
    renderLens();
  }

  function renderLiveControls() {
    if (!state.built) return;
    var styleBtn = els.root.querySelector('[data-act="mode-style"]');
    var pointBtn = els.root.querySelector('[data-act="mode-point"]');
    var eyeBtn = els.root.querySelector('[data-act="eyedropper"]');
    var styleOn = state.picking === 'style';
    var pointOn = state.picking === 'point';
    styleBtn.classList.toggle('is-on', styleOn);
    pointBtn.classList.toggle('is-on', pointOn);
    styleBtn.setAttribute('aria-pressed', styleOn ? 'true' : 'false');
    pointBtn.setAttribute('aria-pressed', pointOn ? 'true' : 'false');
    styleBtn.querySelector('span').textContent = styleOn ? 'Hentikan live' : state.pinned && state.liveMode === 'style' ? 'Lanjut live' : 'Gaya elemen';
    pointBtn.querySelector('span').textContent = pointOn ? 'Selesai titik' : 'Titik foto';

    var supported = supportsEyeDropper();
    eyeBtn.disabled = !supported || state.busy === 'capture';
    eyeBtn.classList.toggle('is-on', state.busy === 'eyedropper');
    eyeBtn.title = supported
      ? 'Ambil piksel layar mana pun (termasuk foto lintas asal) · Esc membatalkan'
      : 'EyeDropper membutuhkan Chrome 95+ di HTTPS/localhost — gunakan Titik foto';
    eyeBtn.querySelector('[data-bind="eye-label"]').textContent =
      state.busy === 'eyedropper' ? 'Memilih piksel… (Esc batal)' :
      supported ? 'Pipet layar (EyeDropper)' : 'Pipet layar tak tersedia · pakai Titik foto';
  }

  function formatRatio(n) {
    return String(n.toFixed(2)).replace('.', ',');
  }

  function wcagRow(label, againstHex, baseHex) {
    var info = contrastInfo(baseHex, againstHex);
    if (!info) return '';
    var cls = info.normalAA ? 'ok' : info.largeAA ? 'large' : 'fail';
    return '<div class="icc-wcag-row">' +
      '<span class="icc-wcag-against"><span class="icc-sw icc-sw-sm" style="background:' + againstHex + '"></span><span>' + esc(label) + ' <span class="icc-muted">' + againstHex + '</span></span></span>' +
      '<span class="icc-ratio">' + formatRatio(info.ratio) + ':1</span>' +
      '<span class="icc-grade ' + cls + '">' + esc(info.grade) + '</span>' +
    '</div>';
  }

  function renderLive() {
    if (!state.built) return;
    renderLiveControls();
    var cur = state.current;
    if (!cur) {
      els.liveReadout.innerHTML =
        '<div class="icc-empty">' +
          'Belum ada warna dipilih.<br>' +
          '<strong>Gaya elemen</strong> membaca teks, latar efektif, batas, dan SVG fill/stroke.<br>' +
          '<strong>Titik foto</strong> mengambil piksel pada foto (termasuk gambar lintas asal lewat tangkapan PNG).' +
        '</div>';
      return;
    }

    var rgb = hexToRgb(cur.hex);
    var match = matchColor(cur.hex);
    var kindClass = match.refHex ? (match.exact ? 'exact' : 'near') : '';
    var kindText = match.refHex ? (match.exact ? '= Persis di basis' : '≈ Terdekat di basis') : 'Di luar basis';
    var refText = match.refHex
      ? (match.exact ? 'Kode ' + match.refHex + ' cocok persis' : 'Acuan ' + match.refHex + ' · ΔRGB ' + formatRatio(match.distance))
      : 'Database lokal belum termuat';
    var alphaCss = cur.alpha < 1 ? cur.alpha : 1;
    var displayRgb = cur.alpha < 1 ? { r: rgb.r, g: rgb.g, b: rgb.b, a: cur.alpha } : rgb;

    var html = '';
    html += '<div class="icc-hero">' +
      '<div class="icc-hero-swatch"><span class="icc-hero-fill" style="background:' + cur.hex + (alphaCss < 1 ? ';opacity:' + alphaCss : '') + '"></span></div>' +
      '<div class="icc-hero-meta">' +
        '<div class="icc-match-kind ' + kindClass + '">' + esc(kindText) + ' · ' + esc(ROLE_LABEL[cur.role] || cur.role) + '</div>' +
        '<div class="icc-color-name">' + esc(match.name) + '</div>' +
        '<div class="icc-ref">' + esc(refText) + '</div>' +
        '<div class="icc-origin" title="' + esc((cur.source || '') + (cur.tag ? ' · ' + cur.tag : '') + (cur.note ? ' · ' + cur.note : '')) + '">' +
          esc(cur.tag || cur.source || '') + (cur.tag && cur.note ? ' · ' + esc(cur.note) : '') +
        '</div>' +
      '</div>' +
    '</div>';

    html += '<div class="icc-values">' +
      valueRow('HEX', cur.hex) +
      valueRow('RGB', formatRgb(displayRgb)) +
      valueRow('HSL', formatHsl(displayRgb)) +
    '</div>';

    if (cur.channels && cur.channels.length) {
      html += '<div class="icc-section"><div class="icc-section-head">' +
        '<p class="icc-kicker">Kanal elemen</p>' +
        '<span class="icc-small icc-muted">' + esc(cur.tag) + '</span></div>' +
        '<div class="icc-list">' +
        cur.channels.map(function (ch) {
          var on = ch.hex === cur.hex && ch.role === cur.role;
          return '<button type="button" class="icc-item' + (on ? ' is-active' : '') + '" data-act="channel" data-role="' + esc(ch.role) + '">' +
            '<span class="icc-sw" style="background:' + ch.hex + '"></span>' +
            '<span class="icc-item-main"><span class="icc-item-title">' + esc(ROLE_LABEL[ch.role] || ch.role) + '</span>' +
            (ch.note ? '<span class="icc-item-sub">' + esc(ch.note) + '</span>' : '') + '</span>' +
            '<span class="icc-item-hex">' + ch.hex + '</span>' +
          '</button>';
        }).join('') +
        '</div>';

      if (cur.borders && cur.borders.length > 1 && cur.role === 'batas') {
        var uniq = Object.create(null);
        var sides = cur.borders.filter(function (b) {
          var k = b.side + b.hex;
          if (uniq[k]) return false;
          uniq[k] = true;
          return true;
        });
        html += '<div class="icc-row-actions icc-mt-6">' +
          sides.map(function (b) {
            return '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="copy-text" data-copy="' + b.hex + '" data-label="Batas ' + esc(b.side) + ' ' + b.hex + '">' +
              '<span class="icc-sw icc-sw-sm" style="background:' + b.hex + '"></span>' + esc(b.side) + ' ' + b.hex + '</button>';
          }).join('') + '</div>';
      }
      html += '</div>';
    }

    // Kontras WCAG: putih, hitam, lawan otomatis elemen, dan lawan kustom terkunci (tidak saling menimpa).
    var draftHex = normalizeHex(state.compareDraft);
    var locked = state.customCompare && state.customCompare !== cur.hex ? state.customCompare : null;
    var autoOther = cur.compareHex && cur.compareHex !== cur.hex ? cur.compareHex : null;
    var swapHex = draftHex || locked || autoOther || null;
    var inputVal = state.compareDraft !== '' ? state.compareDraft : (locked || autoOther || '');
    var approxImage = /background-image/i.test(cur.note || '');
    html += '<div class="icc-section">' +
      '<div class="icc-section-head"><p class="icc-kicker">Kontras WCAG 2.x</p><span class="icc-small icc-muted">rel. luminans</span></div>' +
      '<form class="icc-compare" data-form="compare">' +
        '<input class="icc-input" data-field="compare" value="' + esc(inputVal) + '" placeholder="#EFEAE0 (lawan kontras)" aria-label="Hex warna lawan kontras" spellcheck="false" autocomplete="off">' +
        '<button type="submit" class="icc-btn icc-btn-quiet" title="Kunci lawan kontras untuk warna berikutnya">Ukur</button>' +
        (state.compareDraft || locked ? '<button type="button" class="icc-btn icc-btn-quiet" data-act="compare-clear" title="Lepas lawan kustom" aria-label="Lepas lawan kontras kustom">×</button>' : '') +
      '</form>' +
      '<div class="icc-wcag">' +
        wcagRow('Putih', '#FFFFFF', cur.hex) +
        wcagRow('Hitam', '#000000', cur.hex) +
        (autoOther ? wcagRow('Lawan elemen', autoOther, cur.hex) : '') +
        (locked && locked !== autoOther ? wcagRow('Kustom', locked, cur.hex) : '') +
        (draftHex && draftHex !== autoOther && draftHex !== locked ? wcagRow('Pratinjau', draftHex, cur.hex) : '') +
      '</div>' +
      '<div class="icc-wcag-note">Teks normal: AA ≥ 4,5 · AAA ≥ 7. Teks besar / ikon UI: AA ≥ 3. Teks pada latar transparan dihitung setelah komposit.' +
      (approxImage ? ' Latar bergambar/gradien: rasio solid ini perkiraan — ukur piksel pastinya lewat Titik foto.' : '') +
      '</div>' +
    '</div>';

    html += '<div class="icc-section"><div class="icc-row-actions">' +
      '<button type="button" class="icc-btn icc-btn-ink" data-act="copy-text" data-copy="' + cur.hex + '" data-label="HEX ' + cur.hex + '">Salin HEX</button>' +
      '<button type="button" class="icc-btn" data-act="save-current">Simpan ke riwayat</button>' +
      '<button type="button" class="icc-btn icc-btn-quiet" data-act="compare-swap"' + (swapHex ? '' : ' disabled') +
        ' title="Jadikan warna lawan sebagai warna aktif (rasio tetap)">Balik lawan</button>' +
    '</div></div>';

    els.liveReadout.innerHTML = html;
    if (els.rail) els.rail.querySelector('.icc-rail-sw').style.backgroundColor = cur.hex;
  }

  function valueRow(key, value) {
    return '<button type="button" class="icc-value" data-act="copy-text" data-copy="' + esc(value) + '" data-label="' + key + ' ' + esc(value) + '">' +
      '<span class="icc-value-key">' + key + '</span>' +
      '<span class="icc-value-code">' + esc(value) + '</span>' +
      '<span class="icc-copy-hint">salin</span>' +
    '</button>';
  }

  function renderPalette() {
    if (!state.built) return;
    var scan = state.lastScan;
    var exportBtns = els.root.querySelectorAll('[data-act="scan-export"]');
    for (var b = 0; b < exportBtns.length; b++) exportBtns[b].disabled = !scan;
    if (!scan) {
      els.paletBody.innerHTML =
        '<div class="icc-empty">Pindai warna yang benar-benar terpakai pada halaman ini (teks, latar, batas, SVG) beserta jumlah pemakaiannya dan custom property di <code>:root</code>.</div>';
      return;
    }

    var MAX_LIST = 60;
    var colors = scan.colors;
    var shown = colors.slice(0, MAX_LIST);
    var html = '<div class="icc-section-head">' +
      '<p class="icc-kicker">' + colors.length + ' warna unik</p>' +
      '<span class="icc-small icc-muted">' + scan.elementsScanned + (scan.truncated ? '/' + scan.totalElements : '') + ' elemen</span>' +
    '</div>';

    if (!shown.length) {
      html += '<div class="icc-empty">Tidak ditemukan warna terlihat pada elemen yang dipindai.</div>';
    } else {
      html += '<div class="icc-list">' + shown.map(function (c) {
        var sym = c.exact ? '=' : '≈';
        return '<div class="icc-item">' +
          '<button type="button" class="icc-item-open" data-act="inspect-hex" data-hex="' + c.hex + '" data-role="palet">' +
            '<span class="icc-sw" style="background:' + c.hex + '"></span>' +
            '<span class="icc-item-main"><span class="icc-item-title">' + c.hex + ' <span class="icc-muted">' + sym + ' ' + esc(c.name) + '</span></span>' +
            '<span class="icc-item-sub">' + esc(roleSummary(c)) + ' · ' + esc(c.example) + '</span></span>' +
          '</button>' +
          '<span class="icc-item-n">' + c.count + '×</span>' +
          '<button type="button" class="icc-mini-copy" data-act="copy-text" data-copy="' + c.hex + '" data-label="HEX ' + c.hex + '" title="Salin ' + c.hex + '" aria-label="Salin ' + c.hex + '">' + ICONS.copy + '</button>' +
        '</div>';
      }).join('') + '</div>';
      if (colors.length > MAX_LIST) {
        html += '<div class="icc-more">Menampilkan ' + MAX_LIST + ' warna terbanyak dari ' + colors.length + '. Ekspor CSS/JSON/HEX memuat seluruhnya.</div>';
      }
    }

    html += '<div class="icc-section"><div class="icc-section-head">' +
      '<p class="icc-kicker">Token :root (' + scan.rootTokens.length + (scan.tokensTruncated ? '+' : '') + ')</p>' +
      '<div class="icc-row-actions">' +
        '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="scan-download" data-fmt="css">Unduh .css</button>' +
        '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="scan-download" data-fmt="json">.json</button>' +
      '</div></div>';

    if (!scan.rootTokens.length) {
      html += '<div class="icc-empty">Tidak ada custom property <code>--*</code> pada <code>:root</code> / <code>html</code> yang dapat dibaca (stylesheet lintas asal tanpa CORS dilewati).</div>';
    } else {
      html += '<div class="icc-list">' + scan.rootTokens.map(function (tok) {
        var displayValue = safeTokenValue(tok);
        var displaySelector = sanitizeCssSelector(tok.selector);
        var decl = tok.name + ': ' + displayValue + ';';
        return '<div class="icc-item">' +
          (tok.hex
            ? '<button type="button" class="icc-sw-btn" data-act="inspect-hex" data-hex="' + tok.hex + '" data-role="token" title="Periksa ' + tok.hex + '" aria-label="Periksa warna ' + esc(tok.name) + '"><span class="icc-sw" style="background:' + tok.hex + '"></span></button>'
            : '<span class="icc-sw icc-sw-empty" title="Token non-warna">—</span>') +
          '<span class="icc-item-main"><span class="icc-item-title icc-token-name">' + esc(tok.name) +
            (tokenStatusLabel(tok) ? ' <span class="icc-muted">' + esc(tokenStatusLabel(tok)) + '</span>' : '') + '</span>' +
          '<span class="icc-item-sub icc-token-val" title="' + esc(tokenSourceText(tok)) + '">' + esc(displayValue) + ' · ' + esc(displaySelector) +
            (tokenConditionsText(tok) ? ' · ' + esc(tokenConditionsText(tok)) : '') + '</span></span>' +
          (tok.hex ? '<span class="icc-item-hex">' + tok.hex + '</span>' : '') +
          '<button type="button" class="icc-mini-copy" data-act="copy-text" data-copy="' + esc(decl) + '" data-label="Token ' + esc(tok.name) + '" title="Salin deklarasi" aria-label="Salin deklarasi ' + esc(tok.name) + '">' + ICONS.copy + '</button>' +
        '</div>';
      }).join('') + '</div>';
    }
    if (scan.truncated) {
      html += '<div class="icc-more">Halaman sangat besar: pemindaian dibatasi ' + MAX_SCAN_ELEMENTS + ' elemen pertama agar UI tetap responsif.</div>';
    }
    html += '</div>';
    els.paletBody.innerHTML = html;
  }

  function timeLabel(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var today = new Date();
    var sameDay = d.toDateString() === today.toDateString();
    var hm = twoDigit(d.getHours()) + ':' + twoDigit(d.getMinutes()) + ':' + twoDigit(d.getSeconds());
    return sameDay ? hm : twoDigit(d.getDate()) + '/' + twoDigit(d.getMonth() + 1) + ' ' + hm.slice(0, 5);
  }

  function renderHistory() {
    if (!state.built) return;
    var counters = els.root.querySelectorAll('[data-bind="hist-count"]');
    for (var c = 0; c < counters.length; c++) counters[c].textContent = String(state.history.length);
    if (state.tab !== 'riwayat' && els.historyBody.getAttribute('data-rendered') === String(state.history.length) + ':' + (state.history[0] ? state.history[0].ts : 0) + ':' + state.confirmClear) {
      return;
    }
    els.historyBody.setAttribute('data-rendered', String(state.history.length) + ':' + (state.history[0] ? state.history[0].ts : 0) + ':' + state.confirmClear);

    var items = state.history;
    var html = '<div class="icc-section-head">' +
      '<p class="icc-kicker">' + items.length + ' / ' + MAX_HISTORY + ' tersimpan lokal</p>' +
      (items.length
        ? (state.confirmClear
          ? '<div class="icc-row-actions"><button type="button" class="icc-btn icc-btn-sm icc-btn-danger" data-act="history-clear-yes">Hapus permanen?</button><button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="history-clear-no">Batal</button></div>'
          : '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="history-clear">Hapus semua</button>')
        : '') +
    '</div>';

    if (items.length) {
      html += '<div class="icc-row-actions icc-mb-8">' +
        '<button type="button" class="icc-btn icc-btn-sm" data-act="history-export" data-fmt="css">Salin CSS var</button>' +
        '<button type="button" class="icc-btn icc-btn-sm" data-act="history-export" data-fmt="json">Salin JSON</button>' +
        '<button type="button" class="icc-btn icc-btn-sm" data-act="history-export" data-fmt="hex">Salin HEX</button>' +
        '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="history-download" data-fmt="json">Unduh .json</button>' +
        '<button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="history-download" data-fmt="css">.css</button>' +
      '</div>';
      html += '<div class="icc-list">' + items.map(function (item, idx) {
        var m = matchColor(item.hex);
        return '<div class="icc-item">' +
          '<button type="button" class="icc-item-open" data-act="history-load" data-idx="' + idx + '">' +
            '<span class="icc-sw" style="background:' + item.hex + '"></span>' +
            '<span class="icc-item-main"><span class="icc-item-title">' + item.hex + ' <span class="icc-muted">' + (m.exact ? '=' : '≈') + ' ' + esc(m.name) + '</span></span>' +
            '<span class="icc-item-sub">' + esc(timeLabel(item.ts)) + ' · ' + esc(item.tag || item.source || ROLE_LABEL[item.role]) + '</span></span>' +
          '</button>' +
          '<button type="button" class="icc-mini-copy" data-act="copy-text" data-copy="' + item.hex + '" data-label="HEX ' + item.hex + '" title="Salin ' + item.hex + '" aria-label="Salin ' + item.hex + '">' + ICONS.copy + '</button>' +
        '</div>';
      }).join('') + '</div>';
    } else {
      html += '<div class="icc-empty">Belum ada riwayat. Warna dari klik elemen, titik foto, dan pipet layar tersimpan otomatis (maksimum ' + MAX_HISTORY + ', hanya di browser ini).</div>';
    }
    els.historyBody.innerHTML = html;
  }

  function renderDatabase() {
    if (!state.built) return;
    if (els.dbInput.value !== state.dbQuery) els.dbInput.value = state.dbQuery;
    var limit = state.dbLimit || MAX_DB_ROWS;
    var res = searchDatabase(state.dbQuery, limit);
    var html = '<div class="icc-section-head">' +
      '<p class="icc-kicker">' + res.total + ' / ' + res.dbSize + ' warna</p>' +
      '<span class="icc-small icc-muted">klik = periksa & salin nama</span>' +
    '</div>';
    if (!res.rows.length) {
      html += '<div class="icc-empty">Tidak ada warna yang cocok dengan “' + esc(state.dbQuery) + '”. Coba nama Inggris (mis. <em>grapefruit</em>, <em>night</em>) atau awalan HEX seperti <code>#D83</code>.</div>';
    } else {
      html += '<div class="icc-list">' + res.rows.map(function (row) {
        var info = contrastInfo(row.hex, '#FFFFFF');
        return '<div class="icc-item">' +
          '<button type="button" class="icc-item-open" data-act="inspect-hex" data-hex="' + row.hex + '" data-role="basis">' +
            '<span class="icc-sw" style="background:' + row.hex + '"></span>' +
            '<span class="icc-item-main"><span class="icc-item-title">' + esc(row.name) + '</span>' +
            '<span class="icc-item-sub">kontras vs putih ' + (info ? formatRatio(info.ratio) : '—') + ':1</span></span>' +
          '</button>' +
          '<span class="icc-item-hex">' + row.hex + '</span>' +
          '<button type="button" class="icc-mini-copy" data-act="copy-text" data-copy="' + row.hex + '" data-label="HEX ' + row.hex + ' (' + esc(row.name) + ')" title="Salin ' + row.hex + '" aria-label="Salin ' + row.hex + '">' + ICONS.copy + '</button>' +
        '</div>';
      }).join('') + '</div>';
      if (res.total > res.rows.length) {
        html += '<div class="icc-row-actions icc-mt-6"><button type="button" class="icc-btn icc-btn-sm icc-btn-quiet" data-act="db-more">Tampilkan ' + Math.min(MAX_DB_ROWS, res.total - res.rows.length) + ' lagi (' + res.rows.length + '/' + res.total + ')</button></div>';
      }
    }
    html += '<div class="icc-attrib">Basis 745 nama warna disertakan lokal dari Alat_Deteksi (Color Detector Pro · Bintang Toba Pro Team, lisensi MIT). Pencarian berjalan sepenuhnya offline.</div>';
    els.basisBody.innerHTML = html;
  }

  function renderHarmony() {
    if (!state.built) return;
    var base = normalizeHex(state.harmoniDraft) || (state.current && state.current.hex) || '#D8380F';
    var rgb = hexToRgb(base);
    var hsl = rgbToHsl(rgb);
    var match = matchColor(base);
    var groups = harmony(base);
    var tones = shades(base);

    var allHex = [base];
    groups.forEach(function (g) {
      g.items.forEach(function (it) { allHex.push(it.hex); });
    });
    // Buang duplikat sambil menjaga urutan (mis. warna achromatic menghasilkan rotasi sama).
    allHex = allHex.filter(function (h, i) { return allHex.indexOf(h) === i; });

    var html = '<p class="icc-kicker">Warna dasar HSL</p>' +
      '<form class="icc-compare" data-form="harmony">' +
        '<span class="icc-sw icc-sw-27" style="background:' + base + '"></span>' +
        '<input class="icc-input" data-field="harmony" value="' + esc(state.harmoniDraft || base) + '" aria-label="Hex warna dasar harmoni" spellcheck="false" autocomplete="off">' +
        '<button type="submit" class="icc-btn icc-btn-quiet">Terapkan</button>' +
      '</form>' +
      '<div class="icc-section-head icc-mt-6">' +
        '<span class="icc-small">' + base + ' · ' + (match.exact ? '=' : '≈') + ' ' + esc(match.name) + '</span>' +
        '<span class="icc-small icc-muted">H ' + hsl.h + '° · S ' + hsl.s + '% · L ' + hsl.l + '%</span>' +
      '</div>';

    html += groups.map(function (g) {
      return '<div class="icc-h-group">' +
        '<div class="icc-h-head"><strong>' + esc(g.group) + '</strong><span>' + g.items.map(function (i) { return (i.deg > 0 ? '+' : '') + i.deg + '°'; }).join(' / ') + '</span></div>' +
        '<div class="icc-h-strip">' +
          [{ deg: 0, hex: base }].concat(g.items).map(function (it) {
            return '<button type="button" class="icc-chip" data-act="copy-text" data-copy="' + it.hex + '" data-label="HEX ' + it.hex + '" title="Salin ' + it.hex + '">' +
              '<span class="icc-chip-color" style="background:' + it.hex + '"></span>' +
              '<span class="icc-chip-meta">' + it.hex + '<span class="icc-chip-deg">' + (it.deg === 0 ? 'dasar' : (it.deg > 0 ? '+' : '') + it.deg + '°') + '</span></span>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</div>';
    }).join('');

    html += '<div class="icc-h-group">' +
      '<div class="icc-h-head"><strong>Tangga luminans</strong><span>H ' + hsl.h + '° · S ' + hsl.s + '%</span></div>' +
      '<div class="icc-h-strip icc-h-strip-tones">' + tones.map(function (t) {
        return '<button type="button" class="icc-chip icc-chip-tone" data-act="copy-text" data-copy="' + t.hex + '" data-label="HEX ' + t.hex + '" title="Salin ' + t.hex + '">' +
          '<span class="icc-chip-color" style="background:' + t.hex + '"></span>' +
          '<span class="icc-chip-meta">L' + t.l + '</span>' +
        '</button>';
      }).join('') + '</div>' +
    '</div>';

    html += '<div class="icc-row-actions icc-mt-8">' +
      '<button type="button" class="icc-btn icc-btn-ink" data-act="copy-text" data-copy="' + allHex.join('\n') + '" data-label="' + allHex.length + ' HEX harmoni">Salin daftar HEX</button>' +
      '<button type="button" class="icc-btn" data-act="inspect-hex" data-hex="' + base + '" data-role="harmoni">Periksa ' + base + ' di Live</button>' +
    '</div>';
    if (hsl.s === 0) {
      html += '<div class="icc-more">Saturasi 0%: rotasi hue menghasilkan abu yang sama. Naikkan saturasi pada warna dasar berkroma untuk harmoni berbeda hue.</div>';
    }
    els.harmonyBody.innerHTML = html;
  }

  /* ============================================================ lensa sorot */

  function placeLensTag(x, y) {
    var tw = els.lensTag.offsetWidth || 180;
    var th = els.lensTag.offsetHeight || 22;
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 768;
    var left = clamp(x, 6, Math.max(6, vw - tw - 6));
    var top = clamp(y, 6, Math.max(6, vh - th - 6));
    els.lensTag.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }

  function updateElementLens(el) {
    if (!state.built || !el || el.nodeType !== 1 || isExtensionNode(el)) return;
    state.lastElement = el;
    if (!state.open || state.collapsed || state.busy || state.tab !== 'live') return;
    var rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      els.lens.hidden = true;
      return;
    }
    els.lens.hidden = false;
    els.lensBox.hidden = false;
    els.lensCross.hidden = true;
    els.lensBox.classList.toggle('is-pinned', !!state.pinned && !state.picking);
    els.lensBox.style.transform = 'translate(' + Math.round(rect.left) + 'px,' + Math.round(rect.top) + 'px)';
    els.lensBox.style.width = Math.round(rect.width) + 'px';
    els.lensBox.style.height = Math.round(rect.height) + 'px';

    var hex = state.current ? state.current.hex : null;
    els.lensTag.innerHTML =
      (hex ? '<span class="icc-sw icc-sw-lens" style="background:' + hex + '"></span><strong>' + hex + '</strong>' : '') +
      '<span>' + esc(shortTag(el)) + '</span>' +
      '<span class="icc-lens-dim">' + Math.round(rect.width) + '×' + Math.round(rect.height) + '</span>';
    var th = els.lensTag.offsetHeight || 22;
    var top = rect.top - th - 6;
    if (top < 6) top = rect.bottom + 6;
    placeLensTag(rect.left, top);
  }

  function updatePointLens(x, y) {
    if (!state.built || !state.open || state.collapsed || state.busy || state.tab !== 'live') return;
    els.lens.hidden = false;
    els.lensBox.hidden = true;
    els.lensCross.hidden = false;
    els.lensCross.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 768;
    els.lensTag.innerHTML = '<span class="icc-muted">' + Math.round(x) + ', ' + Math.round(y) + '</span><span>Klik untuk sampel piksel</span>';
    var tx = x + 16;
    var ty = y + 16;
    if (tx + 210 > vw) tx = x - 220;
    if (ty + 30 > vh) ty = y - 32;
    placeLensTag(tx, ty);
  }

  function renderLens() {
    if (!state.built) return;
    document.documentElement.classList.toggle('ic-color-picking', !!(state.open && !state.collapsed && state.picking && !state.busy));
    if (!state.open || state.collapsed || state.busy || state.tab !== 'live') {
      els.lens.hidden = true;
      return;
    }
    if (state.picking === 'point') {
      if (pendingHover) updatePointLens(pendingHover.x, pendingHover.y);
      else els.lens.hidden = true;
      return;
    }
    if (state.lastElement && state.lastElement.isConnected && (state.picking === 'style' || state.pinned)) {
      updateElementLens(state.lastElement);
    } else {
      els.lens.hidden = true;
    }
  }

  /* ===================================================== interaksi Shadow UI */

  function setTab(id) {
    var valid = TABS.some(function (t) { return t.id === id; });
    if (!valid) return;
    state.tab = id;
    state.confirmClear = false;
    scheduleSavePrefs();
    renderAll();
  }

  function applyCompareInput() {
    var input = els.root.querySelector('[data-field="compare"]');
    var raw = input ? input.value.trim() : state.compareDraft.trim();
    if (!raw) {
      state.compareDraft = '';
      state.customCompare = null;
      renderLive();
      setStatus(state.current && state.current.compareHex ? 'Kunci kustom dilepas — kembali ke lawan elemen' : 'Lawan kontras kustom dilepas');
      return;
    }
    var hex = normalizeHex(raw);
    if (!hex) {
      var c = parseColor(raw);
      hex = c ? formatHex(c.a < 1 ? compositeOver(c, WHITE) : c) : null;
    }
    if (!hex) {
      setStatus('Format warna lawan tidak dikenali — contoh #EFEAE0 atau rgb(20 19 15)', true);
      return;
    }
    state.customCompare = hex;
    state.compareDraft = '';
    renderLive();
    var info = state.current && contrastInfo(state.current.hex, hex);
    if (info) setStatus('Kontras ' + state.current.hex + ' vs ' + hex + ': ' + formatRatio(info.ratio) + ':1 (' + info.grade + ') · dikunci', !info.largeAA);
  }

  function swapCompareColor() {
    var cur = state.current;
    if (!cur) return;
    var other = normalizeHex(state.compareDraft) || state.customCompare ||
      (cur.compareHex !== cur.hex ? cur.compareHex : null);
    if (!other || other === cur.hex) return;
    var matched = cur.channels && cur.channels.find(function (ch) { return ch.hex === other; });
    state.customCompare = cur.hex;
    selectColor({
      hex: other,
      role: matched ? matched.role : cur.role,
      source: matched ? 'Gaya elemen · ' + ROLE_LABEL[matched.role] : 'Kontras dibalik · lawan ' + cur.hex,
      tag: cur.tag,
      note: matched ? (matched.note || '') : '',
      compareHex: cur.hex,
      channels: cur.channels,
      borders: cur.borders
    }, { pin: true, record: true });
    var info = contrastInfo(other, cur.hex);
    setStatus('Dibalik: ' + other + ' vs ' + cur.hex + ' · ' + formatRatio(info.ratio) + ':1 (' + info.grade + ')');
  }

  function applyHarmonyInput() {
    var input = els.root.querySelector('[data-field="harmony"]');
    var raw = input ? input.value.trim() : '';
    var hex = normalizeHex(raw);
    if (!hex) {
      var c = parseColor(raw);
      hex = c ? formatHex(c.a < 1 ? compositeOver(c, WHITE) : c) : null;
    }
    if (!hex) {
      setStatus('HEX dasar harmoni tidak valid — contoh #D8380F', true);
      return;
    }
    state.harmoniDraft = hex;
    renderHarmony();
    setStatus('Harmoni dihitung dari ' + hex);
  }

  function exportScan(fmt, download) {
    var scan = state.lastScan;
    if (!scan) return;
    var stamp = fileStamp();
    if (fmt === 'css') {
      var css = buildCssVariables(scan.colors, scan.rootTokens, scan);
      if (download) downloadText('palet-warna-' + stamp + '.css', css, 'text/css;charset=utf-8');
      else copyValue(css, 'Variabel CSS (' + scan.colors.length + ' warna)');
    } else if (fmt === 'json') {
      var json = buildPaletteJson(scan);
      if (download) downloadText('palet-warna-' + stamp + '.json', json, 'application/json;charset=utf-8');
      else copyValue(json, 'JSON palet halaman');
    } else {
      copyValue(buildHexList(scan.colors), 'Daftar ' + scan.colors.length + ' HEX');
    }
  }

  function exportHistory(fmt, download) {
    var items = state.history;
    if (!items.length) return;
    var stamp = fileStamp();
    if (fmt === 'css') {
      var colors = items.map(function (it) {
        var m = matchColor(it.hex);
        return { hex: it.hex, name: m.name, exact: m.exact };
      });
      var css = buildCssVariables(colors, null, { url: location.href });
      if (download) downloadText('riwayat-warna-' + stamp + '.css', css, 'text/css;charset=utf-8');
      else copyValue(css, 'Variabel CSS riwayat');
    } else if (fmt === 'json') {
      var json = buildHistoryJson(items);
      if (download) downloadText('riwayat-warna-' + stamp + '.json', json, 'application/json;charset=utf-8');
      else copyValue(json, 'JSON riwayat (' + items.length + ' entri)');
    } else {
      copyValue(buildHexList(items), 'Daftar ' + items.length + ' HEX riwayat');
    }
  }

  function onRootClick(e) {
    var form = e.target.closest && e.target.closest('form');
    // Tombol submit ditangani lewat event submit di bawah agar Enter juga konsisten.
    var btn = e.target.closest && e.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (btn.type === 'submit' && form) return;
    e.preventDefault();
    e.stopPropagation();

    if (act === 'close') closePanel();
    else if (act === 'collapse') {
      stopLiveDetection(true);
      state.collapsed = true;
      scheduleSavePrefs();
      renderAll();
      notifyColorState();
    } else if (act === 'expand') {
      state.collapsed = false;
      scheduleSavePrefs();
      renderAll();
    } else if (act === 'side') {
      state.side = state.side === 'right' ? 'left' : 'right';
      scheduleSavePrefs();
      renderAll();
    } else if (act === 'tab') {
      setTab(btn.getAttribute('data-tab'));
    } else if (act === 'mode-style' || act === 'resume-live') {
      if (act === 'mode-style' && state.picking === 'style') {
        stopLiveDetection();
        setStatus(state.current ? 'Live dijeda — warna terakhir dipertahankan' : 'Live dihentikan');
      } else startStyleLive();
    } else if (act === 'mode-point') {
      if (state.picking === 'point') {
        stopLiveDetection();
        setStatus('Mode titik foto dihentikan');
      } else startPointPick();
    } else if (act === 'eyedropper') {
      startEyeDropper();
    } else if (act === 'copy-text') {
      copyValue(btn.getAttribute('data-copy'), btn.getAttribute('data-label') || 'Nilai');
    } else if (act === 'channel') {
      var cur = state.current;
      if (!cur || !cur.channels) return;
      var role = btn.getAttribute('data-role');
      var ch = cur.channels.find(function (c) { return c.role === role; });
      if (!ch) return;
      selectColor({
        hex: ch.hex,
        role: ch.role,
        source: 'Gaya elemen · ' + ROLE_LABEL[ch.role],
        tag: cur.tag,
        note: ch.note || '',
        alpha: ch.alpha,
        compareHex: ch.compareHex || null,
        channels: cur.channels,
        borders: cur.borders
      }, { pin: true, record: false });
      setStatus('Kanal ' + ROLE_LABEL[ch.role] + ' · ' + ch.hex);
    } else if (act === 'save-current') {
      if (!state.current) return;
      addToHistory(state.current);
      showPanelToast(state.current.hex + ' disimpan ke riwayat');
    } else if (act === 'compare-clear') {
      state.compareDraft = '';
      state.customCompare = null;
      renderLive();
      setStatus('Lawan kontras kustom dilepas');
    } else if (act === 'compare-swap') {
      swapCompareColor();
    } else if (act === 'scan') {
      runPageScan();
    } else if (act === 'scan-export') {
      exportScan(btn.getAttribute('data-fmt'), false);
    } else if (act === 'scan-download') {
      exportScan(btn.getAttribute('data-fmt'), true);
    } else if (act === 'inspect-hex') {
      var hex = btn.getAttribute('data-hex');
      var r = btn.getAttribute('data-role') || 'basis';
      stopLiveDetection(true);
      state.tab = 'live';
      scheduleSavePrefs();
      selectColor({ hex: hex, role: r, source: ROLE_LABEL[r] || r }, { pin: true, record: r !== 'basis' });
      renderAll();
      setStatus('Memeriksa ' + hex + ' — klik nilai untuk menyalin');
      notifyColorState();
    } else if (act === 'history-load') {
      var item = state.history[Number(btn.getAttribute('data-idx'))];
      if (!item) return;
      state.tab = 'live';
      scheduleSavePrefs();
      selectColor(item, { pin: true, record: false });
      renderAll();
      setStatus('Dimuat dari riwayat: ' + item.hex);
    } else if (act === 'history-clear') {
      state.confirmClear = true;
      renderHistory();
    } else if (act === 'history-clear-no') {
      state.confirmClear = false;
      renderHistory();
    } else if (act === 'history-clear-yes') {
      clearHistory();
    } else if (act === 'history-export') {
      exportHistory(btn.getAttribute('data-fmt'), false);
    } else if (act === 'history-download') {
      exportHistory(btn.getAttribute('data-fmt'), true);
    } else if (act === 'db-clear') {
      state.dbQuery = '';
      state.dbLimit = MAX_DB_ROWS;
      renderDatabase();
      els.dbInput.focus();
    } else if (act === 'db-more') {
      state.dbLimit = (state.dbLimit || MAX_DB_ROWS) + MAX_DB_ROWS;
      renderDatabase();
    }
  }

  function onRootInput(e) {
    var field = e.target.getAttribute && e.target.getAttribute('data-field');
    if (field === 'db-query') {
      state.dbQuery = e.target.value;
      state.dbLimit = MAX_DB_ROWS;
      renderDatabase();
    } else if (field === 'compare') {
      state.compareDraft = e.target.value;
    } else if (field === 'harmony') {
      state.harmoniDraft = e.target.value;
    }
  }

  function onRootKeyDown(e) {
    if (e.key === 'Escape' && isTextInput(e.target)) {
      var field = e.target.getAttribute('data-field');
      if (field === 'db-query' && state.dbQuery) {
        e.preventDefault();
        e.stopPropagation();
        state.dbQuery = '';
        state.dbLimit = MAX_DB_ROWS;
        renderDatabase();
      } else {
        e.stopPropagation();
        e.target.blur();
      }
    }
  }

  function onTabsKeyDown(e) {
    var idx = -1;
    for (var i = 0; i < TABS.length; i++) if (TABS[i].id === state.tab) idx = i;
    var next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    setTab(TABS[next].id);
    var btn = els.tabs.querySelector('[data-tab="' + TABS[next].id + '"]');
    if (btn) btn.focus();
  }

  // Submit form ditangani di shadow root (event submit tidak composed).
  function onRootSubmit(e) {
    var kind = e.target.getAttribute && e.target.getAttribute('data-form');
    if (!kind) return;
    e.preventDefault();
    e.stopPropagation();
    if (kind === 'compare') applyCompareInput();
    else if (kind === 'harmony') applyHarmonyInput();
  }

  /* ======================================================= buka / tutup API */

  function openPanel() {
    ensureBuilt();
    var wasBuiltOpen = state.open;
    state.open = true;
    renderAll();
    storedReady.then(function () {
      if (state.open) renderAll();
    });
    if (!wasBuiltOpen) notifyColorState();
  }

  function closePanel() {
    if (!state.open) return;
    // Tutup = berhenti total: sesi pipet, tangkapan piksel, pemuatan gambar,
    // frame lensa, dan timer toast semuanya dihentikan. Referensi elemen
    // halaman terakhir dilepas, dan preferensi yang belum sempat disimpan
    // ditulis sekarang (bukan lewat timer).
    eyeSession++;
    stopLiveDetection(true);
    state.busy = null;
    state.open = false;
    state.pinned = false;
    state.confirmClear = false;
    state.lastElement = null;
    if (lensRaf) {
      cancelFrame(lensRaf);
      lensRaf = 0;
    }
    window.clearTimeout(toastTimer);
    toastTimer = null;
    if (els.toast) els.toast.hidden = true;
    if (prefsTimer) savePrefs();
    document.documentElement.classList.remove('ic-color-picking');
    if (state.built) renderAll();
    notifyColorState();
  }

  function togglePanel() {
    if (state.open) closePanel();
    else openPanel();
  }

  window.__IC_COLOR_PANEL__ = {
    open: openPanel,
    close: closePanel,
    toggle: togglePanel,
    isOpen: function () { return state.open; },
    isBusy: isBusy,
    isPicking: isPicking,
    stopLiveDetection: function () { stopLiveDetection(); }
  };

  /* ============================================================ hook uji */
  if (window.__IC_TEST__) {
    window.__IC_COLOR_TEST_HOOKS__ = {
      normalizeHex: normalizeHex,
      hexToRgb: hexToRgb,
      formatHex: formatHex,
      formatRgb: formatRgb,
      formatHsl: formatHsl,
      parseColor: parseColor,
      rgbToHsl: rgbToHsl,
      hslToRgb: hslToRgb,
      hslToHex: hslToHex,
      compositeOver: compositeOver,
      relativeLuminance: relativeLuminance,
      contrastRatio: contrastRatio,
      contrastInfo: contrastInfo,
      matchColor: matchColor,
      searchDatabase: searchDatabase,
      effectiveBackground: effectiveBackground,
      getElementColors: getElementColors,
      hasOwnText: hasOwnText,
      isRootSelector: isRootSelector,
      collectRootTokens: collectRootTokens,
      tokenStatusLabel: tokenStatusLabel,
      tokenConditionsText: tokenConditionsText,
      tokenSourceText: tokenSourceText,
      sanitizeSourceUrl: sanitizeSourceUrl,
      sanitizeCssSelector: sanitizeCssSelector,
      resolveRootTokens: resolveRootTokens,
      renderPalette: renderPalette,
      scanPagePalette: scanPagePalette,
      buildCssVariables: buildCssVariables,
      buildHexList: buildHexList,
      buildPaletteJson: buildPaletteJson,
      buildHistoryJson: buildHistoryJson,
      mapPointToImage: mapPointToImage,
      sampleSameOrigin: sampleSameOrigin,
      sampleViewportCapture: sampleViewportCapture,
      sanitizeHistory: sanitizeHistory,
      sanitizePrefs: sanitizePrefs,
      harmony: harmony,
      shades: shades,
      open: openPanel,
      close: closePanel,
      toggle: togglePanel,
      setTab: setTab,
      selectColor: selectColor,
      inspectElement: inspectElement,
      startStyleLive: startStyleLive,
      startPointPick: startPointPick,
      startEyeDropper: startEyeDropper,
      stopLiveDetection: stopLiveDetection,
      pickPointAt: pickPointAt,
      runPageScan: runPageScan,
      addToHistory: addToHistory,
      clearHistory: clearHistory,
      isPicking: isPicking,
      isBusy: isBusy,
      ready: storedReady,
      getState: function () { return state; },
      getEls: function () { return els; },
      cssText: CSS_TEXT
    };
  }
})();
