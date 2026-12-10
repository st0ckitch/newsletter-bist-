// Runs before the page paints (loaded without defer in <head>), so a dark
// theme never flashes white first. The choice - light, dark or auto (follow
// the device) - is kept in this browser only; shell.js switches it.
(function () {
  var pref = 'auto';
  try {
    pref = localStorage.getItem('roar-theme') || 'auto';
  } catch (e) {}
  var dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme-pref', pref);
})();
