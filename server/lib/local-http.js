'use strict';
// Bounded HTTP requests to local IPv4 devices. No redirects.
var http = require('http');
var url = require('url');
var msg = require('./say').msg;

/**
 * Whether an address is on the local network: private IPv4 or link-local.
 * @param {string} host
 */
function local(host) {
  var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || ''));
  if (!m) return false;
  var a = +m[1], b = +m[2];
  if ([+m[1], +m[2], +m[3], +m[4]].some(function (n) { return n > 255; })) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

// An address on the local network over HTTP, or null.
function localUrl(u) {
  var p;
  try { p = url.parse(String(u || '')); } catch (e) { return null; }
  if (!p || p.protocol !== 'http:' || !local(p.hostname)) return null;
  return p;
}

// cb(err, buffer); failed or timed-out requests are aborted here.
function fetchText(u, opts, cb) {
  var p = localUrl(u), done = false, req, timer;
  function finish(err, body) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (err && req) req.abort();
    cb(err, body);
  }
  if (!p) {
    timer = setTimeout(function () { finish(new Error(msg('srv.dlna.notLocal', 'not an address on the local network'))); }, 0);
    return;
  }
  var request = opts.request || http.request;
  req = request({
    hostname: p.hostname, port: p.port || 80, path: p.path, method: opts.body ? 'POST' : 'GET',
    headers: opts.headers || {}, agent: false
  }, function (res) {
    if (done) { res.resume(); return; }
    if (res.statusCode !== 200) return finish(new Error(msg('srv.dlna.status', 'the server answered {status}', { status: res.statusCode })));
    var chunks = [], got = 0, max = opts.max;
    res.on('data', function (c) {
      if (done) return;
      got += c.length;
      if (got > max) return finish(new Error(msg('srv.dlna.tooLarge', 'the answer was too large')));
      chunks.push(c);
    });
    res.on('end', function () { if (!done) finish(null, Buffer.concat(chunks)); });
    res.on('error', function (e) { finish(e); });
    res.on('aborted', function () { finish(new Error('response aborted')); });
  });
  function timedOut() { finish(new Error(msg('srv.dlna.timedOut', 'timed out'))); }
  if (opts.deadline) timer = setTimeout(timedOut, opts.timeout);
  else req.setTimeout(opts.timeout, timedOut);
  req.on('error', function (e) { finish(e); });
  if (opts.body) req.write(opts.body);
  req.end();
}

module.exports = { local: local, localUrl: localUrl, fetchText: fetchText };
