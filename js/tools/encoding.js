/**
 * EncodingTools
 * -------------
 * Encode / decode text as Base64, Base64URL, Hex, URL (percent) and HTML
 * entities. Text is always handled as UTF-8.
 */
const EncodingTools = (function () {

  const enc = new TextEncoder();
  const decUtf8 = new TextDecoder("utf-8", { fatal: true });

  function bytesToBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function base64ToBytes(text, urlSafe) {
    let s = text.replace(/\s+/g, "");
    if (urlSafe) s = s.replace(/-/g, "+").replace(/_/g, "/");
    else if (/[-_]/.test(s)) throw new Error("Berisi karakter - atau _ (Base64URL). Pilih Base64URL.");
    s = s.replace(/=+$/, "");
    if (!/^[A-Za-z0-9+/]*$/.test(s)) throw new Error("Input bukan " + (urlSafe ? "Base64URL" : "Base64") + " yang valid.");
    if (s.length % 4 === 1) throw new Error("Panjang Base64 tidak valid.");
    s += "=".repeat((4 - (s.length % 4)) % 4);
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }

  function hexToBytes(text) {
    const s = text.replace(/0x/gi, "").replace(/[\s:,-]+/g, "");
    if (!/^[0-9a-fA-F]*$/.test(s)) throw new Error("Input bukan Hex yang valid.");
    if (s.length % 2) throw new Error("Jumlah digit Hex harus genap.");
    const out = new Uint8Array(s.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }

  function utf8(bytes) {
    try {
      return decUtf8.decode(bytes);
    } catch (e) {
      throw new Error("Hasil bukan teks UTF-8 yang valid (kemungkinan data biner).");
    }
  }

  // ---- HTML entities ------------------------------------------------------

  const NAMED = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
    copy: "\u00a9", reg: "\u00ae", trade: "\u2122", hellip: "\u2026",
    mdash: "\u2014", ndash: "\u2013", lsquo: "\u2018", rsquo: "\u2019",
    ldquo: "\u201c", rdquo: "\u201d", laquo: "\u00ab", raquo: "\u00bb",
    euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2",
    deg: "\u00b0", plusmn: "\u00b1", times: "\u00d7", divide: "\u00f7",
    middot: "\u00b7", bull: "\u2022", larr: "\u2190", rarr: "\u2192",
    uarr: "\u2191", darr: "\u2193", para: "\u00b6", sect: "\u00a7"
  };

  function htmlEncode(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function htmlDecode(text) {
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (m, body) => {
      if (body[0] === "#") {
        const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return m;
        return String.fromCodePoint(code);
      }
      return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : m;
    });
  }

  // ---- Registry -----------------------------------------------------------

  const FORMATS = {
    base64: {
      label: "Base64",
      encode: (t) => bytesToBase64(enc.encode(t)),
      decode: (t) => utf8(base64ToBytes(t, false))
    },
    base64url: {
      label: "Base64URL (tanpa padding)",
      encode: (t) => bytesToBase64(enc.encode(t)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
      decode: (t) => utf8(base64ToBytes(t, true))
    },
    hex: {
      label: "Hex",
      encode: (t) => bytesToHex(enc.encode(t)),
      decode: (t) => utf8(hexToBytes(t))
    },
    url: {
      label: "URL (percent-encoding)",
      encode: (t) => encodeURIComponent(t),
      decode: (t) => {
        try { return decodeURIComponent(t); }
        catch (e) { throw new Error("Escape persen (%XX) tidak valid."); }
      }
    },
    urlform: {
      label: "URL form (spasi = +)",
      encode: (t) => encodeURIComponent(t).replace(/%20/g, "+"),
      decode: (t) => {
        try { return decodeURIComponent(t.replace(/\+/g, " ")); }
        catch (e) { throw new Error("Escape persen (%XX) tidak valid."); }
      }
    },
    html: {
      label: "HTML entity",
      encode: htmlEncode,
      decode: htmlDecode
    }
  };

  function run(formatId, direction, text) {
    const f = FORMATS[formatId];
    if (!f) throw new Error("Format tidak dikenal.");
    if (!text) throw new Error("Input kosong.");
    return direction === "encode" ? f.encode(text) : f.decode(text);
  }

  return { FORMATS, run, bytesToBase64, base64ToBytes, bytesToHex, hexToBytes };
})();

if (typeof module !== "undefined" && module.exports) module.exports = EncodingTools;
