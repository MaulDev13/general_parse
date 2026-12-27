/**
 * JwtTools
 * --------
 * Decodes a JSON Web Token (header, payload, time claims). Decoding does
 * NOT prove the token is genuine. Optionally checks an HMAC signature
 * (HS256 / HS384 / HS512) when a secret is given; needs `Noble` and
 * `EncodingTools`.
 */
const JwtTools = (function () {

  const TIME_CLAIMS = { exp: "Kedaluwarsa (exp)", nbf: "Berlaku mulai (nbf)", iat: "Diterbitkan (iat)" };
  const HMAC_HASH = { HS256: "sha256", HS384: "sha384", HS512: "sha512" };

  function parseSegment(segment, name) {
    let bytes;
    try {
      bytes = EncodingTools.base64ToBytes(segment, true);
    } catch (e) {
      throw new Error(name + " bukan Base64URL yang valid.");
    }
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (e) {
      throw new Error(name + " bukan JSON yang valid.");
    }
  }

  function decode(token, nowMs) {
    const t = String(token).trim().replace(/^Bearer\s+/i, "");
    if (!t) throw new Error("Token kosong.");
    const parts = t.split(".");
    if (parts.length !== 3) throw new Error("JWT harus punya 3 bagian dipisah titik (header.payload.signature).");

    const header = parseSegment(parts[0], "Header");
    const payload = parseSegment(parts[1], "Payload");
    const now = typeof nowMs === "number" ? nowMs : Date.now();

    const claims = [];
    for (const key of Object.keys(TIME_CLAIMS)) {
      const v = payload && payload[key];
      if (typeof v === "number" && Number.isFinite(v)) {
        claims.push({
          name: TIME_CLAIMS[key],
          raw: v,
          iso: new Date(v * 1000).toISOString(),
          relative: TimeTools.relative(v - now / 1000)
        });
      }
    }

    const nowSec = now / 1000;
    let status = "none"; // no time claims
    let message = "Tidak ada klaim exp / nbf, jadi masa berlaku tidak bisa diperiksa.";
    if (payload && typeof payload.exp === "number") {
      if (nowSec >= payload.exp) { status = "expired"; message = "Token sudah kedaluwarsa (" + TimeTools.relative(payload.exp - nowSec) + ")."; }
      else { status = "valid"; message = "Token belum kedaluwarsa (" + TimeTools.relative(payload.exp - nowSec) + ")."; }
    }
    if (payload && typeof payload.nbf === "number" && nowSec < payload.nbf) {
      status = "notyet";
      message = "Token belum berlaku (" + TimeTools.relative(payload.nbf - nowSec) + ").";
    }

    return {
      header, payload, claims, status, message,
      algorithm: header && header.alg,
      signingInput: parts[0] + "." + parts[1],
      signature: parts[2]
    };
  }

  // Returns { checked:false, reason } or { checked:true, valid }.
  function verifyHmac(decoded, secret) {
    const alg = decoded.algorithm;
    if (!HMAC_HASH[alg]) return { checked: false, reason: "Algoritma " + alg + " tidak didukung untuk cek HMAC (hanya HS256/HS384/HS512)." };
    if (!secret) return { checked: false, reason: "Isi secret untuk memeriksa tanda tangan." };
    if (typeof Noble === "undefined") return { checked: false, reason: "Library Noble belum dimuat." };

    const enc = new TextEncoder();
    const expected = Noble.hmac(Noble.hashes[HMAC_HASH[alg]], enc.encode(secret), enc.encode(decoded.signingInput));
    let actual;
    try {
      actual = EncodingTools.base64ToBytes(decoded.signature, true);
    } catch (e) {
      return { checked: true, valid: false };
    }
    let diff = expected.length ^ actual.length;
    for (let i = 0; i < expected.length && i < actual.length; i++) diff |= expected[i] ^ actual[i];
    return { checked: true, valid: diff === 0 };
  }

  return { decode, verifyHmac };
})();

if (typeof module !== "undefined" && module.exports) module.exports = JwtTools;
