// Shared by every page: remember the chosen color palette.
//
// Storage keys match the other MaulDev sites (mauldev13.github.io and
// /learning/): "palette" here, and "theme" for light/dark (set through
// <html data-theme-key="theme">). They live on the same origin, so they
// share localStorage and therefore the same palette and theme.
// The early apply (no flash on load) is the inline script in each page's <head>.
(function () {
    const KEY = "palette";
    const VALID = ["teal", "ocean", "rose"];

    document.addEventListener("click", (e) => {
        const el = e.target.closest("[data-palette-set]");
        if (!el) return;
        const name = el.getAttribute("data-palette-set");
        if (!VALID.includes(name)) return;
        try { localStorage.setItem(KEY, name); } catch (err) { /* storage unavailable */ }
    });

    // The palette is already applied before paint; refresh the menu's pressed state.
    document.addEventListener("DOMContentLoaded", () => {
        if (window.SharedUI) SharedUI.setPalette(document.documentElement.getAttribute("data-palette") || "teal");
    });
})();
