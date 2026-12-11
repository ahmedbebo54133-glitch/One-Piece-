/* ==========================================================
   ONE PIECE STORE — إشعار تليجرام لصاحب المتجر
   Vercel Serverless Function (Node).  المسار: /api/notify
   ----------------------------------------------------------
   التوكن وchat_id بيتقروا من process.env بس:
     TELEGRAM_BOT_TOKEN
     TELEGRAM_CHAT_ID
   دومينات المتجر المسموح لها تتصل بالـendpoint:
     ALLOWED_ORIGINS  (اختياري — قائمة مفصولة بفاصلة، بتتضاف على الافتراضي)
   ممنوع أي توكن في الفرونت أو في أي ملف في المشروع، وممنوع يتسجل في اللوجز.
   ========================================================== */
'use strict';

var TELEGRAM_URL = 'https://api.telegram.org';
var TELEGRAM_TIMEOUT_MS = 8000;
var MAX_TEXT = 2000;
var MAX_BODY_BYTES = 8192;

/* الدومينات الرسمية للمتجر. لو الدومين اتغير تاني، يتضاف هنا
   أو في متغير البيئة ALLOWED_ORIGINS من غير ما نلمس الكود. */
var DEFAULT_ORIGINS = [
  'https://onepiece-store-eg.vercel.app',
  'https://onepiece-mu-ashen.vercel.app',
  'https://one-piece-store-theta.vercel.app'
];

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

function norm(o) {
  return String(o).trim().toLowerCase().replace(/\/+$/, '');
}

/* حماية بسيطة من العبث: لو الطلب جاي من origin مش بتاع المتجر نرفضه */
function originOk(req) {
  var origin = req.headers && req.headers.origin;
  if (!origin) return true;                    // مش متصفح (سيرفر/تست) — مفيش origin
  var o = norm(Array.isArray(origin) ? origin[0] : origin);
  if (!o) return true;

  var list = DEFAULT_ORIGINS.map(norm);
  String(process.env.ALLOWED_ORIGINS || '').split(',').forEach(function (s) {
    var v = norm(s);
    if (v) list.push(v);
  });
  if (list.indexOf(o) !== -1) return true;

  /* أي نشر تاني لنفس المشروع على Vercel (preview) أو دومين بديل باسم المشروع */
  var m = /^https:\/\/([a-z0-9-]+)\.vercel\.app$/.exec(o);
  if (m && /one-?piece/.test(m[1])) return true;

  /* تجربة محلية */
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;

  return false;
}

/* نداء تليجرام. بيرجع { ok:true } أو { ok:false, status, desc } */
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
      /* كود الخطأ من تليجرام نفسه — مفيهوش توكن ولا chat_id */
      return { ok: false, status: r.status, desc: (d && d.description) ? String(d.description) : '' };
    }, function () { return { ok: false, status: r.status, desc: 'bad json' }; });
  }).catch(function (e) {
    return { ok: false, status: 0, desc: (e && e.name) === 'AbortError' ? 'timeout' : 'network' };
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
    /* سبب الفشل بيرجع للفرونت (بدون توكن) عشان يتشخص بسرعة */
    send(res, 502, { ok: false, error: 'telegram', status: out.status || 0, desc: out.desc || '' });
    return;
  }
  send(res, 200, { ok: true });
};
