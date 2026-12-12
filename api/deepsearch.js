/* بحث Tavily بدون مفتاح + بديل مجاني من ويكيبيديا.
   النداء من السيرفر عشان الهيدر يثبت والحد على IP واحد. */

const CACHE = new Map();
const CACHE_MS = 10 * 60 * 1000;

function cacheGet(q) {
  const hit = CACHE.get(q);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) { CACHE.delete(q); return null; }
  return hit.payload;
}
function cacheSet(q, payload) {
  if (CACHE.size > 80) CACHE.clear();
  CACHE.set(q, { at: Date.now(), payload: payload });
}

function fetchT(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, Object.assign({}, opts, { signal: ctrl.signal })).finally(() => clearTimeout(timer));
}

async function tavily(q) {
  const r = await fetchT('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Tavily-Access-Mode': 'keyless' },
    body: JSON.stringify({ query: q, max_results: 5, search_depth: 'basic' })
  }, 6000);
  if (r.status === 429) return { limited: true };
  if (!r.ok) return {};
  const j = await r.json();
  const results = (j.results || []).map(x => ({
    title: String(x.title || '').slice(0, 160),
    url: String(x.url || ''),
    content: String(x.content || '').slice(0, 600)
  })).filter(x => x.url);
  return { answer: String(j.answer || '').slice(0, 400), results: results };
}

/* أسعار الصرف والأسعار اللحظية مش موجودة في ويكيبيديا، فمش بنحاول فيها */
const PRICE_RE = /(سعر|بكام|سعر الصرف|دولار|يورو|ريال|دينار|جنيه|النهاردة|لحظي)/;

/* كلمات السؤال بتلخبط بحث ويكيبيديا، فبنشيلها قبل البحث */
const QWORDS = ['مين', 'من', 'ايه', 'إيه', 'ايش', 'كام', 'كم', 'هو', 'هي', 'ما', 'ماذا', 'لماذا', 'ليه',
  'ازاي', 'إزاي', 'كيف', 'هل', 'متى', 'امتى', 'فين', 'أين', 'اين', 'بتاع', 'دلوقتي', 'النهاردة', 'عن'];

function cleanQ(q) {
  let s = ' ' + String(q || '').replace(/[؟?!.،,:"']/g, ' ') + ' ';
  for (const w of QWORDS) s = s.split(' ' + w + ' ').join(' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length >= 2 ? s : String(q || '').trim();
}

function overlaps(q, title, extract) {
  const toks = cleanQ(q).split(/\s+/).filter(t => t.length >= 3);
  if (!toks.length) return true;
  const hay = String(title || '') + ' ' + String(extract || '').slice(0, 400);
  return toks.some(t => hay.indexOf(t) >= 0);
}

/* ---------- فلترة نتايج البحث حسب اللعبة اللي العميل بيتكلم عنها ----------
   لو الحوار عن موبايل ليجند، أي نتيجة عن لعبة تانية أو عن معدات حفر/بناء مرفوضة. */
const OTHER_GAMES = /(clash of clans|clash royale|pubg|free fire|call of duty|league of legends|dota|genshin|fortnite|honor of kings|brawl stars|minecraft|arena of valor|wild rift|كلاش)/i;
const NOT_GAME = /(حفار|بوكلين|لوادر|جرافات|مقاولات|معدات ثقيلة|حفر|مقاولة|excavator|bulldozer|construction|crane|heavy equipment)/i;

function gameKey(game) {
  const g = String(game || '');
  if (/legend/i.test(g)) return /(mobile legends|mlbb|موبايل ليجند)/i;
  if (/pubg/i.test(g)) return /(pubg|ببجي)/i;
  if (/free fire/i.test(g)) return /(free fire|فري فاير)/i;
  if (/honor/i.test(g)) return /(honor of kings|hok)/i;
  const w = g.split(/\s+/)[0];
  return w ? new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
}

function hitOk(hit, game) {
  if (!game) return true;
  const hay = String((hit && hit.title) || '') + ' ' + String((hit && hit.content) || '') + ' ' + String((hit && hit.url) || '');
  if (OTHER_GAMES.test(hay) || NOT_GAME.test(hay)) return false;
  const key = gameKey(game);
  return key ? key.test(hay) : true;
}

async function wiki(q) {
  const cq = cleanQ(q);
  const u1 = 'https://ar.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=' + encodeURIComponent(cq);
  const r1 = await fetchT(u1, {}, 3500);
  if (!r1.ok) return {};
  const j1 = await r1.json();
  const hits = (j1.query && j1.query.search) || [];
  for (const hit of hits) {
    if (!hit || !hit.title) continue;
    const u2 = 'https://ar.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&format=json&redirects=1&titles=' + encodeURIComponent(hit.title);
    const r2 = await fetchT(u2, {}, 3500);
    if (!r2.ok) continue;
    const j2 = await r2.json();
    const pages = (j2.query && j2.query.pages) || {};
    const first = Object.keys(pages).map(k => pages[k])[0];
    const ex = first && first.extract ? String(first.extract).replace(/\s+/g, ' ').trim() : '';
    if (!ex || !overlaps(cq, hit.title, ex)) continue;
    return {
      answer: ex.slice(0, 400),
      results: [{ title: hit.title, url: 'https://ar.wikipedia.org/wiki/' + encodeURIComponent(String(hit.title).replace(/ /g, '_')), content: ex.slice(0, 600) }]
    };
  }
  return {};
}

module.exports = async function handler(req, res) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const q = String((body && body.q) || '').slice(0, 300).trim();
  const game = String((body && body.game) || '').slice(0, 60).trim();
  if (!q) { res.status(200).json({ ok: false }); return; }

  const ck = q + '|' + game;
  const cached = cacheGet(ck);
  if (cached) { res.status(200).json(cached); return; }

  const keep = (list) => (list || []).filter(h => hitOk(h, game));

  let out = { ok: false };
  try {
    const t = await tavily(q);
    const hits = keep(t && t.results);
    if (hits.length) {
      out = { ok: true, answer: t.answer || '', results: hits };
    } else if (t && t.limited) {
      out = { ok: false, limited: true };
    }
    if (!out.ok && !PRICE_RE.test(q)) {
      const w = await wiki(q);
      const wh = keep(w && w.results);
      if (wh.length) {
        out = { ok: true, answer: w.answer || '', results: wh, from: 'wiki' };
      }
    }
  } catch (e) {
    out = { ok: false };
  }
  if (out.ok) cacheSet(ck, out);
  res.status(200).json(out);
};
