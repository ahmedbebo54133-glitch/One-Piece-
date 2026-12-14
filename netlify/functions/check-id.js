/* ==========================================================
 ONE PIECE STORE — التحقق من ID (موبايل ليجند / ببجي)
 Netlify Function. المسار العام: /api/check-id (عن طريق redirect)
 ----------------------------------------------------------
 المفتاح بيتقرأ من process.env.RAPIDAPI_KEY بس.
 ممنوع يتحط في الفرونت أو في أي ملف في المشروع، وممنوع يتسجل في اللوجز.
 ========================================================== */
'use strict';

var PROVIDER_HOST = 'game-id-checker-api.p.rapidapi.com';
var PROVIDER_URL = 'https://' + PROVIDER_HOST + '/check';

/* المزوّد بيرجع أخطاء مؤقتة كتير (502 API unreachable) ونداءات بطيئة.
   بنحاول 3 مرات بسقف زمني إجمالي أقل من حد Netlify (10 ثواني)،
   وبنحترم Retry-After لو المزوّد رجّعه. */
var ATTEMPT_TIMEOUT_MS = 4000;   /* سقف كل محاولة */
var TOTAL_BUDGET_MS = 9000;      /* سقف الإجمالي كله */
var MAX_ATTEMPTS = 3;
var BACKOFF_MS = 350;            /* فاصل بين المحاولات، بيتضاعف */
var RETRY_AFTER_CAP_MS = 2500;   /* أقصى انتظار من Retry-After */

var CACHE_TTL_MS = 10 * 60 * 1000; // 10 دقايق
var CACHE_MAX = 500;
var RATE_WINDOW_MS = 60 * 1000;
var RATE_MAX = 20;

var cache = new Map();
var hits = new Map();

function json(statusCode, body) {
  return {
    statusCode: statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  };
}

function clientIp(event) {
  var h = (event && event.headers) || {};
  var xf = h['x-forwarded-for'] || h['X-Forwarded-For'];
  if (typeof xf === 'string' && xf) return xf.split(',')[0].trim();
  return (event && event.requestContext && event.requestContext.identity &&
    event.requestContext.identity.sourceIp) || 'unknown';
}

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

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); });
}

function askProviderOnce(playerId, zoneId, key, game, timeoutMs) {
  var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs);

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
    var retryAfterMs = 0;
    var ra = r.headers && r.headers.get ? r.headers.get('retry-after') : null;
    if (ra) {
      var secs = Number(ra);
      if (isFinite(secs) && secs >= 0) retryAfterMs = Math.min(secs * 1000, RETRY_AFTER_CAP_MS);
    }
    if (!r.ok) {
      /* 5xx ومشاكل الشبكة مؤقتة فبنعيد. 429 معناها إننا عدّينا حد الخطة
         (10 طلبات/دقيقة) — إعادة المحاولة بتزوّد الضغط، فبنرجع فورًا. */
      var retry = r.status >= 500;
      return { ok: false, retry: retry, retryAfterMs: retryAfterMs };
    }
    return r.json().then(function (d) {
      if (!d || d.success !== true || !d.data) {
        return { ok: false, retry: true, retryAfterMs: retryAfterMs };
      }
      var valid = d.data.valid === true;
      var nick = valid && d.data.nickname ? String(d.data.nickname) : null;
      return { ok: true, valid: valid, nickname: nick };
    }, function () {
      return { ok: false, retry: true, retryAfterMs: retryAfterMs };
    });
  }).catch(function () {
    return { ok: false, retry: true, retryAfterMs: 0 };
  }).then(function (out) {
    clearTimeout(timer);
    return out;
  });
}

async function askProvider(playerId, zoneId, key, game) {
  var started = Date.now();
  var last = { ok: false, retry: true, retryAfterMs: 0 };

  for (var attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    var left = TOTAL_BUDGET_MS - (Date.now() - started);
    if (left < 800) break;
    var timeout = Math.min(ATTEMPT_TIMEOUT_MS, left);

    last = await askProviderOnce(playerId, zoneId, key, game, timeout);
    if (last.ok) return last;
    if (!last.retry) return last;
    if (attempt === MAX_ATTEMPTS) break;

    var wait = last.retryAfterMs > 0 ? last.retryAfterMs : BACKOFF_MS * attempt;
    if (Date.now() - started + wait + 800 > TOTAL_BUDGET_MS) break;
    await sleep(wait);
  }

  return last;
}

exports.handler = async function (event) {
  var method = (event && event.httpMethod) || 'POST';

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: { Allow: 'POST, OPTIONS' },
      body: ''
    };
  }
  if (method !== 'POST') {
    return {
      statusCode: 405,
      headers: { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: 'method' })
    };
  }

  var now = Date.now();
  var ip = clientIp(event);
  if (!rateOk(ip, now)) return json(429, { error: 'rate' });

  var body = null;
  try { body = event.body ? JSON.parse(event.body) : null; } catch (e) { body = null; }

  var playerId = body && body.playerId != null ? String(body.playerId).trim() : '';
  var zoneId = body && body.zoneId != null ? String(body.zoneId).trim() : '';

  var gameId = body && body.game != null ? String(body.game).trim().toLowerCase() : 'mlbb';
  if (gameId !== 'mlbb' && gameId !== 'pubgm') return json(400, { error: 'game' });

  if (gameId === 'pubgm') {
    zoneId = '';
    if (!/^\d{4,32}$/.test(playerId)) return json(400, { error: 'input' });
  } else if (!/^\d{4,15}$/.test(playerId) || !/^\d{1,6}$/.test(zoneId)) {
    return json(400, { error: 'input' });
  }

  var key = gameId + ':' + playerId + (zoneId ? ':' + zoneId : '');
  var cached = cacheGet(key, now);
  if (cached) return json(200, cached);

  var apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) return json(500, { error: 'config' });

  var out = await askProvider(playerId, zoneId, apiKey, gameId);
  if (!out.ok) {
    return json(503, {
      error: 'provider',
      message: 'التحقق مش متاح دلوقتي، جرّب تاني بعد لحظات'
    });
  }

  var payload = { valid: out.valid, nickname: out.nickname };
  cacheSet(key, payload, now);
  return json(200, payload);
};
