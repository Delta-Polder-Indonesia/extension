'use strict';

/**
 * Harness uji: memuat berkas ekstensi di Node (vm) dengan stub DOM kecil.
 * Tanpa dependensi — jalankan dengan `node --test` (atau `npm test`).
 *
 * Stub ini sengaja hanya implementing bagian DOM yang dipakai berkas ekstensi:
 * cukup untuk menguji fungsi murni (parser warna, trackCount, ekspor CSS,
 * pemetaan piksel) tanpa browser.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

/* ------------------------------------------------------------- selector */

// Identifier CSS: huruf/angka/-/_/non-ASCII, atau escape (\: atau \31 ).
function readIdent(s, i) {
  let out = '';
  const start = i;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      const hex = /^[0-9a-fA-F]{1,6}[ \t\n\r\f]?/.exec(s.slice(i + 1));
      if (hex) {
        const cp = parseInt(hex[0].replace(/\s+$/, ''), 16);
        out += cp === 0 || cp > 0x10ffff ? '\uFFFD' : String.fromCodePoint(cp);
        i += 1 + hex[0].length;
      } else if (i + 1 < s.length) {
        out += s[i + 1];
        i += 2;
      } else {
        return null;
      }
    } else if (/[\w\u0080-\uFFFF-]/.test(ch)) {
      out += ch;
      i++;
    } else {
      break;
    }
  }
  return i > start ? { value: out, end: i } : null;
}

// Nilai string CSS di dalam tanda kutip (selector atribut), dengan escape.
function readString(s, i) {
  const quote = s[i];
  let out = '';
  let k = i + 1;
  while (k < s.length) {
    const c = s[k];
    if (c === '\\') {
      const hex = /^[0-9a-fA-F]{1,6}[ \t\n\r\f]?/.exec(s.slice(k + 1));
      if (hex) {
        const cp = parseInt(hex[0].replace(/\s+$/, ''), 16);
        out += cp === 0 || cp > 0x10ffff ? '\uFFFD' : String.fromCodePoint(cp);
        k += 1 + hex[0].length;
      } else if (k + 1 < s.length) {
        out += s[k + 1];
        k += 2;
      } else {
        return null;
      }
    } else if (c === quote) {
      return { value: out, end: k + 1 };
    } else {
      out += c;
      k++;
    }
  }
  return null;
}

// Selector majemuk yang didukung: tag, #id, .class, :nth-of-type(n),
// :nth-child(n), [attr], [attr="nilai"] dan operator [~|^$*]=. Identifier dan
// nilai mendukung escape CSS (\: , \31 , \").
function parseCompound(text) {
  const s = String(text).trim();
  if (!s) return null;
  const out = { tag: null, id: null, classes: [], nth: null, nthChild: null, attrs: [] };
  let i = 0;
  if (s[0] === '*') {
    out.tag = '*';
    i = 1;
  } else if (/[A-Za-z_\\-]/.test(s[0] || '')) {
    const t = readIdent(s, 0);
    if (!t || /^[0-9]/.test(t.value)) return null;
    out.tag = t.value;
    i = t.end;
  }
  while (i < s.length) {
    const ch = s[i];
    if (ch === '#' || ch === '.') {
      const m = readIdent(s, i + 1);
      if (!m) return null;
      if (ch === '#') out.id = m.value;
      else out.classes.push(m.value);
      i = m.end;
    } else if (ch === ':') {
      const m = /^:(nth-of-type|nth-child)\((\d+)\)/.exec(s.slice(i));
      if (!m) return null;
      if (m[1] === 'nth-of-type') out.nth = Number(m[2]);
      else out.nthChild = Number(m[2]);
      i += m[0].length;
    } else if (ch === '[') {
      const name = readIdent(s, i + 1);
      if (!name) return null;
      let j = name.end;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === ']') {
        out.attrs.push({ name: name.value, op: null, value: null });
        i = j + 1;
        continue;
      }
      const op = /^[~|^$*]?=/.exec(s.slice(j));
      if (!op) return null;
      j += op[0].length;
      while (j < s.length && /\s/.test(s[j])) j++;
      const value = s[j] === '"' || s[j] === "'" ? readString(s, j) : readIdent(s, j);
      if (!value) return null;
      j = value.end;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] !== ']') return null;
      out.attrs.push({ name: name.value, op: op[0], value: value.value });
      i = j + 1;
    } else {
      return null;
    }
  }
  return out;
}

function matchAttr(el, a) {
  // Nama atribut HTML tidak peka huruf; SVG/MathML peka huruf.
  const name = el.namespaceURI === HTML_NS ? a.name.toLowerCase() : a.name;
  if (!el.hasAttribute(name)) return false;
  if (a.op === null) return true;
  const actual = el.getAttribute(name);
  switch (a.op) {
    case '=': return actual === a.value;
    case '~=': return actual.split(/\s+/).includes(a.value);
    case '|=': return actual === a.value || actual.indexOf(a.value + '-') === 0;
    case '^=': return a.value !== '' && actual.indexOf(a.value) === 0;
    case '$=': return a.value !== '' && actual.slice(-a.value.length) === a.value;
    case '*=': return a.value !== '' && actual.indexOf(a.value) >= 0;
    default: return false;
  }
}

