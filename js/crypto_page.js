// UI wiring for crypto.html. The cryptography lives in js/crypto_engine.js.
(function () {

  const $ = (id) => document.getElementById(id);

  const STATUS_BADGE = { "Aman": "badge--success", "Legacy": "badge--warning", "Rusak": "badge--danger" };
  const PANELS = ["encrypt", "hash", "file", "generator"];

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

  function cell(text) {
    const td = document.createElement("td");
    td.textContent = text;
    return td;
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

  // ---------------------------------------------------------------------
  // Panel switching (#hash)
  // ---------------------------------------------------------------------

  // shared-ui's [data-tabs] script switches the panels (mouse and keyboard).
  // This code only connects the tabs to the URL hash, so the navbar links
  // and reloads open the right panel.
  function panelFromHash() {
    const h = location.hash.slice(1);
    return PANELS.includes(h) ? h : "encrypt";
  }

  function showPanel() {
    const id = panelFromHash();
    const tab = $("tab-" + id);
    if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
    document.title = "Crypto: " + id;
  }

  new MutationObserver(() => {
    const sel = document.querySelector('#cryptoPicker [aria-selected="true"]');
    if (!sel) return;
    if (location.hash.slice(1) !== sel.dataset.tool) history.replaceState(null, "", "#" + sel.dataset.tool);
    document.title = "Crypto: " + sel.dataset.tool;
  }).observe($("cryptoPicker"), { attributes: true, attributeFilter: ["aria-selected"], subtree: true });

  window.addEventListener("hashchange", showPanel);

  // ---------------------------------------------------------------------
  // Encrypt / Decrypt
  // ---------------------------------------------------------------------

  const encAlgo = $("encAlgo");

  fillSelect(encAlgo, CryptoEngine.CIPHERS.map((c) => [String(c.id), c.name]));
  encAlgo.value = "3"; // AES-256-GCM

  function encHint() {
    const c = CryptoEngine.CIPHERS.find((x) => String(x.id) === encAlgo.value);
    $("encHint").textContent = c
      ? c.keyBits + "-bit, nonce " + c.nonceBytes * 8 + "-bit, tag " + c.tagBytes * 8 + "-bit. " + c.traits + "."
      : "";
  }

  function highlightRows(tbodySelector, algo) {
    document.querySelectorAll(tbodySelector + " tr").forEach((tr) => {
      tr.classList.toggle("selected", tr.dataset.algo === algo);
    });
  }

  function buildCipherTable() {
    const body = document.querySelector("#cipherTable tbody");
    CryptoEngine.CIPHERS.forEach((c) => {
      const tr = document.createElement("tr");
      tr.className = "is-clickable";
      tr.dataset.algo = String(c.id);
      tr.append(cell(c.name), cell(c.keyBits + "-bit"), cell(c.type), cell(c.traits));
      body.appendChild(tr);
    });
  }

  async function encRun(task, okMessage) {
    const buttons = [$("encryptButton"), $("decryptButton")];
    status($("encStatus"), "");
    buttons.forEach((b) => (b.disabled = true));
    try {
      const out = await task();
      $("encOutput").value = out.text;
      status($("encStatus"), out.message || okMessage, "success");
    } catch (err) {
      $("encOutput").value = "";
      status($("encStatus"), err.message, "danger");
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  $("encryptButton").addEventListener("click", () =>
    encRun(async () => ({
      text: await CryptoEngine.encrypt($("encInput").value, $("encPassword").value, Number(encAlgo.value))
    }), "Enkripsi berhasil (" + encAlgo.options[encAlgo.selectedIndex].textContent + ")."));

  $("decryptButton").addEventListener("click", () =>
    encRun(async () => {
      const r = await CryptoEngine.decrypt($("encInput").value, $("encPassword").value);
      return { text: r.text, message: "Dekripsi berhasil (" + r.algorithm + ")." };
    }));

  $("swapButton").addEventListener("click", () => {
    if (!$("encOutput").value) return;
    $("encInput").value = $("encOutput").value;
    $("encOutput").value = "";
    status($("encStatus"), "");
  });

  $("clearEnc").addEventListener("click", () => {
    $("encInput").value = ""; $("encOutput").value = ""; $("encPassword").value = "";
    status($("encStatus"), "");
  });

  $("copyEnc").addEventListener("click", () => copyText($("encOutput").value));

  encAlgo.addEventListener("change", () => { encHint(); highlightRows("#cipherTable tbody", encAlgo.value); });

  // ---------------------------------------------------------------------
  // Hash / HMAC
  // ---------------------------------------------------------------------

  const hashAlgo = $("hashAlgo");

  fillSelect(hashAlgo, CryptoEngine.HASHES.map((h) => [h.id, h.name]));
  hashAlgo.value = "sha256";

  function hashHint() {
    const h = CryptoEngine.HASHES.find((x) => x.id === hashAlgo.value);
    $("hashHint").textContent = h ? h.bits + "-bit, " + h.family + ". " + h.traits + "." : "";
  }

  function buildHashTable() {
    const body = document.querySelector("#hashTable tbody");
    CryptoEngine.HASHES.forEach((h) => {
      const tr = document.createElement("tr");
      tr.className = "is-clickable";
      tr.dataset.algo = h.id;
      const st = document.createElement("td");
      const tag = document.createElement("span");
      tag.className = "badge " + (STATUS_BADGE[h.status] || "badge--neutral");
      tag.textContent = h.status;
      st.appendChild(tag);
      tr.append(cell(h.name), cell(h.bits + "-bit"), cell(h.family), st, cell(h.traits));
      body.appendChild(tr);
    });
  }

  $("hashButton").addEventListener("click", () => {
    const st = $("hashStatus");
    try {
      const key = $("hashKey").value;
      const digest = CryptoEngine.hash($("hashInput").value, hashAlgo.value, key);
      $("hashOutput").value = digest;
      const expected = $("hashExpected").value;
      if (expected.trim()) {
        const r = CryptoEngine.compareHash(expected, digest);
        status(st, r.match ? "COCOK: hash sama dengan yang diharapkan." : "TIDAK COCOK: hash berbeda dari yang diharapkan.",
          r.match ? "success" : "danger");
      } else {
        status(st, key ? "HMAC dihitung." : "Hash dihitung.", "success");
      }
    } catch (err) {
      $("hashOutput").value = "";
      status(st, err.message, "danger");
    }
  });

  $("clearHash").addEventListener("click", () => {
    $("hashInput").value = ""; $("hashOutput").value = ""; $("hashKey").value = ""; $("hashExpected").value = "";
    status($("hashStatus"), "");
  });

  $("copyHash").addEventListener("click", () => copyText($("hashOutput").value));

  hashAlgo.addEventListener("change", () => { hashHint(); highlightRows("#hashTable tbody", hashAlgo.value); });

  // ---------------------------------------------------------------------
  // Table row clicks: select the algorithm
  // ---------------------------------------------------------------------

  $("cipherTable").addEventListener("click", (e) => {
    const tr = e.target.closest("tbody tr");
    if (!tr) return;
    encAlgo.value = tr.dataset.algo;
    encAlgo.dispatchEvent(new Event("change"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  $("hashTable").addEventListener("click", (e) => {
    const tr = e.target.closest("tbody tr");
    if (!tr) return;
    hashAlgo.value = tr.dataset.algo;
    hashAlgo.dispatchEvent(new Event("change"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ---------------------------------------------------------------------
  // Hash file
  // ---------------------------------------------------------------------

  const fhAlgo = $("fhAlgo");
  const fhDrop = $("fhDrop");
  const fhFile = $("fhFile");
  const fhOutput = $("fhOutput");
  const fhStatus = $("fhStatus");
  const fhExpected = $("fhExpected");
  let fhLastFile = null;

  fillSelect(fhAlgo, CryptoEngine.HASHES.map((h) => [h.id, h.name]));
  fhAlgo.value = "sha256";

  function fhCompare() {
    if (!fhOutput.value || !fhExpected.value.trim()) return false;
    try {
      const r = CryptoEngine.compareHash(fhExpected.value, fhOutput.value);
      status(fhStatus, r.match ? "COCOK: hash file sama dengan yang diharapkan." : "TIDAK COCOK: hash file berbeda dari yang diharapkan.",
        r.match ? "success" : "danger");
    } catch (err) {
      status(fhStatus, err.message, "danger");
    }
    return true;
  }

  async function fhHash(file) {
    if (!file) return;
    fhOutput.value = "";
    status(fhStatus, "Menghitung " + file.name + " ...");
    try {
      fhOutput.value = await CryptoEngine.hashFile(file, fhAlgo.value, (p) => {
        status(fhStatus, "Menghitung " + file.name + " ... " + Math.round(p * 100) + "%");
      });
      if (!fhCompare()) status(fhStatus, file.name + " (" + file.size.toLocaleString() + " byte) selesai dihitung.", "success");
    } catch (err) {
      status(fhStatus, err.message, "danger");
    }
  }

  function fhPick(file) {
    fhLastFile = file;
    fhHash(file);
  }
  window.__fhPick = fhPick; // used by automated checks

  fhDrop.addEventListener("click", () => fhFile.click());
  fhDrop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fhFile.click(); }
  });
  fhFile.addEventListener("change", () => { fhPick(fhFile.files[0]); fhFile.value = ""; });
  ["dragenter", "dragover"].forEach((ev) => fhDrop.addEventListener(ev, (e) => {
    e.preventDefault();
    fhDrop.classList.add("is-dragover");
  }));
  ["dragleave", "drop"].forEach((ev) => fhDrop.addEventListener(ev, (e) => {
    e.preventDefault();
    fhDrop.classList.remove("is-dragover");
  }));
  fhDrop.addEventListener("drop", (e) => fhPick(e.dataTransfer.files[0]));

  fhAlgo.addEventListener("change", () => { if (fhLastFile) fhHash(fhLastFile); });
  $("fhRecheck").addEventListener("click", () => {
    if (!fhOutput.value) { status(fhStatus, "Pilih file dulu.", "warning"); return; }
    if (!fhCompare()) status(fhStatus, "Isi hash yang diharapkan dulu.", "warning");
  });
  $("fhCopy").addEventListener("click", () => copyText(fhOutput.value));

  // ---------------------------------------------------------------------
  // Generator
  // ---------------------------------------------------------------------

  const genType = $("genType");
  const genOutput = $("genOutput");

  genType.addEventListener("change", () => {
    $("genPwOpts").classList.toggle("hidden", genType.value !== "password");
    $("genKeyOpts").classList.toggle("hidden", genType.value !== "key");
  });

  $("genButton").addEventListener("click", () => {
    try {
      const count = Number($("genCount").value);
      if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error("Jumlah harus 1 sampai 50.");
      const items = [];
      for (let i = 0; i < count; i++) {
        if (genType.value === "uuid") {
          items.push(CryptoEngine.uuidV4());
        } else if (genType.value === "key") {
          items.push(CryptoEngine.randomKey(Number($("genBytes").value), $("genFormat").value));
        } else {
          const sets = Array.from(document.querySelectorAll("[data-charset]:checked")).map((c) => c.dataset.charset);
          items.push(CryptoEngine.generatePassword(Number($("genLength").value), sets));
        }
      }
      genOutput.value = items.join("\n");
      status($("genStatus"), "");
    } catch (err) {
      genOutput.value = "";
      status($("genStatus"), err.message, "danger");
    }
  });

  $("genCopy").addEventListener("click", () => copyText(genOutput.value));

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------

  buildCipherTable();
  buildHashTable();
  encHint();
  hashHint();
  highlightRows("#cipherTable tbody", encAlgo.value);
  highlightRows("#hashTable tbody", hashAlgo.value);
  // The kit script is deferred, so wait until it is ready before clicking a tab.
  document.addEventListener("DOMContentLoaded", showPanel);
})();
