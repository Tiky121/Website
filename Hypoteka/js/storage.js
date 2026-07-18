(function (global) {
  'use strict';
  const ns = global.Mortgage360 = global.Mortgage360 || {};
  const KEYS = { state: 'mortgage360:lastState:v1', scenarios: 'mortgage360:scenarios:v1', theme: 'mortgage360:theme' };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  function get(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : clone(fallback); } catch (_) { return clone(fallback); } }
  function set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; } }
  function loadState(fallback) { return get(KEYS.state, fallback); }
  function saveState(state) { return set(KEYS.state, state); }
  function loadScenarios() { return get(KEYS.scenarios, []); }
  function saveScenarios(items) { return set(KEYS.scenarios, items); }
  function loadTheme() { try { return localStorage.getItem(KEYS.theme) || 'light'; } catch (_) { return 'light'; } }
  function saveTheme(theme) { try { localStorage.setItem(KEYS.theme, theme); } catch (_) {} }
  function clearState() { try { localStorage.removeItem(KEYS.state); } catch (_) {} }
  ns.Storage = { KEYS, clone, loadState, saveState, loadScenarios, saveScenarios, loadTheme, saveTheme, clearState };
})(window);