function matchCompound(el, c) {
  if (!el || el.nodeType !== 1 || !c) return false;
  if (c.tag && c.tag !== '*') {
    // Di dokumen HTML, nama tag HTML tidak peka huruf; elemen non-HTML
    // (SVG/MathML) peka huruf, sama seperti mesin selector browser.
    if (el.namespaceURI === HTML_NS) {
      if (el.localName !== c.tag.toLowerCase()) return false;
    } else if (el.localName !== c.tag) {
      return false;
    }
  }
  if (c.id !== null && el.id !== c.id) return false;
  for (const cls of c.classes) {
    if (!el.classList.contains(cls)) return false;
  }
  if (c.nth !== null || c.nthChild !== null) {
    const parent = el.parentElement;
    if (c.nth !== null) {
      const sibs = parent ? parent.children.filter((x) => x.tagName === el.tagName) : [el];
      if (sibs.indexOf(el) + 1 !== c.nth) return false;
    }
    if (c.nthChild !== null) {
      const sibs = parent ? parent.children : [el];
      if (sibs.indexOf(el) + 1 !== c.nthChild) return false;
    }
  }
  for (const a of c.attrs) {
    if (!matchAttr(el, a)) return false;
  }
  return true;
}

function matchChain(el, chain) {
  let node = el;
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!matchCompound(node, chain[i])) return false;
    if (i > 0) node = node.parentElement;
  }
  return true;
}

// Pisah string pada pemisah tingkat atas (tidak di dalam [...] atau string).
function splitTopLevel(s, sep) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      cur += ch + (s[i + 1] || '');
      i++;
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '[') depth++;
    if (ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === sep) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function parseSelector(selector) {
  return splitTopLevel(String(selector), ',')
    .map((part) => splitTopLevel(part, '>').map(parseCompound))
    .filter((chain) => chain.length > 0 && chain.every(Boolean));
}

function matches(el, selector) {
  return parseSelector(selector).some((chain) => matchChain(el, chain));
}

function descendants(root, out) {
  const list = out || [];
  for (const child of root.children) {
    list.push(child);
    descendants(child, list);
  }
  return list;
}

function queryAll(root, selector) {
  const chains = parseSelector(selector);
  if (!chains.length) return [];
  return descendants(root).filter((el) => chains.some((chain) => matchChain(el, chain)));
}

function closest(el, selector) {
  const chains = parseSelector(selector).filter((chain) => chain.length === 1);
  let node = el;
  while (node && node.nodeType === 1) {
    if (chains.some((chain) => matchCompound(node, chain[0]))) return node;
    node = node.parentElement;
  }
  return null;
}

/* ----------------------------------------------------------------- node */

// classList yang mencerminkan perubahannya ke atribut class (seperti DOM).
function makeClassList(owner) {
  const list = [];
  const api = {
    add(...names) {
      for (const n of names) if (!list.includes(n)) list.push(n);
      sync();
    },
    remove(...names) {
      for (const n of names) {
        const i = list.indexOf(n);
        if (i >= 0) list.splice(i, 1);
      }
      sync();
    },
    toggle(name, force) {
      const has = list.includes(name);
      const on = force === undefined ? !has : !!force;
      if (on && !has) list.push(name);
      if (!on && has) list.splice(list.indexOf(name), 1);
      sync();
      return on;
    },
    contains(name) {
      return list.includes(name);
    },
    item(index) {
      return list[index] === undefined ? null : list[index];
    },
    reset(value) {
      list.length = 0;
      for (const n of String(value || '').split(/\s+/)) if (n && !list.includes(n)) list.push(n);
      sync();
    },
    get length() {
      return list.length;
    },
    [Symbol.iterator]() {
      return list[Symbol.iterator]();
    }
  };
  function sync() {
    for (let i = 0; i < list.length; i++) api[i] = list[i];
    for (let i = list.length; api[i] !== undefined; i++) delete api[i];
    if (owner) owner.syncClassAttribute();
  }
  return api;
}

const VOID_TAGS = {
  area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
  link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1
};

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/\u00a0/g, '&nbsp;');
}

function escapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
}

// Serialisasi HTML sederhana (cukup untuk menguji outerHTML dan sanitasi).
function serializeNode(node) {
  const tag = node.localName;
  let open = '<' + tag;
  for (const attr of node.attributes) open += ' ' + attr.name + '="' + escapeAttr(attr.value) + '"';
  if (node.namespaceURI === HTML_NS && VOID_TAGS[tag]) return open + '>';
  let inner = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 1) inner += serializeNode(child);
    else if (child.nodeType === 3) inner += escapeText(child.nodeValue);
  }
  return open + '>' + inner + '</' + tag + '>';
}

