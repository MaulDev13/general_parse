/**
 * HarCurlTools
 * ------------
 *  - parseHar(text): lists the requests in a HAR file (browser DevTools
 *    "Save all as HAR") with their response bodies.
 *  - parseCurl(text): reads a `curl` command (including Chrome's "Copy as
 *    cURL", bash or cmd style) into method, URL, headers and body.
 * Nothing is sent over the network.
 */
const HarCurlTools = (function () {

  // ---- HAR ----------------------------------------------------------------

  function decodeBody(content) {
    if (!content || typeof content.text !== "string") return "";
    if (content.encoding === "base64") {
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(EncodingTools.base64ToBytes(content.text, false));
      } catch (e) {
        return "";
      }
    }
    return content.text;
  }

  function parseHar(text) {
    let har;
    try { har = JSON.parse(text); }
    catch (e) { throw new Error("HAR bukan JSON yang valid: " + e.message); }
    const entries = har && har.log && har.log.entries;
    if (!Array.isArray(entries)) throw new Error("Bukan file HAR: log.entries tidak ditemukan.");

    return entries.map((e, i) => ({
      index: i,
      method: e.request && e.request.method,
      url: e.request && e.request.url,
      status: e.response && e.response.status,
      mime: e.response && e.response.content && e.response.content.mimeType,
      size: e.response && e.response.content && e.response.content.size,
      requestBody: (e.request && e.request.postData && e.request.postData.text) || "",
      responseBody: decodeBody(e.response && e.response.content)
    }));
  }

  // ---- curl ---------------------------------------------------------------

  // Splits a command line like a POSIX shell would (quotes, backslashes,
  // $'..' strings), without running anything.
  function tokenize(cmd) {
    const tokens = [];
    let cur = "", has = false;
    for (let i = 0; i < cmd.length; i++) {
      const ch = cmd[i];
      if (ch === "'") {
        has = true;
        const end = cmd.indexOf("'", i + 1);
        if (end === -1) throw new Error("Tanda kutip ' tidak ditutup.");
        cur += cmd.slice(i + 1, end);
        i = end;
      } else if (ch === "$" && cmd[i + 1] === "'") {
        has = true;
        i += 2;
        for (; i < cmd.length && cmd[i] !== "'"; i++) {
          if (cmd[i] === "\\" && i + 1 < cmd.length) {
            const n = cmd[++i];
            const map = { n: "\n", r: "\r", t: "\t", "\\": "\\", "'": "'", '"': '"' };
            if (n === "u") { cur += String.fromCharCode(parseInt(cmd.substr(i + 1, 4), 16)); i += 4; }
            else if (n === "x") { cur += String.fromCharCode(parseInt(cmd.substr(i + 1, 2), 16)); i += 2; }
            else cur += map[n] !== undefined ? map[n] : "\\" + n;
          } else cur += cmd[i];
        }
        if (i >= cmd.length) throw new Error("Tanda kutip $' tidak ditutup.");
      } else if (ch === '"') {
        has = true;
        i++;
        for (; i < cmd.length && cmd[i] !== '"'; i++) {
          if (cmd[i] === "\\" && i + 1 < cmd.length && '"\\$`\n'.includes(cmd[i + 1])) {
            i++;
            if (cmd[i] !== "\n") cur += cmd[i];
          } else cur += cmd[i];
        }
        if (i >= cmd.length) throw new Error('Tanda kutip " tidak ditutup.');
      } else if (ch === "\\" && i + 1 < cmd.length) {
        has = true;
        if (cmd[i + 1] === "\n") { i++; continue; }
        cur += cmd[++i];
      } else if (/\s/.test(ch)) {
        if (has) { tokens.push(cur); cur = ""; has = false; }
      } else {
        has = true;
        cur += ch;
      }
    }
    if (has) tokens.push(cur);
    return tokens;
  }

  // Chrome "Copy as cURL (cmd)" escapes with ^ and joins lines with ^.
  function normalizeCmdStyle(text) {
    if (!/\^\s*\r?\n/.test(text) && !/\s\^"/.test(text) && !/\^"\s*$/.test(text)) return text;
    return text.replace(/\^\r?\n\s*/g, " ").replace(/\^(.)/g, "$1");
  }

  const WITH_VALUE = new Set([
    "-X", "--request", "-H", "--header", "-d", "--data", "--data-raw", "--data-binary",
    "--data-ascii", "--data-urlencode", "-b", "--cookie", "-u", "--user", "-A", "--user-agent",
    "-e", "--referer", "--url", "-o", "--output", "-m", "--max-time", "--connect-timeout",
    "-x", "--proxy", "-w", "--write-out", "-F", "--form", "--cacert", "--cert", "--key", "-T", "--upload-file"
  ]);

  function parseCurl(text) {
    let src = String(text).trim();
    if (!src) throw new Error("Perintah curl kosong.");
    src = normalizeCmdStyle(src).replace(/\r\n/g, "\n");
    const tokens = tokenize(src);
    if (!tokens.length || !/^curl(\.exe)?$/i.test(tokens[0])) throw new Error("Perintah harus diawali dengan curl.");

    const req = { method: null, url: null, headers: [], body: null, user: null, notes: [] };
    const dataParts = [];
    let getMode = false;

    for (let i = 1; i < tokens.length; i++) {
      let t = tokens[i];
      let value = null;
      if (t.startsWith("--") && t.includes("=")) {
        value = t.slice(t.indexOf("=") + 1);
        t = t.slice(0, t.indexOf("="));
      } else if (/^-[A-Za-z]./.test(t) && !t.startsWith("--") && WITH_VALUE.has(t.slice(0, 2))) {
        value = t.slice(2);
        t = t.slice(0, 2);
      }

      if (WITH_VALUE.has(t) && value === null) value = tokens[++i];
      if (WITH_VALUE.has(t) && value === undefined) throw new Error("Opsi " + t + " butuh nilai.");

      switch (t) {
        case "-X": case "--request": req.method = value.toUpperCase(); break;
        case "-H": case "--header": {
          const idx = value.indexOf(":");
          if (idx === -1) req.headers.push({ name: value.trim(), value: "" });
          else req.headers.push({ name: value.slice(0, idx).trim(), value: value.slice(idx + 1).trim() });
          break;
        }
        case "-d": case "--data": case "--data-raw": case "--data-binary": case "--data-ascii":
          dataParts.push(value); break;
        case "--data-urlencode": dataParts.push(value); req.notes.push("--data-urlencode: nilai ditampilkan apa adanya (belum di-encode)."); break;
        case "-b": case "--cookie": req.headers.push({ name: "Cookie", value: value }); break;
        case "-u": case "--user": req.user = value; break;
        case "-A": case "--user-agent": req.headers.push({ name: "User-Agent", value: value }); break;
        case "-e": case "--referer": req.headers.push({ name: "Referer", value: value }); break;
        case "--url": req.url = value; break;
        case "-G": case "--get": getMode = true; break;
        case "-F": case "--form": req.notes.push("Form multipart (-F) tidak diuraikan."); break;
        default:
          if (!t.startsWith("-") && req.url === null) req.url = t;
      }
    }

    if (!req.url) throw new Error("URL tidak ditemukan di perintah curl.");
    if (dataParts.length) {
      const joined = dataParts.join("&");
      if (getMode) { req.url += (req.url.includes("?") ? "&" : "?") + joined; }
      else req.body = joined;
    }
    if (!req.method) req.method = req.body !== null ? "POST" : "GET";
    return req;
  }

  return { parseHar, parseCurl, tokenize };
})();

if (typeof module !== "undefined" && module.exports) module.exports = HarCurlTools;
