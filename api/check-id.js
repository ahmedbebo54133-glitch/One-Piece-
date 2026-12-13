/* ==========================================================
   ONE PIECE STORE — التحقق من ID موبايل ليجند
   Vercel Serverless Function (Node).  المسار: /api/check-id
   ----------------------------------------------------------
   المفتاح بيتقرأ من process.env.RAPIDAPI_KEY بس.
   ممنوع يتحط في الفرونت أو في أي ملف في المشروع، وممنوع يتسجل في اللوجز.
   ========================================================== */
'use strict';

var PROVIDER_HOST = 'game-id-checker-api.p.rapidapi.com';
var PROVIDER_URL = 'https://' + PROVIDER_HOST + '/check';
var PROVIDER_TIMEOUT_MS = 8000;

var CACHE_TTL_MS = 10 * 60 * 1000;   // 10 دقايق
var CACHE_MAX = 500;                 // أقصى عدد مدخلات في الكاش (حماية للذاكرة)
var RATE_WINDOW_MS = 60 * 1000;      // دقيقة
var RATE_MAX = 20;                   // 20 طلب في الدقيقة لكل IP
var MAX_BODY_BYTES = 4096;

var cache = new Map();   // "playerId:zoneId" -> { at: ms, out: {valid,nickname} }
var hits = new Map();    // ip -> { count, resetAt }

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function clientIp(req) {
  var xf = req.headers && req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf) return xf.split(',')[0].trim();
  if (Array.isArray(xf) && xf.length) return String(xf[0]).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

/* rate limit بسيط في الذاكرة: بيرجع false لو المستخدم عدّى الحد */
function rateOk(ip, now) {
  var rec = hits.get(ip);
  if (!rec || now >= rec.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (hits.size > 2000) {
      hits.forEach(function (v, k) { if (now >= v.resetAt) hits.delete(k); });
    }
    return true;
  }
  rec.count += 1;
  return rec.count <= RATE_MAX;
}

function cacheGet(key, now) {
  var rec = cache.get(key);
  if (!rec) return null;
  if (now - rec.at > CACHE_TTL_MS) { cache.delete(key); return null; }
  return rec.out;
}

function cacheSet(key, out, now) {
  if (cache.size >= CACHE_MAX) {
    var oldestKey = null, oldestAt = Infinity;
    cache.forEach(function (v, k) { if (v.at < oldestAt) { oldestAt = v.at; oldestKey = k; } });
    if (oldestKey !== null) cache.delete(oldestKey);
  }
  cache.set(key, { at: now, out: out });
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

/* نداء المزوّد. بيرجع { ok:true, valid, nickname } أو { ok:false } */
function askProvider(playerId, zoneId, key, game) {
  var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, PROVIDER_TIMEOUT_MS);

  return fetch(PROVIDER_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-rapidapi-key': key,
      'x-rapidapi-host': PROVIDER_HOST
    },
    body: JSON.stringify(zoneId
      ? { game: game || 'mlbb', player_id: playerId, zone_id: zoneId }
      : { game: game || 'mlbb', player_id: playerId }),
    signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    if (!r.ok) return { ok: false, pstatus: r.status };
    return r.json().then(function (d) {
      if (!d || d.success !== true || !d.data) return { ok: false };
      var valid = d.data.valid === true;
      var nick = valid && d.data.nickname ? String(d.data.nickname) : null;
      return { ok: true, valid: valid, nickname: nick };
    }, function () { return { ok: false }; });
  }).catch(function () {
    return { ok: false };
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
    send(res, 405, { error: 'method' });
    return;
  }

  var now = Date.now();
  var ip = clientIp(req);
  if (!rateOk(ip, now)) {
    send(res, 429, { error: 'rate' });
    return;
  }

  var body = await readBody(req);
  var playerId = body && body.playerId != null ? String(body.playerId).trim() : '';
  var zoneId = body && body.zoneId != null ? String(body.zoneId).trim() : '';

  /* اللعبة: mlbb (افتراضي، بيفضل زي ما هو) أو pubgm (ببجي، من غير سيرفر) */
  var gameId = body && body.game != null ? String(body.game).trim().toLowerCase() : 'mlbb';
  if (gameId !== 'mlbb' && gameId !== 'pubgm') {
    send(res, 400, { error: 'game' });
    return;
  }

  /* المدخلات: أرقام بس، وطول معقول */
  if (gameId === 'pubgm') {
    zoneId = '';
    if (!/^\d{4,32}$/.test(playerId)) {
      send(res, 400, { error: 'input' });
      return;
    }
  } else if (!/^\d{4,15}$/.test(playerId) || !/^\d{1,6}$/.test(zoneId)) {
    send(res, 400, { error: 'input' });
    return;
  }

  var key = gameId + ':' + playerId + (zoneId ? ':' + zoneId : '');
  var cached = cacheGet(key, now);
  if (cached) {
    send(res, 200, cached);
    return;
  }

  var apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) {
    /* من غير مفتاح مفيش نداء — والفرونت بيتعامل معاها كفشل عادي */
    send(res, 500, { error: 'config' });
    return;
  }

  var out = await askProvider(playerId, zoneId, apiKey, gameId);
  if (!out.ok) {
    send(res, 502, { error: 'provider', pstatus: out.pstatus || 0 });
    return;
  }

  var payload = { valid: out.valid, nickname: out.nickname };
  cacheSet(key, payload, now);
  send(res, 200, payload);
};