class StubElement {
  constructor(doc, tagName, namespaceURI) {
    this.ownerDocument = doc;
    this.nodeType = 1;
    this.namespaceURI = namespaceURI || HTML_NS;
    // HTML: tagName huruf besar, localName huruf kecil. SVG: keduanya
    // mempertahankan huruf seperti saat dibuat (linearGradient, clipPath).
    this.localName = this.namespaceURI === HTML_NS ? String(tagName).toLowerCase() : String(tagName);
    this.tagName = this.namespaceURI === HTML_NS ? String(tagName).toUpperCase() : String(tagName);
    // _attrs adalah sumber kebenaran; `attributes` adalah tampilan array-like
    // (seperti NamedNodeMap) yang dipakai content.js.
    this._attrs = new Map();
    this.attributes = [];
    this._syncingClass = false;
    this.classList = makeClassList(this);
    this.children = [];
    this.childNodes = [];
    this.parentElement = null;
    this.listeners = Object.create(null);
    // Prioritas (!important) dicatat terpisah, seperti CSSStyleDeclaration.
    const priorities = Object.create(null);
    this.style = {
      cssText: '',
      setProperty(name, value, priority) {
        this[name] = value;
        if (priority) priorities[name] = priority; else delete priorities[name];
      },
      getPropertyValue(name) { return this[name] === undefined ? '' : this[name]; },
      getPropertyPriority(name) { return priorities[name] || ''; },
      removeProperty(name) { delete this[name]; delete priorities[name]; }
    };
    this.computed = null;
    this.rect = null;
    this.offsetWidth = 0;
    this.offsetHeight = 0;
    this.hidden = false;
    this.disabled = false;
    this.tabIndex = -1;
    this.type = '';
    this.title = '';
    this.value = '';
    this.text = '';
    this.tainted = false;
    this._innerHTML = '';
  }

  get id() {
    return this._attrs.has('id') ? this._attrs.get('id') : '';
  }

  set id(value) {
    this.setAttribute('id', value);
  }

  get className() {
    return this.classList.length ? Array.from({ length: this.classList.length }, (_, i) => this.classList[i]).join(' ') : '';
  }

  set className(value) {
    this.setAttribute('class', value);
  }

  get textContent() {
    let out = '';
    for (const node of this.childNodes) {
      if (node.nodeType === 3) out += node.nodeValue;
      else if (node.nodeType === 1) out += node.textContent;
    }
    return out;
  }

  set textContent(value) {
    for (const child of this.childNodes) child.parentElement = null;
    this.childNodes = [];
    this.children = [];
    if (value !== '' && value !== null && value !== undefined) {
      this.appendChild(this.ownerDocument.createTextNode(String(value)));
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(value) {
    // Stub tidak mem-parse HTML: isi dianggap teks mentah.
    this._innerHTML = String(value);
    for (const child of this.childNodes) child.parentElement = null;
    this.childNodes = [];
    this.children = [];
  }

  get isConnected() {
    // Elemen di dalam shadow root terhubung bila host-nya terhubung.
    let node = this;
    while (node) {
      if (node === this.ownerDocument.documentElement) return true;
      if (node.parentElement) {
        node = node.parentElement;
      } else {
        const root = node._root;
        node = root && root.host ? root.host : null;
      }
    }
    return false;
  }

  getRootNode() {
    return this._root || this.ownerDocument;
  }

  _setAttrRaw(name, value) {
    this._attrs.set(name, value);
    const index = this.attributes.findIndex((a) => a.name === name);
    const attr = { name, value };
    if (index >= 0) this.attributes[index] = attr;
    else this.attributes.push(attr);
  }

  /** Dipanggil classList setelah berubah: tulis nilai baru ke atribut class. */
  syncClassAttribute() {
    if (this._syncingClass) return;
    this._syncingClass = true;
    try {
      this._setAttrRaw('class', this.className);
    } finally {
      this._syncingClass = false;
    }
  }

  setAttribute(name, value) {
    const text = String(value);
    this._setAttrRaw(name, text);
    if (name === 'class' && !this._syncingClass) {
      this._syncingClass = true;
      try {
        this.classList.reset(text);
      } finally {
        this._syncingClass = false;
      }
    }
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(name);
  }

  removeAttribute(name) {
    this._attrs.delete(name);
    const index = this.attributes.findIndex((a) => a.name === name);
    if (index >= 0) this.attributes.splice(index, 1);
    if (name === 'class' && !this._syncingClass) {
      this._syncingClass = true;
      try {
        this.classList.reset('');
      } finally {
        this._syncingClass = false;
      }
    }
  }

  cloneNode(deep) {
    const copy = new StubElement(this.ownerDocument, this.localName, this.namespaceURI);
    for (const attr of this.attributes) copy.setAttribute(attr.name, attr.value);
    copy.computed = this.computed;
    copy.rect = this.rect;
    if (deep) {
      for (const child of this.childNodes) {
        if (child.nodeType === 1) copy.appendChild(child.cloneNode(true));
        else if (child.nodeType === 3) copy.appendChild(this.ownerDocument.createTextNode(child.nodeValue));
      }
    }
    return copy;
  }

  get outerHTML() {
    return serializeNode(this);
  }

  appendChild(child) {
    if (child.parentElement) child.parentElement.removeChild(child);
    this.childNodes.push(child);
    if (child.nodeType === 1) this.children.push(child);
    child.parentElement = this;
    return child;
  }

  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    const index = this.childNodes.indexOf(ref);
    if (index < 0) return this.appendChild(child);
    if (child.parentElement) child.parentElement.removeChild(child);
    this.childNodes.splice(index, 0, child);
    if (child.nodeType === 1) this.children.splice(this.children.indexOf(ref), 0, child);
    child.parentElement = this;
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    const childIndex = this.children.indexOf(child);
    if (childIndex >= 0) this.children.splice(childIndex, 1);
    child.parentElement = null;
    return child;
  }

  remove() {
    if (this.parentElement) this.parentElement.removeChild(this);
  }

  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  addEventListener(type, fn, options) {
    const capture = options === true || (options && options.capture === true);
    (this.listeners[type] || (this.listeners[type] = [])).push({ fn, capture });
  }

  removeEventListener(type, fn) {
    const list = this.listeners[type];
    if (!list) return;
    const index = list.findIndex((entry) => entry.fn === fn);
    if (index >= 0) list.splice(index, 1);
  }

  /**
   * Kirim event ke elemen ini dan leluhurnya seperti DOM: capture dari
   * dokumen ke bawah, listener target, lalu bubble kembali ke dokumen.
   */
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    const chain = [];
    for (let node = this; node; node = node.parentElement) chain.unshift(node);
    const ancestors = chain.slice(0, -1);
    const doc = this.ownerDocument;
    const run = (entries) => {
      for (const entry of (entries || []).slice()) {
        if (ev.immediateStopped) return;
        entry.fn(ev);
      }
    };
    const capture = (node) => run((node.listeners[ev.type] || []).filter((e) => e.capture));
    const bubble = (node) => run((node.listeners[ev.type] || []).filter((e) => !e.capture));
    if (doc) capture(doc);
    for (const node of ancestors) capture(node);
    run(this.listeners[ev.type]);
    for (const node of ancestors.slice().reverse()) bubble(node);
    if (doc) bubble(doc);
    return !ev.defaultPrevented;
  }

