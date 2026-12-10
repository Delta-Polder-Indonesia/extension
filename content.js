/* Inspect Copy - content script (Manifest V3)
 *
 * Mode inspeksi klik-untuk-menyalin:
 *   1. Hover   -> kotak sorotan + tooltip <tag#id.class> beserta ukurannya.
 *   2. Panel   -> badge INSPECT: ON membuka pemilih mode salinan
 *                 (Lengkap, CSS, Tailwind, HTML, Aset/Warna), bisa juga tombol 1-5.
 *   3. Klik    -> cegah aksi bawaan, salin data sesuai mode ke clipboard.
 *   4. Escape  -> keluar dari mode inspeksi.
 *
 * Vanilla JavaScript, tanpa dependensi eksternal, tanpa emoji.
 * Antarmuka flat: border tipis, tanpa gradien, tanpa glow, tanpa bayangan.
 */

(function () {
  'use strict';

  if (window.__inspectCopyInstalled) return;
  window.__inspectCopyInstalled = true;

  var MAX_HTML = 500;
  var MAX_SVG = 2000;
  var TOAST_MS = 1500;
  // Hanya elemen UI milik ekstensi ini. Atribut halaman seperti [data-ui]
  // tidak boleh ikut dicocokkan: elemen situs akan gagal diinspeksi dan
  // kliknya tetap lolos ke handler halaman.
  var UI_SELECTOR = '[data-ic-ui],[data-ic-color-host]';

  var MODES = [
    { id: 'lengkap', label: 'Lengkap', badge: 'FUL', desc: 'Identitas, CSS, Tailwind, aset, warna, HTML' },
    { id: 'css', label: 'CSS', badge: 'CSS', desc: 'Blok CSS siap tempel dari computed style' },
    { id: 'tailwind', label: 'Tailwind', badge: 'TW', desc: 'Utility class hasil konversi computed style' },
    { id: 'html', label: 'HTML', badge: 'HTM', desc: 'outerHTML elemen, maksimum 500 karakter' },
    { id: 'aset', label: 'Aset/Warna', badge: 'AST', desc: 'Kode SVG, URL media, warna HEX dan RGB' }
  ];
  var DEFAULT_MODE = 'lengkap';

  var ATTR_PRIORITY = [
    'id', 'class', 'role', 'type', 'name', 'href', 'src', 'alt', 'title',
    'placeholder', 'value', 'for', 'target', 'rel', 'aria-label', 'data-testid'
  ];

  var active = false;
  var mode = DEFAULT_MODE;
  var hovered = null;
  var panelOpen = false;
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

  var box = make('ic-box');

  var tip = make('ic-tip');
  var tipTag = document.createElement('span');
  tipTag.className = 'ic-tip-tag';
  var tipSep = document.createElement('span');
  tipSep.className = 'ic-tip-sep';
  tipSep.textContent = '/';
  var tipSize = document.createElement('span');
  tipSize.className = 'ic-tip-size';
  var tipSep2 = document.createElement('span');
  tipSep2.className = 'ic-tip-sep';
  tipSep2.textContent = '/';
  var tipMode = document.createElement('span');
  tipMode.className = 'ic-tip-mode';
  tip.appendChild(tipTag);
  tip.appendChild(tipSep);
  tip.appendChild(tipSize);
  tip.appendChild(tipSep2);
  tip.appendChild(tipMode);

  var badge = make('ic-badge');
  badge.setAttribute('role', 'button');
  badge.setAttribute('tabindex', '0');
  badge.setAttribute('aria-expanded', 'false');
  badge.setAttribute('aria-controls', 'ic-copy-panel');
  badge.setAttribute('aria-keyshortcuts', 'Alt+Shift+I');
  badge.setAttribute('title', 'Buka lembar mode salinan (klik / Enter)');
  var dot = document.createElement('span');
  dot.className = 'ic-dot';
  var badgeState = document.createElement('span');
  badgeState.textContent = 'INSPECT: ON';
  var badgeMode = document.createElement('span');
  badgeMode.className = 'ic-badge-mode';
  var badgeHint = document.createElement('span');
  badgeHint.className = 'ic-badge-hint';
  badgeHint.textContent = 'ESC';
  badge.appendChild(dot);
  badge.appendChild(badgeState);
  badge.appendChild(badgeMode);
  badge.appendChild(badgeHint);

  var panel = make('ic-panel');
  panel.id = 'ic-copy-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Lembar mode salinan Inspect Copy');
  var panelHead = document.createElement('div');
  panelHead.className = 'ic-panel-head';
  var headTitle = document.createElement('span');
  headTitle.textContent = 'Mode salinan';
  var headHint = document.createElement('span');
  headHint.className = 'ic-panel-count';
  headHint.textContent = '01 / 05';
  panelHead.appendChild(headTitle);
  panelHead.appendChild(headHint);
  panel.appendChild(panelHead);

  // Lembar target: menunjukkan elemen yang akan disalin sebelum klik.
  var target = make('ic-target');
  var targetTop = document.createElement('div');
  targetTop.className = 'ic-target-top';
  var targetLabel = document.createElement('span');
  targetLabel.className = 'ic-target-label';
  targetLabel.textContent = 'Target';
  var targetSize = document.createElement('span');
  targetSize.className = 'ic-target-size';
  targetTop.appendChild(targetLabel);
  targetTop.appendChild(targetSize);
  var targetName = document.createElement('div');
  targetName.className = 'ic-target-name';
  target.appendChild(targetTop);
  target.appendChild(targetName);
  panel.appendChild(target);

  var modeList = make('ic-mode-list');
  modeList.setAttribute('role', 'radiogroup');
  modeList.setAttribute('aria-label', 'Format hasil salinan');
  panel.appendChild(modeList);

  var modeButtons = [];
  MODES.forEach(function (item, i) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ic-mode';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');
    btn.setAttribute('data-mode', item.id);

    var key = document.createElement('span');
    key.className = 'ic-mode-key';
    key.textContent = String(i + 1);

    var text = document.createElement('span');
    text.className = 'ic-mode-text';
    var name = document.createElement('span');
    name.className = 'ic-mode-name';
    name.textContent = item.label;
    var desc = document.createElement('span');
    desc.className = 'ic-mode-desc';
    desc.textContent = item.desc;
    text.appendChild(name);
    text.appendChild(desc);

    var code = document.createElement('span');
    code.className = 'ic-mode-code';
    code.textContent = item.badge;

    btn.appendChild(key);
    btn.appendChild(text);
    btn.appendChild(code);
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      setMode(item.id);
      if (hovered && active) paint(hovered);
    });
    modeList.appendChild(btn);
    modeButtons.push(btn);
  });

  var panelFoot = document.createElement('div');
  panelFoot.className = 'ic-panel-foot';
  var copyTargetBtn = document.createElement('button');
  copyTargetBtn.type = 'button';
  copyTargetBtn.className = 'ic-btn-primary';
  copyTargetBtn.textContent = 'Salin target';
  copyTargetBtn.disabled = true;
  copyTargetBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (!hovered || isUiNode(hovered) || !hovered.isConnected) return;
    var el = hovered;
    paint(el);
    copyText(buildPayload(el, mode));
    box.classList.add('is-copied');
    window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(function () {
      box.classList.remove('is-copied');
    }, 420);
  });
  var exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.textContent = 'Selesai · Esc';
  exitBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    deactivate();
  });
  panelFoot.appendChild(copyTargetBtn);
  panelFoot.appendChild(exitBtn);
  panel.appendChild(panelFoot);

  // Peluncur alat mandiri: tidak mengubah mode maupun format salinan.
  var toolBlock = make('ic-tool');
  var toolKicker = document.createElement('div');
  toolKicker.className = 'ic-tool-kicker';
  toolKicker.textContent = 'Alat mandiri';
  var colorBtn = document.createElement('button');
  colorBtn.type = 'button';
  colorBtn.className = 'ic-tool-btn';
  colorBtn.setAttribute('aria-keyshortcuts', 'Alt+Shift+C');
  colorBtn.setAttribute('title', 'Buka Detektor Warna (Alt+Shift+C) — berjalan terpisah dari mode salin');

  var swatches = document.createElement('span');
  swatches.className = 'ic-tool-swatches';
  swatches.setAttribute('aria-hidden', 'true');
  ['#d8380f', '#f0c020', '#2f6f4e', '#2b4c7e'].forEach(function (hex) {
    var sq = document.createElement('span');
    sq.style.backgroundColor = hex;
    swatches.appendChild(sq);
  });
  var toolText = document.createElement('span');
  toolText.className = 'ic-tool-text';
  var toolName = document.createElement('span');
  toolName.className = 'ic-tool-name';
  toolName.textContent = 'Detektor Warna';
  var toolDesc = document.createElement('span');
  toolDesc.className = 'ic-tool-desc';
  toolDesc.textContent = 'Pipet, palet & WCAG';
  toolText.appendChild(toolName);
  toolText.appendChild(toolDesc);
  var toolKey = document.createElement('kbd');
  toolKey.className = 'ic-tool-key';
  toolKey.textContent = 'Alt+Shift+C';
  colorBtn.appendChild(swatches);
  colorBtn.appendChild(toolText);
  colorBtn.appendChild(toolKey);
  colorBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    openColorDetector();
  });
  toolBlock.appendChild(toolKicker);
  toolBlock.appendChild(colorBtn);
  panel.appendChild(toolBlock);

  var toast = make('ic-toast');
  toast.setAttribute('aria-live', 'polite');
  toast.textContent = 'Tersalin ke clipboard';

  var host = document.documentElement;
  host.appendChild(box);
  host.appendChild(tip);
  host.appendChild(badge);
  host.appendChild(panel);
  host.appendChild(toast);

  /* ============================================================== utilitas */

  function isUiNode(node) {
    return !!(node && node.closest && node.closest(UI_SELECTOR));
  }

  function escId(value) {
    if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value);
    return String(value).replace(/[^\w-]/g, '\\$&');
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
      if (c && /^[A-Za-z0-9_-]+$/.test(c)) out.push(c);
    }
    return out;
  }

  function tagLabel(el) {
    var tag = localTag(el);
    var label = tag;
    if (el.id) label += '#' + el.id;
    var classes = cssClassList(el, 3);
    if (classes.length) label += '.' + classes.join('.');
    if (label.length > 64) {
      label = tag + (el.id ? '#' + el.id : '');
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

  /* ========================================================= CSS selector */

  function isUnique(path, el) {
    try {
      var list = document.querySelectorAll(path);
      return list.length === 1 && list[0] === el;
    } catch (err) {
      return false;
    }
  }

  function segmentFor(el) {
    var seg = localTag(el);
    if (el.id) return '#' + escId(el.id);
    var classes = cssClassList(el, 3);
    if (classes.length) seg += '.' + classes.map(escId).join('.');
    var sibs = sameTagSiblings(el);
    if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(el) + 1) + ')';
    return seg;
  }

  function fullChain(el) {
    var parts = [];
    var node = el;
    var depth = 0;
    while (node && depth < 14) {
      if (node.id) {
        parts.unshift('#' + escId(node.id));
        break;
      }
      var seg = localTag(node);
      var classes = cssClassList(node, 3);
      if (classes.length) seg += '.' + classes.map(escId).join('.');
      var sibs = sameTagSiblings(node);
      if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(node) + 1) + ')';
      parts.unshift(seg);
      node = node.parentElement;
      depth++;
      if (node && node.tagName === 'HTML') break;
    }
    if (!parts.length) parts.push('html');
    return parts.join(' > ');
  }

  function buildSelector(el) {
    var simple = segmentFor(el);
    var node = el.parentElement;
    var depth = 0;
    while (node && depth < 12 && node.tagName !== 'HTML') {
      simple = segmentFor(node) + ' > ' + simple;
      if (node.id) break;
      node = node.parentElement;
      depth++;
    }
    if (isUnique(simple, el)) return simple;

    var chained = fullChain(el);
    if (isUnique(chained, el)) return chained;

    var bodyFirst = 'body > ' + chained.replace(/^body\s*>\s*/, '');
    if (isUnique(bodyFirst, el)) return bodyFirst;

    return simple;
  }

  /* ================================================================ XPath */

  function xpathIndex(el) {
    var sibs = sameTagSiblings(el);
    return sibs.length > 1 ? '[' + (sibs.indexOf(el) + 1) + ']' : '';
  }

  function hasSimpleId(el) {
    return !!(el.id && /^[A-Za-z_][\w.-]*$/.test(el.id));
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
    var seen = {};
    var i;
    for (i = 0; i < ATTR_PRIORITY.length; i++) {
      var name = ATTR_PRIORITY[i];
      if (!el.hasAttribute(name)) continue;
      seen[name] = true;
      var raw = shortUrl((el.getAttribute(name) || '').replace(/\s+/g, ' ').trim());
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
      var val = String(attr.value).replace(/\s+/g, ' ');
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

  function outerHtml(el) {
    var raw;
    try {
      raw = el.outerHTML || '';
    } catch (err) {
      // Elemen di dokumen lain / sudah dilepas: perlakukan sebagai kosong.
      raw = '';
    }
    var html = compactDataUri(raw);
    if (html.length <= MAX_HTML) {
      return { text: html, truncated: false, total: html.length, raw: raw.length };
    }
    return {
      text: html.slice(0, MAX_HTML) + ' ...',
      truncated: true,
      total: html.length,
      raw: raw.length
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
    try {
      return new XMLSerializer().serializeToString(svg);
    } catch (err) {
      try {
        return svg.outerHTML;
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
      media.push(['img src', el.getAttribute('src') || '']);
      media.push(['img currentSrc', el.currentSrc || '']);
      if (el.getAttribute('srcset')) media.push(['img srcset', el.getAttribute('srcset')]);
      var picture = el.closest ? el.closest('picture') : null;
      if (picture && picture.getAttribute('media')) {
        media.push(['picture media', picture.getAttribute('media')]);
      }
    } else if (tag === 'picture') {
      var inner = el.querySelector('img');
      if (inner) {
        media.push(['picture img src', inner.getAttribute('src') || '']);
        media.push(['picture img currentSrc', inner.currentSrc || '']);
      }
    } else if (tag === 'video' || tag === 'audio' || tag === 'source') {
      media.push([tag + ' src', el.getAttribute('src') || '']);
      media.push([tag + ' currentSrc', el.currentSrc || '']);
      if (el.getAttribute('poster')) media.push(['poster', el.getAttribute('poster')]);
      if (el.getAttribute('srcset')) media.push([tag + ' srcset', el.getAttribute('srcset')]);
    }

    var bg = window.getComputedStyle(el).backgroundImage;
    var bgUrls = urlsIn(bg);
    for (var i = 0; i < bgUrls.length; i++) {
      media.push(['background-image', bgUrls[i]]);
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
      rows.push('  ' + name + ': ' + value + ';');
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

    return buildSelector(el) + ' {\n' + rows.join('\n') + '\n}';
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
    var own = (el.getAttribute('class') || '').replace(/\s+/g, ' ').trim();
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
    lines.push('  ' + pad('Selector') + ' : ' + buildSelector(el));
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
      head = 'HTML (dipotong, ' + MAX_HTML + '/' + html.raw + ' karakter)';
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
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(
        function () { showToast('Tersalin ke clipboard'); },
        function () { showToast(fallbackCopy(text) ? 'Tersalin ke clipboard' : 'Gagal menyalin ke clipboard'); }
      );
      return;
    }
    showToast(fallbackCopy(text) ? 'Tersalin ke clipboard' : 'Gagal menyalin ke clipboard');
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

  function syncTargetUI(el, rect) {
    var valid = !!(active && el && el.nodeType === 1 && el.isConnected && !isUiNode(el));
    copyTargetBtn.disabled = !valid;
    target.classList.toggle('has-target', valid);
    if (!valid) {
      targetName.textContent = 'Arahkan kursor ke elemen halaman';
      targetSize.textContent = '—';
      return;
    }
    var r = rect || el.getBoundingClientRect();
    targetName.textContent = '<' + tagLabel(el) + '>';
    targetSize.textContent = Math.round(r.width) + ' × ' + Math.round(r.height) + ' px';
  }

  function hideOverlay() {
    hovered = null;
    box.classList.remove('is-visible', 'is-copied');
    tip.classList.remove('is-visible');
    syncTargetUI(null);
  }

  function paint(el) {
    if (!el || el.nodeType !== 1 || isUiNode(el)) {
      hideOverlay();
      return;
    }

    hovered = el;
    var rect = el.getBoundingClientRect();
    var vw = window.innerWidth;

    // Posisi: top/left 0 (content.css) + transform, agar tidak memicu layout.
    // Ukuran: inline style; content.css sengaja TIDAK mendeklarasikan
    // width/height pada .ic-box supaya nilai di bawah ini menang.
    box.style.transform =
      'translate(' + Math.round(rect.left) + 'px,' + Math.round(rect.top) + 'px)';
    box.style.width = Math.round(rect.width) + 'px';
    box.style.height = Math.round(rect.height) + 'px';
    box.classList.add('is-visible');

    tipTag.textContent = '<' + tagLabel(el) + '>';
    tipSize.textContent = Math.round(rect.width) + ' x ' + Math.round(rect.height) + ' px';
    tipMode.textContent = modeInfo(mode).badge;
    tip.classList.add('is-visible');
    syncTargetUI(el, rect);

    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var left = rect.left;
    var top = rect.top - th - 8;
    if (top < 8) top = rect.bottom + 8;
    if (left + tw > vw - 8) left = vw - tw - 8;
    if (left < 8) left = 8;
    tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }

  /* ============================================================= panel */

  function twoDigit(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function syncModeUI() {
    var info = modeInfo(mode);
    badgeMode.textContent = info.badge;
    badge.setAttribute('title', 'Mode ' + info.label + ' (' + info.badge + ') — klik untuk lembar salinan');
    for (var i = 0; i < modeButtons.length; i++) {
      var on = modeButtons[i].getAttribute('data-mode') === mode;
      if (on) {
        modeButtons[i].classList.add('is-active');
        headHint.textContent = twoDigit(i + 1) + ' / ' + twoDigit(MODES.length);
      } else {
        modeButtons[i].classList.remove('is-active');
      }
      modeButtons[i].setAttribute('aria-checked', on ? 'true' : 'false');
      modeButtons[i].tabIndex = on ? 0 : -1;
    }
    tipMode.textContent = info.badge;
  }

  function openPanel() {
    panelOpen = true;
    panel.classList.add('is-visible');
    badge.setAttribute('aria-expanded', 'true');
    syncTargetUI(hovered);
  }

  function closePanel() {
    panelOpen = false;
    panel.classList.remove('is-visible');
    badge.setAttribute('aria-expanded', 'false');
  }

  function openColorDetector() {
    closePanel();
    var cp = window.__IC_COLOR_PANEL__;
    if (cp && typeof cp.open === 'function') {
      cp.open();
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: 'IC_COLOR_OPEN' }, function (reply) {
        void chrome.runtime.lastError;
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
      chrome.runtime.sendMessage({ type: 'IC_STATE', active: active, mode: mode }, function () {
        void chrome.runtime.lastError;
      });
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
      chrome.runtime.sendMessage({ type: 'IC_MODE', mode: mode }, function () {
        void chrome.runtime.lastError;
      });
    } catch (err) { /* bukan konteks ekstensi */ }
  }

  /* ========================================================== aktivasi */

  function activate() {
    if (active) return;
    active = true;
    hovered = null;
    document.documentElement.classList.add('ic-on');
    box.classList.remove('is-copied');
    badge.classList.add('is-visible');
    syncModeUI();
    syncTargetUI(null);
    notifyState();
  }

  function deactivate() {
    if (!active) return;
    active = false;
    hideOverlay();
    closePanel();
    document.documentElement.classList.remove('ic-on');
    badge.classList.remove('is-visible');
    toast.classList.remove('is-visible');
    window.clearTimeout(copiedTimer);
    notifyState();
  }

  function toggle() {
    if (active) deactivate();
    else activate();
  }

  /* ============================================================== event */

  function onPointerMove(e) {
    if (!active) return;
    if (colorPicking()) {
      // Detektor Warna sedang memilih elemen/titik: lepas sorotan mode salin
      // supaya kotak dan tooltip tidak ikut tertangkap saat piksel dibaca.
      if (hovered) hideOverlay();
      return;
    }
    if (e.target === hovered) return;
    if (isUiNode(e.target)) {
      // Jangan hapus target terakhir hanya karena kursor masuk ke lembar panel.
      box.classList.remove('is-visible');
      tip.classList.remove('is-visible');
      return;
    }
    hovered = e.target;
    paint(e.target);
  }

  function onClick(e) {
    if (!active || colorPicking()) return;
    if (isUiNode(e.target)) return; // badge dan panel menangani kliknya sendiri.

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();

    if (panelOpen) closePanel();

    var el = e.target;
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

  function onAuxClick(e) {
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
      toggle();
      return;
    }

    // Alt+Shift+C dimiliki Detektor Warna / perintah ekstensi.
    if (e.altKey && e.shiftKey && (e.code === 'KeyC' || e.key === 'C' || e.key === 'c')) return;

    if (!active) return;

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
    if (e.key >= '1' && e.key <= '5') {
      e.preventDefault();
      e.stopPropagation();
      setMode(MODES[Number(e.key) - 1].id);
      if (hovered) paint(hovered);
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

  function onReposition() {
    if (active && hovered) {
      if (!hovered.isConnected || colorPicking()) hideOverlay();
      else paint(hovered);
    }
  }

  function onBadgeClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (panelOpen) closePanel();
    else openPanel();
  }

  function onBadgeKeyDown(e) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      onBadgeClick(e);
      if (panelOpen) {
        var current = panel.querySelector('.ic-mode.is-active');
        if (current) current.focus();
      }
    }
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
    if (hovered) paint(hovered);
  }

  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onAuxClick, true);
  document.addEventListener('mousedown', function (e) {
    if (active && !colorPicking() && !isUiNode(e.target)) e.preventDefault();
  }, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onReposition, true);
  window.addEventListener('resize', onReposition, true);
  badge.addEventListener('click', onBadgeClick);
  badge.addEventListener('keydown', onBadgeKeyDown);
  modeList.addEventListener('keydown', onModeListKeyDown);

  // Pesan dari service worker (klik ikon toolbar / pintasan keyboard).
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg) return;
      if (msg.type === 'IC_TOGGLE') {
        if (msg.active) activate();
        else deactivate();
        sendResponse({ ok: true, active: active, mode: mode });
        return;
      }
      if (msg.type === 'IC_QUERY') {
        sendResponse({ ok: true, active: active, mode: mode });
      }
    });
  } catch (err) {
    // Bukan konteks ekstensi.
  }

  syncModeUI();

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
      localTag: localTag,
      isUiNode: isUiNode,
      colorClass: colorClass,
      colorToHex: colorToHex,
      borderColorLines: borderColorLines,
      identityBlock: identityBlock,
      tailwindClasses: tailwindClasses,
      paint: paint,
      fallbackCopy: fallbackCopy,
      openPanel: openPanel,
      closePanel: closePanel,
      openColorDetector: openColorDetector,
      isPanelOpen: function () { return panelOpen; },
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
