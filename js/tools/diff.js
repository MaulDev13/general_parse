/**
 * DiffTools
 * ---------
 * Line-based text diff (longest common subsequence). Common lines at the
 * start and end are skipped first, so large files with small edits are fast.
 */
const DiffTools = (function () {

  const MAX_CELLS = 16000000; // limit for the LCS table (rows * columns)

  function split(text) {
    if (text === "") return [];
    return text.replace(/\r\n/g, "\n").split("\n");
  }

  function normalizer(opts) {
    return (line) => {
      let s = line;
      if (opts.ignoreWhitespace) s = s.replace(/\s+/g, " ").trim();
      if (opts.ignoreCase) s = s.toLowerCase();
      return s;
    };
  }

  // Returns [{type:"eq"|"add"|"del", text, a?, b?}] with 1-based line numbers.
  function diffLines(aText, bText, opts) {
    opts = opts || {};
    const A = split(aText), B = split(bText);
    const norm = normalizer(opts);
    const nA = A.map(norm), nB = B.map(norm);

    let start = 0;
    while (start < A.length && start < B.length && nA[start] === nB[start]) start++;
    let endA = A.length, endB = B.length;
    while (endA > start && endB > start && nA[endA - 1] === nB[endB - 1]) { endA--; endB--; }

    const midA = nA.slice(start, endA), midB = nB.slice(start, endB);
    const n = midA.length, m = midB.length;
    if ((n + 1) * (m + 1) > MAX_CELLS) throw new Error("Teks terlalu besar untuk dibandingkan (" + n + " x " + m + " baris berbeda).");

    // lcs[i][j] = LCS length of midA[i..] and midB[j..]
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = midA[i] === midB[j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }

    const out = [];
    for (let i = 0; i < start; i++) out.push({ type: "eq", text: A[i], a: i + 1, b: i + 1 });

    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        out.push({ type: "eq", text: A[start + i], a: start + i + 1, b: start + j + 1 });
        i++; j++;
      } else if (i < n && (j === m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
        out.push({ type: "del", text: A[start + i], a: start + i + 1 });
        i++;
      } else {
        out.push({ type: "add", text: B[start + j], b: start + j + 1 });
        j++;
      }
    }

    for (let k = 0; k < A.length - endA; k++) {
      out.push({ type: "eq", text: A[endA + k], a: endA + k + 1, b: endB + k + 1 });
    }
    return out;
  }

  function summarize(lines) {
    let added = 0, removed = 0, same = 0;
    for (const l of lines) {
      if (l.type === "add") added++;
      else if (l.type === "del") removed++;
      else same++;
    }
    return { added, removed, same };
  }

  return { diffLines, summarize };
})();

if (typeof module !== "undefined" && module.exports) module.exports = DiffTools;
