/* Re-applies the last app theme before the app loads, so a Dark screen never flashes white.
   src/lib/theme.ts saves the theme's CSS here every time it applies one. A plain file, not inline,
   because the Content-Security-Policy allows only same-origin scripts. */
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem("aios.theme.boot") || "null");
    if (!saved || typeof saved.css !== "string") return;
    var el = document.createElement("style");
    el.id = "aios-theme";
    el.textContent = saved.css;
    document.head.appendChild(el);
    if (saved.mode) document.documentElement.setAttribute("data-app-theme", saved.mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && saved.meta) meta.setAttribute("content", saved.meta);
  } catch (e) {
    /* no saved theme: the app applies one once it loads */
  }
})();
