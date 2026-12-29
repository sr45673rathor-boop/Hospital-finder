/**
 * Google sign-in + calls to the Apps Script API (combined/Api.gs).
 * API.run works like google.script.run:
 *   API.run.withSuccessHandler(f).withFailureHandler(g).getDashboard(filters)
 * Calls made before sign-in, or after the sign-in expires, wait and run once the person signs in.
 */
var API = (function () {
  var FUNCTIONS = ['getDashboard', 'getFormOptions', 'getRecentCases', 'suggestForForm', 'submitFromForm'];
  var KEY = 'hh_token', token = '', waiting = [], gate = null, started = false;

  function expiry(t) {
    try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch (e) { return 0; }
  }
  function valid(t) { return !!t && expiry(t) > Date.now() + 30000; }
  function save(t) { token = t; try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch (e) {} }
  try { token = sessionStorage.getItem(KEY) || ''; } catch (e) {}

  function call(req) {
    if (!valid(token)) { waiting.push(req); showGate('Sign in with your work Google account to continue.'); return; }
    var used = token;
    fetch(APP_CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // plain text avoids a CORS pre-check, which Apps Script cannot answer
      body: JSON.stringify({ fn: req.fn, args: req.args, token: used })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (res.ok) return function () { if (req.ok) req.ok(res.data); };
      if (res.code === 'AUTH') return function () {
        if (token === used) save('');
        waiting.push(req);
        if (valid(token)) flush(); else showGate('Your sign-in has expired or was not accepted. Please sign in again.');
      };
      if (res.code === 'DENIED') return function () { fail(req, res.msg); showGate(res.msg, true); };
      return function () { fail(req, res.msg); };
    }, function () {
      return function () {
        fail(req, req.fn === 'submitFromForm'
          ? 'No reply from the server. The case may already be saved: press Refresh in "My recent cases" before submitting again.'
          : 'Could not reach the server. Check your internet and try again.');
      };
    }).then(function (next) { next(); });
  }
  function fail(req, msg) { if (req.bad) req.bad(new Error(msg)); else if (window.console) console.error(req.fn + ': ' + msg); }
  function flush() { var w = waiting; waiting = []; w.forEach(call); }

  function showGate(msg, denied) {
    if (!document.body) { document.addEventListener('DOMContentLoaded', function () { showGate(msg, denied); }); return; }
    if (!gate) {
      gate = document.createElement('div');
      gate.id = 'signin';
      gate.setAttribute('role', 'dialog');
      gate.setAttribute('aria-modal', 'true');
      gate.setAttribute('aria-label', 'Sign in');
      gate.style.cssText = 'position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:16px;background:rgba(15,34,51,.55)';
      gate.innerHTML = '<div style="background:#fff;border-radius:14px;padding:28px;max-width:380px;width:100%;text-align:center">' +
        '<h2 style="margin:0 0 8px;font-size:19px">Hexa Health</h2><p id="signinMsg" style="margin:0 0 18px;color:#4a5d70"></p>' +
        '<div id="signinBtn" style="display:flex;justify-content:center;min-height:44px"></div><p id="signinAlt" style="margin:16px 0 0;display:none"><a href="./">Open the ATS Dashboard</a></p></div>';
      document.body.appendChild(gate);
    }
    gate.style.display = 'grid';
    document.getElementById('signinMsg').textContent = msg;
    document.getElementById('signinAlt').style.display = denied && /finder/.test(location.pathname) ? 'block' : 'none';
    startGoogle(0);
  }
  function startGoogle(tries) {
    if (/^PASTE/.test(APP_CONFIG.CLIENT_ID) || /^PASTE/.test(APP_CONFIG.API_URL)) {
      document.getElementById('signinMsg').textContent = 'Setup is not finished: fill in config.js.';
      return;
    }
    if (started) return;
    if (!window.google || !google.accounts || !google.accounts.id) {
      if (tries > 60) document.getElementById('signinMsg').textContent = 'Google sign-in could not load. Check your internet or ad blocker, then reload this page.';
      else setTimeout(function () { startGoogle(tries + 1); }, 250);
      return;
    }
    started = true;
    google.accounts.id.initialize({ client_id: APP_CONFIG.CLIENT_ID, callback: function (r) {
      save(r.credential);
      gate.style.display = 'none';
      // After "no access" nothing is waiting, so load the page again for the new account.
      if (waiting.length) flush(); else location.reload();
    } });
    google.accounts.id.renderButton(document.getElementById('signinBtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with' });
  }

  function runner(ok, bad) {
    var r = {
      withSuccessHandler: function (f) { return runner(f, bad); },
      withFailureHandler: function (f) { return runner(ok, f); }
    };
    FUNCTIONS.forEach(function (fn) {
      r[fn] = function () { call({ fn: fn, args: Array.prototype.slice.call(arguments), ok: ok, bad: bad }); };
    });
    return r;
  }
  return { run: runner(null, null) };
})();
