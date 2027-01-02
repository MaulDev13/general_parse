const input = document.getElementById("inputText");
const result = document.getElementById("resultText");
const resultTree = document.getElementById("resultTree");
const outputMode = document.getElementById("outputMode");

// Last successful parse, kept so the output format can be switched
// without re-parsing.
let lastParsed = null;

// ---------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------

// Writes one batchexecute-style chunk: "<length>\n<json>".
function frame(value) {
    const json = JSON.stringify(value);
    return json.length + "\n" + json;
}

function buildSample1() {
    // The RPC body is itself a JSON document stored as a string
    // (double-encoded), like the real wrb.fr responses.
    const payload = [
        null,
        [
            ["rev-AbC123", "Alice", [5, "Tempat nyaman, kopi enak"], 1712345678, ["place-9X7Q", -6.2088, 106.8456]],
            ["rev-DeF456", "Budi", [3, "Biasa saja"], 1712999999, ["place-9X7Q", -6.2088, 106.8456]],
            ["rev-GhI789", "Citra", [4, null], 1713500000, ["place-9X7Q", -6.2088, 106.8456]]
        ],
        null,
        3
    ];

    return ")]}'\n\n" + [
        frame([["wrb.fr", "ListUgcPosts", JSON.stringify(payload), null, null, null, "generic"]]),
        frame([["di", 42], ["af.httprm", 41, "-1234567890", 5]]),
        frame([["e", 4, null, null, 132]])
    ].join("\n");
}

function buildSample2() {
    // Plain JSON (no framing), minified on purpose so beautifying is visible.
    // "meta" is a JSON string inside JSON and gets expanded automatically.
    return JSON.stringify({
        id: "order-20481",
        customer: { name: "Dewi", email: "dewi@example.com", vip: true },
        items: [
            { sku: "SKU-1001", qty: 2, price: 15000.5 },
            { sku: "SKU-2002", qty: 1, price: 99000 }
        ],
        coupon: null,
        meta: JSON.stringify({ source: "web", tags: ["promo", "new"], retry: 0 })
    });
}

function buildSample3() {
    // A capture cut off mid-chunk, plus a stray line outside the framing.
    // Demonstrates repair of unbalanced brackets and unassigned tokens.
    const full = frame([["wrb.fr", "GetItems", JSON.stringify([null, [["item-001", "Satu", 120], ["item-002", "Dua", 250]]]), null]]);
    const truncated = full.slice(0, full.length - 9);
    return ")]}'\n\n" + frame([["di", 17]]) + "\n--- stray marker ---\n" + truncated;
}

function loadSample(text) {
    input.value = text;
    result.value = "";
    resultTree.innerHTML = "";
    lastParsed = null;
}

document.getElementById("loadSample1").addEventListener("click", () => loadSample(buildSample1()));
document.getElementById("loadSample2").addEventListener("click", () => loadSample(buildSample2()));
document.getElementById("loadSample3").addEventListener("click", () => loadSample(buildSample3()));

document.getElementById("clearData").addEventListener("click", () => {
    input.value = "";
    result.value = "";
    resultTree.innerHTML = "";
    lastParsed = null;
});

// ---------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------

function renderOutput() {
    if (!lastParsed) return;
    const data = outputMode.value === "clean"
        ? ParseEngine.toPlain(lastParsed)
        : lastParsed;
    result.value = JSON.stringify(data, null, 2);
}

outputMode.addEventListener("change", renderOutput);

// Short notice that does not move the layout (shared-ui toast).
function toast(message, type) {
    if (window.SharedUI && SharedUI.toast) SharedUI.toast(message, { type: type || "info" });
}

document.getElementById("copyJson").addEventListener("click", async () => {
    const text = result.value.trim();
    if (!text) {
        toast("Belum ada hasil parse untuk disalin.", "warning");
        return;
    }
    let ok = false;
    try {
        await navigator.clipboard.writeText(text);
        ok = true;
    } catch (e) {
        result.select();
        try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
    }
    toast(ok ? "Disalin ke clipboard." : "Gagal menyalin. Salin manual dari kotak hasil.", ok ? "success" : "danger");
});

document.getElementById("downloadJson").addEventListener("click", () => {

    const text = result.value.trim();

    if (!text) {
        toast("Belum ada hasil parse untuk diunduh.", "warning");
        return;
    }

    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, "-");

    const a = document.createElement("a");
    a.href = url;
    a.download = `parse-result-${timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    URL.revokeObjectURL(url);
});

document.getElementById("parseButton").addEventListener("click", () => {
    try {
        lastParsed = ParseEngine.parse(input.value);
        renderOutput();
        ParseRenderer.render(lastParsed, resultTree);
    }
    catch (err) {
        lastParsed = null;
        result.value = err.message;
        resultTree.innerHTML = "";
    }
});

// Text sent from the Tools page ("Kirim ke Parser"): load it and parse once.
try {
    const pending = sessionStorage.getItem("parser-input");
    if (pending) {
        sessionStorage.removeItem("parser-input");
        input.value = pending;
        document.getElementById("parseButton").click();
    }
} catch (e) { /* sessionStorage unavailable */ }
