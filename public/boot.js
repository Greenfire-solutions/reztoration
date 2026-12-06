// Loaded first, as a plain script in old-style JavaScript so it runs on any phone.
// It tells the server how far the page got on this device (started, map loaded, or the
// exact error), so a page that breaks on someone's phone can be seen and fixed.
// It sends no name, no address and no IP-derived detail: only the stage, the error text,
// the browser's own user agent string and the screen size.
(function () {
  var sent = 0;
  function report(stage, msg) {
    if (sent >= 10) return;
    sent++;
    try {
      var body = JSON.stringify({
        stage: String(stage),
        msg: String(msg == null ? '' : msg).slice(0, 600),
        ua: String(navigator.userAgent || '').slice(0, 300),
        w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1,
        at: String(location.hash || '').slice(0, 60)
      });
      if (window.fetch) {
        window.fetch('/api/oops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: body, keepalive: true })['catch'](function () {});
      } else {
        var x = new XMLHttpRequest();
        x.open('POST', '/api/oops');
        x.setRequestHeader('content-type', 'application/json');
        x.send(body);
      }
    } catch (e) {}
  }
  window.__rezReport = report;
  window.addEventListener('error', function (e) {
    var where = (String(e.filename || '').split('/').pop() || '?') + ':' + (e.lineno || 0) + ':' + (e.colno || 0);
    report('error', (e.message || 'unknown error') + ' @ ' + where + (e.error && e.error.stack ? '\n' + String(e.error.stack).slice(0, 400) : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    report('rejection', r && (r.stack || r.message) ? (r.stack || r.message) : String(r));
  });
  report('start', '');
  setTimeout(function () {
    if (!window.__rez) report('never-started', 'the page script did not run within 12 seconds');
    else if (!window.__rezLoaded) report('still-loading', 'the map data had not finished after 12 seconds');
  }, 12000);
})();