  matches(selector) {
    return matches(this, selector);
  }

  closest(selector) {
    return closest(this, selector);
  }

  querySelector(selector) {
    if (this.ownerDocument.genericQueries) {
      // Mode panel warna: innerHTML tidak di-parse, jadi setiap selector
      // mengembalikan elemen stub generik (cukup untuk menguji alur UI).
      this._generic = this._generic || new Map();
      if (!this._generic.has(selector)) this._generic.set(selector, this.ownerDocument.createElement('div'));
      return this._generic.get(selector);
    }
    const found = queryAll(this, selector);
    return found.length ? found[0] : null;
  }

  querySelectorAll(selector) {
    if (this.ownerDocument.genericQueries) return [];
    return queryAll(this, selector);
  }

  getBoundingClientRect() {
    const r = this.rect || { left: 0, top: 0, width: 0, height: 0 };
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      right: r.left + r.width,
      bottom: r.top + r.height
    };
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }

  select() {
    this.selected = true;
  }

  attachShadow(init) {
    const mode = (init && init.mode) || 'open';
    const host = this;
    this._shadow = {
      mode,
      // ShadowRoot: nodeType 11 dan host pemiliknya.
      nodeType: 11,
      host,
      children: [],
      appendChild(child) {
        this.children.push(child);
        child.parentElement = null;
        child._root = this;
        return child;
      },
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      }
    };
    return this._shadow;
  }

  get shadowRoot() {
    // Shadow root tertutup tidak diekspos ke halaman (host.shadowRoot === null).
    return this._shadow && this._shadow.mode === 'open' ? this._shadow : null;
  }
}

function makeEvent(type, props) {
  return Object.assign(
    {
      type,
      target: null,
      defaultPrevented: false,
      propagationStopped: false,
      immediateStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() {
        this.propagationStopped = true;
        this.immediateStopped = true;
      }
    },
    props || {}
  );
}

// Konstruktor event buatan untuk window stub. Event yang dibuat skrip selalu
// isTrusted: false, seperti event dari dispatchEvent() di browser.
function StubMouseEvent(type, init) {
  Object.assign(this, makeEvent(type), { isTrusted: false }, init || {});
}

function StubPointerEvent(type, init) {
  Object.assign(this, makeEvent(type), { isTrusted: false, pointerId: 1, pointerType: 'mouse', isPrimary: true }, init || {});
}

/* -------------------------------------------------------------- kanvas */

