/* ONE PIECE STORE — إشعار تليجرام لصاحب المتجر
   Netlify Function. المسار: /api/notify
   التوكن وchat_id بيتقروا من process.env بس:
     TELEGRAM_BOT_TOKEN
     TELEGRAM_CHAT_ID
   دومينات المتجر المسموح لها: ALLOWED_ORIGINS (اختياري — قائمة مفصولة بفاصلة) */
'use strict';

var TELEGRAM_URL = 'https://api.telegram.org';
var TELEGRAM_TIMEOUT_MS = 8000;
var MAX_TEXT = 2000;
var MAX_BODY_BYTES = 8192;

var DEFAULT_ORIGINS = [
  'https://onepiece-store-eg.vercel.app',
  'https://onepiece-mu-ashen.vercel.app',
  'https://one-piece-store-theta.vercel.app',
  'https://onepiece.abrdns.com'
];

function respond(status, body, extra) {
  return {
    statusCode: status,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }, extra || {}),
    body: JSON.stringify(body)
  };
}

function readBody(event) {
  var raw = event.body || '';
  if (event.isBase64Encoded) {
    try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (e) { return {}; }
  }
  if (!raw || raw.length > MAX_BODY_BYTES) return {};
  try {
    var o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}

function norm(o) {
  return String(o).trim().toLowerCase().replace(/\/+$/, '');
}

function originOf(event) {
  var h = event.headers || {};
  return h.origin || h.Origin || '';
}

/* حماية بسيطة من العبث: لو الطلب جاي من origin مش بتاع المتجر نرفضه */
function originOk(event) {
  var origin = originOf(event);
  if (!origin) return true;
  var o = norm(Array.isArray(origin) ? origin[0] : origin);
  if (!o) return true;

  var list = DEFAULT_ORIGINS.map(norm);
  String(process.env.ALLOWED_ORIGINS || '').split(',').forEach(function (s) {
    var v = norm(s);
    if (v) list.push(v);
  });
  if (list.indexOf(o) !== -1) return true;

  /* أي نشر على فيرسل أو Netlify باسم المشروع */
  var m = /^https:\/\/([a-z0-9-]+)\.vercel\.app$/.exec(o);
  if (m && /one-?piece/.test(m[1])) return true;
  var n = /^https:\/\/([a-z0-9-]+)\.netlify\.app$/.exec(o);
  if (n && /one-?piece/.test(n[1])) return true;

  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;

  return false;
}

function askTelegram(token, chatId, text) {
  var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TELEGRAM_TIMEOUT_MS);

  return fetch(TELEGRAM_URL + '/bot' + token + '/sendMessage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: text, disable_web_page_preview: true }),
    signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    return r.json().then(function (d) {
      if (r.ok && d && d.ok === true) return { ok: true };
      return { ok: false, status: r.status, desc: (d && d.description) ? String(d.description) : '' };
    }, function () { return { ok: false, status: r.status, desc: 'bad json' }; });
  }).catch(function (e) {
    return { ok: false, status: 0, desc: (e && e.name) === 'AbortError' ? 'timeout' : 'network' };
  }).then(function (out) {
    clearTimeout(timer);
    return out;
  });
}

exports.handler = async function (event) {
  var method = String(event.httpMethod || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: { Allow: 'POST, OPTIONS' }, body: '' };
  }
  if (method !== 'POST') return respond(405, { ok: false, error: 'method' }, { Allow: 'POST' });

  if (!originOk(event)) return respond(403, { ok: false, error: 'origin' });

  var body = readBody(event);
  var text = body.text != null ? String(body.text) : '';
  text = text.trim();

  if (!text || text.length > MAX_TEXT) return respond(400, { ok: false, error: 'text' });

  var token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  var chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return respond(500, { ok: false, error: 'config' });

  var out = await askTelegram(token, chatId, text);
  if (!out.ok) {
    return respond(502, { ok: false, error: 'telegram', status: out.status || 0, desc: out.desc || '' });
  }
  return respond(200, { ok: true });
};
