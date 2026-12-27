/**
 * ConvertTools
 * ------------
 * Converts between JSON, CSV, YAML, XML and URL query strings by parsing
 * the source into a JavaScript value and writing it in the target format.
 * YAML needs `jsyaml` (vendor/js-yaml); XML needs DOMParser (browsers).
 *
 * Conventions:
 *  - CSV: first row is the header; rows become objects.
 *  - XML: attributes are "@name", text next to attributes is "#text",
 *    repeated sibling elements become arrays.
 *  - Query: a[b]=1 is nested, repeated keys become arrays.
 */
const ConvertTools = (function () {

  const FORMATS = { json: "JSON", csv: "CSV", yaml: "YAML", xml: "XML", query: "Query string" };

  // "42" -> 42, "true" -> true, "null" -> null; leaves "007" and "1e3" as text.
  function inferType(s) {
    if (typeof s !== "string") return s;
    if (s === "true") return true;
    if (s === "false") return false;
    if (s === "null") return null;
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (Number.isSafeInteger(n) || !/^-?\d+$/.test(s)) return n;
    }
    return s;
  }

  function inferDeep(v) {
    if (Array.isArray(v)) return v.map(inferDeep);
    if (v && typeof v === "object") {
      const o = {};
      for (const k of Object.keys(v)) o[k] = inferDeep(v[k]);
      return o;
    }
    return inferType(v);
  }

  // ---- CSV ----------------------------------------------------------------

  function detectDelimiter(text) {
    const firstLine = text.split(/\r?\n/, 1)[0];
    const counts = [",", ";", "\t", "|"].map((d) => [d, firstLine.split(d).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : ",";
  }

  function csvRows(text, delimiter) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"' && field === "") {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field); field = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        rows.push(row); row = [];
      } else field += ch;
    }
    if (inQuotes) throw new Error("CSV: tanda kutip tidak ditutup.");
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => !(r.length === 1 && r[0] === ""));
  }

  function parseCsv(text) {
    const rows = csvRows(text, detectDelimiter(text));
    if (!rows.length) throw new Error("CSV kosong.");
    const header = rows[0];
    return rows.slice(1).map((r) => {
      const o = {};
      header.forEach((h, i) => { o[h] = r[i] === undefined ? "" : r[i]; });
      return o;
    });
  }

  function csvCell(v) {
    if (v === null || v === undefined) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(value) {
    let rows = Array.isArray(value) ? value : [value];
    if (!rows.length) return "";
    rows = rows.map((r) => (r && typeof r === "object" && !Array.isArray(r) ? r : { value: r }));
    const headers = [];
    for (const r of rows) for (const k of Object.keys(r)) if (!headers.includes(k)) headers.push(k);
    const lines = [headers.map(csvCell).join(",")];
    for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(","));
    return lines.join("\n");
  }

  // ---- YAML ---------------------------------------------------------------

  function needYaml() {
    if (typeof jsyaml === "undefined") throw new Error("Library js-yaml belum dimuat.");
  }

  // ---- XML ----------------------------------------------------------------

  function xmlElementToValue(el) {
    const obj = {};
    let hasAttr = false;
    for (const a of Array.from(el.attributes)) { obj["@" + a.name] = a.value; hasAttr = true; }

    const children = Array.from(el.childNodes).filter((n) => n.nodeType === 1);
    const text = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3 || n.nodeType === 4)
      .map((n) => n.nodeValue).join("").trim();

    if (!children.length) {
      if (!hasAttr) return text;
      if (text) obj["#text"] = text;
      return obj;
    }
    for (const c of children) {
      const v = xmlElementToValue(c);
      if (Object.prototype.hasOwnProperty.call(obj, c.nodeName)) {
        if (!Array.isArray(obj[c.nodeName])) obj[c.nodeName] = [obj[c.nodeName]];
        obj[c.nodeName].push(v);
      } else obj[c.nodeName] = v;
    }
    if (text) obj["#text"] = text;
    return obj;
  }

  function parseXml(text) {
    if (typeof DOMParser === "undefined") throw new Error("XML hanya didukung di browser (butuh DOMParser).");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const err = doc.getElementsByTagName("parsererror")[0];
    if (err) throw new Error("XML tidak valid: " + err.textContent.split("\n")[0].trim());
    const root = doc.documentElement;
    return { [root.nodeName]: xmlElementToValue(root) };
  }

  function xmlEscape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function checkXmlName(name) {
    if (!/^[A-Za-z_][\w.\-]*$/.test(name)) throw new Error('Nama elemen XML tidak valid: "' + name + '".');
    return name;
  }

  function xmlNode(name, value, indent) {
    checkXmlName(name);
    const pad = "  ".repeat(indent);
    if (Array.isArray(value)) return value.map((v) => xmlNode(name, v, indent)).join("\n");
    if (value === null || value === undefined) return pad + "<" + name + "/>";
    if (typeof value !== "object") return pad + "<" + name + ">" + xmlEscape(value) + "</" + name + ">";

    let attrs = "", text = "";
    const kids = [];
    for (const k of Object.keys(value)) {
      if (k[0] === "@") attrs += " " + checkXmlName(k.slice(1)) + '="' + xmlEscape(value[k]) + '"';
      else if (k === "#text") text = xmlEscape(value[k]);
      else kids.push(xmlNode(k, value[k], indent + 1));
    }
    if (!kids.length) return text ? pad + "<" + name + attrs + ">" + text + "</" + name + ">" : pad + "<" + name + attrs + "/>";
    return pad + "<" + name + attrs + ">" + (text ? "\n" + pad + "  " + text : "") + "\n" + kids.join("\n") + "\n" + pad + "</" + name + ">";
  }

  function toXml(value) {
    let body;
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 1
        && !Array.isArray(value[Object.keys(value)[0]]) && Object.keys(value)[0][0] !== "@" && Object.keys(value)[0] !== "#text") {
      const k = Object.keys(value)[0];
      body = xmlNode(k, value[k], 0);
    } else {
      body = xmlNode("root", Array.isArray(value) ? { item: value } : value, 0);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + body;
  }

  // ---- Query string -------------------------------------------------------

  function parseQuery(text) {
    let q = String(text).trim();
    const hash = q.indexOf("#");
    if (hash !== -1) q = q.slice(0, hash);
    const qm = q.indexOf("?");
    if (qm !== -1) q = q.slice(qm + 1);
    if (!q) throw new Error("Query string kosong.");

    const result = {};
    for (const pair of q.split("&")) {
      if (!pair) continue;
      const eq = pair.indexOf("=");
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      const rawVal = eq === -1 ? "" : pair.slice(eq + 1);
      let key, val;
      try {
        key = decodeURIComponent(rawKey.replace(/\+/g, " "));
        val = decodeURIComponent(rawVal.replace(/\+/g, " "));
      } catch (e) {
        throw new Error("Escape persen tidak valid di: " + pair);
      }
      assignPath(result, key, val);
    }
    return result;
  }

  // a[b][c]=1 -> {a:{b:{c:1}}}; a[]=1 -> {a:[1]}; repeated a=1&a=2 -> {a:[1,2]}
  function assignPath(root, key, val) {
    const m = /^([^\[]*)((?:\[[^\]]*\])*)$/.exec(key);
    if (!m || !m[1]) { addValue(root, key, val); return; }

    const parts = [m[1]];
    const re = /\[([^\]]*)\]/g;
    let mm;
    while ((mm = re.exec(m[2]))) parts.push(mm[1]);

    let container = root;
    let k = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const next = parts[i];
      if (container[k] === undefined || typeof container[k] !== "object" || container[k] === null) {
        container[k] = next === "" ? [] : {};
      }
      if (next === "") {
        if (!Array.isArray(container[k])) container[k] = [container[k]];
        if (i === parts.length - 1) { container[k].push(val); return; }
        const obj = {};
        container[k].push(obj);
        container = obj;
        k = parts[++i];
      } else {
        container = container[k];
        k = next;
      }
    }
    addValue(container, k, val);
  }
  function addValue(obj, key, val) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (!Array.isArray(obj[key])) obj[key] = [obj[key]];
      obj[key].push(val);
    } else obj[key] = val;
  }

  function toQuery(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Query string butuh objek JSON di level atas.");
    }
    const pairs = [];
    const add = (k, v) => pairs.push(encodeURIComponent(k).replace(/%5B/gi, "[").replace(/%5D/gi, "]") + "=" + encodeURIComponent(v));
    (function walk(prefix, v) {
      if (Array.isArray(v)) v.forEach((x) => walk(prefix, x));
      else if (v && typeof v === "object") for (const k of Object.keys(v)) walk(prefix ? prefix + "[" + k + "]" : k, v[k]);
      else add(prefix, v === null || v === undefined ? "" : v);
    })("", value);
    return pairs.join("&");
  }

  // ---- Public -------------------------------------------------------------

  function parseAs(text, from) {
    if (!String(text).trim()) throw new Error("Input kosong.");
    switch (from) {
      case "json":
        try { return JSON.parse(text); }
        catch (e) { throw new Error("JSON tidak valid: " + e.message); }
      case "csv": return parseCsv(text);
      case "yaml":
        needYaml();
        try { return jsyaml.load(text); }
        catch (e) { throw new Error("YAML tidak valid: " + e.message.split("\n")[0]); }
      case "xml": return parseXml(text);
      case "query": return parseQuery(text);
      default: throw new Error("Format sumber tidak dikenal.");
    }
  }

  function stringifyAs(value, to) {
    switch (to) {
      case "json": return JSON.stringify(value, null, 2);
      case "csv": return toCsv(value);
      case "yaml": needYaml(); return jsyaml.dump(value, { lineWidth: -1 });
      case "xml": return toXml(value);
      case "query": return toQuery(value);
      default: throw new Error("Format tujuan tidak dikenal.");
    }
  }

  // `infer`: turn text values such as "42" / "true" into numbers / booleans
  // when the source format has no types of its own (CSV, XML, query).
  function convert(text, from, to, infer) {
    let value = parseAs(text, from);
    if (infer && (from === "csv" || from === "xml" || from === "query")) value = inferDeep(value);
    return stringifyAs(value, to);
  }

  return { FORMATS, convert, parseAs, stringifyAs };
})();

if (typeof module !== "undefined" && module.exports) module.exports = ConvertTools;