// Kanvas 1x1 yang ketat: getImageData hanya menerima satu piksel yang
// disalin dengan drawImage(source, sx, sy, 1, 1, 0, 0, 1, 1) ke kanvas 1x1.
// Ini menjaga agar optimasi "baca satu piksel" tidak diam-diam berubah kembali
// menjadi kanvas berukuran penuh.
function makeFakeCanvas(doc) {
  const canvas = {
    width: 300,
    height: 150,
    drawCalls: [],
    getContext(type) {
      if (type !== '2d') return null;
      return {
        imageSmoothingEnabled: true,
        drawImage() {
          canvas.drawCalls.push(Array.prototype.slice.call(arguments));
        },
        getImageData(x, y, w, h) {
          const call = canvas.drawCalls[canvas.drawCalls.length - 1];
          if (!call || call.length !== 9) {
            throw new Error('drawImage harus memakai bentuk sumber-terpotong 9 argumen');
          }
          const source = call[0];
          const sx = call[1];
          const sy = call[2];
          const cropped =
            call[3] === 1 && call[4] === 1 && call[5] === 0 && call[6] === 0 && call[7] === 1 && call[8] === 1;
          if (canvas.width !== 1 || canvas.height !== 1 || !cropped || x !== 0 || y !== 0 || w !== 1 || h !== 1) {
            throw new Error('pembacaan harus pada kanvas 1x1 dari satu piksel sumber');
          }
          if (source && source.tainted) {
            const err = new Error('The canvas has been tainted by cross-origin data.');
            err.name = 'SecurityError';
            throw err;
          }
          if (!source || typeof source.pixelAt !== 'function') {
            throw new Error('sumber gambar tidak dikenal');
          }
          const p = source.pixelAt(sx, sy);
          return { data: [p.r, p.g, p.b, p.a === undefined ? 255 : p.a] };
        }
      };
    }
  };
  doc.createdCanvases.push(canvas);
  return canvas;
}

/* ------------------------------------------------------------- dokumen */

class StubDocument {
  constructor(options) {
    const opts = options || {};
    this.nodeType = 9;
    this.genericQueries = !!opts.genericQueries;
    this.createdCanvases = [];
    this.listeners = Object.create(null);
    this.styleSheets = [];
    this.activeElement = null;
    this.baseURI = 'https://example.test/halaman';
    this.location = { href: 'https://example.test/halaman', origin: 'https://example.test' };
    this.title = 'Halaman uji';
    this.execCommandResult = true;
    this.execCommandCalls = [];
    this.documentElement = new StubElement(this, 'html');
    this.body = new StubElement(this, 'body');
    this.documentElement.appendChild(this.body);
  }

  createElement(tag) {
    if (String(tag).toLowerCase() === 'canvas') return makeFakeCanvas(this);
    return new StubElement(this, tag);
  }

  createElementNS(ns, tag) {
    return new StubElement(this, tag, ns);
  }

  createTextNode(text) {
    return { nodeType: 3, nodeValue: String(text), parentElement: null, ownerDocument: this };
  }

  addEventListener(type, fn, options) {
    const capture = options === true || (options && options.capture === true);
    const passive = !!(options && options.passive === true);
    (this.listeners[type] || (this.listeners[type] = [])).push({ fn, capture, passive });
  }

  removeEventListener(type, fn) {
    const list = this.listeners[type];
    if (!list) return;
    const index = list.findIndex((entry) => entry.fn === fn);
    if (index >= 0) list.splice(index, 1);
  }

  /** Panggil listener dokumen untuk `type` (urutan: capture lalu bubble). */
  dispatch(type, event) {
    const ev = event || makeEvent(type);
    ev.type = type;
    const list = (this.listeners[type] || []).slice();
    const order = list.filter((e) => e.capture).concat(list.filter((e) => !e.capture));
    for (const entry of order) {
      if (ev.immediateStopped) break;
      entry.fn(ev);
    }
    return ev;
  }

  querySelector(selector) {
    const found = queryAll(this.documentElement, selector);
    return found.length ? found[0] : null;
  }

  querySelectorAll(selector) {
    return queryAll(this.documentElement, selector);
  }

  getElementsByClassName(name) {
    return descendants(this.documentElement).filter((el) => el.classList.contains(name));
  }

  execCommand(command) {
    this.execCommandCalls.push(command);
    return this.execCommandResult;
  }
}

/* --------------------------------------------------------------- style */

// Nilai computed style bawaan yang mendekati browser (nilai yang tidak
// disetel eksplisit oleh penguji).
const BASE_STYLE = {
  display: 'block',
  position: 'static',
  visibility: 'visible',
  opacity: '1',
  width: 'auto',
  height: 'auto',
  marginTop: '0px',
  marginRight: '0px',
  marginBottom: '0px',
  marginLeft: '0px',
  paddingTop: '0px',
  paddingRight: '0px',
  paddingBottom: '0px',
  paddingLeft: '0px',
  gap: 'normal',
  rowGap: 'normal',
  columnGap: 'normal',
  fontSize: '16px',
  fontWeight: '400',
  lineHeight: 'normal',
  fontFamily: 'sans-serif',
  color: 'rgb(0, 0, 0)',
  backgroundColor: 'rgba(0, 0, 0, 0)',
  backgroundImage: 'none',
  backgroundSize: 'auto',
  backgroundPosition: '0% 0%',
  backgroundRepeat: 'repeat',
  backgroundOrigin: 'padding-box',
  borderTopWidth: '0px',
  borderRightWidth: '0px',
  borderBottomWidth: '0px',
  borderLeftWidth: '0px',
  borderTopStyle: 'none',
  borderRightStyle: 'none',
  borderBottomStyle: 'none',
  borderLeftStyle: 'none',
  borderTopColor: 'rgb(0, 0, 0)',
  borderRightColor: 'rgb(0, 0, 0)',
  borderBottomColor: 'rgb(0, 0, 0)',
  borderLeftColor: 'rgb(0, 0, 0)',
  borderRadius: '0px',
  flexDirection: 'row',
  flexWrap: 'nowrap',
  justifyContent: 'normal',
  alignItems: 'normal',
  flexGrow: '0',
  flexShrink: '1',
  gridTemplateColumns: 'none',
  gridTemplateRows: 'none',
  objectFit: 'fill',
  objectPosition: '50% 50%',
  fill: 'rgb(0, 0, 0)',
  stroke: 'none'
};

