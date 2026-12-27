/**
 * TimeTools
 * ---------
 * Unix timestamps (seconds / milliseconds / microseconds / nanoseconds)
 * to dates in several time zones, and back. JavaScript Dates only keep
 * millisecond precision, so finer digits are shown as given but not
 * used for the date output.
 */
const TimeTools = (function () {

  const UNITS = {
    s: { label: "Detik", perSecond: 1n },
    ms: { label: "Milidetik", perSecond: 1000n },
    us: { label: "Mikrodetik", perSecond: 1000000n },
    ns: { label: "Nanodetik", perSecond: 1000000000n }
  };

  // Magnitude thresholds: < 1e11 s (year 5138), < 1e14 ms, < 1e17 us, else ns.
  function detectUnit(intValue) {
    const a = intValue < 0n ? -intValue : intValue;
    if (a < 100000000000n) return "s";
    if (a < 100000000000000n) return "ms";
    if (a < 100000000000000000n) return "us";
    return "ns";
  }

  // Parses "1712345678", "1712345678.5", "-86400". Returns { ms, unit } where
  // ms is a Number of milliseconds since the epoch.
  function parseTimestamp(text, unitHint) {
    const t = String(text).trim().replace(/[_,\s]/g, "");
    if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error("Timestamp harus berupa angka.");

    const neg = t[0] === "-";
    const [intPart, fracPart = ""] = t.replace("-", "").split(".");
    let big = BigInt(intPart) * (neg ? -1n : 1n);
    const unit = unitHint && unitHint !== "auto" ? unitHint : detectUnit(big);
    const per = UNITS[unit].perSecond;

    // milliseconds = value * 1000 / perSecond, keeping the fractional part
    const fracDigits = fracPart.length;
    const scaled = BigInt(intPart + fracPart) * (neg ? -1n : 1n);
    const denom = per * 10n ** BigInt(fracDigits);
    const ms = Number((scaled * 1000n) / denom);
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) throw new Error("Timestamp di luar rentang tanggal yang didukung.");
    return { ms, unit };
  }

  function pad(n, w) { return String(n).padStart(w || 2, "0"); }

  // "2024-04-05 19:34:38.000 GMT+07:00" in the given IANA time zone.
  function formatInZone(ms, timeZone) {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset"
    });
    const p = {};
    for (const part of dtf.formatToParts(new Date(ms))) p[part.type] = part.value;
    const msPart = pad(((ms % 1000) + 1000) % 1000, 3);
    const off = (p.timeZoneName || "GMT").replace("GMT", "UTC") === "UTC" ? "UTC+00:00" : p.timeZoneName.replace("GMT", "UTC");
    return p.year + "-" + p.month + "-" + p.day + " " + p.hour + ":" + p.minute + ":" + p.second + "." + msPart + " (" + off + ")";
  }

  function relative(deltaSeconds) {
    const abs = Math.abs(deltaSeconds);
    const units = [
      ["tahun", 31536000], ["bulan", 2592000], ["hari", 86400],
      ["jam", 3600], ["menit", 60], ["detik", 1]
    ];
    let text = "kurang dari 1 detik";
    for (const [name, size] of units) {
      if (abs >= size) { text = Math.floor(abs / size) + " " + name; break; }
    }
    if (abs < 1) return "sekarang";
    return deltaSeconds < 0 ? text + " yang lalu" : text + " lagi";
  }

  function localZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  }

  // Everything we can say about one instant, as [label, value] rows.
  function describe(ms, timeZone, nowMs) {
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    const d = new Date(ms);
    const sec = Math.floor(ms / 1000);
    const rows = [
      ["Unix (detik)", String(sec)],
      ["Unix (milidetik)", String(ms)],
      ["Unix (mikrodetik)", String(BigInt(ms) * 1000n)],
      ["Unix (nanodetik)", String(BigInt(ms) * 1000000n)],
      ["ISO 8601 (UTC)", d.toISOString()],
      ["UTC", formatInZone(ms, "UTC")],
      ["Lokal (" + localZone() + ")", formatInZone(ms, localZone())]
    ];
    if (timeZone && timeZone !== "local" && timeZone !== "UTC" && timeZone !== localZone()) {
      rows.push([timeZone, formatInZone(ms, timeZone)]);
    }
    rows.push(["Relatif", relative((ms - now) / 1000)]);
    return rows;
  }

  // Date text -> ms. Text without an offset (e.g. "2024-04-05 19:34") is
  // read as local time of the browser.
  function parseDate(text) {
    const t = String(text).trim();
    if (!t) throw new Error("Tanggal kosong.");
    const normalized = /^\d{4}-\d{2}-\d{2} \d/.test(t) ? t.replace(" ", "T") : t;
    const ms = Date.parse(normalized);
    if (Number.isNaN(ms)) throw new Error("Format tanggal tidak dikenali. Contoh: 2024-04-05T19:34:38+07:00");
    return ms;
  }

  const COMMON_ZONES = [
    "UTC", "Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura", "Asia/Singapore",
    "Asia/Tokyo", "Asia/Kolkata", "Asia/Dubai", "Europe/London", "Europe/Paris",
    "Europe/Moscow", "America/New_York", "America/Chicago", "America/Los_Angeles",
    "Australia/Sydney", "Pacific/Auckland"
  ];

  return { UNITS, detectUnit, parseTimestamp, parseDate, describe, formatInZone, relative, localZone, COMMON_ZONES };
})();

if (typeof module !== "undefined" && module.exports) module.exports = TimeTools;
