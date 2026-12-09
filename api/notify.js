/* ==========================================================
   ONE PIECE STORE — إشعار تليجرام لصاحب المتجر
   Vercel Serverless Function (Node).  المسار: /api/notify
   ----------------------------------------------------------
   التوكن وchat_id بيتقروا من process.env بس:
     TELEGRAM_BOT_TOKEN
     TELEGRAM_CHAT_ID
   ممنوع أي توكن في الفرونت أو في أي ملف في المشروع، وممنوع يتسجل في اللوجز.
   ========================================================== */
'use strict';

var TELEGRAM_URL = 'https://api.telegram.org';
var TELEGRAM_TIMEOUT_MS = 8000;
var MAX_TEXT = 2000;
var MAX_BODY_BYTES = 8192;
var ALLOWED_ORIGIN = 'https://onepiece-mu-ashen.vercel.app';

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

/* قراءة الـbody: Vercel بيفك الـJSON لوحده، وبنفك احتياطي لو جاله نص */
function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise(function (resolve) {
    var chunks = [], size = 0, done = false;
    function finish(v) { if (!done) { done = true; resolve(v); } }
    req.on('data', function (c) {
      size += c.length;
      if (size > MAX_BODY_BYTES) { finish(null); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      try { finish(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { finish(null); }
    });
    req.on('error', function () { finish(null); });
  });
}

/* حماية بسيطة من العبث: لو الطلب جاي من origin تاني نرفضه */
function originOk(req) {
  var origin = req.headers && req.headers.origin;
  if (!origin) return true;                    // مش متصفح (سيرفر/تست) — مفيش origin
  var o = Array.isArray(origin) ? String(origin[0]) : String(origin);
  return o.indexOf(ALLOWED_ORIGIN) === 0;
}

/* نداء تليجرام. بيرجع { ok:true } أو { ok:false } */
function askTelegram(token, chatId, text) {
  var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TELEGRAM_TIMEOUT_MS);

  return fetch(TELEGRAM_URL + '/bot' + token + '/sendMessage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: text, disable_web_page_preview: true }),
    signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    return r.text().then(function (raw) {
      var d = null;
      try { d = JSON.parse(raw); } catch (e) {}
      if (!r.ok) {
        return {
          ok: false,
          status: r.status,
          desc: d && d.description ? String(d.description) : String(raw).slice(0, 200)
        };
      }
      return { ok: !!(d && d.ok === true) };
    }, function () { return { ok: false, status: 0 }; });
  }).catch(function (e) {
    return { ok: false, net: String((e && e.message) || e).slice(0, 200) };
  }).then(function (out) {
    clearTimeout(timer);
    return out;
  });
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { ok: false, error: 'method' });
    return;
  }
  if (!originOk(req)) {
    send(res, 403, { ok: false, error: 'origin' });
    return;
  }

  var body = await readBody(req);
  var text = body && body.text != null ? String(body.text) : '';
  text = text.trim();

  if (!text || text.length > MAX_TEXT) {
    send(res, 400, { ok: false, error: 'text' });
    return;
  }

  var token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  var chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) {
    /* من غير إعدادات مفيش إرسال — والفرونت بيتعامل معاها كفشل عادي */
    send(res, 500, { ok: false, error: 'config' });
    return;
  }

  var out = await askTelegram(token, chatId, text);
  if (!out.ok) {
    send(res, 502, { ok: false, diag: { status: out.status || 0, desc: out.desc || null, net: out.net || null,
      tokLen: token.length, tokOk: /^[0-9]{6,12}:[A-Za-z0-9_-]{30,}$/.test(token), tokSpace: /\s/.test(token),
      chatLen: chatId.length, chatOk: /^-?[0-9]{5,15}$/.test(chatId) } });
    return;
  }
  send(res, 200, { ok: true });
};
