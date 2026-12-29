/**
 * Email-code sign-in + calls to the Apps Script API (Api.gs).
 * API.run works like google.script.run:
 *   API.run.withSuccessHandler(f).withFailureHandler(g).getDashboard(filters)
 * Calls made before sign-in, or after the sign-in expires, wait and run once the person signs in.
 */
var API = (function () {
  var FUNCTIONS = ['getDashboard', 'getFormOptions', 'getRecentCases', 'suggestForForm', 'submitFromForm'];
  var KEY = 'hh_session', token = '', waiting = [], gate = null, email = '';
  var $ = function (id) { return document.getElementById(id); };

  function valid(t) {
    try { return JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).exp > Date.now() + 30000; } catch (e) { return false; }
  }
  function save(t) {
    token = t;
    try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) {}
    if ($('signOut')) $('signOut').style.display = t ? '' : 'none';
  }
  try { token = localStorage.getItem(KEY) || ''; } catch (e) {}

  /** Sends one request. cb gets the server's answer, or null if there was none. */
  function post(body, cb) {
    fetch(APP_CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // plain text avoids a CORS pre-check, which Apps Script cannot answer
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }).catch(function () { return null; }).then(cb);
  }

  function call(req) {
    if (!valid(token)) { waiting.push(req); showGate('Sign in with your work email to continue.'); return; }
    var used = token;
    post({ fn: req.fn, args: req.args, token: used }, function (res) {
      if (!res) {
        fail(req, req.fn === 'submitFromForm'
          ? 'No reply from the server. The case may already be saved: press Refresh in "My recent cases" before submitting again.'
          : 'Could not reach the server. Check your internet and try again.');
      } else if (res.ok) {
        if (req.ok) req.ok(res.data);
      } else if (res.code === 'AUTH') {
        if (token === used) save('');
        waiting.push(req);
        if (valid(token)) flush(); else showGate('Your sign-in has expired. Please sign in again.');
      } else {
        fail(req, res.msg);
        if (res.code === 'DENIED') showGate(res.msg, true);
      }
    });
  }
  function fail(req, msg) { if (req.bad) req.bad(new Error(msg)); else if (window.console) console.error(req.fn + ': ' + msg); }
  function flush() { var w = waiting; waiting = []; w.forEach(call); }

  function showGate(msg, denied) {
    if (!document.body) { document.addEventListener('DOMContentLoaded', function () { showGate(msg, denied); }); return; }
    if (!gate) buildGate();
    if (gate.style.display !== 'grid') { gate.style.display = 'grid'; step(false); }
    $('signinMsg').textContent = msg;
    $('signinAlt').style.display = denied && /finder/.test(location.pathname) ? 'block' : 'none';
    if (/^PASTE/.test(APP_CONFIG.API_URL)) {
      $('signinMsg').textContent = 'Setup is not finished: fill in config.js.';
      $('signinForm').style.display = 'none';
    }
  }
  function buildGate() {
    var input = 'width:100%;height:44px;border:1px solid #c6d3de;border-radius:10px;padding:0 12px;font:inherit;font-size:16px;box-sizing:border-box;';
    gate = document.createElement('div');
    gate.id = 'signin';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.setAttribute('aria-label', 'Sign in');
    gate.style.cssText = 'position:fixed;inset:0;z-index:100;display:none;place-items:center;padding:16px;background:rgba(15,34,51,.55)';
    gate.innerHTML = '<div style="background:#fff;border-radius:14px;padding:28px;max-width:380px;width:100%;box-sizing:border-box;text-align:center">' +
      '<img src="icon.svg" alt="" width="52" height="52" style="display:block;margin:0 auto 10px"><h2 style="margin:0 0 8px;font-size:19px">Hexa Health Finder</h2><p id="signinMsg" role="status" style="margin:0 0 18px;color:#4a5d70"></p>' +
      '<form id="signinForm" style="margin:0">' +
      '<input id="signinEmail" type="email" required autocomplete="email" aria-label="Work email" placeholder="name@company.com" style="' + input + '">' +
      '<input id="signinCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code" placeholder="6-digit code" style="' + input + 'text-align:center;letter-spacing:4px">' +
      '<button id="signinGo" type="submit" style="margin-top:12px;width:100%;height:44px;border:0;border-radius:10px;background:#0b6e74;color:#fff;font:inherit;font-weight:600;cursor:pointer"></button>' +
      '<button id="signinBack" type="button" style="margin-top:12px;border:0;background:none;color:#0b6e74;font:inherit;cursor:pointer;text-decoration:underline">Use another email or get a new code</button></form>' +
      '<p id="signinAlt" style="margin:16px 0 0"><a href="./">Open the ATS Dashboard</a></p></div>';
    document.body.appendChild(gate);
    $('signinForm').addEventListener('submit', function (e) { e.preventDefault(); $('signinCode').style.display === 'none' ? askCode() : checkCode(); });
    $('signinBack').addEventListener('click', function () { step(false); $('signinMsg').textContent = 'Sign in with your work email to continue.'; });
  }
  function step(codeSent) {
    $('signinEmail').style.display = codeSent ? 'none' : '';
    $('signinCode').style.display = $('signinBack').style.display = codeSent ? '' : 'none';
    $('signinCode').value = '';
    $('signinGo').textContent = codeSent ? 'Sign in' : 'Email me a code';
    $(codeSent ? 'signinCode' : 'signinEmail').focus();
  }
  function ask(body, then) {
    $('signinGo').disabled = true;
    $('signinMsg').textContent = 'Please wait...';
    post(body, function (res) {
      $('signinGo').disabled = false;
      if (res && res.ok) then(res.data);
      else $('signinMsg').textContent = res ? res.msg : 'Could not reach the server. Check your internet and try again.';
    });
  }
  function askCode() {
    email = $('signinEmail').value.trim();
    ask({ fn: 'requestCode', email: email }, function (msg) { step(true); $('signinMsg').textContent = msg; });
  }
  function checkCode() {
    ask({ fn: 'verifyCode', email: email, code: $('signinCode').value.trim() }, function (t) {
      save(t);
      gate.style.display = 'none';
      // After "no access" nothing is waiting, so load the page again for the new person.
      if (waiting.length) flush(); else location.reload();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var top = document.querySelector('.top-meta');
    if (!top) return;
    var b = document.createElement('button');
    b.id = 'signOut'; b.type = 'button'; b.className = 'pill-btn'; b.textContent = 'Sign out'; b.style.marginLeft = '8px';
    b.style.display = valid(token) ? '' : 'none';
    b.addEventListener('click', function () { save(''); location.reload(); });
    top.appendChild(b);
  });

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
