// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — runs before first paint (classic script in <head>) so the
// saved theme, accent and text size apply without a flash. main.js keeps the
// small 'portiondaily.ui' record in step with prefs.ui.
(function () {
  var ui = {};
  try { ui = JSON.parse(localStorage.getItem('portiondaily.ui') || '{}') || {}; } catch (e) { ui = {}; }
  var root = document.documentElement;
  var theme = ui.theme === 'light' || ui.theme === 'dark' ? ui.theme : null;
  if (!theme) {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  root.setAttribute('data-theme', theme);
  if (ui.accent && ui.accent !== 'green') root.setAttribute('data-accent', String(ui.accent));
  if (ui.largeText) root.setAttribute('data-large', '1');
})();