/**
 * CSSStyleDeclaration sederhana untuk menguji pembacaan token :root.
 * `important` adalah daftar nama properti yang memakai !important.
 */
function makeStyleDeclaration(values, important) {
  const names = Object.keys(values);
  const priority = new Set(important || []);
  const decl = {
    length: names.length,
    getPropertyValue(name) {
      return Object.prototype.hasOwnProperty.call(values, name) ? values[name] : '';
    },
    getPropertyPriority(name) {
      return priority.has(name) ? 'important' : '';
    }
  };
  names.forEach((name, i) => {
    decl[i] = name;
  });
  return decl;
}

/** Objek aturan CSS tiruan untuk menguji walkCssRules(). */
function styleRule(selectorText, values, important) {
  return { type: 1, selectorText, style: makeStyleDeclaration(values || {}, important) };
}

/**
 * Aturan grup tiruan. `extra` meniru properti CSSOM aturan sungguhan
 * (conditionText, containerQuery, name, constructor, dan sejenisnya).
 */
function groupRule(type, cssRules, extra) {
  return Object.assign({ type, cssRules }, extra || {});
}

function importRule(styleSheet, extra) {
  const rule = Object.assign({ type: 3 }, extra || {});
  Object.defineProperty(rule, 'styleSheet', {
    enumerable: true,
    get() {
      if (typeof styleSheet === 'function') return styleSheet();
      return styleSheet;
    }
  });
  return rule;
}

/* --------------------------------------------------------------- window */

