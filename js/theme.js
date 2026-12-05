// Theme handling: 'system' (default), 'light' or 'dark'.
// Loaded as a normal (blocking) script in <head> so the right colours apply before first paint.
(function () {
  var KEY = 'idprint.theme';
  var MODES = ['system', 'light', 'dark'];
  var ICONS = { system: '🖥️', light: '☀️', dark: '🌙' };
  var LABELS = { system: 'System', light: 'Light', dark: 'Dark' };
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try { var v = localStorage.getItem(KEY); return MODES.indexOf(v) >= 0 ? v : 'system'; } catch (e) { return 'system'; }
  }
  function resolved(mode) {
    return mode === 'system' ? (mq && mq.matches ? 'dark' : 'light') : mode;
  }
  function apply(mode) {
    var r = resolved(mode);
    document.documentElement.setAttribute('data-theme', r);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', r === 'dark' ? '#0f131a' : '#1f4fd1');
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var next = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      b.innerHTML = '<span class="t-ico" aria-hidden="true">' + ICONS[mode] + '</span><span class="t-lab">' + LABELS[mode] + '</span>';
      b.setAttribute('aria-label', 'Theme: ' + LABELS[mode] + '. Switch to ' + LABELS[next]);
      b.title = 'Theme: ' + LABELS[mode] + ' (click for ' + LABELS[next] + ')';
    }
  }

  var mode = stored();
  apply(mode);

  if (mq) {
    var onChange = function () { if (mode === 'system') apply(mode); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  // keep several open tabs in sync
  window.addEventListener('storage', function (e) { if (e.key === KEY) { mode = stored(); apply(mode); } });

  document.addEventListener('DOMContentLoaded', function () {
    apply(mode);
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-theme-toggle]');
      if (!b) return;
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      try { localStorage.setItem(KEY, mode); } catch (err) { /* private mode */ }
      apply(mode);
    });
  });
})();
