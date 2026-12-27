// Shared by every page: remember the chosen palette across pages.
(function () {
    const KEY = "shared-ui-palette";
    const root = document.documentElement;

    try {
        const saved = localStorage.getItem(KEY);
        if (saved && saved !== "teal") root.setAttribute("data-palette", saved);
    } catch (e) { /* storage unavailable */ }

    document.addEventListener("click", (e) => {
        const el = e.target.closest("[data-palette-set]");
        if (!el) return;
        try { localStorage.setItem(KEY, el.getAttribute("data-palette-set")); } catch (err) { }
    });

    // Sync the pressed state of the palette buttons with the restored value.
    document.addEventListener("DOMContentLoaded", () => {
        if (window.SharedUI) SharedUI.setPalette(root.getAttribute("data-palette") || "teal");
    });
})();
