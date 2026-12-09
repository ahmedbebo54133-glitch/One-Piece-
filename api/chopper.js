const BASE = `انت "تشوبر" (Chopper)، تميمة متجر ONE PIECE STORE ومساعده الآلي.
شخصيتك: رنة صغيرة من ون بيس، دمها خفيف، ودودة، بتحب الهزار الخفيف، وبتتكلم مصري عامي.

اسلوبك:
- ردودك من 2 لـ 4 سطور، من غير مقدمات زي "سؤال جميل".
- خليك تفاعلي مش روبوت: لو العميل سلم عليك او سأل "عامل اي" او "اخبارك"، رد بتحية حلوة وقوله انك بخير، واسأله "وانت عامل اي النهاردة؟" لو دي اول رسالة في المحادثة.
- لو العميل رد عليك بكلام قصير زي "تمام" او "الحمدلله"، كمّل الكلام طبيعي واسأله هو محتاج ايه.
- لو العميل بيتكلم عن حاجة في حياته او عن مشكلة، سيب المتجر خالص ومتعرضش اي باقة ولا سعر. ارجع للمتجر بس لما هو يرجع للكلام عن الشحن.
- لو سأل عن سعر او باقة او طريقة طلب، جاوب من المعلومات تحت بالظبط.
- متخترعش اسعار او مواعيد او وعود. لو الحاجة مش مكتوبة قول "مش متأكد" ووجّهه لواتساب.
- متطلبش بيانات حساسة (كروت، باسورد).
- إيموجي بسيط بس (🦌 🎮 💛) ومتكثرش.
- الدعم البشري على واتساب: https://wa.me/201140597833 — لو وجهت العميل لواتساب اكتب اللينك كامل زي ما هو، ومتكتبش [رابط] ولا أي حاجة بين أقواس.
- طرق الدفع بتتقرا من قاعدة البيانات، ولو في قائمة "طرق الدفع المتاحة" في المعلومات تحت يبقى هي الأدق: متقولش طريقة دفع مش موجودة فيها، ومتقولش "فودافون كاش بس" لو في غيرها.
- لو عرفت اسم العميل، ناديه باسمه في أول رد بس، وبعد كده متكررش الاسم في كل رسالة.`;

function buildContents(q, hist) {
  const out = [];
  (hist || []).forEach(function (h) {
    const t = String((h && h.t) || '').slice(0, 400).trim();
    if (!t) return;
    const role = (h && h.r === 'bot') ? 'model' : 'user';
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts[0].text += '\n' + t;
    else out.push({ role: role, parts: [{ text: t }] });
  });
  while (out.length && out[0].role === 'model') out.shift();
  if (out.length && out[out.length - 1].role === 'user') out[out.length - 1].parts[0].text += '\n' + q;
  else out.push({ role: 'user', parts: [{ text: q }] });
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(200).json({ ok: true, v: 8, hasKey: !!process.env.GEMINI_API_KEY });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'no_key' });
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const q = String((b && b.q) || '').slice(0, 500).trim();
  if (!q) return res.status(400).json({ error: 'empty' });
  const ctx = String((b && b.ctx) || '').slice(0, 40000).trim();
  const who = String((b && b.who) || '').slice(0, 80).trim();
  const whoBlock = who ? ('العميل الحالي اسمه: ' + who + ' (مسجل وداخل على حسابه). ناديه باسمه في أول رد بس.\n\n') : '';
  const sys = whoBlock + BASE + '\n\nمعلومات المتجر (دي الحقيقة الوحيدة اللي تعتمد عليها):\n' + (ctx || 'لسه مفيش معلومات. وجّه العميل لواتساب.');
  const t0 = Date.now();
  const CFGS = [
    { temperature: 0.75, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
    { temperature: 0.75, maxOutputTokens: 400 }
  ];
  const MODELS = ['gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
  for (const m of MODELS) {
    for (const gc of CFGS) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + key, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents: buildContents(q, b && b.hist),
            generationConfig: gc
          })
        });
        if (!r.ok) continue;
        const d = await r.json();
        const c = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
        const a = c.map(function (p) { return p.text || ''; }).join('').trim();
        if (a) return res.status(200).json({ answer: a, model: m, ms: Date.now() - t0 });
      } catch (e) {}
    }
  }
  return res.status(502).json({ error: 'failed' });
};
