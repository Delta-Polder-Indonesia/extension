/* Inspect Copy - content script (Manifest V3)
 *
 * Mode inspeksi klik-untuk-menyalin:
 *   1. Panel   -> kartu INSPEKSI TOOLS (ikon toolbar / Alt+Shift+I):
 *                 format salinan, toggle "Bungkus dalam selector", Detektor Warna.
 *                 Kepala kartu bisa diseret untuk memindahkan panel.
 *   2. Mulai   -> tombol "Mulai periksa" menyalakan mode inspeksi dan menutup
 *                 kartu otomatis.
 *   3. Hover   -> kotak sorotan + kartu ringkasan CSS elemen (Tata letak,
 *                 Tipografi, Kotak & efek). P menyematkan kartu.
 *   4. Klik    -> cegah aksi bawaan, salin data sesuai format ke clipboard.
 *   5. Klik kanan -> menekan elemen seperti klik kiri biasa (tombol, select,
 *                 collapse) tanpa menyalin.
 *   6. Escape  -> keluar dari mode inspeksi (atau menutup panel bila mode mati).
 *
 * Vanilla JavaScript, tanpa dependensi eksternal, tanpa emoji.
 * Antarmuka: panel bertema gelap, kartu hover terang, sudut membulat.
 */

(function () {
  'use strict';

  if (window.__inspectCopyInstalled) return;
  window.__inspectCopyInstalled = true;

  var MAX_HTML = 500;
  var MAX_SVG = 2000;
  // Batas kedalaman URL bersarang di dalam nilai parameter.
  var MAX_URL_DEPTH = 5;
  var TOAST_MS = 1500;
  // Batas baris per bagian kartu hover agar kartu tidak menutupi halaman.
  var MAX_TIP_ROWS = 8;
  // Hanya elemen UI milik ekstensi ini. Atribut halaman seperti [data-ui]
  // tidak boleh ikut dicocokkan: elemen situs akan gagal diinspeksi dan
  // kliknya tetap lolos ke handler halaman.
  var UI_SELECTOR = '[data-ic-ui],[data-ic-color-host]';

  // Urutan mengikuti segmented control di panel: All, Tailwind, CSS, HTML, Asset.
  // Tombol 1-5 memilih mode sesuai urutan ini.
  var MODES = [
    { id: 'lengkap', label: 'All', badge: 'FUL', desc: 'Identitas, CSS, Tailwind, aset, warna, HTML' },
    { id: 'tailwind', label: 'Tailwind', badge: 'TW', desc: 'Utility class hasil konversi computed style' },
    { id: 'css', label: 'CSS', badge: 'CSS', desc: 'Blok CSS siap tempel dari computed style' },
    { id: 'html', label: 'HTML', badge: 'HTM', desc: 'outerHTML elemen, maksimum 500 karakter' },
    { id: 'aset', label: 'Asset', badge: 'AST', desc: 'Kode SVG, URL media, warna HEX dan RGB' }
  ];
  var DEFAULT_MODE = 'lengkap';

  var ATTR_PRIORITY = [
    'id', 'class', 'role', 'type', 'name', 'href', 'src', 'alt', 'title',
    'placeholder', 'value', 'for', 'target', 'rel', 'aria-label', 'data-testid'
  ];

  // Atribut yang nilainya stabil dan sering menjadi pengenal unik elemen;
  // dipakai sebagai kandidat selector sebelum jatuh ke struktur DOM.
  var SELECTOR_ATTRS = ['data-testid', 'data-test', 'data-qa', 'data-cy', 'name', 'href', 'src'];
  // Nilai atribut yang lebih panjang dari ini membuat selector terlalu panjang.
  var MAX_SELECTOR_ATTR_VALUE = 120;
  // Batas kedalaman rantai selector; di luar itu selector dinyatakan gagal.
  var MAX_SELECTOR_DEPTH = 64;

  // Nilai pengganti untuk atribut yang nilainya tidak boleh disalin.
  var REDACTED = '(disensor)';

  // Kata kunci nama atribut yang nilainya dianggap rahasia. Nama dipecah
  // menjadi token (data-accessToken -> data, access, token) supaya 'token'
  // cocok tanpa ikut mencocokkan kata lain seperti 'author'.
  var SECRET_NAME_WORDS = {
    password: 1, passwd: 1, pwd: 1, secret: 1, token: 1, apikey: 1,
    credential: 1, credentials: 1, session: 1, sessionid: 1, csrf: 1, xsrf: 1,
    auth: 1, authorization: 1, bearer: 1, jwt: 1, otp: 1, cvv: 1, cvc: 1,
    csc: 1, ssn: 1, cardnumber: 1, privatekey: 1, pincode: 1, onetimecode: 1
  };
  // Bentuk majemuk yang tidak terpecah oleh tokenisasi (accesstoken, csrftoken).
  // Diakhiri kata rahasia, jadi 'tokens' cocok tetapi 'tokenizer' tidak.
  var SECRET_NAME_RE = /(?:password|passwd|secret|token|apikey|privatekey|cardnumber|sessionid|csrftoken|xsrftoken|pincode|onetimecode)s?$/;
  var SECRET_NAME_PAIRS = {
    'api key': 1, 'private key': 1, 'secret key': 1, 'access key': 1,
    'client secret': 1, 'card number': 1, 'cc number': 1, 'pin code': 1,
    'pin number': 1, 'one time': 1
  };
  // Nilai yang berbentuk kredensial dikenali walau nama atributnya biasa.
  var SECRET_VALUE_RES = [
    /eyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/,                    // JWT
    /(?:Bearer|Basic)\s+[\w-.~+/]{16,}=*/,                    // nilai header Authorization
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /^(?:sk|pk|rk)_(?:live|test)_[\w]{10,}$/,                 // Stripe
    /^gh[pousr]_[\w]{20,}$/,                                  // GitHub
    /^github_pat_[\w]{20,}$/,
    /^xox[baprs]-[\w-]{10,}$/,                                // Slack
    /^AKIA[0-9A-Z]{16}$/,                                     // AWS access key id
    /^AIza[\w-]{35}$/,                                        // Google API key
    /^[A-Fa-f0-9]{32,}$/                                      // hex panjang (hash/kunci)
  ];
  // Atribut yang menjadi petunjuk konteks sebuah kolom.
  var FIELD_HINT_ATTRS = ['name', 'id', 'autocomplete', 'aria-label', 'placeholder', 'data-testid'];
  var FIELD_SECRET_RE = /(?:password|passwd|\bpwd\b|kata sandi|\bsandi\b|\btoken\b|\bsecret\b|\bapi key\b|\bprivate key\b|\bcredential|\bkredensial\b|\botp\b|\bone time\b|\bcvv\b|\bcvc\b|\bcsc\b|\bpin\b|\bcsrf\b|\bxsrf\b|\bnonce\b|\bcard number\b|\bnomor kartu\b|\bkartu kredit\b|\bcredit card\b|\bssn\b|\bsession id\b)/;

  var active = false;
  var mode = DEFAULT_MODE;
  var hovered = null;
  var panelOpen = false;
  // Kartu hover yang sedang disematkan (P) tidak lagi mengikuti kursor.
  var pinned = false;
  // "Bungkus dalam selector": blok CSS yang disalin diawali selector elemen.
  var wrapSelector = true;
  // Posisi panel setelah diseret (null = masih di kanan atas bawaan CSS).
  var panelPosition = null;
  // Sesi seret yang sedang berjalan: { id, dx, dy, width, height }.
  var drag = null;
  // Token permintaan buka Detektor Warna; ditutup panel = balasan diabaikan.
  var colorOpenToken = 0;
  // Frame tertunda: hover digambar paling banyak sekali per frame, dan
  // scroll/resize hanya menggeser sorotan (tidak membangun ulang kartu).
  var paintRaf = 0;
  var moveRaf = 0;
  // Sorotan disembunyikan sementara karena kursor masuk ke panel; target
  // terakhir tetap diingat supaya kartu bisa dimunculkan lagi tanpa
  // menunggu kursor berpindah ke elemen lain.
  var overlayHidden = false;
  // Posisi kursor terakhir (clientX/clientY) untuk menaruh kartu di dekat
  // kursor bila elemen yang disorot terlalu besar untuk diberi kartu di atas/bawah.
  var pointer = null;
  var copiedTimer = null;
  var toastTimer = null;
  var listeners = [];

  /* ==================================================================== DOM */

  function make(className, tag) {
    var el = document.createElement(tag || 'div');
    el.className = className;
    el.setAttribute('data-ic-ui', '1');
    return el;
  }

  /** Elemen anak dengan class (dan teks opsional), langsung dipasang ke parent. */
  function child(parent, className, tag, text) {
    var el = make(className, tag);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /** Ikon SVG satu-path; semuanya dekoratif (aria-hidden). */
  function svgIcon(size, attrs, pathData) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) svg.setAttribute(key, attrs[key]);
    }
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    return svg;
  }

  var box = make('ic-box');

  // Kartu ringkasan CSS yang mengikuti elemen yang disorot. Isi badan dibangun
  // ulang di renderTip() setiap kali elemen yang disorot berganti.
  var tip = make('ic-tip');
  var tipHead = child(tip, 'ic-tip-head');
  var tipTag = child(tipHead, 'ic-tip-tag', 'span');
  var tipSize = child(tipHead, 'ic-tip-size', 'span');
  var tipBody = child(tip, 'ic-tip-body');
  var tipFoot = child(tip, 'ic-tip-foot');

  // Panel utama: kartu INSPEKSI TOOLS. Dibuka lewat ikon toolbar / Alt+Shift+I;
  // tombol "Mulai periksa" menyalakan mode dan menutup kartu ini. Status mode
  // hanya tampil di ikon ekstensi (badge toolbar), bukan di halaman.
  var panel = make('ic-panel');
  panel.id = 'ic-copy-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Panel Inspeksi Tools');

  var cardHead = child(panel, 'ic-card-head');
  cardHead.setAttribute('title', 'Seret untuk memindahkan panel');
  var brand = child(cardHead, 'ic-card-brand');
  var logo = child(brand, 'ic-card-logo');
  logo.appendChild(svgIcon(20, { fill: '#e3e3e3' },
    'M4,21q-0.82,0-1.41-0.59T2,19V7H4V19H19v2H4Zm4-4q-0.82,0-1.41-0.59T6,15V3H23V15q0,0.82-0.59,1.41T21,17H8Zm0-2H21V5H8V15Zm2-3h4V7H10v5Zm5,0h4V10H15v2Zm0-3h4V7H15V9ZM8,15V5V15Z'));
  child(brand, 'ic-card-title', 'h1', 'INSPEKSI TOOLS');
  var versionBadge = child(cardHead, 'ic-card-version', 'span', 'V2.1.0');

  var cardBody = child(panel, 'ic-card-body');

  var startBtn = child(cardBody, 'ic-start', 'button');
  startBtn.type = 'button';
  var startCursor = svgIcon(21, {
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round'
  }, 'M4 4l7.07 17 2.51-7.39L21 11.07z');
  startCursor.setAttribute('class', 'ic-icon ic-icon-cursor');
  var startStop = svgIcon(21, { fill: 'currentColor' }, 'M7 7h10v10H7z');
  startStop.setAttribute('class', 'ic-icon ic-icon-stop');
  startBtn.appendChild(startCursor);
  startBtn.appendChild(startStop);
  var startLabel = child(startBtn, 'ic-start-label', 'span', 'Mulai periksa');
  startBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (active) {
      deactivate();
      return;
    }
    activate();
    closePanel();
  });

  var cardDesc = child(cardBody, 'ic-card-desc', 'p');
  cardDesc.appendChild(document.createTextNode('Arahkan kursor ke elemen mana pun di halaman'));
  cardDesc.appendChild(document.createElement('br'));
  cardDesc.appendChild(document.createTextNode('untuk melihat CSS-nya. Klik untuk menyalin.'));

  var settings = child(cardBody, 'ic-settings');
  var rowMode = child(settings, 'ic-set-row');
  child(rowMode, 'ic-set-label', 'span', 'Klik menyalin');
  var modeList = child(rowMode, 'ic-seg');
  modeList.setAttribute('role', 'radiogroup');
  modeList.setAttribute('aria-label', 'Format hasil salinan');

  var modeButtons = [];
  MODES.forEach(function (item) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ic-seg-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');
    btn.setAttribute('data-mode', item.id);
    btn.setAttribute('title', item.desc);
    btn.textContent = item.label;
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      setMode(item.id);
    });
    modeList.appendChild(btn);
    modeButtons.push(btn);
  });

  child(settings, 'ic-set-divider');

  var rowWrap = child(settings, 'ic-set-row is-inline');
  child(rowWrap, 'ic-set-label', 'span', 'Bungkus dalam selector');
  var wrapSwitch = child(rowWrap, 'ic-switch', 'button');
  wrapSwitch.type = 'button';
  wrapSwitch.setAttribute('role', 'switch');
  wrapSwitch.setAttribute('aria-checked', 'true');
  wrapSwitch.setAttribute('aria-label', 'Bungkus dalam selector');
  wrapSwitch.setAttribute('title', 'Sisipkan selector di depan blok CSS yang disalin');
  child(wrapSwitch, 'ic-switch-knob', 'span');
  wrapSwitch.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    setWrapSelector(!wrapSelector);
  });

  // Peluncur alat mandiri: tidak mengubah mode maupun format salinan.
  var colorBtn = child(cardBody, 'ic-tool-btn', 'button');
  colorBtn.type = 'button';
  colorBtn.setAttribute('aria-keyshortcuts', 'Alt+Shift+C');
  colorBtn.setAttribute('title', 'Buka Detektor Warna (Alt+Shift+C) — berjalan terpisah dari mode salin');
  var toolLeft = child(colorBtn, 'ic-tool-left');
  var swatches = child(toolLeft, 'ic-tool-swatches');
  swatches.setAttribute('aria-hidden', 'true');
  ['#c2410c', '#eab308', '#15803d', '#1d4ed8'].forEach(function (hex) {
    var sq = document.createElement('span');
    sq.style.backgroundColor = hex;
    swatches.appendChild(sq);
  });
  var toolText = child(toolLeft, 'ic-tool-text');
  child(toolText, 'ic-tool-name', 'span', 'Detektor Warna');
  child(toolText, 'ic-tool-desc', 'span', 'Pipet, palet & WCAG');
  child(colorBtn, 'ic-tool-key', 'kbd', 'Alt+Shift+C');
  colorBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    openColorDetector();
  });

  var cardFoot = child(cardBody, 'ic-card-foot');
  cardFoot.appendChild(svgIcon(16, { fill: 'currentColor' },
    'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'));
  var rateLink = child(cardFoot, 'ic-card-rate', 'a', 'Beri rating');
  rateLink.href = '#';
  rateLink.setAttribute('title', 'Beri rating di Chrome Web Store');
  child(cardFoot, 'ic-card-gh', 'span', 'GitHub');

  var toast = make('ic-toast');
  toast.setAttribute('aria-live', 'polite');
  toast.textContent = 'Tersalin ke clipboard';

  var host = document.documentElement;
  host.appendChild(box);
  host.appendChild(tip);
  host.appendChild(panel);
  host.appendChild(toast);

  // Pengaman latar gelap: dipasang inline dengan !important supaya CSS halaman
  // atau ekstensi lain tidak bisa mengubah panel menjadi putih. Tombol Detektor
  // Warna sengaja tidak dipin agar efek hover-nya tetap bekerja.
  function pinDark(el, background, color) {
    el.style.setProperty('background', background, 'important');
    if (color) el.style.setProperty('color', color, 'important');
  }
  pinDark(panel, '#141416', '#ffffff');
  pinDark(cardHead, '#18181b');
  pinDark(settings, '#1e1e21');

  // Versi mengikuti manifest. Tautan rating hanya diarahkan ke Chrome Web Store
  // bila ekstensi memang dipasang dari sana (manifest punya update_url); untuk
  // ekstensi belum terbit tautan tetap '#' dan tidak menavigasi halaman.
  (function () {
    var manifest = null;
    var id = '';
    try {
      manifest = chrome.runtime.getManifest();
      id = chrome.runtime.id || '';
    } catch (err) {
      // Bukan konteks ekstensi (mis. halaman demo).
    }
    if (manifest && manifest.version) versionBadge.textContent = 'V' + manifest.version;
    if (manifest && manifest.update_url && id) {
      rateLink.href = 'https://chromewebstore.google.com/detail/' + encodeURIComponent(id) + '/reviews';
      rateLink.target = '_blank';
      rateLink.rel = 'noopener noreferrer';
    }
    rateLink.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!rateLink.target) e.preventDefault();
    });
  })();

  /* ============================================================== utilitas */

  function isUiNode(node) {
    return !!(node && node.closest && node.closest(UI_SELECTOR));
  }

  function hasOwn(map, key) {
    return Object.prototype.hasOwnProperty.call(map, key);
  }

  // Escape identifier CSS (ID dan class) sesuai algoritma CSSOM. Browser
  // menyediakan CSS.escape; fallback di bawah hanya dipakai bila tidak ada.
  function cssEscapeFallback(value) {
    var string = String(value);
    var length = string.length;
    var result = '';
    var firstCodeUnit = string.charCodeAt(0);
    for (var i = 0; i < length; i++) {
      var codeUnit = string.charCodeAt(i);
      if (codeUnit === 0x0000) {
        result += '\uFFFD';
        continue;
      }
      if (
        (codeUnit >= 0x0001 && codeUnit <= 0x001f) ||
        codeUnit === 0x007f ||
        (i === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
        (i === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && firstCodeUnit === 0x002d)
      ) {
        result += '\\' + codeUnit.toString(16) + ' ';
        continue;
      }
      if (
        codeUnit >= 0x0080 ||
        codeUnit === 0x002d ||
        codeUnit === 0x005f ||
        (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
        (codeUnit >= 0x0041 && codeUnit <= 0x005a) ||
        (codeUnit >= 0x0061 && codeUnit <= 0x007a)
      ) {
        result += string.charAt(i);
        continue;
      }
      result += '\\' + string.charAt(i);
    }
    return result;
  }

  function escId(value) {
    if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value);
    return cssEscapeFallback(value);
  }

  // Escape nilai string CSS untuk selector atribut: kutip, backslash, dan
  // karakter kontrol.
  function cssString(value) {
    var text = String(value).replace(/[\\"]/g, '\\$&');
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      out += code < 0x20 || code === 0x7f ? '\\' + code.toString(16) + ' ' : text.charAt(i);
    }
    return '"' + out + '"';
  }

  // Nama tag untuk selector CSS, XPath, dan label. localName mempertahankan
  // huruf besar-kecil elemen SVG (linearGradient, clipPath, textPath) yang
  // peka huruf pada dokumen HTML; tagName.toLowerCase() membuat selector dan
  // XPath tidak pernah cocok dengan elemen semacam itu.
  function localTag(el) {
    if (el && typeof el.localName === 'string' && el.localName) return el.localName;
    return el && el.tagName ? String(el.tagName).toLowerCase() : '';
  }

  function cssClassList(el, max) {
    if (!el || !el.classList) return [];
    var out = [];
    for (var i = 0; i < el.classList.length && out.length < (max || 3); i++) {
      var c = el.classList[i];
      if (c && /^[A-Za-z0-9_-]+$/.test(c) && !isSensitiveIdentifier(c)) out.push(c);
    }
    return out;
  }

  function tagLabel(el) {
    var tag = localTag(el);
    var id = el.id && !isSensitiveIdentifier(el.id) ? el.id : '';
    var label = tag;
    if (id) label += '#' + id;
    var classes = cssClassList(el, 3);
    if (classes.length) label += '.' + classes.join('.');
    if (label.length > 64) {
      label = tag + (id ? '#' + id : '');
      if (classes.length) label += '.' + classes[0] + '...';
    }
    return label;
  }

  function pad(name, width) {
    var max = width || 17;
    var out = String(name);
    while (out.length < max) out += ' ';
    return out;
  }

  function sameTagSiblings(el) {
    var parent = el.parentElement;
    if (!parent) return [];
    var out = [];
    for (var i = 0; i < parent.children.length; i++) {
      if (parent.children[i].tagName === el.tagName) out.push(parent.children[i]);
    }
    return out;
  }

  /* ====================================================== atribut sensitif */

  function nameTokens(name) {
    return String(name)
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  // Nama atribut menyimpan rahasia (data-token, data-api-key, csrf-token, ...).
  function isSecretName(name) {
    var tokens = nameTokens(name);
    for (var i = 0; i < tokens.length; i++) {
      if (hasOwn(SECRET_NAME_WORDS, tokens[i]) || SECRET_NAME_RE.test(tokens[i])) return true;
      if (i > 0 && hasOwn(SECRET_NAME_PAIRS, tokens[i - 1] + ' ' + tokens[i])) return true;
    }
    return false;
  }

  // Nilai berbentuk kredensial: JWT, header Authorization, kunci API, hash.
  function looksSecret(value) {
    var v = String(value).trim();
    if (v.length < 16) return false;
    for (var i = 0; i < SECRET_VALUE_RES.length; i++) {
      if (SECRET_VALUE_RES[i].test(v)) return true;
    }
    // Token base64url panjang: harus memuat huruf besar, huruf kecil, dan angka.
    return v.length >= 40 && /^[\w\-+/=]+$/.test(v) && /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v);
  }

  // Nama parameter URL yang nilainya tidak boleh disalin.
  function isSecretParam(name) {
    var tokens = nameTokens(name);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i] === 'signature' || tokens[i] === 'sig') return true;
    }
    return isSecretName(name);
  }

  // Dekode bagian URL (nama atau nilai parameter). Escape yang tidak valid
  // dibiarkan apa adanya, sehingga satu escape rusak tidak menghalangi
  // pemeriksaan escape lainnya.
  function decodeUrlPart(text) {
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
   * Sensor parameter URL bernama rahasia (query dan fragment) serta kata
   * sandi pada userinfo URL. URL tanpa parameter rahasia tidak berubah.
   *
   * Nama parameter dinormalkan dulu (api%5Fkey sama dengan api_key). Nilai
   * parameter yang berisi URL lain, terenkode maupun tidak dan boleh
   * berlapis, ikut diperiksa sampai MAX_URL_DEPTH tingkat; hanya parameter
   * rahasia di dalamnya yang disensor. Bila pemisah query/fragment di luar
   * nilai parameter masih terenkode dan hasil dekodenya menyimpan parameter
   * rahasia, seluruh nilai disensor.
   */
  function scrubUrl(value, depth) {
    var level = depth || 0;
    var text = String(value);
    var out = text
      .replace(/([?&#])([^?&#=\s]*?)(=|%3[dD])([^?&#\s]*)/g, function (match, sep, rawName, eq, raw) {
        var name = decodeUrlPart(rawName);
        var decoded = decodeUrlPart(raw);
        if (isSecretParam(name) || looksSecret(decoded)) return sep + rawName + eq + REDACTED;
        if (level >= MAX_URL_DEPTH) return match;
        // Nilai tanpa escape persen diperiksa apa adanya supaya bagian
        // lainnya tidak ikut terkodekan ulang.
        var nestedInput = raw.indexOf('%') === -1 ? raw : decoded;
        var nested = scrubUrl(nestedInput, level + 1);
        if (nested === nestedInput) return match;
        return sep + rawName + eq + (nestedInput === raw ? nested : encodeURIComponent(nested));
      })
      .replace(/(\/\/[^/?#\s]*:)([^@/?#\s]+)(@)/g, '$1' + REDACTED + '$3');
    if (level >= MAX_URL_DEPTH) return out;
    // Pemisah query/fragment yang masih terenkode (satu atau beberapa lapis,
    // termasuk di luar nilai parameter): periksa hasil dekodenya.
    if (!/%(?:25)*(?:3[fF]|26|23)/.test(out)) return out;
    var decodedText = decodeUrlPart(out);
    if (decodedText === out) return out;
    var inner = scrubUrl(decodedText, level + 1);
    if (inner === decodedText) return out;
    // Tingkat teratas bisa berupa URL biasa: jangan mengubah bentuknya,
    // sensor seluruhnya. Di dalam parameter, hasil scrub dikembalikan ke
    // bentuk terenkode.
    return level === 0 ? REDACTED : encodeURIComponent(inner);
  }

  function normalizeHint(text) {
    return String(text)
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // Kolom yang nilainya tidak boleh disalin: input password, kolom dengan
  // autocomplete kredensial, atau kolom yang diberi nama/label sebagai
  // password, token, OTP, PIN, CVV, atau nomor kartu.
  function isSecretField(el) {
    if (!el || el.nodeType !== 1) return false;
    if (localTag(el) === 'input' && String(el.getAttribute('type') || '').trim().toLowerCase() === 'password') return true;
    var auto = normalizeHint(el.getAttribute('autocomplete') || '');
    if (/(?:^| )(?:current password|new password|one time code|cc number|cc csc|cc exp|cc exp month|cc exp year)(?: |$)/.test(auto)) return true;
    var parts = [];
    for (var i = 0; i < FIELD_HINT_ATTRS.length; i++) {
      var hint = el.getAttribute(FIELD_HINT_ATTRS[i]);
      if (hint) parts.push(hint);
    }
    var attrs = el.attributes;
    for (var j = 0; attrs && j < attrs.length; j++) {
      if (attrs[j].name.indexOf('data-') === 0) parts.push(attrs[j].name);
    }
    return FIELD_SECRET_RE.test(normalizeHint(parts.join(' ')));
  }

  // Atribut pembawa nilai untuk kolom yang mungkin menyimpan kredensial.
  function isValueAttr(el, name) {
    var tag = localTag(el);
    if (name === 'value') return tag === 'input' || tag === 'textarea' || tag === 'param';
    if (name === 'content') return tag === 'meta';
    return false;
  }

  /**
   * Identitas (id atau class) yang bentuknya menyerupai kredensial, mis.
   * token GitHub atau JWT yang tertanam di nama class. Nama yang hanya
   * berbunyi seperti kredensial ("token", "session") adalah label biasa dan
   * tetap utuh agar selector dan HTML yang disalin tidak kehilangan konteks.
   */
  function isSensitiveIdentifier(value) {
    return looksSecret(value);
  }

  // Class disensor satu per satu; spasi berlebih dinormalkan.
  function redactClassValue(value) {
    return String(value === null || value === undefined ? '' : value).split(/\s+/).map(function (part) {
      return isSensitiveIdentifier(part) ? REDACTED : part;
    }).join(' ');
  }

  /**
   * Nilai atribut yang aman untuk disalin. Atribut bernama rahasia, nilai
   * kolom kredensial, dan nilai berbentuk token disensor; parameter URL
   * bernama rahasia disensor di dalam URL. Atribut lain tidak berubah.
   */
  function safeAttrValue(el, name, raw) {
    var value = raw === null || raw === undefined ? '' : String(raw);
    var lower = String(name).toLowerCase();
    if (isSecretName(lower)) return REDACTED;
    if (lower === 'id' && isSensitiveIdentifier(value)) return REDACTED;
    if (lower === 'class') value = redactClassValue(value);
    if (isValueAttr(el, lower) && isSecretField(el)) return REDACTED;
    // Nilai berbentuk kredensial disensor di atribut mana pun, termasuk
    // token yang tertanam pada path href atau src.
    if (looksSecret(value)) return REDACTED;
    return scrubUrl(value);
  }

  // Elemen yang teks di dalamnya adalah nilai kolom: textarea dan
  // contenteditable. Bila kolomnya kredensial, teks itu ikut disensor di
  // keluaran HTML.
  function isSecretTextHolder(el) {
    if (localTag(el) === 'textarea') return isSecretField(el);
    var mode = el.getAttribute('contenteditable');
    if (mode === null || String(mode).trim().toLowerCase() === 'false') return false;
    return isSecretField(el);
  }

  // Terapkan kebijakan atribut pada seluruh subtree salinan sebelum
  // diserialisasi, sehingga nilai sensitif di elemen bersarang ikut disensor.
  function sanitizeTree(root) {
    if (!root || root.nodeType !== 1) return;
    var stack = [root];
    while (stack.length) {
      var node = stack.pop();
      var attrs = node.attributes;
      for (var i = 0; attrs && i < attrs.length; i++) {
        var name = attrs[i].name;
        var safe = safeAttrValue(node, name, attrs[i].value);
        if (safe !== attrs[i].value) node.setAttribute(name, safe);
      }
      if (isSecretTextHolder(node)) node.textContent = REDACTED;
      var children = node.children;
      for (var c = 0; children && c < children.length; c++) stack.push(children[c]);
    }
  }

  /* ========================================================= CSS selector */

  // Setiap kandidat selector diuji dengan document.querySelectorAll(): hanya
  // diterima bila cocok tepat satu elemen dan elemen itu adalah targetnya.
  function isUnique(path, el) {
    try {
      var list = document.querySelectorAll(path);
      return list.length === 1 && list[0] === el;
    } catch (err) {
      return false;
    }
  }

  function firstUnique(candidates, el) {
    for (var i = 0; i < candidates.length; i++) {
      if (isUnique(candidates[i], el)) return candidates[i];
    }
    return null;
  }

  // Class untuk segmen selector: class berlabel aman didahulukan agar hasil
  // tetap mudah dibaca; class dengan karakter khusus tetap ikut (di-escape).
  function selectorClasses(el, max) {
    if (!el || !el.classList) return [];
    var safe = [];
    var special = [];
    for (var i = 0; i < el.classList.length; i++) {
      var c = el.classList[i];
      if (!c || isSensitiveIdentifier(c)) continue;
      if (/^[A-Za-z0-9_-]+$/.test(c)) safe.push(c);
      else special.push(c);
    }
    return safe.concat(special).slice(0, max || 3);
  }

  // Segmen satu elemen untuk rantai: tag + class (maks 3) + :nth-of-type
  // bila ada saudara dengan tag yang sama.
  function segmentFor(el) {
    var seg = localTag(el);
    if (el.id && !isSensitiveIdentifier(el.id)) return '#' + escId(el.id);
    var classes = selectorClasses(el, 3);
    if (classes.length) seg += '.' + classes.map(escId).join('.');
    var sibs = sameTagSiblings(el);
    if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(el) + 1) + ')';
    return seg;
  }

  // Class yang hanya dipakai satu elemen di dokumen adalah identitas yang
  // kuat, jadi boleh menjadi selector tunggal.
  function classIsUnique(cls, el) {
    try {
      if (typeof document.getElementsByClassName === 'function') {
        var list = document.getElementsByClassName(cls);
        return list.length === 1 && list[0] === el;
      }
    } catch (err) {
      // Jatuh ke querySelectorAll di bawah.
    }
    return isUnique('.' + escId(cls), el);
  }

  // Jalur struktural terakhir: setiap tingkat memakai :nth-child sehingga
  // selalu menunjuk tepat satu elemen selama elemen terpasang di dokumen.
  function structuralPath(el) {
    var parts = [];
    var node = el;
    var depth = 0;
    while (node && node.nodeType === 1) {
      if (depth >= MAX_SELECTOR_DEPTH) return null;
      var parent = node.parentElement;
      if (!parent) {
        parts.unshift(localTag(node));
        break;
      }
      parts.unshift(localTag(node) + ':nth-child(' + (Array.prototype.indexOf.call(parent.children, node) + 1) + ')');
      node = parent;
      depth++;
    }
    return parts.length ? parts.join(' > ') : null;
  }

  // Nilai atribut untuk kandidat selector; null bila tidak boleh dipakai.
  function selectorAttrValue(el, name) {
    var raw = el.getAttribute(name);
    if (raw === null) return null;
    // Nilai yang disensor tidak boleh bocor lewat selector.
    return safeAttrValue(el, name, raw) === raw ? raw : null;
  }

  /**
   * Selector CSS unik untuk elemen, atau null bila tidak ada selector yang
   * terbukti menunjuk tepat elemen itu. Kandidat diuji berurutan dari yang
   * paling stabil dan paling pendek:
   *   1. ID, 2. atribut pengenal stabil, 3. class yang unik di dokumen,
   *   4. rantai berpenanda (satu leluhur per langkah, berhenti pada ber-id),
   *   5. jalur struktural absolut (:nth-child di setiap tingkat).
   * Class umum tidak pernah menjadi satu-satunya identitas: selain class
   * unik di dokumen, selector selalu diperkuat tag, posisi, atau leluhur.
   */
  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return null;
    var tag = localTag(el);
    var direct = [];
    var i;

    if (el.id && !isSensitiveIdentifier(el.id)) {
      direct.push('#' + escId(el.id));
      if (tag) direct.push(tag + '#' + escId(el.id));
    }

    for (i = 0; i < SELECTOR_ATTRS.length; i++) {
      var attr = SELECTOR_ATTRS[i];
      if (!el.hasAttribute(attr)) continue;
      var value = selectorAttrValue(el, attr);
      if (value === null || value === '' || value.length > MAX_SELECTOR_ATTR_VALUE) continue;
      direct.push('[' + attr + '=' + cssString(value) + ']');
      if (tag) direct.push(tag + '[' + attr + '=' + cssString(value) + ']');
    }

    var found = firstUnique(direct, el);
    if (found) return found;

    var classes = el.classList;
    for (i = 0; classes && i < classes.length; i++) {
      if (classes[i] && !isSensitiveIdentifier(classes[i]) && classIsUnique(classes[i], el)) {
        var cls = '.' + escId(classes[i]);
        return isUnique(cls, el) ? cls : null;
      }
    }

    var chain = [];
    var tail = segmentFor(el);
    var node = el.parentElement;
    var depth = 0;
    while (node && node !== document.documentElement && depth < MAX_SELECTOR_DEPTH) {
      tail = segmentFor(node) + ' > ' + tail;
      chain.push(tail);
      if (node.id) break;
      node = node.parentElement;
      depth++;
    }
    found = firstUnique(chain, el);
    if (found) return found;

    var structural = structuralPath(el);
    return structural && isUnique(structural, el) ? structural : null;
  }

  // Alasan buildSelector() gagal, untuk ditampilkan di laporan.
  /*
   * Batas lintas-dokumen (hasil audit kompatibilitas DOM):
   * - Shadow DOM terbuka: event dari dalam shadow root di-retarget ke host,
   *   sehingga mode salin dan Detektor Warna menyasar host, bukan elemen di
   *   dalamnya. Selector elemen di dalam shadow root juga tidak dapat
   *   diverifikasi dengan document.querySelectorAll(), jadi buildSelector()
   *   mengembalikan null dengan alasan eksplisit.
   * - Shadow DOM tertutup: host.shadowRoot bernilai null; isinya tidak dapat
   *   diakses dan tidak didukung.
   * - iframe: content script hanya dipasang di frame utama (all_frames false),
   *   sehingga elemen di dalam iframe tidak dapat diinspeksi; yang disalin
   *   adalah elemen <iframe>-nya.
   */
  function selectorFailure(el) {
    if (!el || el.nodeType !== 1) return 'elemen tidak valid';
    if (el.isConnected === false) return 'elemen tidak terpasang di dokumen';
    var root = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
    if (root && root.nodeType === 11) return 'elemen berada di dalam shadow root';
    return 'tidak ada selector yang terbukti unik';
  }

  /* ================================================================ XPath */

  function xpathIndex(el) {
    var sibs = sameTagSiblings(el);
    return sibs.length > 1 ? '[' + (sibs.indexOf(el) + 1) + ']' : '';
  }

  function hasSimpleId(el) {
    return !!(el.id && !isSensitiveIdentifier(el.id) && /^[A-Za-z_][\w.-]*$/.test(el.id));
  }

  /**
   * XPath ringkas: berhenti pada leluhur ber-id, atau turun sampai /html.
   * Segmen digabung dengan satu pemisah sehingga tidak pernah menghasilkan
   * '///' ketika akar sudah berupa '//*[@id="…"]'.
   */
  function shortXPath(el) {
    var parts = [];
    var cur = el;
    var guard = 0;

    while (cur && guard < 14) {
      if (cur.tagName === 'HTML') {
        // Jalur absolut harus dimulai dari root /html agar dapat dievaluasi.
        parts.unshift('html');
        break;
      }
      if (hasSimpleId(cur)) {
        parts.unshift('//*[@id="' + cur.id + '"]');
        break;
      }
      parts.unshift(localTag(cur) + xpathIndex(cur));
      cur = cur.parentElement;
      guard++;
    }

    if (!parts.length) return '/html';
    if (parts[0].indexOf('//*') === 0) return parts.join('/');
    return '/' + parts.join('/');
  }

  /* ============================================================ atribut */

  function attributeBlock(el) {
    var lines = [];
    var seen = Object.create(null);
    var i;
    for (i = 0; i < ATTR_PRIORITY.length; i++) {
      var name = ATTR_PRIORITY[i];
      if (!el.hasAttribute(name)) continue;
      seen[name] = true;
      var safe = safeAttrValue(el, name, el.getAttribute(name));
      var raw = shortUrl(safe.replace(/\s+/g, ' ').trim());
      if (raw.length > 140) raw = raw.slice(0, 140) + '...';
      lines.push('  ' + pad(name) + ' : ' + (raw === '' ? '(kosong)' : raw));
    }
    var attrs = el.attributes;
    var dataCount = 0;
    for (i = 0; i < attrs.length && dataCount < 8; i++) {
      var attr = attrs[i];
      if (attr.name.indexOf('data-') !== 0 || seen[attr.name]) continue;
      seen[attr.name] = true;
      dataCount++;
      var val = shortUrl(safeAttrValue(el, attr.name, attr.value).replace(/\s+/g, ' '));
      if (val.length > 140) val = val.slice(0, 140) + '...';
      lines.push('  ' + pad(attr.name) + ' : ' + val);
    }
    if (!lines.length) lines.push('  (tanpa atribut)');
    return lines.join('\n');
  }

  /* URI data (gambar tertanam) bisa ratusan kilobyte dan membuat laporan
     tidak terbaca, jadi dipadatkan menjadi penanda berukuran. */
  function compactDataUri(text) {
    return String(text).replace(
      /data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g,
      function (match) {
        if (match.length <= 120) return match;
        var mime = match.slice(0, match.indexOf(','));
        return mime + ';base64,[' + match.length + ' karakter]';
      }
    );
  }

  function shortUrl(value) {
    if (!value) return value;
    if (value.length <= 220) return value;
    return compactDataUri(value);
  }

  /* Batas MAX_HTML berlaku untuk konten di luar SVG. Ikon SVG yang terbelah
     di tengah tidak dapat dipakai, jadi setiap <svg> yang dilewati sebelum
     batas itu ikut utuh selama total keluaran tidak melebihi MAX_HTML +
     MAX_SVG. SVG yang lebih besar dari MAX_SVG tetap dipotong dan diberi
     catatan tersendiri. */

  // Indeks tepat setelah </svg> yang menutup <svg> di posisi start, atau -1
  // bila tidak ada penutup. SVG bersarang dihitung.
  function svgEnd(html, start) {
    var depth = 0;
    var re = /<svg[\s>/]|<\/svg\s*>/gi;
    re.lastIndex = start;
    var m;
    while ((m = re.exec(html)) !== null) {
      if (m[0].charAt(1) === '/') {
        depth--;
        if (depth === 0) return m.index + m[0].length;
      } else {
        depth++;
      }
    }
    return -1;
  }

  // Potong HTML tanpa membelah SVG. Mengembalikan teks hasil, jumlah karakter
  // yang dipertahankan, dan panjang SVG yang dipotong karena melebihi MAX_SVG.
  function truncateHtmlKeepingSvg(html) {
    var out = '';
    var pos = 0;
    var budget = MAX_HTML;
    var maxTotal = MAX_HTML + MAX_SVG;
    var svgCut = 0;
    var re = /<svg[\s>/]/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var start = m.index;
      var chunk = html.slice(pos, start);
      if (chunk.length > budget) {
        out += chunk.slice(0, budget);
        return { text: out, kept: out.length, svgCut: svgCut };
      }
      out += chunk;
      budget -= chunk.length;
      pos = start;

      var end = svgEnd(html, start);
      if (end === -1) {
        // <svg> tanpa penutup: perlakukan sisanya sebagai konten biasa.
        out += html.slice(start, start + budget);
        return { text: out, kept: out.length, svgCut: svgCut };
      }
      var len = end - start;
      if (len > MAX_SVG) {
        out += html.slice(start, start + MAX_SVG);
        return { text: out, kept: out.length, svgCut: len };
      }
      if (out.length + len > maxTotal) {
        // SVG ini tidak muat: berhenti sebelum SVG, jangan dibelah.
        return { text: out, kept: out.length, svgCut: svgCut };
      }
      out += html.slice(start, end);
      pos = end;
      re.lastIndex = end;
    }
    out += html.slice(pos, pos + budget);
    return { text: out, kept: out.length, svgCut: svgCut };
  }

  function outerHtml(el) {
    var raw;
    try {
      // Salinan yang sudah disanitasi: nilai sensitif di subtree (termasuk
      // elemen bersarang) tidak pernah ikut diserialisasi.
      var copy = el.cloneNode(true);
      sanitizeTree(copy);
      raw = copy.outerHTML || '';
    } catch (err) {
      // Gagal membuat salinan aman (elemen di dokumen lain / sudah dilepas):
      // jangan pernah keluarkan HTML mentah.
      raw = '';
    }
    var html = compactDataUri(raw);
    if (html.length <= MAX_HTML) {
      return { text: html, truncated: false, total: html.length, raw: raw.length, kept: html.length, svgCut: 0 };
    }
    var cut = truncateHtmlKeepingSvg(html);
    var truncated = cut.kept < html.length;
    return {
      text: truncated ? cut.text + ' ...' : cut.text,
      truncated: truncated,
      total: html.length,
      raw: raw.length,
      kept: cut.kept,
      svgCut: cut.svgCut
    };
  }

  /* =============================================================== warna */

  function parseColor(value) {
    if (!value) return null;
    var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(value);
    if (!m) return null;
    var a = m[4] === undefined ? 1 : parseFloat(m[4]);
    return {
      r: Math.round(parseFloat(m[1])),
      g: Math.round(parseFloat(m[2])),
      b: Math.round(parseFloat(m[3])),
      a: Math.round(a * 1000) / 1000
    };
  }

  function byteHex(n) {
    var s = n.toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
  }

  function colorToHex(c) {
    var base = '#' + byteHex(c.r) + byteHex(c.g) + byteHex(c.b);
    if (c.a < 1) base += byteHex(Math.round(c.a * 255));
    return base;
  }

  function colorLine(label, value) {
    var c = parseColor(value);
    if (!c) return '  ' + pad(label) + ' : ' + (value || '(none)');
    var rgbForm = 'rgb(' + c.r + ', ' + c.g + ', ' + c.b + ')';
    var rgbaForm = 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + c.a + ')';
    var hex = colorToHex(c);
    var primary = c.a < 1 ? rgbaForm : rgbForm;
    var secondary = c.a < 1 ? rgbForm : rgbaForm;
    return '  ' + pad(label) + ' : ' + primary + '  |  ' + secondary + '  |  ' + hex;
  }

  /**
   * Baris border-color. Bila keempat sisi berwarna sama, satu baris seperti
   * sebelumnya. Bila berbeda, dirinci per sisi yang lebarnya > 0px supaya
   * tidak ada warna sisi yang hilang dari laporan.
   */
  function borderColorLines(s) {
    var sides = [
      ['top', s.borderTopColor, s.borderTopWidth],
      ['right', s.borderRightColor, s.borderRightWidth],
      ['bottom', s.borderBottomColor, s.borderBottomWidth],
      ['left', s.borderLeftColor, s.borderLeftWidth]
    ];
    var i;
    var uniform = true;
    for (i = 1; i < sides.length; i++) {
      if (sides[i][1] !== sides[0][1]) {
        uniform = false;
        break;
      }
    }
    if (uniform) return [colorLine('border-color', sides[0][1])];

    var perSide = [];
    for (i = 0; i < sides.length; i++) {
      var width = parseFloat(sides[i][2]) || 0;
      if (width <= 0) continue;
      perSide.push(colorLine('border-' + sides[i][0] + '-color', sides[i][1]));
    }
    // Tidak ada sisi berlebar > 0 tetapi warnanya berbeda: tetap laporkan
    // satu baris agar informasi tidak hilang.
    if (!perSide.length) return [colorLine('border-color', sides[0][1])];
    return perSide;
  }

  function colorsBlock(el) {
    var s = window.getComputedStyle(el);
    var lines = [colorLine('color', s.color), colorLine('background-color', s.backgroundColor)];
    lines = lines.concat(borderColorLines(s));

    var tag = el.tagName.toLowerCase();
    if (tag === 'svg' || (el.closest && el.closest('svg'))) {
      lines.push(colorLine('fill', s.fill));
      lines.push(colorLine('stroke', s.stroke));
    }
    return lines.join('\n');
  }

  /* ================================================================ aset */

  function serializeSvg(svg) {
    var copy;
    try {
      copy = svg.cloneNode(true);
      sanitizeTree(copy);
    } catch (err) {
      return '';
    }
    try {
      return new XMLSerializer().serializeToString(copy);
    } catch (err) {
      try {
        return copy.outerHTML || '';
      } catch (e2) {
        return '';
      }
    }
  }

  function urlsIn(value) {
    var out = [];
    if (!value || value === 'none') return out;
    var re = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
    var m;
    while ((m = re.exec(value)) !== null) {
      if (m[1]) out.push(m[1]);
    }
    return out;
  }

  function assetsBlock(el) {
    var lines = [];
    var tag = el.tagName.toLowerCase();

    // SVG: elemen itu sendiri atau leluhurnya di dalam <svg>.
    var svg = null;
    if (tag === 'svg') svg = el;
    else if (el.closest) svg = el.closest('svg');
    if (svg) {
      var code = serializeSvg(svg);
      if (code) {
        lines.push('SVG');
        // Sprite/ikon inline bisa ratusan kilobyte; batasi agar clipboard
        // tidak penuh dan tetap terbaca.
        if (code.length > MAX_SVG) {
          lines.push('  ' + code.slice(0, MAX_SVG) + ' ...');
          lines.push('  (dipotong, ' + MAX_SVG + '/' + code.length + ' karakter)');
        } else {
          lines.push('  ' + code);
        }
      }
    }

    var media = [];
    if (tag === 'img') {
      media.push(['img src', scrubUrl(el.getAttribute('src') || '')]);
      media.push(['img currentSrc', scrubUrl(el.currentSrc || '')]);
      if (el.getAttribute('srcset')) media.push(['img srcset', scrubUrl(el.getAttribute('srcset'))]);
      var picture = el.closest ? el.closest('picture') : null;
      if (picture && picture.getAttribute('media')) {
        media.push(['picture media', picture.getAttribute('media')]);
      }
    } else if (tag === 'picture') {
      var inner = el.querySelector('img');
      if (inner) {
        media.push(['picture img src', scrubUrl(inner.getAttribute('src') || '')]);
        media.push(['picture img currentSrc', scrubUrl(inner.currentSrc || '')]);
      }
    } else if (tag === 'video' || tag === 'audio' || tag === 'source') {
      media.push([tag + ' src', scrubUrl(el.getAttribute('src') || '')]);
      media.push([tag + ' currentSrc', scrubUrl(el.currentSrc || '')]);
      if (el.getAttribute('poster')) media.push(['poster', scrubUrl(el.getAttribute('poster'))]);
      if (el.getAttribute('srcset')) media.push([tag + ' srcset', scrubUrl(el.getAttribute('srcset'))]);
    }

    var bg = window.getComputedStyle(el).backgroundImage;
    var bgUrls = urlsIn(bg);
    for (var i = 0; i < bgUrls.length; i++) {
      media.push(['background-image', scrubUrl(bgUrls[i])]);
    }

    if (media.length) {
      if (lines.length) lines.push('');
      lines.push('MEDIA');
      for (var j = 0; j < media.length; j++) {
        if (!media[j][1]) continue;
        lines.push('  ' + pad(media[j][0], 20) + ' : ' + shortUrl(media[j][1]));
      }
    }

    if (!lines.length) return '';
    return lines.join('\n');
  }

  /* ========================================================== blok CSS */

  function boxValue(s, prop) {
    var t = s[prop + 'Top'];
    var r = s[prop + 'Right'];
    var b = s[prop + 'Bottom'];
    var l = s[prop + 'Left'];
    if (t === r && r === b && b === l) return t;
    if (t === b && r === l) return t + ' ' + r;
    return t + ' ' + r + ' ' + b + ' ' + l;
  }

  function borderParts(s) {
    var sides = ['Top', 'Right', 'Bottom', 'Left'];
    var widths = [];
    var styles = [];
    var colors = [];
    var i;
    for (i = 0; i < 4; i++) {
      widths.push(parseFloat(s['border' + sides[i] + 'Width']) || 0);
      styles.push(s['border' + sides[i] + 'Style']);
      colors.push(s['border' + sides[i] + 'Color']);
    }
    return { sides: sides, widths: widths, styles: styles, colors: colors };
  }

  function isUniform(list) {
    for (var i = 1; i < list.length; i++) {
      if (list[i] !== list[0]) return false;
    }
    return true;
  }

  function cssRule(el) {
    var s = window.getComputedStyle(el);
    var rows = [];
    var skip = {};

    // Properti yang relevan saja: bila tidak terpakai, jangan ditulis.
    if (s.gap === 'normal') skip.gap = true;
    if (s.gridTemplateColumns === 'none') skip['grid-template-columns'] = true;
    if (s.gridTemplateRows === 'none') skip['grid-template-rows'] = true;
    if (s.flexGrow === '0' && s.flexShrink === '1' && s.display.indexOf('flex') < 0) {
      skip['flex-grow'] = true;
      skip['flex-shrink'] = true;
    }

    var border = borderParts(s);
    var hasBorder = false;
    for (var b = 0; b < 4; b++) if (border.widths[b] > 0) hasBorder = true;

    function push(name, value) {
      if (value === undefined || value === null || value === '') return;
      if (skip[name]) return;
      rows.push((wrapSelector ? '  ' : '') + name + ': ' + value + ';');
    }

    push('display', s.display);
    push('position', s.position);
    push('width', s.width);
    push('height', s.height);
    push('margin', boxValue(s, 'margin'));
    push('padding', boxValue(s, 'padding'));
    push('gap', s.gap);
    push('font-size', s.fontSize);
    push('font-weight', s.fontWeight);
    push('line-height', s.lineHeight);
    push('font-family', s.fontFamily);
    push('color', s.color);
    push('background-color', s.backgroundColor);

    if (hasBorder) {
      if (isUniform(border.widths) && isUniform(border.styles) && isUniform(border.colors)) {
        push('border', border.widths[0] + 'px ' + border.styles[0] + ' ' + border.colors[0]);
      } else {
        for (var i = 0; i < 4; i++) {
          if (border.widths[i] <= 0) continue;
          push(
            'border-' + border.sides[i].toLowerCase(),
            border.widths[i] + 'px ' + border.styles[i] + ' ' + border.colors[i]
          );
        }
      }
    }
    push('border-radius', s.borderRadius);

    push('flex-direction', s.flexDirection);
    push('flex-wrap', s.flexWrap);
    push('justify-content', s.justifyContent);
    push('align-items', s.alignItems);
    push('flex-grow', s.flexGrow);
    push('flex-shrink', s.flexShrink);
    push('grid-template-columns', s.gridTemplateColumns);
    push('grid-template-rows', s.gridTemplateRows);

    if (!wrapSelector) return rows.join('\n');
    var selector = buildSelector(el);
    // Tanpa selector yang terbukti unik, blok CSS tidak boleh memakai selector
    // tebakan: deklarasi tetap disalin di bawah komentar.
    if (!selector) return '/* ' + selectorFailure(el) + ' */\n' + rows.join('\n');
    return selector + ' {\n' + rows.join('\n') + '\n}';
  }

  /* ==================================================== konversi Tailwind */

  // Skala spasi Tailwind (px -> nomor class).
  var SPACING = {
    '0': 0, '0.5': 2, '1': 4, '1.5': 6, '2': 8, '2.5': 10, '3': 12, '3.5': 14,
    '4': 16, '5': 20, '6': 24, '7': 28, '8': 32, '9': 36, '10': 40, '11': 44,
    '12': 48, '14': 56, '16': 64, '20': 80, '24': 96, '28': 112, '32': 128,
    '36': 144, '40': 160, '44': 176, '48': 192, '52': 208, '56': 224,
    '60': 240, '64': 256, '72': 288, '80': 320, '96': 384
  };

  var SPACING_BY_PX = {};
  (function () {
    for (var k in SPACING) {
      if (Object.prototype.hasOwnProperty.call(SPACING, k)) {
        SPACING_BY_PX[SPACING[k]] = k;
      }
    }
  })();

  // Palet warna Tailwind v3 (22 palet, shade 50 sampai 950).
  var TW_PALETTE = {
    slate: ['#f8fafc', '#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b',
            '#475569', '#334155', '#1e293b', '#0f172a', '#020617'],
    gray: ['#f9fafb', '#f3f4f6', '#e5e7eb', '#d1d5db', '#9ca3af', '#6b7280',
           '#4b5563', '#374151', '#1f2937', '#111827', '#030712'],
    zinc: ['#fafafa', '#f4f4f5', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#71717a',
           '#52525b', '#3f3f46', '#27272a', '#18181b', '#09090b'],
    neutral: ['#fafafa', '#f5f5f5', '#e5e5e5', '#d4d4d4', '#a3a3a3', '#737373',
              '#525252', '#404040', '#262626', '#171717', '#0a0a0a'],
    stone: ['#fafaf9', '#f5f5f4', '#e7e5e4', '#d6d3d1', '#a8a29e', '#78716c',
            '#57534e', '#44403c', '#292524', '#1c1917', '#0c0a09'],
    red: ['#fef2f2', '#fee2e2', '#fecaca', '#fca5a5', '#f87171', '#ef4444',
          '#dc2626', '#b91c1c', '#991b1b', '#7f1d1d', '#450a0a'],
    orange: ['#fff7ed', '#ffedd5', '#fed7aa', '#fdba74', '#fb923c', '#f97316',
             '#ea580c', '#c2410c', '#9a3412', '#7c2d12', '#431407'],
    amber: ['#fffbeb', '#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b',
            '#d97706', '#b45309', '#92400e', '#78350f', '#451a03'],
    yellow: ['#fefce8', '#fef9c3', '#fef08a', '#fde047', '#facc15', '#eab308',
             '#ca8a04', '#a16207', '#854d0e', '#713f12', '#422006'],
    lime: ['#f7fee7', '#ecfccb', '#d9f99d', '#bef264', '#a3e635', '#84cc16',
           '#65a30d', '#4d7c0f', '#3f6212', '#365314', '#1a2e05'],
    green: ['#f0fdf4', '#dcfce7', '#bbf7d0', '#86efac', '#4ade80', '#22c55e',
            '#16a34a', '#15803d', '#166534', '#14532d', '#052e16'],
    emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981',
              '#059669', '#047857', '#065f46', '#064e3b', '#022c22'],
    teal: ['#f0fdfa', '#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6',
           '#0d9488', '#0f766e', '#115e59', '#134e4a', '#042f2e'],
    cyan: ['#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4',
           '#0891b2', '#0e7490', '#155e75', '#164e63', '#083344'],
    sky: ['#f0f9ff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9',
          '#0284c7', '#0369a1', '#075985', '#0c4a6e', '#082f49'],
    blue: ['#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6',
           '#2563eb', '#1d4ed8', '#1e40af', '#1e3a8a', '#172554'],
    indigo: ['#eef2ff', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1',
             '#4f46e5', '#4338ca', '#3730a3', '#312e81', '#1e1b4b'],
    violet: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6',
             '#7c3aed', '#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'],
    purple: ['#faf5ff', '#f3e8ff', '#e9d5ff', '#d8b4fe', '#c084fc', '#a855f7',
             '#9333ea', '#7e22ce', '#6b21a8', '#581c87', '#3b0764'],
    fuchsia: ['#fdf4ff', '#fae8ff', '#f5d0fe', '#f0abfc', '#e879f9', '#d946ef',
              '#c026d3', '#a21caf', '#86198f', '#701a75', '#4a044e'],
    pink: ['#fdf2f8', '#fce7f3', '#fbcfe8', '#f9a8d4', '#f472b6', '#ec4899',
           '#db2777', '#be185d', '#9d174d', '#831843', '#500724'],
    rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e',
           '#e11d48', '#be123c', '#9f1239', '#881337', '#4c0519']
  };
  var TW_SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

  var TW_BY_HEX = { '#000000': 'black', '#ffffff': 'white' };
  (function () {
    for (var name in TW_PALETTE) {
      if (!Object.prototype.hasOwnProperty.call(TW_PALETTE, name)) continue;
      var list = TW_PALETTE[name];
      for (var i = 0; i < list.length; i++) {
        TW_BY_HEX[list[i]] = name + '-' + TW_SHADES[i];
      }
    }
  })();

  var FONT_SIZE_SCALE = {
    '12': 'text-xs', '14': 'text-sm', '16': 'text-base', '18': 'text-lg',
    '20': 'text-xl', '24': 'text-2xl', '30': 'text-3xl', '36': 'text-4xl',
    '48': 'text-5xl', '60': 'text-6xl', '72': 'text-7xl', '96': 'text-8xl',
    '128': 'text-9xl'
  };

  var RADIUS_SCALE = {
    '0': 'rounded-none', '2': 'rounded-sm', '4': 'rounded', '6': 'rounded-md',
    '8': 'rounded-lg', '12': 'rounded-xl', '16': 'rounded-2xl', '24': 'rounded-3xl'
  };

  var DISPLAY_MAP = {
    block: 'block', inline: 'inline', 'inline-block': 'inline-block',
    flex: 'flex', 'inline-flex': 'inline-flex', grid: 'grid',
    'inline-grid': 'inline-grid', none: 'hidden', contents: 'contents',
    table: 'table', 'list-item': 'list-item', 'flow-root': 'flow-root'
  };

  function pxOf(value) {
    var n = parseFloat(value);
    return isNaN(n) ? null : n;
  }

  function spacingClass(prefix, value) {
    // 'auto' harus diperiksa sebelum pxOf(): parseFloat('auto') = NaN.
    if (value === 'auto') return prefix + '-auto';
    var n = pxOf(value);
    if (n === null) return null;
    var rounded = Math.round(n);
    if (SPACING_BY_PX[rounded] !== undefined) return prefix + '-' + SPACING_BY_PX[rounded];
    if (rounded === 0) return prefix + '-0';
    return prefix + '-[' + rounded + 'px]';
  }

  function sizeClass(prefix, value) {
    if (!value || value === 'auto') return null;
    if (value === '100%') return prefix + '-full';
    var fractions = {
      '50%': prefix + '-1/2', '33.333333%': prefix + '-1/3',
      '25%': prefix + '-1/4', '20%': prefix + '-1/5',
      '66.666667%': prefix + '-2/3', '75%': prefix + '-3/4'
    };
    var n = pxOf(value);
    if (n === null) return null;
    if (value.indexOf('%') > 0) {
      for (var key in fractions) {
        if (!Object.prototype.hasOwnProperty.call(fractions, key)) continue;
        if (Math.abs(parseFloat(key) - parseFloat(value)) < 0.01) return fractions[key];
      }
      return prefix + '-[' + value + ']';
    }
    return spacingClass(prefix, value);
  }

  function colorClass(prefix, value) {
    var c = parseColor(value);
    if (!c) return null;
    if (c.a === 0) return prefix + '-transparent';
    var hex = colorToHex(c);
    // colorToHex() mengembalikan HEX huruf besar; kunci TW_BY_HEX huruf kecil.
    var name = TW_BY_HEX[hex.toLowerCase()];
    if (name) return prefix + '-' + name;
    return prefix + '-[' + hex.toLowerCase() + ']';
  }

  function fontClass(family) {
    if (!family) return null;
    var low = family.toLowerCase();
    var first = family.split(',')[0].replace(/["']/g, '').trim();
    if (low.indexOf('mono') >= 0 || low.indexOf('courier') >= 0) return 'font-mono';
    if (low.indexOf('serif') >= 0 && low.indexOf('sans') < 0) return 'font-serif';
    if (/^(system-ui|ui-sans-serif|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica|arial|sans-serif)$/i.test(first)) {
      return 'font-sans';
    }
    if (!first) return 'font-sans';
    return "font-['" + first.replace(/\s+/g, '_') + "']";
  }

  function leadingClass(lineHeight, fontSize) {
    if (lineHeight === 'normal') return null;
    var lh = pxOf(lineHeight);
    var fs = pxOf(fontSize);
    if (lh === null || fs === null || fs === 0) return null;
    var ratio = Math.round((lh / fs) * 1000) / 1000;
    var named = {
      '1': 'leading-none', '1.25': 'leading-tight', '1.375': 'leading-snug',
      '1.5': 'leading-normal', '1.625': 'leading-relaxed', '2': 'leading-loose'
    };
    if (named[String(ratio)]) return named[String(ratio)];
    return 'leading-[' + Math.round(lh) + 'px]';
  }

  function weightClass(weight) {
    var map = {
      '100': 'font-thin', '200': 'font-extralight', '300': 'font-light',
      '400': 'font-normal', '500': 'font-medium', '600': 'font-semibold',
      '700': 'font-bold', '800': 'font-extrabold', '900': 'font-black'
    };
    return map[String(weight)] || null;
  }

  function radiusClass(value) {
    if (!value) return null;
    if (value === '50%') return 'rounded-full';
    var n = pxOf(value);
    if (n === null) return null;
    if (n >= 999) return 'rounded-full';
    var rounded = String(Math.round(n));
    if (RADIUS_SCALE[rounded]) return RADIUS_SCALE[rounded];
    return 'rounded-[' + Math.round(n) + 'px]';
  }

  function borderClasses(s) {
    var out = [];
    var border = borderParts(s);
    var uniform =
      isUniform(border.widths) && isUniform(border.styles) && isUniform(border.colors);

    function widthClass(w) {
      if (w <= 0) return null;
      if (w === 1) return 'border';
      if (w === 2) return 'border-2';
      if (w === 4) return 'border-4';
      return 'border-[' + Math.round(w) + 'px]';
    }

    if (uniform) {
      if (border.widths[0] <= 0) return out;
      var wc = widthClass(border.widths[0]);
      if (wc) out.push(wc);
      if (border.styles[0] !== 'solid' && border.styles[0] !== 'none') {
        out.push('border-' + border.styles[0]);
      }
      var cc = colorClass('border', border.colors[0]);
      if (cc) out.push(cc);
      return out;
    }

    var lower = ['t', 'r', 'b', 'l'];
    for (var i = 0; i < 4; i++) {
      if (border.widths[i] <= 0) continue;
      var side = lower[i];
      if (border.widths[i] === 1) out.push('border-' + side);
      else if (border.widths[i] === 2) out.push('border-' + side + '-2');
      else if (border.widths[i] === 4) out.push('border-' + side + '-4');
      else out.push('border-' + side + '-[' + Math.round(border.widths[i]) + 'px]');
      if (border.styles[i] !== 'solid' && border.styles[i] !== 'none') {
        out.push('border-' + side + '-' + border.styles[i]);
      }
      var sc = colorClass('border-' + side, border.colors[i]);
      if (sc) out.push(sc);
    }
    return out;
  }

  function marginClasses(s) {
    var out = [];
    var t = s.marginTop, r = s.marginRight, b = s.marginBottom, l = s.marginLeft;
    if (t === r && r === b && b === l) {
      var all = spacingClass('m', t);
      if (all) out.push(all);
      return out;
    }
    if (t === b && r === l) {
      var my = spacingClass('my', t);
      var mx = spacingClass('mx', r);
      if (my) out.push(my);
      if (mx) out.push(mx);
      return out;
    }
    [['mt', t], ['mr', r], ['mb', b], ['ml', l]].forEach(function (pair) {
      var c = spacingClass(pair[0], pair[1]);
      if (c) out.push(c);
    });
    return out;
  }

  function paddingClasses(s) {
    var out = [];
    var t = s.paddingTop, r = s.paddingRight, b = s.paddingBottom, l = s.paddingLeft;
    if (t === r && r === b && b === l) {
      var all = spacingClass('p', t);
      if (all) out.push(all);
      return out;
    }
    if (t === b && r === l) {
      var py = spacingClass('py', t);
      var px = spacingClass('px', r);
      if (py) out.push(py);
      if (px) out.push(px);
      return out;
    }
    [['pt', t], ['pr', r], ['pb', b], ['pl', l]].forEach(function (pair) {
      var c = spacingClass(pair[0], pair[1]);
      if (c) out.push(c);
    });
    return out;
  }

  function gapClasses(s) {
    if (s.gap === 'normal') return [];
    if (s.rowGap === s.columnGap) {
      var one = spacingClass('gap', s.gap);
      return one ? [one] : [];
    }
    var out = [];
    var gx = spacingClass('gap-x', s.columnGap);
    var gy = spacingClass('gap-y', s.rowGap);
    if (gx) out.push(gx);
    if (gy) out.push(gy);
    return out;
  }

  /**
   * Jumlah track pada computed value grid-template-columns / -rows.
   * Tokenisasi dilakukan di level teratas (spasi di dalam fungsi tidak
   * memisahkan track), nama baris `[a]` diabaikan, dan `repeat(n, …)`
   * dihitung sebagai n track. Nilai yang tidak dapat dipetakan ke jumlah
   * track tetap (auto-fill, auto-fit, subgrid, masonry, calc()) mengembalikan
   * 0 supaya tidak ada kelas grid-cols-* yang salah.
   */
  function trackCount(value) {
    if (!value || value === 'none') return 0;

    // Nama baris tidak menambah track: `[a] 100px [b] 100px` tetap 2 track.
    var text = String(value).replace(/\[[^\]]*\]/g, ' ').trim();
    if (!text || text === 'none') return 0;

    var count = 0;
    var depth = 0;
    var token = '';
    var unknown = false;

    function flush() {
      var t = token.trim();
      token = '';
      if (!t || unknown) return;
      if (/^repeat\(/i.test(t)) {
        var rep = /^repeat\(\s*([^,]+),/.exec(t);
        var first = rep ? rep[1].trim() : '';
        if (/^\d+$/.test(first)) {
          count += parseInt(first, 10);
        } else {
          // auto-fill / auto-fit / var(): jumlah track bergantung lebar wadah.
          unknown = true;
        }
        return;
      }
      if (/^(subgrid|masonry)$/i.test(t)) {
        unknown = true;
        return;
      }
      count++;
    }

    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (ch === ' ' && depth === 0) {
        flush();
        continue;
      }
      token += ch;
    }
    flush();

    return unknown ? 0 : count;
  }

  function gridClasses(s, display) {
    var out = [];
    if (display.indexOf('grid') < 0) return out;
    var cols = trackCount(s.gridTemplateColumns);
    if (cols > 0) {
      out.push(cols <= 12 ? 'grid-cols-' + cols : 'grid-cols-[repeat(' + cols + ',minmax(0,1fr))]');
    }
    var rows = trackCount(s.gridTemplateRows);
    if (rows > 0) {
      out.push(rows <= 6 ? 'grid-rows-' + rows : 'grid-rows-[repeat(' + rows + ',minmax(0,1fr))]');
    }
    return out;
  }

  function flexClasses(s, display) {
    var out = [];
    var isFlex = display.indexOf('flex') >= 0;
    if (isFlex) {
      var dirMap = {
        row: 'flex-row', 'row-reverse': 'flex-row-reverse',
        column: 'flex-col', 'column-reverse': 'flex-col-reverse'
      };
      if (dirMap[s.flexDirection]) out.push(dirMap[s.flexDirection]);
      var wrapMap = { nowrap: 'flex-nowrap', wrap: 'flex-wrap', 'wrap-reverse': 'flex-wrap-reverse' };
      if (wrapMap[s.flexWrap]) out.push(wrapMap[s.flexWrap]);
    }
    var justifyMap = {
      'flex-start': 'justify-start', start: 'justify-start',
      'flex-end': 'justify-end', end: 'justify-end',
      center: 'justify-center', 'space-between': 'justify-between',
      'space-around': 'justify-around', 'space-evenly': 'justify-evenly',
      stretch: 'justify-stretch', normal: 'justify-normal'
    };
    if (justifyMap[s.justifyContent] && s.justifyContent !== 'normal') {
      out.push(justifyMap[s.justifyContent]);
    }
    var alignMap = {
      'flex-start': 'items-start', start: 'items-start',
      'flex-end': 'items-end', end: 'items-end',
      center: 'items-center', baseline: 'items-baseline',
      stretch: 'items-stretch'
    };
    if (alignMap[s.alignItems]) out.push(alignMap[s.alignItems]);
    if (s.flexGrow !== '0') {
      // `grow` hanya setara flex-grow: 1; nilai lain memakai arbitrary value.
      out.push(s.flexGrow === '1' ? 'grow' : 'grow-[' + s.flexGrow + ']');
    }
    if (s.flexShrink === '0') out.push('shrink-0');
    return out;
  }

  function tailwindClasses(el) {
    var s = window.getComputedStyle(el);
    var out = [];
    var display = s.display;

    if (DISPLAY_MAP[display]) out.push(DISPLAY_MAP[display]);
    else if (display) out.push('[display:' + display + ']');

    if (s.position && s.position !== 'static') out.push(s.position);

    var w = sizeClass('w', s.width);
    if (w) out.push(w);
    var h = sizeClass('h', s.height);
    if (h) out.push(h);

    out = out.concat(marginClasses(s));
    out = out.concat(paddingClasses(s));
    out = out.concat(gapClasses(s));

    var fs = pxOf(s.fontSize);
    var fsKey = String(Math.round(fs === null ? 0 : fs));
    out.push(FONT_SIZE_SCALE[fsKey] || 'text-[' + fsKey + 'px]');
    var wc = weightClass(s.fontWeight);
    if (wc) out.push(wc);
    var lc = leadingClass(s.lineHeight, s.fontSize);
    if (lc) out.push(lc);
    var fc = fontClass(s.fontFamily);
    if (fc) out.push(fc);

    var tc = colorClass('text', s.color);
    if (tc) out.push(tc);
    var bc = colorClass('bg', s.backgroundColor);
    if (bc) out.push(bc);

    out = out.concat(borderClasses(s));
    var rc = radiusClass(s.borderRadius);
    if (rc) out.push(rc);

    out = out.concat(flexClasses(s, display));
    out = out.concat(gridClasses(s, display));

    // Buang duplikat sambil mempertahankan urutan.
    var seen = {};
    var clean = [];
    for (var i = 0; i < out.length; i++) {
      if (!out[i] || seen[out[i]]) continue;
      seen[out[i]] = true;
      clean.push(out[i]);
    }
    return clean;
  }

  function tailwindBlock(el) {
    // tailwindClasses() sudah memanggil getComputedStyle sendiri; panggilan
    // ganda di sini hanya memicu style recalculation tanpa dipakai.
    var utilities = tailwindClasses(el);
    var own = redactClassValue(el.getAttribute('class')).trim();
    var lines = [];
    lines.push('  ' + pad('class bawaan', 14) + ' : ' + (own || '(tanpa class)'));
    lines.push('  ' + pad('utility', 14) + ' : ' + utilities.join(' '));
    lines.push(
      '  ' + pad('gabungan', 14) + ' : class="' +
      (own ? own + ' ' : '') + utilities.join(' ') + '"'
    );
    return lines.join('\n');
  }

  /* ==================================================== penyusunan payload */

  function identityBlock(el) {
    var rect = el.getBoundingClientRect();
    var lines = [];
    lines.push('  ' + pad('Tag') + ' : <' + tagLabel(el) + '>');
    var selector = buildSelector(el);
    lines.push('  ' + pad('Selector') + ' : ' + (selector || '(gagal: ' + selectorFailure(el) + ')'));
    lines.push('  ' + pad('XPath') + ' : ' + shortXPath(el));
    lines.push('  ' + pad('Atribut') + ' :');
    lines.push(attributeBlock(el));
    // x dan y sama-sama memakai koordinat dokumen (bukan campuran
    // viewport/dokumen) agar posisi bisa dipakai langsung tanpa koreksi.
    lines.push(
      '  ' + pad('Ukuran') + ' : ' + Math.round(rect.width) + ' x ' +
      Math.round(rect.height) + ' px   (x=' + Math.round(rect.left + window.scrollX) +
      ', y=' + Math.round(rect.top + window.scrollY) + ')'
    );
    return lines.join('\n');
  }

  function htmlBlock(el) {
    var html = outerHtml(el);
    var head;
    if (html.truncated) {
      head = 'HTML (dipotong, ' + html.kept + '/' + html.raw + ' karakter' +
        (html.kept > MAX_HTML ? ', SVG utuh' : '') + ')';
      if (html.svgCut) head += '\n(SVG dipotong, ' + MAX_SVG + '/' + html.svgCut + ' karakter)';
    } else if (html.raw !== html.text.length) {
      head = 'HTML (' + html.raw + ' karakter, data URI dipadatkan)';
    } else {
      head = 'HTML (' + html.raw + ' karakter)';
    }
    return head + '\n' + html.text;
  }

  function assetBlock(el) {
    var assets = assetsBlock(el);
    var colors = colorsBlock(el);
    var parts = [];
    if (assets) parts.push(assets);
    if (colors) {
      if (parts.length) parts.push('');
      parts.push('WARNA');
      parts.push(colors);
    }
    if (!parts.length) return '(tanpa aset atau warna pada elemen ini)';
    return parts.join('\n');
  }

  function separator() {
    return '\n----------------------------------------\n';
  }

  function buildPayload(el, requested) {
    var m = normalizeMode(requested);

    if (m === 'html') return htmlBlock(el);
    if (m === 'css') return cssRule(el);
    if (m === 'tailwind') return tailwindBlock(el);
    if (m === 'aset') return assetBlock(el);

    return [
      'IDENTITAS & LOKASI',
      identityBlock(el),
      separator() + 'CSS',
      cssRule(el),
      separator() + 'TAILWIND',
      tailwindBlock(el),
      separator() + 'ASET / WARNA',
      assetBlock(el),
      separator() + htmlBlock(el)
    ].join('\n');
  }

  function normalizeMode(value) {
    for (var i = 0; i < MODES.length; i++) {
      if (MODES[i].id === value) return value;
    }
    return DEFAULT_MODE;
  }

  function modeInfo(value) {
    var id = normalizeMode(value);
    for (var i = 0; i < MODES.length; i++) {
      if (MODES[i].id === id) return MODES[i];
    }
    return MODES[0];
  }

  /* ============================================================= clipboard */

  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('data-ic-ui', '1');
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.left = '-1000px';
    area.style.opacity = '0';
    // Dokumen XML/SVG (mis. file:// *.svg) tidak punya <body>.
    var parent = document.body || document.documentElement;
    parent.appendChild(area);
    area.select();
    var ok;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    parent.removeChild(area);
    return ok;
  }

  function copyText(text) {
    // Balasan clipboard bisa datang setelah mode dihentikan: jangan tampilkan
    // toast untuk salinan yang selesai saat mode sudah mati.
    function done(ok) {
      if (!active) return;
      showToast(ok ? 'Tersalin ke clipboard' : 'Gagal menyalin ke clipboard');
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(
        function () { done(true); },
        function () { done(fallbackCopy(text)); }
      );
      return;
    }
    done(fallbackCopy(text));
  }

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, TOAST_MS);
  }

  /* ========================================================== highlighter */

  // Saat Detektor Warna sedang memilih elemen/titik foto, mode salin menahan
  // diri agar klik & gerakan kursor menjadi milik alat warna.
  function colorPicking() {
    var cp = window.__IC_COLOR_PANEL__;
    return !!(cp && typeof cp.isPicking === 'function' && cp.isPicking());
  }

  function requestFrame(fn) {
    return typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(fn)
      : window.setTimeout(fn, 16);
  }

  function cancelFrame(id) {
    if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id);
    else window.clearTimeout(id);
  }

  function cancelPendingFrames() {
    if (paintRaf) {
      cancelFrame(paintRaf);
      paintRaf = 0;
    }
    if (moveRaf) {
      cancelFrame(moveRaf);
      moveRaf = 0;
    }
  }

  function hideOverlay() {
    hovered = null;
    pinned = false;
    overlayHidden = false;
    // Tidak ada frame atau timer yang boleh berjalan setelah sorotan dilepas.
    cancelPendingFrames();
    window.clearTimeout(copiedTimer);
    box.classList.remove('is-visible', 'is-copied');
    tip.classList.remove('is-visible');
    syncTipFoot();
  }

  /* ------------------------------------------------------- kartu hover */

  function shortText(value, max) {
    var text = String(value === undefined || value === null ? '' : value);
    return text.length > max ? text.slice(0, max - 1).replace(/\s+$/, '') + '…' : text;
  }

  /** Dua keluarga pertama saja; daftar font situs bisa puluhan nama. */
  function shortFamily(value) {
    var list = String(value || '').split(',');
    if (list.length <= 2) return list.join(',').trim();
    return list.slice(0, 2).join(',').replace(/\s+$/, '') + ', …';
  }

  /** Warna computed style ditampilkan sebagai HEX (atau rgba bila transparan). */
  function shortColor(value) {
    var c = parseColor(value);
    if (!c) return String(value || '');
    if (c.a >= 1) return ('#' + byteHex(c.r) + byteHex(c.g) + byteHex(c.b)).toLowerCase();
    return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + c.a + ')';
  }

  function isTransparent(value) {
    var c = parseColor(value);
    return !!c && c.a === 0;
  }

  function isZeroBox(s, prop) {
    return parseFloat(s[prop + 'Top']) === 0 && parseFloat(s[prop + 'Right']) === 0 &&
      parseFloat(s[prop + 'Bottom']) === 0 && parseFloat(s[prop + 'Left']) === 0;
  }

  function isZeroValue(value) {
    var parts = String(value || '').trim().split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      if (parseFloat(parts[i]) !== 0) return false;
    }
    return true;
  }

  function tipRow(name, value, swatch) {
    return { name: name, value: value, swatch: swatch || null };
  }

  function borderRows(s) {
    var parts = borderParts(s);
    var rows = [];
    var drawn = [];
    var i;
    for (i = 0; i < 4; i++) {
      var style = parts.styles[i];
      if (parts.widths[i] > 0 && style && style !== 'none' && style !== 'hidden') drawn.push(i);
    }
    if (!drawn.length) return rows;
    if (drawn.length === 4 && isUniform(parts.widths) && isUniform(parts.styles) && isUniform(parts.colors)) {
      rows.push(tipRow('border', parts.widths[0] + 'px ' + parts.styles[0] + ' ' + shortColor(parts.colors[0])));
      return rows;
    }
    for (i = 0; i < drawn.length; i++) {
      var k = drawn[i];
      rows.push(tipRow(
        'border-' + parts.sides[k].toLowerCase(),
        parts.widths[k] + 'px ' + parts.styles[k] + ' ' + shortColor(parts.colors[k])
      ));
    }
    return rows;
  }

  /**
   * Ringkasan CSS elemen untuk kartu hover: tiga bagian (Tata letak, Tipografi,
   * Kotak & efek). Properti bawaan (margin 0, border none, dsb.) dilewati agar
   * kartu tetap ringkas; nilai yang panjang dipotong.
   */
  function tipSections(el) {
    var s = window.getComputedStyle(el);
    var layout = [];
    var typo = [];
    var effects = [];
    var display = String(s.display || '');
    var isFlex = display.indexOf('flex') >= 0;
    var isGrid = display.indexOf('grid') >= 0;

    layout.push(tipRow('display', display));
    if (s.boxSizing === 'border-box') layout.push(tipRow('box-sizing', s.boxSizing));
    if (s.position && s.position !== 'static') layout.push(tipRow('position', s.position));
    if (s.zIndex && s.zIndex !== 'auto') layout.push(tipRow('z-index', s.zIndex));
    if (!isZeroBox(s, 'padding')) layout.push(tipRow('padding', boxValue(s, 'padding')));
    if (!isZeroBox(s, 'margin')) layout.push(tipRow('margin', boxValue(s, 'margin')));
    if (s.gap && s.gap !== 'normal' && !isZeroValue(s.gap)) layout.push(tipRow('gap', s.gap));
    if (isFlex) {
      if (s.flexDirection && s.flexDirection !== 'row') layout.push(tipRow('flex-direction', s.flexDirection));
      if (s.flexWrap && s.flexWrap !== 'nowrap') layout.push(tipRow('flex-wrap', s.flexWrap));
    }
    if (isFlex || isGrid) {
      if (s.justifyContent && s.justifyContent !== 'normal' && s.justifyContent !== 'flex-start') {
        layout.push(tipRow('justify-content', s.justifyContent));
      }
      if (s.alignItems && s.alignItems !== 'normal' && s.alignItems !== 'stretch') {
        layout.push(tipRow('align-items', s.alignItems));
      }
    }
    if (isGrid) {
      if (s.gridTemplateColumns && s.gridTemplateColumns !== 'none') {
        layout.push(tipRow('grid-template-columns', shortText(s.gridTemplateColumns, 56)));
      }
      if (s.gridTemplateRows && s.gridTemplateRows !== 'none') {
        layout.push(tipRow('grid-template-rows', shortText(s.gridTemplateRows, 56)));
      }
    }

    typo.push(tipRow('font-family', shortFamily(s.fontFamily)));
    typo.push(tipRow('font-size', s.fontSize));
    if (s.fontWeight && String(s.fontWeight) !== '400') typo.push(tipRow('font-weight', s.fontWeight));
    typo.push(tipRow('line-height', s.lineHeight));
    if (s.letterSpacing && s.letterSpacing !== 'normal' && !isZeroValue(s.letterSpacing)) {
      typo.push(tipRow('letter-spacing', s.letterSpacing));
    }
    if (s.textAlign && s.textAlign !== 'start') typo.push(tipRow('text-align', s.textAlign));
    if (s.textTransform && s.textTransform !== 'none') typo.push(tipRow('text-transform', s.textTransform));
    typo.push(tipRow('color', shortColor(s.color), s.color));

    if (!isTransparent(s.backgroundColor)) {
      effects.push(tipRow('background-color', shortColor(s.backgroundColor), s.backgroundColor));
    }
    if (s.backgroundImage && s.backgroundImage !== 'none') {
      effects.push(tipRow('background-image', shortText(s.backgroundImage, 48)));
    }
    effects = effects.concat(borderRows(s));
    if (s.borderRadius && !isZeroValue(s.borderRadius)) effects.push(tipRow('border-radius', s.borderRadius));
    if (s.boxShadow && s.boxShadow !== 'none') effects.push(tipRow('box-shadow', shortText(s.boxShadow, 48)));
    if (s.opacity && String(s.opacity) !== '1') effects.push(tipRow('opacity', s.opacity));

    return [
      { label: 'TATA LETAK', rows: layout.slice(0, MAX_TIP_ROWS) },
      { label: 'TIPOGRAFI', rows: typo.slice(0, MAX_TIP_ROWS) },
      { label: 'KOTAK & EFEK', rows: effects.slice(0, MAX_TIP_ROWS) }
    ];
  }

  function renderTip(el, rect) {
    var sections = tipSections(el);
    var i;
    var j;
    tipTag.textContent = tagLabel(el);
    tipSize.textContent = Math.round(rect.width) + ' × ' + Math.round(rect.height);
    tipBody.textContent = '';
    for (i = 0; i < sections.length; i++) {
      if (i > 0) child(tipBody, 'ic-tip-sep');
      child(tipBody, 'ic-tip-label', 'div', sections[i].label);
      for (j = 0; j < sections[i].rows.length; j++) {
        var item = sections[i].rows[j];
        var line = child(tipBody, 'ic-tip-row');
        child(line, 'ic-tip-name', 'span', item.name);
        var value = child(line, 'ic-tip-value', 'span');
        if (item.swatch) {
          var swatch = child(value, 'ic-tip-swatch', 'span');
          swatch.style.backgroundColor = item.swatch;
        }
        value.appendChild(document.createTextNode(item.value));
      }
    }
  }

  /**
   * Kartu diletakkan di atas elemen, lalu di bawahnya bila ruang di atas
   * tidak cukup. Bila elemen lebih besar dari ruang yang tersisa, kartu
   * diletakkan di dekat kursor. Hasil akhirnya dijepit di dalam viewport.
   */
  function placeTip(rect) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var gap = 8;
    var left = rect.left;
    var top;
    if (pointer && tw > 0 && rect.width > tw) {
      // Elemen lebar: pusatkan kartu pada kursor, tetap di dalam lebar elemen.
      left = Math.min(Math.max(pointer.x - tw / 2, rect.left), rect.right - tw);
    }
    if (rect.top - th - gap >= gap) {
      top = rect.top - th - gap;
    } else if (rect.bottom + gap + th <= vh - gap) {
      top = rect.bottom + gap;
    } else if (pointer) {
      left = pointer.x + 18;
      top = pointer.y + 18;
      if (left + tw > vw - gap) left = pointer.x - tw - 18;
      if (top + th > vh - gap) top = pointer.y - th - 18;
    } else {
      top = rect.bottom + gap;
    }
    if (left + tw > vw - gap) left = vw - tw - gap;
    if (left < gap) left = gap;
    if (top + th > vh - gap) top = vh - th - gap;
    if (top < gap) top = gap;
    tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }

  function placeBox(rect) {
    // Posisi: top/left 0 (content.css) + transform, agar tidak memicu layout.
    // Ukuran: inline style; content.css sengaja TIDAK mendeklarasikan
    // width/height pada .ic-box supaya nilai di bawah ini menang.
    box.style.transform =
      'translate(' + Math.round(rect.left) + 'px,' + Math.round(rect.top) + 'px)';
    box.style.width = Math.round(rect.width) + 'px';
    box.style.height = Math.round(rect.height) + 'px';
    box.classList.add('is-visible');
  }

  /** Gambar sorotan + kartu untuk elemen (langsung, membatalkan frame tertunda). */
  function paint(el) {
    if (paintRaf) {
      cancelFrame(paintRaf);
      paintRaf = 0;
    }
    if (!el || el.nodeType !== 1 || isUiNode(el)) {
      hideOverlay();
      return;
    }

    hovered = el;
    overlayHidden = false;
    var rect = el.getBoundingClientRect();
    placeBox(rect);

    // Selama panel utama terbuka, cukup kotak sorotan; kartu hover
    // disembunyikan supaya tidak menumpuk di atas panel.
    if (panelOpen) {
      tip.classList.remove('is-visible');
      return;
    }
    renderTip(el, rect);
    tip.classList.add('is-visible');
    placeTip(rect);
  }

  /**
   * Hover digambar paling banyak sekali per frame: target terakhir menang,
   * sehingga menyapu kursor di atas banyak elemen tidak memicu satu render
   * per event pointermove.
   */
  function schedulePaint() {
    if (paintRaf) return;
    paintRaf = requestFrame(function () {
      paintRaf = 0;
      if (!active || !hovered) return;
      if (!hovered.isConnected || colorPicking()) {
        hideOverlay();
        return;
      }
      paint(hovered);
    });
  }

  /** Scroll/resize: geser kotak dan kartu ke posisi baru tanpa render ulang. */
  function repositionOverlay() {
    // Sorotan yang sedang disembunyikan (kursor di atas panel) tidak perlu
    // digeser, dan tidak boleh muncul lagi hanya karena halaman digulir.
    if (!active || !hovered || overlayHidden) return;
    if (!hovered.isConnected || colorPicking()) {
      hideOverlay();
      return;
    }
    var rect = hovered.getBoundingClientRect();
    placeBox(rect);
    if (tip.classList.contains('is-visible')) placeTip(rect);
  }

  function scheduleReposition() {
    if (moveRaf) return;
    moveRaf = requestFrame(function () {
      moveRaf = 0;
      repositionOverlay();
    });
  }

  /* ============================================================= panel */

  function syncTipFoot() {
    var parts = ['Klik: salin ' + modeInfo(mode).label];
    parts.push(mode === 'tailwind' ? 'C: CSS' : 'T: Tailwind');
    parts.push(pinned ? 'P: lepas sematan' : 'P: sematkan');
    parts.push('Esc: berhenti');
    tipFoot.textContent = parts.join(' · ');
  }

  function syncModeUI() {
    for (var i = 0; i < modeButtons.length; i++) {
      var on = modeButtons[i].getAttribute('data-mode') === mode;
      if (on) {
        modeButtons[i].classList.add('is-active');
      } else {
        modeButtons[i].classList.remove('is-active');
      }
      modeButtons[i].setAttribute('aria-checked', on ? 'true' : 'false');
      modeButtons[i].tabIndex = on ? 0 : -1;
    }
    syncTipFoot();
  }

  function syncPanelUI() {
    startBtn.classList.toggle('is-running', active);
    startLabel.textContent = active ? 'Hentikan periksa' : 'Mulai periksa';
  }

  function setWrapSelector(value) {
    wrapSelector = !!value;
    wrapSwitch.setAttribute('aria-checked', wrapSelector ? 'true' : 'false');
  }

  function openPanel() {
    panelOpen = true;
    panel.classList.add('is-visible');
    tip.classList.remove('is-visible');
    reclampPanel();
    notifyState();
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    endDrag();
    colorOpenToken++;
    panel.classList.remove('is-visible');
    notifyState();
  }

  function togglePanel() {
    if (!panelOpen) {
      openPanel();
      return;
    }
    closePanel();
    // Panel yang baru ditutup saat mode menyala: tampilkan lagi kartu hover
    // untuk elemen yang terakhir disorot.
    if (active && hovered && hovered.isConnected && !colorPicking()) paint(hovered);
  }

  /* ------------------------------------------------- panel bisa diseret */

  /** Jepit posisi agar seluruh panel tetap berada di dalam viewport. */
  function clampPanelPosition(pos) {
    var gap = 8;
    var maxLeft = Math.max(gap, window.innerWidth - pos.width - gap);
    var maxTop = Math.max(gap, window.innerHeight - pos.height - gap);
    return {
      left: Math.round(Math.min(Math.max(pos.left, gap), maxLeft)),
      top: Math.round(Math.min(Math.max(pos.top, gap), maxTop)),
      width: pos.width,
      height: pos.height
    };
  }

  function applyPanelPosition(pos) {
    // content.css memasang top/right bawaan dengan !important, jadi posisi
    // hasil seret ditulis sebagai inline style ber-!important.
    panel.style.setProperty('left', pos.left + 'px', 'important');
    panel.style.setProperty('top', pos.top + 'px', 'important');
    panel.style.setProperty('right', 'auto', 'important');
    panelPosition = { left: pos.left, top: pos.top };
  }

  /** Jaga panel tetap di dalam viewport setelah ukuran jendela berubah. */
  function reclampPanel() {
    if (!panelPosition || !panelOpen) return;
    var rect = panel.getBoundingClientRect();
    applyPanelPosition(clampPanelPosition({
      left: panelPosition.left,
      top: panelPosition.top,
      width: rect.width,
      height: rect.height
    }));
  }

  // Seret dimulai dari kepala kartu. Pointer capture membuat pointermove tetap
  // terkirim ke kepala kartu walau kursor sudah keluar dari panel.
  function onHeadPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('button, a, input, select, textarea')) return;
    var rect = panel.getBoundingClientRect();
    drag = {
      id: e.pointerId,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      width: rect.width,
      height: rect.height
    };
    panel.classList.add('is-dragging');
    if (cardHead.setPointerCapture && e.pointerId !== undefined) {
      try {
        cardHead.setPointerCapture(e.pointerId);
      } catch (err) { /* pointer sudah dilepas */ }
    }
    e.preventDefault();
  }

  function onHeadPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    applyPanelPosition(clampPanelPosition({
      left: e.clientX - drag.dx,
      top: e.clientY - drag.dy,
      width: drag.width,
      height: drag.height
    }));
  }

  /** Akhiri sesi seret (juga dipanggil saat panel ditutup di tengah seret). */
  function endDrag() {
    if (!drag) return;
    var id = drag.id;
    drag = null;
    panel.classList.remove('is-dragging');
    if (cardHead.releasePointerCapture && id !== undefined) {
      try {
        cardHead.releasePointerCapture(id);
      } catch (err) { /* sudah dilepas */ }
    }
  }

  function onHeadPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    endDrag();
  }

  /** P: sematkan kartu pada elemen yang sedang disorot (atau lepas sematan). */
  function togglePin() {
    if (!hovered) return;
    pinned = !pinned;
    syncTipFoot();
    showToast(pinned ? 'Kartu disematkan' : 'Sematan dilepas');
  }

  function openColorDetector() {
    closePanel();
    var cp = window.__IC_COLOR_PANEL__;
    if (cp && typeof cp.open === 'function') {
      cp.open();
      return;
    }
    var token = ++colorOpenToken;
    try {
      chrome.runtime.sendMessage({ type: 'IC_COLOR_OPEN' }, function (reply) {
        void chrome.runtime.lastError;
        // Panel sudah ditutup saat balasan tiba: jangan munculkan toast.
        if (token !== colorOpenToken) return;
        if (reply && reply.ok) return;
        showToast('Detektor Warna belum siap — coba Alt+Shift+C atau muat ulang tab');
      });
    } catch (err) {
      showToast('Detektor Warna memerlukan konteks ekstensi (Alt+Shift+C)');
    }
  }

  function notify() {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i]({ active: active, mode: mode });
      } catch (err) { /* abaikan */ }
    }
  }

  function notifyState() {
    notify();
    try {
      chrome.runtime.sendMessage(
        { type: 'IC_STATE', active: active, mode: mode, panel: panelOpen },
        function () {
          void chrome.runtime.lastError;
        }
      );
    } catch (err) {
      // Berjalan di luar konteks ekstensi (mis. saat dipakai langsung di halaman).
    }
  }

  function setMode(value) {
    var next = normalizeMode(value);
    if (next === mode) {
      syncModeUI();
      return;
    }
    mode = next;
    syncModeUI();
    showToast('Mode salinan: ' + modeInfo(mode).label);
    notify();
    try {
      chrome.runtime.sendMessage(
        { type: 'IC_MODE', active: active, mode: mode, panel: panelOpen },
        function () {
          void chrome.runtime.lastError;
        }
      );
    } catch (err) { /* bukan konteks ekstensi */ }
  }

  /* ========================================================== aktivasi */

  function activate() {
    if (active) return;
    active = true;
    hovered = null;
    pinned = false;
    overlayHidden = false;
    cancelPendingFrames();
    document.documentElement.classList.add('ic-on');
    box.classList.remove('is-copied');
    syncModeUI();
    syncPanelUI();
    notifyState();
  }

  // Menghentikan mode inspeksi. Panel tidak ikut ditutup: tombol utama di
  // dalam panel ("Hentikan periksa") memang dipakai untuk berhenti.
  function deactivate() {
    if (!active) return;
    active = false;
    hideOverlay();
    document.documentElement.classList.remove('ic-on');
    toast.classList.remove('is-visible');
    window.clearTimeout(copiedTimer);
    window.clearTimeout(toastTimer);
    syncPanelUI();
    notifyState();
  }

  function toggle() {
    if (active) deactivate();
    else activate();
  }

  /* ============================================================== event */

  function onPointerMove(e) {
    if (!active) return;
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      pointer = { x: e.clientX, y: e.clientY };
    }
    if (colorPicking()) {
      // Detektor Warna sedang memilih elemen/titik: lepas sorotan mode salin
      // supaya kotak dan kartu hover tidak ikut tertangkap saat piksel dibaca.
      if (hovered) hideOverlay();
      return;
    }
    // Kartu yang disematkan tetap menunjuk elemennya walau kursor berpindah.
    if (pinned) return;
    if (e.target === hovered && !overlayHidden) return;
    if (isUiNode(e.target)) {
      // Jangan hapus target terakhir hanya karena kursor masuk ke panel.
      if (paintRaf) {
        cancelFrame(paintRaf);
        paintRaf = 0;
      }
      box.classList.remove('is-visible');
      tip.classList.remove('is-visible');
      overlayHidden = true;
      return;
    }
    hovered = e.target;
    overlayHidden = false;
    schedulePaint();
  }

  // Salin data elemen yang ditunjuk. Dipakai onClick dan sentuhan (touchend):
  // touchstart yang ditahan membuat browser tidak lagi mengirim click untuk
  // ketukan itu, sehingga salinan harus dilakukan dari touchend.
  function copyElement(el) {
    if (panelOpen) closePanel();
    if (!el || el.nodeType !== 1) return;
    hovered = el;
    paint(el);
    copyText(buildPayload(el, mode));

    box.classList.add('is-copied');
    window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(function () {
      box.classList.remove('is-copied');
    }, 420);
  }

  function onClick(e) {
    if (isScripted(e)) return;
    if (!active || colorPicking()) return;
    if (isUiNode(e.target)) return; // panel menangani kliknya sendiri.

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();

    copyElement(e.target);
  }

  function onAuxClick(e) {
    if (!active || colorPicking() || isUiNode(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  // Event yang membuat tombol atau kontrol halaman bereaksi sebelum click.
  var SWALLOW_EVENTS = ['pointerdown', 'pointerup', 'mouseup', 'touchstart', 'touchend'];

  // Event buatan skrip ini (klik kanan yang diperlakukan sebagai klik kiri)
  // diberi tanda agar tidak ditahan lagi oleh handler ekstensi.
  var scriptedEvents = [];

  function isScripted(e) {
    return scriptedEvents.indexOf(e) !== -1;
  }

  // Target sebenarnya di dalam shadow DOM; dari luar event melihat host-nya.
  function deepTarget(e) {
    var path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    return path && path.length ? path[0] : e.target;
  }

  // <select> dan input tanggal tidak membuka picker dari klik buatan.
  function openNativePicker(el, down, click) {
    if (!el || typeof el.showPicker !== 'function') return;
    if ((down && down.defaultPrevented) || click.defaultPrevented) return;
    var tag = localTag(el);
    var type = tag === 'input' ? String(el.getAttribute('type') || '').toLowerCase() : '';
    if (tag !== 'select' && !(tag === 'input' && /^(?:date|time|datetime-local|month|week|color)$/.test(type))) return;
    try {
      el.showPicker();
    } catch (err) { /* picker tidak bisa dibuka: biarkan */ }
  }

  /**
   * Perlakukan klik kanan sebagai klik kiri biasa pada elemen halaman: tombol,
   * select, dan collapse bisa dibuka tanpa menyalin. Event kanan yang asli
   * tetap ditahan; halaman menerima urutan pointer/mouse buatan.
   */
  function pressElement(el, source) {
    if (!el || el.nodeType !== 1 || typeof el.dispatchEvent !== 'function') return;
    var x = typeof source.clientX === 'number' ? source.clientX : 0;
    var y = typeof source.clientY === 'number' ? source.clientY : 0;

    function pointer(type, buttons) {
      return new window.PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, view: window,
        clientX: x, clientY: y, button: 0, buttons: buttons,
        pointerId: source.pointerId, pointerType: 'mouse', isPrimary: true
      });
    }

    function mouse(type, buttons) {
      return new window.MouseEvent(type, {
        bubbles: true, cancelable: true, composed: true, view: window,
        clientX: x, clientY: y, button: 0, buttons: buttons, detail: 1
      });
    }

    var hasPointer = typeof window.PointerEvent === 'function';
    var down = mouse('mousedown', 1);
    var click = mouse('click', 0);
    var sequence = hasPointer
      ? [pointer('pointerdown', 1), down, pointer('pointerup', 0), mouse('mouseup', 0), click]
      : [down, mouse('mouseup', 0), click];

    for (var i = 0; i < sequence.length; i++) scriptedEvents.push(sequence[i]);
    try {
      for (var j = 0; j < sequence.length; j++) {
        var ev = sequence[j];
        // Pointerdown yang dibatalkan halaman membuat browser tidak mengirim
        // mousedown/mouseup; click tetap dikirim.
        if (hasPointer && sequence[0].defaultPrevented && (ev.type === 'mousedown' || ev.type === 'mouseup')) continue;
        el.dispatchEvent(ev);
      }
    } finally {
      scriptedEvents.length = 0;
    }
    openNativePicker(el, down, click);
  }

  // Tombol kanan yang sedang ditekan di halaman (bukan di panel ekstensi).
  var rightPress = false;

  // Event di atas ditahan penuh saat mode inspeksi aktif, supaya klik untuk
  // menyalin tidak ikut memicu aksi halaman. Event di dalam UI ekstensi tetap
  // lolos agar panel bisa dipakai normal.
  function onSwallow(e) {
    if (isScripted(e)) return;
    var pressed = rightPress;
    if (e.type === 'pointerup') rightPress = false;
    if (!active || colorPicking() || isUiNode(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.type === 'touchend') {
      var touch = e.changedTouches && e.changedTouches[0];
      copyElement(touch && touch.target ? touch.target : e.target);
      return;
    }
    if (e.type === 'pointerdown') {
      if (e.button === 2) rightPress = true;
      return;
    }
    if (e.type === 'pointerup' && e.button === 2 && pressed && e.pointerType !== 'touch') {
      pressElement(deepTarget(e), e);
    }
  }

  // Menu konteks halaman tidak dibuka saat mode inspeksi aktif.
  function onContextMenu(e) {
    if (isScripted(e)) return;
    if (!active || colorPicking() || isUiNode(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  function onKeyDown(e) {
    // Pintasan harus tetap bekerja meski mode sedang mati.
    if (e.altKey && e.shiftKey && (e.code === 'KeyI' || e.key === 'I' || e.key === 'i')) {
      e.preventDefault();
      e.stopPropagation();
      togglePanel();
      return;
    }

    // Alt+Shift+C dimiliki Detektor Warna / perintah ekstensi.
    if (e.altKey && e.shiftKey && (e.code === 'KeyC' || e.key === 'C' || e.key === 'c')) return;

    if (!active) {
      // Mode mati: Escape hanya menutup panel yang terbuka.
      if (e.key === 'Escape' && panelOpen) {
        e.preventDefault();
        e.stopPropagation();
        closePanel();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (colorPicking()) return;
      // Escape di dalam Detektor Warna hanya menutup/membatalkan alat warna.
      if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-ic-color-host')) return;
      e.preventDefault();
      e.stopPropagation();
      deactivate();
      return;
    }

    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (colorPicking()) return;
    if (isEditableTarget(e.target)) return;

    var key = typeof e.key === 'string' && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key >= '1' && key <= '5') {
      e.preventDefault();
      e.stopPropagation();
      setMode(MODES[Number(key) - 1].id);
      return;
    }
    // Pintasan yang disebut di kaki kartu hover.
    if (key === 't' || key === 'c') {
      e.preventDefault();
      e.stopPropagation();
      setMode(key === 't' ? 'tailwind' : 'css');
      return;
    }
    if (key === 'p') {
      e.preventDefault();
      e.stopPropagation();
      togglePin();
    }
  }

  function isEditableTarget(node) {
    if (!node || node.nodeType !== 1) return false;
    // Event dari dalam Shadow DOM Detektor Warna ter-retarget ke host-nya;
    // angka yang diketik di kolom HEX/pencarian tidak boleh mengganti mode salin.
    if (node.hasAttribute && node.hasAttribute('data-ic-color-host')) return true;
    if (isUiNode(node)) return false;
    var tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!node.isContentEditable;
  }

  // Scroll: cukup geser sorotan (panel fixed, jadi tidak perlu dijepit ulang).
  // Tanpa sorotan aktif tidak ada frame yang dijadwalkan sama sekali.
  function onReposition() {
    if (!active || !hovered || overlayHidden) return;
    scheduleReposition();
  }

  // Resize: geser sorotan dan jepit ulang panel yang pernah diseret.
  function onResize() {
    if (active && hovered && !overlayHidden) scheduleReposition();
    reclampPanel();
  }

  // Navigasi panah di dalam radiogroup mode (roving tabindex).
  function onModeListKeyDown(e) {
    var idx = -1;
    for (var i = 0; i < modeButtons.length; i++) {
      if (modeButtons[i] === e.target || modeButtons[i] === document.activeElement) idx = i;
    }
    if (idx < 0) return;
    var next;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (idx + 1) % modeButtons.length;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (idx - 1 + modeButtons.length) % modeButtons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = modeButtons.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    var id = modeButtons[next].getAttribute('data-mode');
    setMode(id);
    modeButtons[next].focus();
  }

  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onAuxClick, true);
  document.addEventListener('mousedown', function (e) {
    if (isScripted(e)) return;
    if (active && !colorPicking() && !isUiNode(e.target)) e.preventDefault();
  }, true);
  SWALLOW_EVENTS.forEach(function (type) {
    // touchstart wajib non-pasif: listener pasif tidak bisa preventDefault.
    document.addEventListener(type, onSwallow, { capture: true, passive: false });
  });
  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('pointercancel', function () { rightPress = false; }, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onReposition, true);
  window.addEventListener('resize', onResize);
  cardHead.addEventListener('pointerdown', onHeadPointerDown);
  cardHead.addEventListener('pointermove', onHeadPointerMove);
  cardHead.addEventListener('pointerup', onHeadPointerUp);
  cardHead.addEventListener('pointercancel', onHeadPointerUp);
  cardHead.addEventListener('lostpointercapture', onHeadPointerUp);
  modeList.addEventListener('keydown', onModeListKeyDown);

  // Pesan dari service worker (klik ikon toolbar / pintasan keyboard).
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg) return;
      if (msg.type === 'IC_TOGGLE') {
        // Ikon toolbar / Alt+Shift+I membuka atau menutup panel.
        if (msg.open) openPanel();
        else closePanel();
        sendResponse({ ok: true, active: active, mode: mode, panel: panelOpen });
        return;
      }
      if (msg.type === 'IC_QUERY') {
        sendResponse({ ok: true, active: active, mode: mode, panel: panelOpen });
      }
    });
  } catch (err) {
    // Bukan konteks ekstensi.
  }

  syncModeUI();
  syncPanelUI();

  /* ============================================================ test hook */
  // Hanya dipasang bila harness uji menyetel window.__IC_TEST__ lebih dulu.
  // API publik __IC__ (dipakai halaman demo) tidak ikut melebar.
  if (window.__IC_TEST__) {
    window.__IC_TEST_HOOKS__ = {
      spacingClass: spacingClass,
      sizeClass: sizeClass,
      trackCount: trackCount,
      shortXPath: shortXPath,
      buildSelector: buildSelector,
      selectorFailure: selectorFailure,
      attributeBlock: attributeBlock,
      outerHtml: outerHtml,
      htmlBlock: htmlBlock,
      assetBlock: assetBlock,
      safeAttrValue: safeAttrValue,
      isSecretName: isSecretName,
      isSecretField: isSecretField,
      looksSecret: looksSecret,
      scrubUrl: scrubUrl,
      sanitizeTree: sanitizeTree,
      localTag: localTag,
      isUiNode: isUiNode,
      colorClass: colorClass,
      colorToHex: colorToHex,
      borderColorLines: borderColorLines,
      identityBlock: identityBlock,
      tailwindClasses: tailwindClasses,
      cssRule: cssRule,
      tipSections: tipSections,
      setWrapSelector: setWrapSelector,
      getWrapSelector: function () { return wrapSelector; },
      paint: paint,
      fallbackCopy: fallbackCopy,
      openPanel: openPanel,
      closePanel: closePanel,
      togglePanel: togglePanel,
      togglePin: togglePin,
      isPanelOpen: function () { return panelOpen; },
      isPinned: function () { return pinned; },
      getPanelPosition: function () { return panelPosition; },
      isActive: function () { return active; },
      openColorDetector: openColorDetector,
      colorPicking: colorPicking
    };
  }

  /* ================================================================= API */
  // Dipakai halaman demo agar menjalankan berkas konten yang sama persis.
  window.__IC__ = {
    modes: MODES.slice(),
    isActive: function () { return active; },
    getMode: function () { return mode; },
    setMode: setMode,
    toggle: toggle,
    activate: activate,
    deactivate: deactivate,
    togglePanel: togglePanel,
    isPanelOpen: function () { return panelOpen; },
    buildPayload: buildPayload,
    openColorDetector: openColorDetector,
    // Dipanggil Detektor Warna saat mulai memilih agar sorotan mode salin
    // langsung dilepas walau kursor tidak bergerak.
    releaseOverlay: function () {
      if (active) hideOverlay();
    },
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      return function () {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    }
  };
})();
