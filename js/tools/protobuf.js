/**
 * ProtoTools
 * ----------
 * Decodes Protocol Buffers wire format WITHOUT a schema (like
 * `protoc --decode_raw`). Without the schema, types are guesses: a
 * length-delimited field is shown as a string if it is printable UTF-8,
 * as a nested message if it parses cleanly as one, otherwise as bytes.
 * Varints are shown as unsigned, signed (zigzag) and signed (int64) readings.
 */
const ProtoTools = (function () {

  const MAX_DEPTH = 16;
  const utf8Strict = new TextDecoder("utf-8", { fatal: true });

  class ProtoError extends Error {}

  function readVarint(bytes, pos) {
    let result = 0n;
    let shift = 0n;
    let i = pos;
    while (true) {
      if (i >= bytes.length) throw new ProtoError("Varint terpotong di byte " + pos + ".");
      if (shift > 63n) throw new ProtoError("Varint terlalu panjang di byte " + pos + ".");
      const b = bytes[i++];
      result |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7n;
    }
    return { value: result & 0xffffffffffffffffn, next: i };
  }

  function toHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function isPrintable(str) {
    // no control characters except tab / CR / LF, no replacement char
    return /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]*$/.test(str);
  }

  function decodeMessage(bytes, depth) {
    const fields = [];
    let pos = 0;
    while (pos < bytes.length) {
      const key = readVarint(bytes, pos);
      pos = key.next;
      const fieldNumber = Number(key.value >> 3n);
      const wire = Number(key.value & 7n);
      if (fieldNumber < 1 || key.value >> 3n > 536870911n) throw new ProtoError("Nomor field tidak valid (" + fieldNumber + ").");

      if (wire === 0) {
        const v = readVarint(bytes, pos);
        pos = v.next;
        const u = v.value;
        const signed64 = u >= (1n << 63n) ? u - (1n << 64n) : u;
        const zigzag = (u >> 1n) ^ -(u & 1n);
        fields.push({ field: fieldNumber, wire, type: "varint", unsigned: u, int64: signed64, zigzag });
      } else if (wire === 1) {
        if (pos + 8 > bytes.length) throw new ProtoError("Field fixed64 terpotong.");
        const view = new DataView(bytes.buffer, bytes.byteOffset + pos, 8);
        fields.push({
          field: fieldNumber, wire, type: "fixed64",
          unsigned: view.getBigUint64(0, true), int64: view.getBigInt64(0, true), double: view.getFloat64(0, true)
        });
        pos += 8;
      } else if (wire === 2) {
        const len = readVarint(bytes, pos);
        pos = len.next;
        const n = Number(len.value);
        if (len.value > BigInt(bytes.length - pos)) throw new ProtoError("Panjang field (" + len.value + ") melebihi sisa data.");
        const slice = bytes.subarray(pos, pos + n);
        pos += n;
        fields.push(classifyBytes(fieldNumber, slice, depth));
      } else if (wire === 5) {
        if (pos + 4 > bytes.length) throw new ProtoError("Field fixed32 terpotong.");
        const view = new DataView(bytes.buffer, bytes.byteOffset + pos, 4);
        fields.push({
          field: fieldNumber, wire, type: "fixed32",
          unsigned: view.getUint32(0, true), int32: view.getInt32(0, true), float: view.getFloat32(0, true)
        });
        pos += 4;
      } else {
        throw new ProtoError("Wire type " + wire + " tidak didukung (group deprecated atau data bukan protobuf).");
      }
    }
    return fields;
  }

  function classifyBytes(fieldNumber, slice, depth) {
    const base = { field: fieldNumber, wire: 2 };
    if (slice.length === 0) return { ...base, type: "string", value: "" };

    let text = null;
    try { text = utf8Strict.decode(slice); } catch (e) { /* not text */ }
    if (text !== null && isPrintable(text)) return { ...base, type: "string", value: text };

    if (depth < MAX_DEPTH) {
      try {
        const nested = decodeMessage(slice, depth + 1);
        if (nested.length) return { ...base, type: "message", fields: nested };
      } catch (e) { /* not a message */ }
    }
    return { ...base, type: "bytes", hex: toHex(slice), length: slice.length };
  }

  function decode(bytes) {
    if (!bytes.length) throw new ProtoError("Data kosong.");
    return decodeMessage(bytes, 0);
  }

  // Accepts hex or Base64 (or Base64URL). `format`: auto | hex | base64.
  function parseInput(text, format) {
    const t = String(text).trim();
    if (!t) throw new Error("Input kosong.");
    const cleanedHex = t.replace(/0x/gi, "").replace(/[\s:,-]+/g, "");
    const looksHex = /^[0-9a-fA-F]+$/.test(cleanedHex) && cleanedHex.length % 2 === 0;
    const useHex = format === "hex" || (format !== "base64" && looksHex);
    if (useHex) return EncodingTools.hexToBytes(t);
    return EncodingTools.base64ToBytes(t, /[-_]/.test(t));
  }

  // ---- Output -------------------------------------------------------------

  function scalarText(f) {
    switch (f.type) {
      case "varint": {
        let s = String(f.unsigned);
        const notes = [];
        if (f.int64 !== f.unsigned) notes.push("int64 " + f.int64);
        if (f.zigzag !== f.unsigned) notes.push("zigzag " + f.zigzag);
        if (f.unsigned === 0n || f.unsigned === 1n) notes.push("bool " + (f.unsigned === 1n));
        return s + (notes.length ? "  // " + notes.join(", ") : "");
      }
      case "fixed64":
        return "0x" + f.unsigned.toString(16).padStart(16, "0") + "  // uint64 " + f.unsigned + ", double " + f.double;
      case "fixed32":
        return "0x" + f.unsigned.toString(16).padStart(8, "0") + "  // uint32 " + f.unsigned + ", float " + f.float;
      case "string":
        return JSON.stringify(f.value);
      case "bytes":
        return "<" + f.length + " byte> " + f.hex;
      default:
        return "";
    }
  }

  function format(fields, indent) {
    indent = indent || "";
    const lines = [];
    for (const f of fields) {
      if (f.type === "message") {
        lines.push(indent + f.field + " {");
        lines.push(format(f.fields, indent + "  "));
        lines.push(indent + "}");
      } else {
        lines.push(indent + f.field + ": " + scalarText(f));
      }
    }
    return lines.join("\n");
  }

  // Plain JSON view. Repeated field numbers become arrays. Large integers
  // are kept exact by writing them as strings when beyond 2^53.
  function toJSON(fields) {
    const out = {};
    for (const f of fields) {
      let v;
      if (f.type === "message") v = toJSON(f.fields);
      else if (f.type === "string") v = f.value;
      else if (f.type === "bytes") v = "hex:" + f.hex;
      else if (f.type === "fixed32") v = f.unsigned;
      else v = f.unsigned <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(f.unsigned) : String(f.unsigned);

      const k = String(f.field);
      if (Object.prototype.hasOwnProperty.call(out, k)) {
        if (!Array.isArray(out[k])) out[k] = [out[k]];
        out[k].push(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  return { decode, parseInput, format, toJSON, ProtoError };
})();

if (typeof module !== "undefined" && module.exports) module.exports = ProtoTools;