// CSS.escape sesuai algoritma CSSOM (https://drafts.csswg.org/cssom/#serialize-an-identifier).
function cssEscape(value) {
  const string = String(value);
  const length = string.length;
  let result = '';
  const firstCodeUnit = string.charCodeAt(0);
  for (let i = 0; i < length; i++) {
    const codeUnit = string.charCodeAt(i);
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

function makeFakeImageClass(resources) {
  return class FakeImage {
    constructor() {
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.complete = false;
      this.crossOrigin = null;
      this.onload = null;
      this.onerror = null;
      this.pixelAt = null;
      this.tainted = false;
      this._src = '';
    }

    get src() {
      return this._src;
    }

    set src(value) {
      this._src = String(value);
      Promise.resolve().then(() => {
        const res = resources.get(this._src);
        if (res && res.hang) return; // tidak pernah selesai: uji batas waktu / pembatalan
        if (res) {
          this.naturalWidth = res.width;
          this.naturalHeight = res.height;
          this.pixelAt = res.pixelAt || null;
          this.tainted = !!res.tainted;
          this.complete = true;
          if (typeof this.onload === 'function') this.onload();
        } else if (typeof this.onerror === 'function') {
          this.onerror();
        }
      });
    }

    decode() {
      return this.complete ? Promise.resolve() : Promise.reject(new Error('Gambar belum dimuat'));
    }
  };
}

function createWindow(doc, options) {
  const opts = options || {};
  const imageResources = new Map();
  // Frame animasi disimpan dalam antrean sinkron: uji memanggil
  // window.flushFrames() untuk menjalankan frame yang tertunda, dan
  // window.pendingFrames() untuk memastikan tidak ada frame tersisa.
  const frames = new Map();
  let frameSeq = 0;
  // Timer aktif dilacak supaya uji bisa memastikan tidak ada timer yang
  // masih berjalan setelah mode dihentikan.
  const liveTimers = new Set();
  const winListeners = Object.create(null);
  const win = {
    document: doc,
    navigator: { userAgent: 'node-test', clipboard: opts.clipboard || null },
    location: {
      href: 'https://example.test/halaman',
      origin: 'https://example.test',
      protocol: 'https:',
      host: 'example.test'
    },
    MouseEvent: StubMouseEvent,
    PointerEvent: StubPointerEvent,
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    devicePixelRatio: 1,
    isSecureContext: true,
    // Opsi noCssEscape menguji jalur fallback escId() di content.js.
    CSS: opts.noCssEscape ? undefined : { escape: cssEscape },
    // Opsi matchMedia / cssSupports meniru evaluasi kondisi @media dan
    // @supports; tanpa keduanya kondisi dianggap tidak dapat dievaluasi.
    matchMedia: opts.matchMedia,
    getComputedStyle(el) {
      if (!el || el.nodeType !== 1) return Object.assign({}, BASE_STYLE);
      const own = el.computed || {};
      const style = Object.assign({}, BASE_STYLE, own);
      // Custom property pada computed style (nilai efektif menurut kaskade).
      if (!opts.noComputedCustomProps) {
        style.getPropertyValue = (name) =>
          Object.prototype.hasOwnProperty.call(own, name) ? String(own[name]) : '';
      }
      return style;
    },
    setTimeout(fn, ms, ...args) {
      const id = setTimeout(() => {
        liveTimers.delete(id);
        fn(...args);
      }, ms);
      liveTimers.add(id);
      return id;
    },
    clearTimeout(id) {
      liveTimers.delete(id);
      clearTimeout(id);
    },
    setInterval,
    clearInterval,
    requestAnimationFrame(fn) {
      const id = ++frameSeq;
      frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
    /** Jalankan frame yang tertunda sekarang juga (frame baru tetap tertunda). */
    flushFrames() {
      const pending = Array.from(frames.values());
      frames.clear();
      for (const fn of pending) fn(Date.now());
      return pending.length;
    },
    pendingFrames() {
      return frames.size;
    },
    pendingTimers() {
      return liveTimers.size;
    },
    addEventListener(type, fn) {
      (winListeners[type] || (winListeners[type] = [])).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    /** Kirim event ke listener window (scroll / resize). */
    dispatch(type, event) {
      const list = (winListeners[type] || []).slice();
      for (const fn of list) fn(event || { type: type });
      return list.length;
    },
    Image: makeFakeImageClass(imageResources),
    Blob,
    URL,
    atob,
    btoa,
    console,
    captureBitmap: null
  };
  win.createImageBitmap = function () {
    if (!win.captureBitmap) return Promise.reject(new Error('Bitmap tangkapan belum didaftarkan'));
    return Promise.resolve(win.captureBitmap);
  };
  win.window = win;
  win.self = win;
  win.globalThis = win;
  doc.defaultView = win;
  return { win, imageResources };
}

function runScript(sandbox, file) {
  const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}

/** Muat content.js; mengembalikan hook uji, API publik, dan stub dokumen. */
function loadContent(options) {
  const opts = options || {};
  const doc = new StubDocument();
  const { win } = createWindow(doc, opts);
  if (opts.chrome) win.chrome = opts.chrome;
  win.__IC_TEST__ = true;
  const sandbox = vm.createContext(win);
  runScript(sandbox, 'content.js');
  // `repeat` memuat berkas yang sama dua kali, seperti injeksi ganda.
  if (opts.repeat) runScript(sandbox, 'content.js');
  return {
    window: sandbox,
    document: doc,
    hooks: sandbox.__IC_TEST_HOOKS__,
    api: sandbox.__IC__
  };
}

/** Muat color-data.js + color-panel.js; mengembalikan hook uji dan stub. */
function loadColorPanel(options) {
  const opts = options || {};
  const doc = new StubDocument({ genericQueries: true });
  const { win, imageResources } = createWindow(doc, opts);
  if (opts.chrome) win.chrome = opts.chrome;
  if (opts.cssSupports) {
    win.CSS = Object.assign({}, win.CSS, { supports: opts.cssSupports });
  }
  if (opts.noCssSupports) win.CSS = undefined;
  win.__IC_TEST__ = true;
  const sandbox = vm.createContext(win);
  runScript(sandbox, 'color-data.js');
  runScript(sandbox, 'color-panel.js');
  return {
    window: sandbox,
    document: doc,
    hooks: sandbox.__IC_COLOR_TEST_HOOKS__,
    api: sandbox.__IC_COLOR_PANEL__,
    images: imageResources
  };
}

function makeClock(start) {
  let now = start;
  let timerSeq = 0;
  const timers = new Map();
  class FakeDate extends Date {
    static now() {
      return now;
    }
  }
  return {
    Date: FakeDate,
    // Timer virtual: hanya berjalan saat penguji memajukan jam.
    setTimeout(fn, ms, ...args) {
      const id = ++timerSeq;
      timers.set(id, { at: now + (Number(ms) || 0), id, fn, args });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      now += ms;
      for (;;) {
        let next = null;
        for (const timer of timers.values()) {
          if (timer.at > now) continue;
          if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) next = timer;
        }
        if (!next) break;
        timers.delete(next.id);
        next.fn(...next.args);
      }
    },
    now() {
      return now;
    },
    pendingTimers() {
      return timers.size;
    }
  };
}

/** Muat background.js dengan stub chrome.* ; jam virtual untuk debounce. */
function loadBackground(options) {
  const opts = options || {};
  const clock = makeClock(opts.start || 1000000);
  const calls = { sendMessage: [], capture: [], badge: [], tabsGet: [], windowsGet: [], injected: [], css: [] };
  const listeners = {};
  const state = {
    active: opts.active !== false,
    getRejects: false,
    captureResult: 'data:image/png;base64,AAAA',
    // Jendela tab: difokuskan dan ada secara bawaan.
    focused: opts.focused !== false,
    windowRejects: false,
    windowId: 1,
    // URL tab yang dilaporkan tabs.get (undefined = tidak diketahui).
    tabUrl: undefined,
    // Urutan hasil tabs.get; entri Error berarti tab sudah tidak ada.
    tabsSequence: [],
    // Dipanggil saat tangkapan berjalan (mis. tab berganti di tengah proses).
    onCapture: null,
    capturePending: false,
    captureRejects: false,
    badgeDelay: undefined,
    // Status tiruan content.js / color-panel.js di tab.
    contentInstalled: opts.contentInstalled !== false,
    colorInstalled: opts.colorInstalled !== false,
    inspectActive: false,
    mode: 'lengkap',
    panel: false,
    colorOpen: false,
    colorBusy: false
  };

  // Balasan content script mengikuti status saat ini, seperti content.js dan
  // color-panel.js: IC_QUERY mengembalikan status aktual, IC_TOGGLE mengubahnya.
  function replyFor(msg) {
    if (msg.type === 'IC_QUERY') return { ok: true, active: state.inspectActive, mode: state.mode, panel: state.panel };
    if (msg.type === 'IC_TOGGLE') {
      state.panel = !!msg.open;
      return { ok: true, active: state.inspectActive, mode: state.mode, panel: state.panel };
    }
    if (msg.type === 'IC_COLOR_QUERY') return { ok: true, open: state.colorOpen, busy: state.colorBusy };
    if (msg.type === 'IC_COLOR_TOGGLE') {
      state.colorOpen = typeof msg.open === 'boolean' ? msg.open : !state.colorOpen;
      return { ok: true, open: state.colorOpen, busy: state.colorBusy };
    }
    return null;
  }

  const chrome = {
    runtime: {
      id: 'uji-ekstensi',
      lastError: null,
      onMessage: { addListener(fn) { listeners.message = fn; } }
    },
    action: {
      setBadgeText(o) {
        calls.badge.push(['teks', o]);
        return state.badgeDelay ? state.badgeDelay(o) : Promise.resolve();
      },
      setBadgeBackgroundColor(o) {
        calls.badge.push(['latar', o]);
        return Promise.resolve();
      },
      setBadgeTextColor(o) {
        calls.badge.push(['depan', o]);
        return Promise.resolve();
      },
      onClicked: { addListener(fn) { listeners.action = fn; } }
    },
    tabs: {
      sendMessage(tabId, msg) {
        calls.sendMessage.push(msg);
        const color = typeof msg.type === 'string' && msg.type.indexOf('IC_COLOR_') === 0;
        // Tanpa content script yang terpasang, pesan ditolak seperti di Chrome.
        if (color ? !state.colorInstalled : !state.contentInstalled) {
          return Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
        }
        return Promise.resolve(replyFor(msg));
      },
      get(tabId) {
        calls.tabsGet.push(tabId);
        if (state.tabsSequence.length) {
          const next = state.tabsSequence.shift();
          if (next instanceof Error) return Promise.reject(next);
          return Promise.resolve(Object.assign({ id: tabId }, next));
        }
        if (state.getRejects) return Promise.reject(new Error('No tab with id'));
        return Promise.resolve({ id: tabId, active: state.active, windowId: state.windowId, url: state.tabUrl });
      },
      captureVisibleTab(windowId, captureOpts) {
        calls.capture.push({ windowId, options: captureOpts });
        if (state.onCapture) state.onCapture();
        if (state.capturePending) return new Promise(() => {});
        if (state.captureRejects) return Promise.reject(new Error('Capture failed'));
        return Promise.resolve(state.captureResult);
      },
      onRemoved: { addListener(fn) { listeners.removed = fn; } },
      onUpdated: { addListener(fn) { listeners.updated = fn; } }
    },
    windows: {
      get(windowId) {
        calls.windowsGet.push(windowId);
        if (state.windowRejects) return Promise.reject(new Error('No window with id'));
        return Promise.resolve({ id: windowId, focused: state.focused });
      }
    },
    commands: {
      onCommand: { addListener(fn) { listeners.command = fn; } }
    },
    scripting: {
      executeScript(o) {
        calls.injected.push(o.files);
        if (o.files.indexOf('content.js') >= 0) state.contentInstalled = true;
        if (o.files.indexOf('color-panel.js') >= 0) state.colorInstalled = true;
        return Promise.resolve();
      },
      insertCSS(o) {
        calls.css.push(o.files);
        return Promise.resolve();
      }
    }
  };

  const sandbox = vm.createContext({
    chrome,
    console,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    Date: clock.Date
  });
  sandbox.globalThis = sandbox;
  sandbox.__IC_TEST__ = true;
  runScript(sandbox, 'background.js');
  return { window: sandbox, chrome, calls, listeners, state, clock, hooks: sandbox.__IC_TEST_HOOKS__ };
}

/** Tunggu antrean microtask (rantai async di service worker). */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

module.exports = {
  HTML_NS,
  SVG_NS,
  BASE_STYLE,
  StubElement,
  StubDocument,
  makeEvent,
  makeStyleDeclaration,
  styleRule,
  groupRule,
  importRule,
  loadContent,
  loadColorPanel,
  loadBackground,
  flush
};
