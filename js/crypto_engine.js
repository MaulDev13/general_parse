/**
 * CryptoEngine
 * ------------
 * Password-based authenticated encryption (AEAD) with several algorithms,
 * plus hashing / HMAC. No server involved; everything runs in the browser.
 *
 * Needs the vendored `Noble` bundle (vendor/noble/noble.min.js) for AES-GCM,
 * ChaCha20-Poly1305, XChaCha20-Poly1305, AES block, hashes and HMAC.
 * AES-CCM and Ascon-AEAD128 are implemented here.
 *
 * Encrypted message layout (then Base64):
 *     algorithm id (1) | salt (16) | nonce (N) | ciphertext | tag
 * The algorithm id is also passed as associated data, so it can't be
 * swapped without failing authentication. The key comes from the password
 * via PBKDF2-HMAC-SHA256.
 */
const CryptoEngine = (function () {

  const SALT_BYTES = 16;
  const PBKDF2_ITERATIONS = 310000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  // ---------------------------------------------------------------------
  // Byte helpers
  // ---------------------------------------------------------------------

  function concat() {
    let n = 0;
    for (const a of arguments) n += a.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const a of arguments) { out.set(a, o); o += a.length; }
    return out;
  }

  function toBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function fromBase64(text) {
    let bin;
    try {
      bin = atob(text.replace(/\s+/g, ""));
    } catch (e) {
      throw new Error("Input bukan Base64 yang valid.");
    }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function toHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }

  function randomBytes(n) {
    return crypto.getRandomValues(new Uint8Array(n));
  }

  function ctEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  // ---------------------------------------------------------------------
  // AES-CCM (NIST SP 800-38C / RFC 3610), built on the AES block cipher.
  // `L` is the length-field size (nonce = 15 - L bytes), `M` the tag size.
  // ---------------------------------------------------------------------

  function ccm(key, nonce, aad, M, L) {
    if (nonce.length !== 15 - L) throw new Error("Nonce CCM harus " + (15 - L) + " byte.");
    aad = aad || new Uint8Array(0);
    // noble cipher instances are single-use, so create one per block.
    const block = (b) => Noble.ecb(key, { disablePadding: true }).encrypt(b);

    function counterBlock(i) {
      const a = new Uint8Array(16);
      a[0] = L - 1;
      a.set(nonce, 1);
      for (let k = 0, v = i; k < L; k++, v = Math.floor(v / 256)) a[15 - k] = v % 256;
      return a;
    }

    function keystream(len, startCounter) {
      const out = new Uint8Array(Math.ceil(len / 16) * 16);
      for (let i = 0; i * 16 < len; i++) out.set(block(counterBlock(startCounter + i)), i * 16);
      return out.subarray(0, len);
    }

    function mac(msg) {
      const b0 = new Uint8Array(16);
      b0[0] = (aad.length ? 64 : 0) | (((M - 2) / 2) << 3) | (L - 1);
      b0.set(nonce, 1);
      for (let k = 0, v = msg.length; k < L; k++, v = Math.floor(v / 256)) b0[15 - k] = v % 256;

      let header = new Uint8Array(0);
      if (aad.length) {
        if (aad.length >= 0xff00) throw new Error("AAD CCM terlalu panjang.");
        header = concat(new Uint8Array([aad.length >> 8, aad.length & 255]), aad);
      }
      const pad = (a) => concat(a, new Uint8Array((16 - (a.length % 16)) % 16));
      const data = concat(b0, pad(header), pad(msg));

      let x = new Uint8Array(16);
      for (let i = 0; i < data.length; i += 16) {
        const t = new Uint8Array(16);
        for (let k = 0; k < 16; k++) t[k] = x[k] ^ data[i + k];
        x = block(t);
      }
      return x.subarray(0, M);
    }

    function xorInto(a, b) {
      const out = new Uint8Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
      return out;
    }

    return {
      encrypt(plain) {
        if (plain.length >= Math.pow(2, 8 * L)) throw new Error("Pesan terlalu panjang untuk CCM.");
        const tag = xorInto(mac(plain), keystream(M, 0));
        const cipher = xorInto(plain, keystream(plain.length, 1));
        return concat(cipher, tag);
      },
      decrypt(data) {
        if (data.length < M) throw new Error("Data terlalu pendek.");
        const cipher = data.subarray(0, data.length - M);
        const tag = data.subarray(data.length - M);
        const plain = xorInto(cipher, keystream(cipher.length, 1));
        const expected = xorInto(mac(plain), keystream(M, 0));
        if (!ctEqual(tag, expected)) throw new Error("Tag tidak cocok.");
        return plain;
      }
    };
  }

  // ---------------------------------------------------------------------
  // Ascon-AEAD128 (NIST SP 800-232). 320-bit state, 16-byte rate,
  // little-endian words.
  // ---------------------------------------------------------------------

  const M64 = (1n << 64n) - 1n;
  const ror = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
  const ROUND_CONSTANTS = [0xf0n, 0xe1n, 0xd2n, 0xc3n, 0xb4n, 0xa5n, 0x96n, 0x87n, 0x78n, 0x69n, 0x5an, 0x4bn];

  function asconPermute(s, rounds) {
    for (let r = 12 - rounds; r < 12; r++) {
      s[2] ^= ROUND_CONSTANTS[r];

      // substitution layer
      s[0] ^= s[4]; s[4] ^= s[3]; s[2] ^= s[1];
      const t = s.map((x, i) => (~x & M64) & s[(i + 1) % 5]);
      for (let i = 0; i < 5; i++) s[i] ^= t[(i + 1) % 5];
      s[1] ^= s[0]; s[0] ^= s[4]; s[3] ^= s[2]; s[2] = ~s[2] & M64;

      // linear diffusion layer
      s[0] ^= ror(s[0], 19) ^ ror(s[0], 28);
      s[1] ^= ror(s[1], 61) ^ ror(s[1], 39);
      s[2] ^= ror(s[2], 1) ^ ror(s[2], 6);
      s[3] ^= ror(s[3], 10) ^ ror(s[3], 17);
      s[4] ^= ror(s[4], 7) ^ ror(s[4], 41);
    }
  }

  function loadLE(bytes, offset, len) {
    let v = 0n;
    for (let i = len - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[offset + i]);
    return v;
  }

  function storeLE(v, out, offset, len) {
    for (let i = 0; i < len; i++) { out[offset + i] = Number(v & 0xffn); v >>= 8n; }
  }

  function asconAead128(key, nonce, aad) {
    if (key.length !== 16) throw new Error("Kunci Ascon harus 16 byte.");
    if (nonce.length !== 16) throw new Error("Nonce Ascon harus 16 byte.");
    aad = aad || new Uint8Array(0);

    const K0 = loadLE(key, 0, 8), K1 = loadLE(key, 8, 8);

    // Absorbs `data` into the two rate words using the 10* padding rule.
    function absorbAd(s) {
      let i = 0;
      for (; i + 16 <= aad.length; i += 16) {
        s[0] ^= loadLE(aad, i, 8);
        s[1] ^= loadLE(aad, i + 8, 8);
        asconPermute(s, 8);
      }
      const rem = aad.length - i;
      const last = new Uint8Array(16);
      last.set(aad.subarray(i));
      last[rem] = 0x01;
      s[0] ^= loadLE(last, 0, 8);
      s[1] ^= loadLE(last, 8, 8);
      asconPermute(s, 8);
    }

    function init() {
      const s = [0x00001000808c0001n, K0, K1, loadLE(nonce, 0, 8), loadLE(nonce, 8, 8)];
      asconPermute(s, 12);
      s[3] ^= K0; s[4] ^= K1;
      if (aad.length) absorbAd(s);
      s[4] ^= 1n << 63n; // domain separation
      return s;
    }

    function finalize(s) {
      s[2] ^= K0; s[3] ^= K1;
      asconPermute(s, 12);
      s[3] ^= K0; s[4] ^= K1;
      const tag = new Uint8Array(16);
      storeLE(s[3], tag, 0, 8);
      storeLE(s[4], tag, 8, 8);
      return tag;
    }

    return {
      encrypt(plain) {
        const s = init();
        const out = new Uint8Array(plain.length);
        let i = 0;
        for (; i + 16 <= plain.length; i += 16) {
          s[0] ^= loadLE(plain, i, 8);
          s[1] ^= loadLE(plain, i + 8, 8);
          storeLE(s[0], out, i, 8);
          storeLE(s[1], out, i + 8, 8);
          asconPermute(s, 8);
        }
        const rem = plain.length - i;
        const last = new Uint8Array(16);
        last.set(plain.subarray(i));
        last[rem] = 0x01;
        s[0] ^= loadLE(last, 0, 8);
        s[1] ^= loadLE(last, 8, 8);
        const ks = new Uint8Array(16);
        storeLE(s[0], ks, 0, 8);
        storeLE(s[1], ks, 8, 8);
        out.set(ks.subarray(0, rem), i);
        return concat(out, finalize(s));
      },
      decrypt(data) {
        if (data.length < 16) throw new Error("Data terlalu pendek.");
        const cipher = data.subarray(0, data.length - 16);
        const tag = data.subarray(data.length - 16);
        const s = init();
        const out = new Uint8Array(cipher.length);
        let i = 0;
        for (; i + 16 <= cipher.length; i += 16) {
          const c0 = loadLE(cipher, i, 8), c1 = loadLE(cipher, i + 8, 8);
          storeLE(s[0] ^ c0, out, i, 8);
          storeLE(s[1] ^ c1, out, i + 8, 8);
          s[0] = c0; s[1] = c1;
          asconPermute(s, 8);
        }
        const rem = cipher.length - i;
        const ks = new Uint8Array(16);
        storeLE(s[0], ks, 0, 8);
        storeLE(s[1], ks, 8, 8);
        for (let k = 0; k < rem; k++) out[i + k] = cipher[i + k] ^ ks[k];
        // state after the last partial block: replace the rate bytes that
        // were covered by ciphertext, then apply the padding bit.
        const stateBytes = new Uint8Array(16);
        stateBytes.set(ks);
        stateBytes.set(cipher.subarray(i), 0);
        stateBytes[rem] ^= 0x01;
        s[0] = loadLE(stateBytes, 0, 8);
        s[1] = loadLE(stateBytes, 8, 8);
        if (!ctEqual(finalize(s), tag)) throw new Error("Tag tidak cocok.");
        return out;
      }
    };
  }

  // ---------------------------------------------------------------------
  // Registry (single source of truth; the page builds its tables from it)
  // ---------------------------------------------------------------------

  const CIPHERS = [
    {
      id: 1, name: "AES-128-GCM", keyBits: 128, nonceBytes: 12, tagBytes: 16, type: "AEAD",
      traits: "Fast, widely supported",
      make: (k, n, a) => Noble.gcm(k, n, a)
    },
    {
      id: 2, name: "AES-192-GCM", keyBits: 192, nonceBytes: 12, tagBytes: 16, type: "AEAD",
      traits: "Higher security margin",
      make: (k, n, a) => Noble.gcm(k, n, a)
    },
    {
      id: 3, name: "AES-256-GCM", keyBits: 256, nonceBytes: 12, tagBytes: 16, type: "AEAD",
      traits: "Strong security",
      make: (k, n, a) => Noble.gcm(k, n, a)
    },
    {
      id: 4, name: "ChaCha20-Poly1305", keyBits: 256, nonceBytes: 12, tagBytes: 16, type: "AEAD",
      traits: "Excellent software performance",
      make: (k, n, a) => Noble.chacha20poly1305(k, n, a)
    },
    {
      id: 5, name: "XChaCha20-Poly1305", keyBits: 256, nonceBytes: 24, tagBytes: 16, type: "AEAD",
      traits: "Extended nonce, easier nonce management",
      make: (k, n, a) => Noble.xchacha20poly1305(k, n, a)
    },
    {
      id: 6, name: "AES-256-CCM", keyBits: 256, nonceBytes: 12, tagBytes: 16, type: "AEAD",
      traits: "Common in embedded and IoT",
      make: (k, n, a) => ccm(k, n, a, 16, 3)
    },
    {
      id: 7, name: "Ascon-AEAD128", keyBits: 128, nonceBytes: 16, tagBytes: 16, type: "AEAD",
      traits: "Designed for lightweight cryptography",
      make: (k, n, a) => asconAead128(k, n, a)
    }
  ];

  const HASHES = [
    { id: "sha1", name: "SHA-1", bits: 160, family: "SHA-1", status: "Legacy", traits: "Tidak aman untuk tanda tangan atau integritas (ada tabrakan)", fn: () => Noble.hashes.sha1 },
    { id: "sha256", name: "SHA-256", bits: 256, family: "SHA-2", status: "Aman", traits: "Standar umum, didukung di mana-mana", fn: () => Noble.hashes.sha256 },
    { id: "sha384", name: "SHA-384", bits: 384, family: "SHA-2", status: "Aman", traits: "SHA-512 yang dipotong, lebih tahan length-extension", fn: () => Noble.hashes.sha384 },
    { id: "sha512", name: "SHA-512", bits: 512, family: "SHA-2", status: "Aman", traits: "Cepat di CPU 64-bit", fn: () => Noble.hashes.sha512 },
    { id: "sha3_256", name: "SHA3-256", bits: 256, family: "SHA-3 (Keccak)", status: "Aman", traits: "Desain berbeda dari SHA-2, tidak rentan length-extension", fn: () => Noble.hashes.sha3_256 },
    { id: "sha3_512", name: "SHA3-512", bits: 512, family: "SHA-3 (Keccak)", status: "Aman", traits: "Versi 512-bit dari SHA-3", fn: () => Noble.hashes.sha3_512 },
    { id: "blake2b", name: "BLAKE2b", bits: 512, family: "BLAKE2", status: "Aman", traits: "Lebih cepat dari SHA-2 di software", fn: () => Noble.hashes.blake2b },
    { id: "blake3", name: "BLAKE3", bits: 256, family: "BLAKE3", status: "Aman", traits: "Sangat cepat, bisa diparalelkan", fn: () => Noble.hashes.blake3 },
    { id: "md5", name: "MD5", bits: 128, family: "MD", status: "Rusak", traits: "Hanya untuk checksum non-keamanan", fn: () => Noble.hashes.md5 }
  ];

  // ---------------------------------------------------------------------
  // Key derivation
  // ---------------------------------------------------------------------

  function requireNoble() {
    if (typeof Noble === "undefined") {
      throw new Error("Library vendor/noble/noble.min.js belum dimuat.");
    }
  }

  async function deriveKey(password, salt, keyBytes) {
    if (window.crypto && crypto.subtle) {
      const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, base, keyBytes * 8);
      return new Uint8Array(bits);
    }
    // No secure context (e.g. file://): fall back to the bundled implementation.
    return Noble.pbkdf2(Noble.hashes.sha256, enc.encode(password), salt, { c: PBKDF2_ITERATIONS, dkLen: keyBytes });
  }

  // ---------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------

  function cipherById(id) {
    return CIPHERS.find((c) => c.id === id);
  }

  async function encrypt(plainText, password, cipherId) {
    requireNoble();
    const c = cipherById(cipherId);
    if (!c) throw new Error("Algoritma tidak dikenal.");
    if (!password) throw new Error("Password wajib diisi.");
    if (!plainText) throw new Error("Input kosong.");

    const header = new Uint8Array([c.id]);
    const salt = randomBytes(SALT_BYTES);
    const nonce = randomBytes(c.nonceBytes);
    const key = await deriveKey(password, salt, c.keyBits / 8);
    const sealed = c.make(key, nonce, header).encrypt(enc.encode(plainText));
    return toBase64(concat(header, salt, nonce, sealed));
  }

  async function decrypt(base64Text, password) {
    requireNoble();
    if (!password) throw new Error("Password wajib diisi.");
    if (!base64Text.trim()) throw new Error("Input kosong.");

    const data = fromBase64(base64Text);
    const c = data.length ? cipherById(data[0]) : null;
    if (!c) throw new Error("Format tidak dikenal: algoritma tidak terdeteksi di data.");
    const minLen = 1 + SALT_BYTES + c.nonceBytes + c.tagBytes;
    if (data.length < minLen) throw new Error("Data terlalu pendek untuk hasil enkripsi " + c.name + ".");

    const salt = data.subarray(1, 1 + SALT_BYTES);
    const nonce = data.subarray(1 + SALT_BYTES, 1 + SALT_BYTES + c.nonceBytes);
    const sealed = data.subarray(1 + SALT_BYTES + c.nonceBytes);
    const key = await deriveKey(password, salt, c.keyBits / 8);

    try {
      const plain = c.make(key, nonce, data.subarray(0, 1)).decrypt(sealed);
      return { text: dec.decode(plain), algorithm: c.name };
    } catch (e) {
      throw new Error("Dekripsi gagal: password salah atau data rusak (" + c.name + ").");
    }
  }

  // Returns a hex digest; with `hmacKey` it computes HMAC instead.
  function hash(text, hashId, hmacKey) {
    requireNoble();
    const h = HASHES.find((x) => x.id === hashId);
    if (!h) throw new Error("Algoritma hash tidak dikenal.");
    const fn = h.fn();
    const msg = enc.encode(text);
    const digest = hmacKey ? Noble.hmac(fn, enc.encode(hmacKey), msg) : fn(msg);
    return toHex(digest);
  }

  // Hashes a File/Blob in 4 MB pieces, so large files are not loaded whole.
  async function hashFile(file, hashId, onProgress) {
    requireNoble();
    const h = HASHES.find((x) => x.id === hashId);
    if (!h) throw new Error("Algoritma hash tidak dikenal.");
    const hasher = h.fn().create();
    const CHUNK = 4 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += CHUNK) {
      const buf = await file.slice(offset, offset + CHUNK).arrayBuffer();
      hasher.update(new Uint8Array(buf));
      if (onProgress) onProgress(Math.min(1, (offset + CHUNK) / file.size));
    }
    return toHex(hasher.digest());
  }

  // Compares an expected digest (hex or Base64, spaces/colons allowed)
  // with an actual hex digest. Returns { match, normalized }.
  function compareHash(expected, actualHex) {
    let e = String(expected).trim();
    if (!e) throw new Error("Hash yang diharapkan kosong.");
    const hexForm = e.replace(/^0x/i, "").replace(/[\s:-]+/g, "");
    if (/^[0-9a-fA-F]+$/.test(hexForm)) {
      e = hexForm.toLowerCase();
    } else {
      try { e = toHex(fromBase64(e.replace(/-/g, "+").replace(/_/g, "/"))); }
      catch (err) { throw new Error("Hash yang diharapkan bukan Hex atau Base64 yang valid."); }
    }
    const a = actualHex.toLowerCase();
    let diff = e.length ^ a.length;
    for (let i = 0; i < e.length && i < a.length; i++) diff |= e.charCodeAt(i) ^ a.charCodeAt(i);
    return { match: diff === 0, normalized: e };
  }

  // ---------------------------------------------------------------------
  // Generators (secure random numbers from crypto.getRandomValues)
  // ---------------------------------------------------------------------

  // Uniform integer in [0, max) without modulo bias.
  function randomInt(max) {
    if (max < 1 || max > 0x100000000) throw new Error("Rentang acak tidak valid.");
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % max;
  }

  const CHARSETS = {
    lower: "abcdefghijklmnopqrstuvwxyz",
    upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    digits: "0123456789",
    symbols: "!@#$%^&*()-_=+[]{};:,.?/~"
  };

  // sets: array of CHARSETS keys. Guarantees at least one char per set.
  function generatePassword(length, sets) {
    if (!Number.isInteger(length) || length < 1 || length > 512) throw new Error("Panjang password harus 1 sampai 512.");
    if (!sets.length) throw new Error("Pilih minimal satu jenis karakter.");
    if (length < sets.length) throw new Error("Panjang terlalu pendek untuk semua jenis karakter yang dipilih.");
    const pools = sets.map((s) => CHARSETS[s]);
    const all = pools.join("");
    const chars = pools.map((p) => p[randomInt(p.length)]);
    while (chars.length < length) chars.push(all[randomInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  }

  function uuidV4() {
    const b = randomBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = toHex(b);
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  function randomKey(byteLength, format) {
    if (!Number.isInteger(byteLength) || byteLength < 1 || byteLength > 4096) throw new Error("Panjang kunci harus 1 sampai 4096 byte.");
    const b = randomBytes(byteLength);
    if (format === "base64") return toBase64(b);
    if (format === "base64url") return toBase64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return toHex(b);
  }

  return {
    CIPHERS, HASHES, CHARSETS,
    encrypt, decrypt, hash, hashFile, compareHash,
    generatePassword, uuidV4, randomKey,
    // exposed for tests
    _ccm: ccm, _ascon: asconAead128, _toHex: toHex
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = CryptoEngine;
}
