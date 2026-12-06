/* simontibensky.com/vyskum: theme toggle (shared with the main site) and the status filter. */
(function () {
  'use strict';
  var root = document.documentElement;

  /* Theme */
  var themeBtn = document.getElementById('theme-toggle');
  function isDark() {
    var t = root.getAttribute('data-theme');
    if (t) return t === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  function syncThemeColor() {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark() ? '#0C0E12' : '#F6F7F9');
  }
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = isDark() ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
      syncThemeColor();
    });
  }
  syncThemeColor();

  /* Status filter: dims chips in the overview, hides non-matching projects and empty sections */
  var chips = Array.prototype.slice.call(document.querySelectorAll('.filter .chip'));
  var projs = Array.prototype.slice.call(document.querySelectorAll('.proj'));
  var items = Array.prototype.slice.call(document.querySelectorAll('.ov-items li'));
  var secs = Array.prototype.slice.call(document.querySelectorAll('.sec:not(.sec-tail)'));
  var empty = document.querySelector('.ov-empty');

  function apply(f) {
    var all = f === 'all';
    root.classList.toggle('is-filtered', !all);
    chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.filter === f)); });
    var shown = 0;
    items.forEach(function (li) {
      var on = all || li.dataset.status === f;
      li.classList.toggle('is-dim', !on);
      if (on) shown++;
    });
    projs.forEach(function (p) { p.hidden = !(all || p.dataset.status === f); });
    secs.forEach(function (s) { s.classList.toggle('is-empty', !s.querySelector('.proj:not([hidden])')); });
    if (empty) empty.hidden = shown > 0;
  }
  chips.forEach(function (c) {
    c.addEventListener('click', function () {
      var f = c.dataset.filter;
      apply(c.getAttribute('aria-pressed') === 'true' && f !== 'all' ? 'all' : f);
    });
  });

  /* Jumping to a project from the overview always shows it, even if a filter hid it */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var el = document.getElementById(a.getAttribute('href').slice(1));
    if (el && (el.hidden || (el.closest('.sec') && el.closest('.sec').classList.contains('is-empty')))) apply('all');
  });
})();
