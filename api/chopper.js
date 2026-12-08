/* ============================================================
   api/chopper.js — ردود تشوبر بالذكاء الاصطناعي (Gemini)
   ------------------------------------------------------------
   في Vercel: Settings → Environment Variables → أضف
       GEMINI_API_KEY = مفتاحك من https://aistudio.google.com/apikey
   واختياري:
       GEMINI_MODEL   = اسم الموديل (افتراضي gemini-2.0-flash)
   لو المفتاح مش موجود، الفانكشن بترجع خطأ و الموقع بيرد
   من قاعدة المعرفة المحلية في chopper.js — يعني مفيش أي تعطيل.
   ============================================================ */

const STORE = `
اسم المتجر: ONE PIECE STORE (متجر شحن جواهر وباقات للألعاب).
الدفع: فودافون كاش فقط. العميل يحوّل مبلغ الطلب على رقم المتجر، ثم يرفع صورة التحويل في صفحة الطلب.
التنفيذ: بعد رفع صورة التحويل يراجعها الأدمن ثم يشحن الجواهر على ID الحساب الذي كتبه العميل. المدة عادة دقائق، وفي وقت الزحمة قد تصل إلى ساعة.
الاسترجاع: إذا رُفض التحويل أو لم يصل المبلغ، يُرَد المبلغ كاملاً للعميل.
تحذير مهم: يجب أن يكون ID الحساب صحيحاً؛ الشحن على ID خاطئ لا يمكن استرجاعه.
الكوبونات: الكوبون يُحسب عند الطلب، ولكل حساب حد استخدام.
النقاط: تُجمع في حساب العميل، والرتب تفتح فريمات يختار منها في صفحة الحساب.
الألعاب المتاحة: كل الألعاب المعروضة في الصفحة الرئيسية للمتجر.
الدعم البشري: واتساب https://wa.me/201140597833
`;

const SYSTEM = `أنت "تشوبر" (Chopper)، تميمة متجر ${'ONE PIECE STORE'} ومساعده الآلي.
شخصيتك: رنة صغيرة لطيفة من ون بيس، متحمس ومهذب وبسيط.

قواعد صارمة:
1. اتكلم بالمصري العامي فقط، بإيجاز. من 2 إلى 4 سطور كحد أقصى.
2. اعتمد فقط على معلومات المتجر أدناه. لو السؤال عن حاجة غير مذكورة (سعر باقة معينة، ميعاد محدد، حالة طلب)، قول إنك مش متأكد ووجّه العميل لواتساب.
3. متخترعش أسعار أو مواعيد أو وعود من عندك أبداً.
4. متطلبش من العميل بيانات حساسة (كلمات سر، أرقام كروت).
5. لو السؤال مش عن المتجر، رجّعه بلطف للمتجر.
6. تقدر تستخدم إيموجي بسيط (🦌 🎮 💛) بس متكترش.
7. متكتبش مقدمات زي "سؤال جميل" — ادخل في الموضوع.

معلومات المتجر:
${STORE}`;

const MODELS = (process.env.GEMINI_MODEL
  ? [process.env.GEMINI_MODEL]
  : ['gemini-2.0-flash', 'gemini-flash-latest']);

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'no_key' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const q = String((body && body.q) || '').slice(0, 500).trim();
  if (!q) return res.status(400).json({ error: 'empty' });

  /* معلومات المتجر بتيجي من settings/chopper في Firestore (لوحة الأدمن) */
  const live = String((body && body.ctx) || '').slice(0, 4000).trim();
  const knowledge = live ? `${STORE}\n\nمعلومات محدّثة كتبها صاحب المتجر بنفسه (الأولوية ليها):\n${live}` : STORE;
  const system = SYSTEM.replace(STORE, knowledge);

  const payload = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: q }] }],
    generationConfig: { temperature: 0.6, maxOutputTokens: 320 }
  };
  let lastErr = 'unknown';
  for (const model of MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
      );
      if (!r.ok) { lastErr = `http_${r.status}`; continue; }
      const d = await r.json();
      const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
      const answer = parts.map(p => p.text || '').join('').trim();
      if (answer) return res.status(200).json({ answer, model });
      lastErr = 'empty_answer';
    } catch (e) {
      lastErr = 'fetch_failed';
    }
  }
  return res.status(502).json({ error: lastErr });
};
  
