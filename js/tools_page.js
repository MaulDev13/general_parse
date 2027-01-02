// UI wiring for tools.html. The logic lives in js/tools/*.js.
(function () {

  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  function status(el, message, kind) {
    if (!message) { el.className = "alert hidden"; el.textContent = ""; return; }
    el.textContent = message;
    el.className = "alert" + (kind ? " alert--" + kind : "");
  }

  // Short notice that does not move the layout (shared-ui toast).
  function toast(message, type) {
    if (window.SharedUI && SharedUI.toast) SharedUI.toast(message, { type: type || "info" });
  }

  async function copyText(text) {
    if (!text) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove();
    }
    toast(ok ? "Disalin ke clipboard." : "Gagal menyalin. Salin manual dari kotak hasil.", ok ? "success" : "danger");
  }

  // Hands text to the Parser page, which reads it on load.
  function sendToParser(text, statusEl) {
    if (!text || !text.trim()) {
      if (statusEl) status(statusEl, "Tidak ada isi untuk dikirim.", "warning");
      return;
    }
    try {
      sessionStorage.setItem("parser-input", text);
    } catch (e) {
      if (statusEl) status(statusEl, "Browser menolak penyimpanan sementara: " + e.message, "danger");
      return;
    }
    window.location.href = "index.html";
  }

  function fillSelect(sel, items) {
    sel.innerHTML = "";
    for (const [value, label] of items) {
      const o = document.createElement("option");
      o.value = value;
      o.textContent = label;
      sel.appendChild(o);
    }
  }

  function prettyIfJson(text) {
    try { return JSON.stringify(JSON.parse(text), null, 2); }
    catch (e) { return text; }
  }

  // ---------------------------------------------------------------------
  // Tool switching (#hash)
  // ---------------------------------------------------------------------

  const TOOLS = ["encoding", "jwt", "protobuf", "convert", "timestamp", "regex", "diff", "harcurl"];

  // shared-ui's [data-tabs] script switches the panels (mouse and keyboard).
  // This code only connects the tabs to the URL hash, so the navbar links
  // and reloads open the right tool.
  function toolFromHash() {
    const h = location.hash.slice(1);
    return TOOLS.includes(h) ? h : "encoding";
  }

  function showTool() {
    const id = toolFromHash();
    const tab = $("tab-" + id);
    if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
    document.title = "Tools: " + id;
  }

  new MutationObserver(() => {
    const sel = document.querySelector('#toolPicker [aria-selected="true"]');
    if (!sel) return;
    if (location.hash.slice(1) !== sel.dataset.tool) history.replaceState(null, "", "#" + sel.dataset.tool);
    document.title = "Tools: " + sel.dataset.tool;
  }).observe($("toolPicker"), { attributes: true, attributeFilter: ["aria-selected"], subtree: true });

  window.addEventListener("hashchange", showTool);

  // ---------------------------------------------------------------------
  // Encoding
  // ---------------------------------------------------------------------

  fillSelect($("encFormat"), Object.entries(EncodingTools.FORMATS).map(([k, f]) => [k, f.label]));

  function encRun(direction) {
    const st = $("encStatus");
    try {
      $("encOutput").value = EncodingTools.run($("encFormat").value, direction, $("encInput").value);
      status(st, "");
    } catch (err) {
      $("encOutput").value = "";
      status(st, err.message, "danger");
    }
  }
  $("encEncode").addEventListener("click", () => encRun("encode"));
  $("encDecode").addEventListener("click", () => encRun("decode"));
  $("encSwap").addEventListener("click", () => {
    if (!$("encOutput").value) return;
    $("encInput").value = $("encOutput").value;
    $("encOutput").value = "";
  });
  $("encClear").addEventListener("click", () => {
    $("encInput").value = ""; $("encOutput").value = ""; status($("encStatus"), "");
  });
  $("encCopy").addEventListener("click", () => copyText($("encOutput").value));

  // ---------------------------------------------------------------------
  // JWT
  // ---------------------------------------------------------------------

  const JWT_KIND = { expired: "danger", valid: "success", notyet: "warning", none: "" };

  function jwtRender() {
    const input = $("jwtInput").value;
    const st = $("jwtStatus"), sig = $("jwtSig");
    const body = $("jwtClaims");
    body.innerHTML = "";
    $("jwtClaimsWrap").classList.add("hidden");
    status(sig, "");
    if (!input.trim()) {
      $("jwtHeader").value = ""; $("jwtPayload").value = ""; status(st, "");
      return;
    }
    try {
      const d = JwtTools.decode(input);
      $("jwtHeader").value = JSON.stringify(d.header, null, 2);
      $("jwtPayload").value = JSON.stringify(d.payload, null, 2);
      status(st, d.message, JWT_KIND[d.status]);

      for (const c of d.claims) {
        const tr = document.createElement("tr");
        for (const text of [c.name, String(c.raw), c.iso, c.relative]) {
          const td = document.createElement("td");
          td.textContent = text;
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      $("jwtClaimsWrap").classList.toggle("hidden", !d.claims.length);

      const secret = $("jwtSecret").value;
      if (secret) {
        const v = JwtTools.verifyHmac(d, secret);
        if (!v.checked) status(sig, v.reason, "warning");
        else status(sig, v.valid ? "Tanda tangan HMAC cocok dengan secret ini." : "Tanda tangan TIDAK cocok dengan secret ini.", v.valid ? "success" : "danger");
      }
    } catch (err) {
      $("jwtHeader").value = ""; $("jwtPayload").value = "";
      status(st, err.message, "danger");
    }
  }
  $("jwtInput").addEventListener("input", jwtRender);
  $("jwtSecret").addEventListener("input", jwtRender);
  $("jwtClear").addEventListener("click", () => { $("jwtInput").value = ""; $("jwtSecret").value = ""; jwtRender(); });
  $("jwtSample").addEventListener("click", () => {
    // HS256, secret "your-256-bit-secret"
    $("jwtInput").value = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
    $("jwtSecret").value = "your-256-bit-secret";
    jwtRender();
  });

  // ---------------------------------------------------------------------
  // Protobuf
  // ---------------------------------------------------------------------

  $("pbDecode").addEventListener("click", () => {
    const st = $("pbStatus");
    try {
      const bytes = ProtoTools.parseInput($("pbInput").value, $("pbFormat").value);
      const fields = ProtoTools.decode(bytes);
      $("pbText").value = ProtoTools.format(fields);
      $("pbJson").value = JSON.stringify(ProtoTools.toJSON(fields), null, 2);
      status(st, bytes.length + " byte dibaca. Tipe adalah tebakan karena tidak ada skema.", "success");
    } catch (err) {
      $("pbText").value = ""; $("pbJson").value = "";
      status(st, err.message, "danger");
    }
  });
  $("pbSample").addEventListener("click", () => {
    // field 1 = "testing", field 2 = 150, field 3 = { 1: 150, 2: "hi" }
    $("pbInput").value = "0a 07 74 65 73 74 69 6e 67 10 96 01 1a 07 08 96 01 12 02 68 69";
    $("pbFormat").value = "auto";
    $("pbDecode").click();
  });
  $("pbClear").addEventListener("click", () => {
    $("pbInput").value = ""; $("pbText").value = ""; $("pbJson").value = ""; status($("pbStatus"), "");
  });
  $("pbCopy").addEventListener("click", () => copyText($("pbJson").value));
  $("pbToParser").addEventListener("click", () => sendToParser($("pbJson").value, $("pbStatus")));

  // ---------------------------------------------------------------------
  // Converter
  // ---------------------------------------------------------------------

  const cvItems = Object.entries(ConvertTools.FORMATS);
  fillSelect($("cvFrom"), cvItems);
  fillSelect($("cvTo"), cvItems);
  $("cvTo").value = "yaml";

  $("cvConvert").addEventListener("click", () => {
    const st = $("cvStatus");
    try {
      $("cvOutput").value = ConvertTools.convert($("cvInput").value, $("cvFrom").value, $("cvTo").value, $("cvInfer").checked);
      status(st, "");
    } catch (err) {
      $("cvOutput").value = "";
      status(st, err.message, "danger");
    }
  });
  $("cvSwap").addEventListener("click", () => {
    const from = $("cvFrom").value;
    $("cvFrom").value = $("cvTo").value;
    $("cvTo").value = from;
    if ($("cvOutput").value) { $("cvInput").value = $("cvOutput").value; $("cvOutput").value = ""; }
  });
  $("cvClear").addEventListener("click", () => {
    $("cvInput").value = ""; $("cvOutput").value = ""; status($("cvStatus"), "");
  });
  $("cvCopy").addEventListener("click", () => copyText($("cvOutput").value));
  $("cvToParser").addEventListener("click", () => {
    // Parser reads text, so always send JSON when possible.
    const st = $("cvStatus");
    try {
      const text = $("cvTo").value === "json"
        ? $("cvOutput").value
        : ConvertTools.convert($("cvInput").value, $("cvFrom").value, "json", $("cvInfer").checked);
      sendToParser(text, st);
    } catch (err) {
      status(st, err.message, "danger");
    }
  });

  // ---------------------------------------------------------------------
  // Timestamp
  // ---------------------------------------------------------------------

  fillSelect($("tsZone"), [["local", "(tidak ada)"]].concat(TimeTools.COMMON_ZONES.map((z) => [z, z])));

  function tsShow(ms) {
    const body = $("tsTable");
    body.innerHTML = "";
    for (const [label, value] of TimeTools.describe(ms, $("tsZone").value)) {
      const tr = document.createElement("tr");
      const a = document.createElement("td"), b = document.createElement("td");
      a.textContent = label; b.textContent = value;
      tr.append(a, b);
      body.appendChild(tr);
    }
  }

  function tsFail(err) {
    $("tsTable").innerHTML = "";
    status($("tsStatus"), err.message, "danger");
  }

  $("tsConvert").addEventListener("click", () => {
    try {
      const r = TimeTools.parseTimestamp($("tsInput").value, $("tsUnit").value);
      tsShow(r.ms);
      status($("tsStatus"), "Satuan: " + TimeTools.UNITS[r.unit].label.toLowerCase() + ($("tsUnit").value === "auto" ? " (terdeteksi)" : "") + ".", "success");
    } catch (err) { tsFail(err); }
  });
  $("tsNow").addEventListener("click", () => {
    const now = Date.now();
    $("tsInput").value = String(Math.floor(now / 1000));
    $("tsUnit").value = "s";
    tsShow(now);
    status($("tsStatus"), "");
  });
  $("tsFromDate").addEventListener("click", () => {
    try {
      const ms = TimeTools.parseDate($("tsDate").value);
      $("tsInput").value = String(Math.floor(ms / 1000));
      $("tsUnit").value = "s";
      tsShow(ms);
      status($("tsStatus"), "Tanggal tanpa zona waktu dibaca sebagai waktu lokal browser.", "success");
    } catch (err) { tsFail(err); }
  });
  $("tsZone").addEventListener("change", () => {
    if ($("tsInput").value.trim()) $("tsConvert").click();
  });

  // ---------------------------------------------------------------------
  // Regex
  // ---------------------------------------------------------------------

  function rxFlags() {
    return Array.from(document.querySelectorAll("[data-flag]:checked")).map((c) => c.dataset.flag).join("");
  }

  const RX_MAX_MATCHES = 1000;

  function rxRun() {
    const st = $("rxStatus");
    const out = $("rxHighlight");
    const body = $("rxMatches");
    out.textContent = "";
    body.innerHTML = "";
    $("rxMatchesWrap").classList.add("hidden");

    const pattern = $("rxPattern").value;
    const text = $("rxText").value;
    if (!pattern) { status(st, ""); out.textContent = text; return; }

    let re;
    try {
      // always global internally so we can list every match; "g" only controls whether we show all
      const flags = rxFlags();
      re = new RegExp(pattern, flags.includes("g") ? flags : flags + "g");
      re._showAll = flags.includes("g");
    } catch (err) {
      status(st, "Pola tidak valid: " + err.message, "danger");
      out.textContent = text;
      return;
    }

    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push(m);
      if (m[0] === "") re.lastIndex++; // avoid an infinite loop on empty matches
      if (!re._showAll || matches.length >= RX_MAX_MATCHES) break;
    }

    let last = 0;
    for (const mt of matches) {
      if (mt[0] === "") continue;
      if (mt.index > last) out.appendChild(document.createTextNode(text.slice(last, mt.index)));
      const mark = document.createElement("mark");
      mark.textContent = mt[0];
      out.appendChild(mark);
      last = mt.index + mt[0].length;
    }
    out.appendChild(document.createTextNode(text.slice(last)));

    matches.forEach((mt, i) => {
      const tr = document.createElement("tr");
      const groups = [];
      for (let g = 1; g < mt.length; g++) groups.push("$" + g + " = " + (mt[g] === undefined ? "(tidak cocok)" : JSON.stringify(mt[g])));
      if (mt.groups) for (const k of Object.keys(mt.groups)) groups.push(k + " = " + (mt.groups[k] === undefined ? "(tidak cocok)" : JSON.stringify(mt.groups[k])));
      for (const t of [String(i + 1), mt.index + "–" + (mt.index + mt[0].length), JSON.stringify(mt[0]), groups.join("; ")]) {
        const td = document.createElement("td");
        td.textContent = t;
        tr.appendChild(td);
      }
      body.appendChild(tr);
    });
    $("rxMatchesWrap").classList.toggle("hidden", !matches.length);

    if (!matches.length) status(st, "Tidak ada yang cocok.", "warning");
    else status(st, matches.length + " kecocokan" + (matches.length >= RX_MAX_MATCHES ? " (dibatasi " + RX_MAX_MATCHES + ")" : "") + ".", "success");
  }

  $("rxPattern").addEventListener("input", rxRun);
  $("rxText").addEventListener("input", rxRun);
  document.querySelectorAll("[data-flag]").forEach((c) => c.addEventListener("change", rxRun));

  // ---------------------------------------------------------------------
  // Diff
  // ---------------------------------------------------------------------

  function dfRun() {
    const st = $("dfStatus"), out = $("dfOut");
    out.textContent = "";
    try {
      const lines = DiffTools.diffLines($("dfA").value, $("dfB").value, {
        ignoreWhitespace: $("dfWs").checked,
        ignoreCase: $("dfCase").checked
      });
      const sum = DiffTools.summarize(lines);
      const onlyDiff = $("dfOnly").checked;
      const frag = document.createDocumentFragment();
      lines.forEach((l, idx) => {
        if (onlyDiff && l.type === "eq") return;
        const row = document.createElement("div");
        row.className = "diff-line diff-" + l.type;
        const no = document.createElement("span");
        no.className = "diff-no";
        no.textContent = (l.a || "") + "\u00a0" + (l.b || "");
        const sign = document.createElement("span");
        sign.className = "diff-sign";
        sign.textContent = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
        const txt = document.createElement("span");
        txt.textContent = l.text === "" ? "\u00a0" : l.text;
        row.append(no, sign, txt);
        frag.appendChild(row);
      });
      out.appendChild(frag);
      if (!sum.added && !sum.removed) status(st, "Kedua teks sama.", "success");
      else status(st, "+" + sum.added + " baris ditambah, -" + sum.removed + " baris dihapus.", "warning");
    } catch (err) {
      status(st, err.message, "danger");
    }
  }
  $("dfCompare").addEventListener("click", dfRun);
  $("dfOnly").addEventListener("change", () => { if ($("dfOut").childNodes.length || $("dfA").value || $("dfB").value) dfRun(); });
  $("dfSwap").addEventListener("click", () => {
    const a = $("dfA").value;
    $("dfA").value = $("dfB").value;
    $("dfB").value = a;
  });
  $("dfClear").addEventListener("click", () => {
    $("dfA").value = ""; $("dfB").value = ""; $("dfOut").textContent = ""; status($("dfStatus"), "");
  });

  // ---------------------------------------------------------------------
  // curl / HAR
  // ---------------------------------------------------------------------

  let hcEntries = [];

  function hcInfoRow(label, value) {
    const tr = document.createElement("tr");
    const a = document.createElement("td"), b = document.createElement("td");
    a.textContent = label; b.textContent = value;
    tr.append(a, b);
    $("hcInfo").appendChild(tr);
  }

  function hcResetOutput() {
    $("hcInfo").innerHTML = "";
    $("hcInfoWrap").classList.add("hidden");
    $("hcBody").value = "";
    $("hcHarControls").classList.add("hidden");
    hcEntries = [];
  }

  function hcShowEntry() {
    const e = hcEntries[Number($("hcEntry").value)];
    if (!e) return;
    $("hcInfo").innerHTML = "";
    hcInfoRow("Method", e.method || "");
    hcInfoRow("URL", e.url || "");
    hcInfoRow("Status", String(e.status));
    hcInfoRow("Tipe", e.mime || "");
    $("hcInfoWrap").classList.remove("hidden");
    const body = $("hcWhich").value === "request" ? e.requestBody : e.responseBody;
    $("hcBody").value = prettyIfJson(body);
  }

  function hcAnalyze() {
    const st = $("hcStatus");
    const text = $("hcInput").value.trim();
    hcResetOutput();
    if (!text) { status(st, "Input kosong.", "danger"); return; }
    try {
      if (/^curl(\.exe)?\b/i.test(text)) {
        const r = HarCurlTools.parseCurl(text);
        hcInfoRow("Method", r.method);
        hcInfoRow("URL", r.url);
        r.headers.forEach((h) => hcInfoRow("Header", h.name + ": " + h.value));
        if (r.user) hcInfoRow("Basic auth", r.user.split(":")[0] + ":***");
        $("hcInfoWrap").classList.remove("hidden");
        $("hcBody").value = r.body === null ? "" : prettyIfJson(r.body);
        status(st, r.notes.length ? r.notes.join(" ") : (r.body === null ? "Perintah ini tidak punya body (hanya respons server yang berisi data)." : "Perintah curl dibaca."), r.notes.length || r.body === null ? "warning" : "success");
      } else {
        hcEntries = HarCurlTools.parseHar(text);
        if (!hcEntries.length) throw new Error("HAR tidak berisi request.");
        fillSelect($("hcEntry"), hcEntries.map((e) => [String(e.index), (e.method || "?") + " " + e.status + "  " + (e.url || "")]));
        $("hcHarControls").classList.remove("hidden");
        hcShowEntry();
        status(st, hcEntries.length + " request ditemukan.", "success");
      }
    } catch (err) {
      status(st, err.message, "danger");
    }
  }

  $("hcAnalyze").addEventListener("click", hcAnalyze);
  $("hcEntry").addEventListener("change", hcShowEntry);
  $("hcWhich").addEventListener("change", hcShowEntry);
  $("hcPick").addEventListener("click", () => $("hcFile").click());
  $("hcFile").addEventListener("change", async () => {
    const f = $("hcFile").files[0];
    if (!f) return;
    $("hcInput").value = await f.text();
    $("hcFile").value = "";
    hcAnalyze();
  });
  $("hcClear").addEventListener("click", () => {
    $("hcInput").value = ""; hcResetOutput(); status($("hcStatus"), "");
  });
  $("hcCopy").addEventListener("click", () => copyText($("hcBody").value));
  $("hcToParser").addEventListener("click", () => sendToParser($("hcBody").value, $("hcStatus")));

  // ---------------------------------------------------------------------
  // The kit script is deferred, so wait until it is ready before clicking a tab.
  document.addEventListener("DOMContentLoaded", showTool);
})();
