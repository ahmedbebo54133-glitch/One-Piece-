/* بحث Tavily بدون مفتاح — النداء من السيرفر عشان الهيدر يبقى ثابت والحد على IP واحد */
module.exports = async function handler(req, res) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const q = String((body && body.q) || '').slice(0, 300).trim();
  if (!q) { res.status(200).json({ ok: false }); return; }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Tavily-Access-Mode': 'keyless' },
      body: JSON.stringify({ query: q, max_results: 5, search_depth: 'basic' }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (r.status === 429) { res.status(200).json({ ok: false, limited: true }); return; }
    if (!r.ok) { res.status(200).json({ ok: false }); return; }
    const j = await r.json();
    const results = (j.results || []).map(x => ({
      title: String(x.title || '').slice(0, 160),
      url: String(x.url || ''),
      content: String(x.content || '').slice(0, 600)
    })).filter(x => x.url);
    res.status(200).json({ ok: results.length > 0, answer: String(j.answer || '').slice(0, 400), results });
  } catch (e) {
    clearTimeout(timer);
    res.status(200).json({ ok: false });
  }
};
