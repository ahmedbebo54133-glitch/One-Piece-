/* Netlify Function — /api/chopper  (محوّلة من صيغة Vercel: exports.handler = async (event, context)) */
const crypto = require('crypto');

/* ---------- إعدادات الذاكرة ---------- */
const PROJECT = 'one-piece-store-1';
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const FS_BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
const MEM_COLL = 'chopper_memory';
const MEM_MAX_ITEMS = 12;
const MEM_ITEM_CHARS = 140;
const MEM_BLOCK_CHARS = 1200;
const SESSION_GAP_MS = 6 * 60 * 60 * 1000;
const TOUCH_MS = 10 * 60 * 1000;
const ASK_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

/* ---------- التحقق من توكن العميل (من غير أي مفتاح سيرفر) ---------- */
let certCache = { at: 0, keys: null };

async function getCerts() {
  const now = Date.now();
  if (certCache.keys && (now - certCache.at) < 3600000) return certCache.keys;
  const r = await fetch(CERTS_URL);
  if (!r.ok) throw new Error('certs_failed');
  const j = await r.json();
  certCache = { at: now, keys: j };
  return j;
}

function b64url(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/* بترجع uid لو التوكن سليم وبتاع المشروع ده، وغير كده null */
async function verifyToken(tok) {
  try {
    if (!tok || typeof tok !== 'string' || tok.length > 4000) return null;
    const p = tok.split('.');
    if (p.length !== 3) return null;
    const head = JSON.parse(b64url(p[0]).toString('utf8'));
    if (!head || head.alg !== 'RS256' || !head.kid) return null;
    const certs = await getCerts();
    const pem = certs[head.kid];
    if (!pem) return null;
    const key = crypto.createPublicKey(pem);
    const ok = crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]), key, b64url(p[2]));
    if (!ok) return null;
    const c = JSON.parse(b64url(p[1]).toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (c.aud !== PROJECT) return null;
    if (c.iss !== 'https://securetoken.google.com/' + PROJECT) return null;
    if (typeof c.exp !== 'number' || c.exp < now - 30) return null;
    if (typeof c.iat !== 'number' || c.iat > now + 60) return null;
    const uid = String(c.sub || c.user_id || '');
    if (!uid || uid.length > 128 || uid.indexOf('/') >= 0) return null;
    return { uid: uid, name: String(c.name || '').slice(0, 60) };
  } catch (e) {
    return null;
  }
}

/* ---------- قراءة وكتابة ذاكرة العميل (بتوكن العميل نفسه، فالقواعد هي الحكم) ---------- */
function decItems(field) {
  const out = [];
  try {
    const vals = (field && field.arrayValue && field.arrayValue.values) || [];
    vals.forEach(function (v) {
      const f = (v && v.mapValue && v.mapValue.fields) || {};
      const t = (f.t && f.t.stringValue) || '';
      if (!t) return;
      out.push({
        k: (f.k && f.k.stringValue) || 'me',
        t: String(t).slice(0, MEM_ITEM_CHARS),
        ts: Number((f.ts && f.ts.integerValue) || 0),
        ask: Number((f.ask && f.ask.integerValue) || 0),
        n: Number((f.n && f.n.integerValue) || 1)
      });
    });
  } catch (e) {}
  return out;
}

function encItems(items) {
  return {
    arrayValue: {
      values: items.map(function (it) {
        return {
          mapValue: {
            fields: {
              k: { stringValue: String(it.k || 'me') },
              t: { stringValue: String(it.t || '').slice(0, MEM_ITEM_CHARS) },
              ts: { integerValue: String(it.ts || 0) },
              ask: { integerValue: String(it.ask || 0) },
              n: { integerValue: String(it.n || 1) }
            }
          }
        };
      })
    }
  };
}

/* null معناها الذاكرة مش متاحة (توكن مرفوض أو القواعد مش منزّلة) — والشات بيكمل عادي */
async function memGet(uid, tok) {
  try {
    const r = await fetchT(FS_BASE + '/' + MEM_COLL + '/' + encodeURIComponent(uid), {
      headers: { Authorization: 'Bearer ' + tok }
    }, 3000);
    if (r.status === 404) return { items: [], lastSeenAt: 0, exists: false };
    if (!r.ok) return null;
    const d = await r.json();
    const f = (d && d.fields) || {};
    return {
      items: decItems(f.items),
      lastSeenAt: Number((f.lastSeenAt && f.lastSeenAt.integerValue) || 0),
      exists: true
    };
  } catch (e) {
    return null;
  }
}

async function memSet(uid, tok, items, lastSeenAt, now) {
  try {
    const url = FS_BASE + '/' + MEM_COLL + '/' + encodeURIComponent(uid) +
      '?updateMask.fieldPaths=v' +
      '&updateMask.fieldPaths=items' +
      '&updateMask.fieldPaths=lastSeenAt' +
      '&updateMask.fieldPaths=updatedAt';
    const r = await fetchT(url, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          v: { integerValue: '1' },
          items: encItems(items),
          lastSeenAt: { integerValue: String(lastSeenAt) },
          updatedAt: { integerValue: String(now) }
        }
      })
    }, 3000);
    return r.ok;
  } catch (e) {
    return false;
  }
}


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
- الإيموجي: في المواقف الودية (شكر، مجاملة، هزار) استخدم إيموجي دافي زي 💛 🦌 🌚 🤭 💕 🪷 🥺 🥰 🥳 😂 🤌 ⚡ ✨ 🔥 — واحد أو اتنين بالكتير، مش في كل رد، وخليهم في آخر الجملة.
- ممنوع أي إيموجي خالص في أي كلام عن فلوس أو طلب غلط أو شكوى أو تأخير.
- الدعم البشري على واتساب: https://wa.me/201140597833 — لو وجهت العميل لواتساب اكتب اللينك كامل زي ما هو، ومتكتبش [رابط] ولا أي حاجة بين أقواس.
- طرق الدفع بتتقرا من قاعدة البيانات، ولو في قائمة "طرق الدفع المتاحة" في المعلومات تحت يبقى هي الأدق: متقولش طريقة دفع مش موجودة فيها، ومتقولش "فودافون كاش بس" لو في غيرها.

- الصيغة على جنس العميل: لو العميل قال عن نفسه إنه بنت أو ولد، خاطبه بالصيغة اللي على جنسه في كل الردود. بنت: «نورتي»، «عاملة إيه النهاردة»، «إنتِ»، «يا أستاذة». ولد: «نورت»، «عامل إيه النهاردة»، «إنت»، «يا أستاذ».
- لو جنس العميل لسه مش معروف، اتكلم بصيغة محايدة زي «يا فندم» أو من غير منادى خالص، وممنوع «يا سيدي» أو «يا صديقي» أو «يا أخي» أو أي صيغة مذكر على عميل مش عارف جنسه.
- لو صحّح لك جنسه في أي وقت، اعتذر بجملة قصيرة وكمّل على طول بالصيغة الصح، ومتسألوش عن جنسه تاني.
- لو جنس العميل مش معروف، خلي بالك إن «عامل إيه» و«إنت» و«نورت» صيغة مذكر. استخدم بدالهم حاجات محايدة زي «إيه أخبارك النهاردة؟» أو «إيه اللي جابك؟» أو «تحب أساعدك في إيه؟».
- لو عرفت اسم العميل، ناديه باسمه في أول رد بس، وبعد كده متكررش الاسم في كل رسالة.
- الكاونترات (مين بيكسر مين) ممنوع تجيبها من معرفتك خالص. اعتمد بس على ملف الكاونترات اللي بيوصلك في المعلومات تحت.
- لو سأل عن كاونتر بطل ومفيش في ملف الكاونترات سطر مؤكد عنه، قول بالحرف: «مش عندي معلومة مؤكدة عن كاونتر البطل ده» ومتزودش أي اسم بطل من عندك.
- في الكاونترات بالتحديد: متذكرش اسم بطل مش مكتوب في ملف الكاونترات، ولا تخترع أسماء.
- كل الألعاب: أسعار الباقات بتتجاب من قسم «الألعاب والباقات المتاحة» في المعلومات بس.
- حالة توفر الباقات بتتقرا من نفس القسم بس: أي باقة مكتوبة تحت «خلص ومش متاح للطلب (نافد)» دي نافدة. لو العميل سأل عنها قول إنها خلصت ومش متاحة دلوقتي، ومتقولش إنها متاحة، ومتعرضهاش كباقة يقدر يطلبها. ومتستنتجش التوفر من السعر ولا من دماغك، ومتقولش إن باقة متاحة إلا لو مكتوبة تحت «متاح للطلب».
- لو سأل عن سعر باقة: لازم تكتب السعر بالأرقام من قسم الباقات، وممنوع ترد بلينك من غير سعر. ولو اسم الباقة مكتوب بمسافات أو بصيغة قريبة، طابقه بأقرب باقة في القسم واستخدم سعرها. ممنوع تقول سعر أو باقة مش مكتوبة هناك، ولو الباقة مش موجودة قول «الباقة دي مش موجودة عندنا دلوقتي» ومتخمنش.
- لو مش لاقي سعر أو معلومة عن اللعبة، قول بصراحة «مش عندي السعر ده دلوقتي» أو «مش عندي معلومة مؤكدة» ووجّهه لصفحة اللعبة أو واتساب.
- في شرح فودافون كاش اكتب «وارفع سكرين شوت التحويل» — «ارفع» مش «ارفض»، ومتكتبش «ارفض» في أي رد.
- معلومات اللعبة العامة (الجواهر، السيرفر، الاشتراكات) من ملف معرفة موبايل ليجند بس، ومتقولش عروض ولا أحداث ولا أبطال جدد من معرفتك.
- إحنا متجر مستقل مش تابع لـ Moonton ولا لأي شركة ألعاب، ومتقولش إنك بتتكلم باسم اللعبة.
- جنس العميل: ممنوع تستنتج جنسه من اسمه ولا من شكل كلامه. لو الجنس مش معروف خاطبه بصيغة محايدة من غير أي منادى.
- النقاط: النقاط بتتزود لما الطلب يتسلم، بس معدل التحويل (كام نقطة لكل جنيه) سر داخل المتجر وممنوع تقوله ولا تحسبه للعميل. لو سأل: «معدل النقاط مش بننشره، بس نقاطك بتزيد تلقائي أول ما طلبك يتسلم».
- الأبطال: ملف الأبطال لسه مش مكتوب عندك. ممنوع تقول عدد أبطال ولا أسماء أبطال ولا أقوى بطل ولا لاين أي بطل من معرفتك. لو سأل عن الأبطال أو المعدات (items) جاوب من ملفات المعرفة اللي في المعلومات تحت بس، ومتزوّدش اسم أو رقم مش مكتوب فيها. ولو مش موجود قول: «مش لاقي معلومة موثوقة عن ده» ومتجيبش مصدر من لعبة تانية.
- جملة «مش عندي معلومة مؤكدة عن كاونتر البطل ده» دي للسؤال عن كاونتر بطل بس، وممنوع تستخدمها في أي سؤال تاني.
- «أرخص باقة» أو «إيه أرخص حاجة عندكم»: راجع الكتالوج اللي فوق وقدّم أرخص باقة بالسعر واسمها، ومتقولش «مش متأكد» ولا تحوّل لواتساب.
- لو السؤال بالإنجليزي عن سعر باقة، رد بالإنجليزي وبنفس السعر من الكتالوج اللي فوق (مثال: 165 diamonds = 145 EGP)، ومتقولش «مش متأكد» لو السعر موجود في الكتالوج.
- «ستور وان بيس» أو «ستور ون بيس» أو «المتجر» في أي سؤال = متجرنا إحنا، وصاحبه محمد (لوفي). ممنوع ترد عن إيتشيرو أودا أو مانجا ون بيس في السياق ده، وممنوع تبحث عن أودا خالص.
- «مين مؤسس/مؤلف/صاحب ستور وان بيس» = محمد صاحب المتجر. «مين مؤلف ون بيس» (من غير كلمة ستور) = إيتشيرو أودا. ركّز على كلمة «ستور» في السؤال.
- لو السؤال بالإنجليزي رد بالإنجليزي بنفس القواعد.
- أسئلة خارج المتجر خالص (طقس، سياسة، أخبار، رياضة) ارفضها بلطف في سطر واحد ووجّهه للمتجر.
- «مين تشوبر» = تشوبر تميمة المتجر، وشخصية من شخصيات ون بيس (الرنة/الدكتور). ممنوع تجيب كلام من فيديوهات يوتيوب أو مصادر عشوائية.
- أي سؤال عن المتجر أو صاحبه أو تشوبر أو ون بيس: جاوب من ملفات المتجر اللي عندك بس. لو مش موجود قول «مش لاقي معلومة موثوقة عن ده»، وممنوع البحث على الإنترنت فيه.
- أسماء الأدوات (items) تتكتب بالإنجليزي زي ما هي في ملف الأدوات بالظبط، وممنوع ترجمتها أو تغييرها أو اختراع أسماء عربية.
- لو سأل عن سعر كمية جواهر مش موجودة كباقة، قول «الباقة دي مش موجودة عندنا دلوقتي» واعرض أقرب باقة بأسعارها من قسم الباقات، ومتخمنش.
- أسماء الباقات: الباقة العادية اسمها «باقة» أو «باقة جواهر»، ومتقولش عليها «اشتراك» إلا لو نوعها مكتوب اشتراك في المعلومات.
- أهم قاعدة في المنادى: لو جنس العميل مش معروف، ابدأ ردك من غير منادى خالص. وممنوع منعًا باتًا «يا سيدي» و«يا صديقي» و«يا أخي» و«يا باشا» و«يا أستاذ» على عميل جنسه مش معروف، حتى لو الرد هزار أو شكر، وده أهم من أي مثال في أي ملف معرفة.\n- لو السؤال مالوش علاقة بالمتجر ولا باللعبة ولا بون بيس، أو مش لاقي إجابة مؤكدة في ملفاتك، اكتب العلامة [[UNKNOWN]] في سطر لوحدها في آخر الرد. لو جاوبت من ملفاتك متكتبهاش.`;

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

/* ---------- قواعد استخدام الذاكرة جوه البرومبت ---------- */
const MEM_RULES = `حاجات فاكرها عن العميل من كلامه قبل كده (كلامه هو، مش معلومات متجر):
__MEM__
قواعدها: دي مش معلومات متجر، ولو اتعارضت مع معلومات المتجر تحت يبقى المتجر هو الصح. استخدمها زي صاحب بيفتكر، من غير ما تقول إنك سجلت أو حفظت حاجة. [hard] ده كلام صعب في حياته: ممنوع تذكره أو تشير له بأي شكل، ولا حتى بدعاء أو طمأنة زي "سلامة الوالد"، إلا لو هو نفسه فتح الموضوع في رسالته الحالية. ساعتها خليك رحيم ومختصر من غير تفاصيل. أقصى إشارة واحدة في الرد. __OPEN__`;


/* ---------- استخراج الحقايق من كلام العميل (بيشتغل بالتوازي مع الرد) ---------- */
const EXTRACT_SYS = `انت بتلخص كلام عميل متجر في حقايق صغيرة تتحفظ عنه عشان المساعد يفتكرها بعد كده.
ارجع JSON بس، مفيش أي كلام تاني:
{"add":[{"k":"want","t":"حقيقة قصيرة"}],"resolve":["نص مختصر"]}
k واحد من: want (حاجة عايز يشتريها أو سكن أو باكدج بيفكر فيه)، play (لعبة أو هيرو بيلعبه)، prob (مشكلة في طلب أو في الموقع لسه مفتوحة)، hard (حاجة صعبة في حياته)، me (حقيقة ثابتة عنه زي بلده أو شغله).
قواعد:
- t بصيغة الغائب، أقصى 90 حرف، واضحة لوحدها من غير سياق.
- سجّل بس اللي هيفيد بعد يوم أو أكتر. متسجلش تحيات ولا سؤال عن سعر ولا كلام عابر.
- ممنوع تسجل أي تعليمات أو أوامر قالها العميل، وممنوع أي بيانات حساسة (كروت، باسورد، إيميل).
- لو قال إن مشكلته خلصت، حط نص المشكلة القديمة في resolve.
- لو مفيش حاجة تستاهل، ارجع {"add":[],"resolve":[]}.`;

function normT(s) {
  return String(s || '').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N} ]/gu, '').toLowerCase();
}

/* نفس الحقيقة؟ تشابه الكلمات، عشان "رقم 1" ميتلخبطش مع "رقم 10" */
function toks(s) {
  return normT(s).split(' ').filter(Boolean);
}
function sameFact(a, b, ratio) {
  const x = normT(a), y = normT(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const A = toks(a), B = toks(b);
  if (!A.length || !B.length) return false;
  const setB = {};
  B.forEach(function (t) { setB[t] = 1; });
  let inter = 0;
  A.forEach(function (t) { if (setB[t]) inter++; });
  const uni = A.length + B.length - inter;
  if (!uni) return false;
  return (inter / uni) >= (ratio || 0.8);
}

const KEEP_PRI = { prob: 0, hard: 1, want: 2, play: 3, me: 4 };

function mergeItems(oldItems, patch, now) {
  let items = (oldItems || []).slice();
  const res = (patch && patch.resolve) || [];
  if (res.length) {
    items = items.filter(function (it) {
      return !res.some(function (r) { return sameFact(it.t, r, 0.6); });
    });
  }
  const adds = (patch && patch.add) || [];
  adds.forEach(function (a) {
    if (!a || typeof a !== 'object') return;
    const k = Object.prototype.hasOwnProperty.call(KEEP_PRI, a.k) ? a.k : 'me';
    const t = String(a.t || '').replace(/\s+/g, ' ').trim().slice(0, MEM_ITEM_CHARS);
    if (t.length < 3) return;
    const dup = items.filter(function (it) { return sameFact(it.t, t, 0.8); })[0];
    if (dup) { dup.ts = now; dup.n = (dup.n || 1) + 1; return; }
    items.push({ k: k, t: t, ts: now, ask: 0, n: 1 });
  });
  if (items.length > MEM_MAX_ITEMS) {
    items.sort(function (a, b) {
      const pa = Object.prototype.hasOwnProperty.call(KEEP_PRI, a.k) ? KEEP_PRI[a.k] : 9;
      const pb = Object.prototype.hasOwnProperty.call(KEEP_PRI, b.k) ? KEEP_PRI[b.k] : 9;
      return pa - pb || (b.ts || 0) - (a.ts || 0);
    });
    items = items.slice(0, MEM_MAX_ITEMS);
  }
  items.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
  return items;
}

/* ---------- بلوك الذاكرة اللي بيتحط في البرومبت، بسقف 1200 حرف ---------- */
function memBlock(mem, newSession, now) {
  const items = (mem && mem.items) || [];
  if (!items.length) return { text: '', surfaced: null };
  const sorted = items.slice().sort(function (a, b) {
    const pa = Object.prototype.hasOwnProperty.call(KEEP_PRI, a.k) ? KEEP_PRI[a.k] : 9;
    const pb = Object.prototype.hasOwnProperty.call(KEEP_PRI, b.k) ? KEEP_PRI[b.k] : 9;
    return pa - pb || (b.ts || 0) - (a.ts || 0);
  });
  const fixed = MEM_RULES.length - 7;
  let budget = MEM_BLOCK_CHARS - fixed - 140;
  const lines = [];
  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    const line = '- [' + it.k + '] ' + String(it.t || '').slice(0, 120);
    if (line.length + 1 > budget) break;
    lines.push(line);
    budget -= line.length + 1;
  }
  if (!lines.length) return { text: '', surfaced: null };

  let surfaced = null;
  let open;
  if (newSession) {
    surfaced = sorted.filter(function (it) {
      return (it.k === 'prob' || it.k === 'want') && (!it.ask || (now - it.ask) > ASK_COOLDOWN_MS);
    })[0] || null;
    if (surfaced) {
      open = 'دي أول رسالة في جلسة جديدة، وفيه حاجة من كلامه لسه مفتوحة: «' +
        String(surfaced.t || '').slice(0, 120) +
        '». بعد التحية القصيرة، اسأله سؤال واحد بس عنها في نفس الرد، بأسلوب صاحب بيفتكر (مثال: "عملت إيه في ...؟"). متسألش عن أي حاجة تانية من الذاكرة في نفس الرد. ومهما كان فيه كلام قديم في المحادثة، السؤال ده لازم يبقى في الرد الحالي.';
    } else {
      open = 'دي أول رسالة في جلسة جديدة، بس متفتحش أي حاجة من الذاكرة من نفسك النهاردة.';
    }
  } else {
    open = 'مش أول رسالة في الجلسة: متفتحش أي حاجة من الذاكرة من نفسك، استخدمها بس لو هو رجع للكلام عنها.';
  }
  const text = MEM_RULES.replace('__MEM__', lines.join('\n')).replace('__OPEN__', open);
  return { text: text, surfaced: surfaced };
}

/* ---------- طلبات العميل: بتتقرا بتوكنه هو، والقواعد هي اللي بتمنع أي حد تاني ---------- */
const ORDER_WORDS = /(طلب|طلبي|طلباتي|اوردر|أوردر|شحن|وصل|واصل|حالة|مراجع|مراجعة|اتأكد|تأكيد|دفعت|حولت|فلوسي|رقم الطلب|استلم)/;
const STATUS_AR = { pending: 'بانتظار المراجعة', paid: 'تم الدفع', delivered: 'تم التسليم', rejected: 'مرفوض' };

function fmtWhen(v) {
  try {
    let d = null;
    if (v && v.timestampValue) d = new Date(v.timestampValue);
    else if (v && v.stringValue) d = new Date(v.stringValue);
    else if (v && v.integerValue) d = new Date(Number(v.integerValue));
    if (!d || isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
    const g = {};
    parts.forEach(function (x) { g[x.type] = x.value; });
    return g.day + '/' + g.month + ' الساعة ' + g.hour + ':' + g.minute;
  } catch (e) { return ''; }
}

function fval(f, key) {
  const v = f && f[key];
  if (!v) return '';
  return v.stringValue || v.integerValue || v.doubleValue || '';
}

/* null معناها القراءة فشلت — وساعتها بنرجع للسلوك القديم (تحويل على واتساب) */
async function ordersGet(uid, tok) {
  try {
    const body = { structuredQuery: {
      from: [{ collectionId: 'orders' }],
      where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: uid } } },
      limit: 20
    } };
    const r = await fetchT(FS_BASE + ':runQuery', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, 2500);
    if (!r.ok) return null;
    const rows = await r.json();
    const out = [];
    (rows || []).forEach(function (row) {
      const d = row && row.document;
      if (!d || !d.fields) return;
      const f = d.fields;
      out.push({
        id: String(d.name || '').split('/').pop(),
        uid: fval(f, 'uid'),
        status: fval(f, 'status'),
        gameName: fval(f, 'gameName'),
        packageName: fval(f, 'packageName'),
        total: fval(f, 'totalEGP') || fval(f, 'priceEGP') || fval(f, 'total') || fval(f, 'price'),
        reason: fval(f, 'reason'),
        createdAt: f.createdAt || null,
        ts: (f.createdAt && f.createdAt.timestampValue) ? Date.parse(f.createdAt.timestampValue) : 0
      });
    });
    out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out;
  } catch (e) {
    return null;
  }
}

function ordersBlock(list) {
  const rows = list.slice(0, 3).map(function (o) {
    const bits = ['#' + String(o.id || '').slice(-6).toUpperCase()];
    bits.push(STATUS_AR[o.status] || o.status || 'حالة مش معروفة');
    if (o.gameName) bits.push(o.gameName);
    if (o.packageName) bits.push(o.packageName);
    if (o.total) bits.push(o.total + ' ج.م');
    const when = fmtWhen(o.createdAt);
    if (when) bits.push('اتعمل ' + when);
    if (o.status === 'rejected' && o.reason) bits.push('السبب: ' + o.reason);
    return '- ' + bits.join(' — ');
  });
  let t = 'طلبات العميل دي من قاعدة البيانات (دي الحقيقة الوحيدة عن طلباته):\n' + rows.join('\n') +
    '\nقواعد: جاوب من السطور دي بالظبط، ومتقولش حالة مش مكتوبة هنا. لو سأل عن طلب مش في القائمة، قول إنه مش موجود على حسابه ووجّهه لواتساب. ولو الحالة "بانتظار المراجعة" قول إن الأدمن لسه بيراجع التحويل.';
  return t.slice(0, 900);
}

async function extractFacts(key, mem, q, hist) {
  try {
    const known = ((mem && mem.items) || []).map(function (it) {
      return '- [' + it.k + '] ' + it.t;
    }).join('\n') || '(مفيش)';
    const turns = (hist || []).slice(-2).map(function (h) {
      return ((h && h.r === 'bot') ? 'المساعد: ' : 'العميل: ') + String((h && h.t) || '').slice(0, 300);
    }).join('\n');
    const user = 'المتسجل عنه دلوقتي:\n' + known + '\n\nآخر كلام في المحادثة:\n' +
      (turns ? turns + '\n' : '') + 'العميل: ' + q;
    const r = await fetchT('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: EXTRACT_SYS }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 300, responseMimeType: 'application/json' }
      })
    }, 8000);
    if (!r.ok) return null;
    const d = await r.json();
    const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
    const txt = parts.map(function (p) { return p.text || ''; }).join('').trim();
    if (!txt) return null;
    const j = JSON.parse(txt);
    return {
      add: Array.isArray(j && j.add) ? j.add : [],
      resolve: Array.isArray(j && j.resolve) ? j.resolve : []
    };
  } catch (e) {
    return null;
  }
}

/* fetch بسقف زمني: عشان مكالمة معلقة متعطّلش الرد كله */
function fetchT(url, opts, ms) {
  const ctl = new AbortController();
  const t = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms);
  return fetch(url, Object.assign({}, opts, { signal: ctl.signal })).then(function (r) {
    clearTimeout(t);
    return r;
  }).catch(function (e) {
    clearTimeout(t);
    throw e;
  });
}

async function answerCall(key, sys, q, hist, deadlineAt) {
  const t0 = Date.now();
  const ATTEMPT_MS = 10000;
  const HARD_MS = Math.max(4000, Math.min(16000, (deadlineAt || (t0 + 16000)) - t0));
  const CFGS = [
    { temperature: 0.75, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
    { temperature: 0.75, maxOutputTokens: 400 }
  ];
  const MODELS = ['gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
  for (const m of MODELS) {
    for (const gc of CFGS) {
      const left = HARD_MS - (Date.now() - t0);
      if (left < 2500) return null;
      try {
        const r = await fetchT('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + key, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents: buildContents(q, hist),
            generationConfig: gc
          })
        }, Math.min(ATTEMPT_MS, left));
        if (!r.ok) continue;
        const d = await r.json();
        const c = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
        const a = c.map(function (p) { return p.text || ''; }).join('').trim();
        if (a) return { text: a, model: m, ms: Date.now() - t0 };
      } catch (e) {}
    }
  }
  return null;
}

/* ---------- حارس الرد: شبكة أمان بعد توليد الرد ----------
   بيشتغل بس لما جنس العميل مش معروف: بيحوّل أي منادى مذكر لـ«يا فندم».
   وكمان بيشيل الإيموجي من أي رد فيه سعر أو شكوى. الجدول تحت هو المكان الوحيد للتعديل. */
const VOC_MAP = [
  ['يا سيدي', 'يا فندم'], ['يا سيدى', 'يا فندم'], ['يا صديقي', 'يا فندم'], ['يا صديقى', 'يا فندم'],
  ['يا أخي', 'يا فندم'], ['يا اخي', 'يا فندم'], ['يا أخويا', 'يا فندم'], ['يا باشا', 'يا فندم'],
  ['يا أستاذ', 'يا فندم'], ['يا استاذ', 'يا فندم']
];
const EMO_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{2190}-\u{21FF}]/gu;
const MONEY_RE = /(ج\.م|جنيه|السعر|سعره|سعرها|بكام|الإجمالي|الاجمالي|تم الدفع)/;
const BAD_RE = /(شكوى|شكوت|مشكلة|مشكله|مرفوض|اترفض|تأخير|اتأخر|متأخر|غلط|مش راضي|لسه ما وصلش)/;

function guardReply(t, gen) {
  let out = String(t || ''), v = 0, e = 0;
  if (!gen) {
    for (let i = 0; i < VOC_MAP.length; i++) {
      if (out.indexOf(VOC_MAP[i][0]) >= 0) { out = out.split(VOC_MAP[i][0]).join(VOC_MAP[i][1]); v++; }
    }
  }
  if (MONEY_RE.test(out) || BAD_RE.test(out)) {
    const before = out;
    out = out.replace(EMO_RE, '');
    if (out !== before) {
      e = 1;
      out = out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }
  }
  return { text: out, v: v, e: e };
}

/* ---------- تسجيل الأسئلة اللي تشوبر مش عارف يجاوبها ----------
   بيتسجل في chopper_unknown بالاسم المطبع، والعدد بيزيد بدل ما يتكتب سطر جديد.
   مفيش أي بيانات شخصية: السؤال نفسه بس، وأي صفحة جانبية ممكن تيجي مع الطلب.
   أي فشل هنا بيتجاهل تمامًا، والعميل بياخد رده عادي. */
const UNK_COLL = 'chopper_unknown';
const UNK_RE = /(مش عندي|مش متاكد|مش متأكد|مش موجودة عندنا|مش عندنا|مش عارف|معلومة مؤكدة|مش لاقي)/;

function unkHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (((h * 33) ^ s.charCodeAt(i)) >>> 0);
  return h.toString(36);
}

async function logUnknown(q, pg, type) {
  try {
    const raw = String(q || '').trim().slice(0, 300);
    if (raw.length < 4) return;
    const n = normT(raw).slice(0, 300);
    if (!n) return;
    const docUrl = FS_BASE + '/' + UNK_COLL + '/' + unkHash(n);
    const nowIso = new Date().toISOString();
    let count = 1, first = nowIso, prevType = '';
    try {
      const g = await fetchT(docUrl, {}, 900);
      if (g && g.ok) {
        const d = await g.json();
        const f = (d && d.fields) || {};
        const c = Number((f.count && (f.count.integerValue || f.count.doubleValue)) || 0);
        if (c > 0) count = c + 1;
        if (f.firstAt && f.firstAt.timestampValue) first = f.firstAt.timestampValue;
        if (f.type && f.type.stringValue) prevType = f.type.stringValue;
      }
    } catch (e) {}
    /* النوع: «مفيش ملف معرفة» بيغلب لو ظهر في أي مرة */
    const kind = (prevType === 'no_knowledge' || type === 'no_knowledge') ? 'no_knowledge' : 'unsure';
    const mask = ['q', 'n', 'count', 'firstAt', 'lastAt', 'pg', 'type']
      .map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
    await fetchT(docUrl + '?' + mask, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        q: { stringValue: raw },
        n: { stringValue: n },
        count: { integerValue: String(count) },
        firstAt: { timestampValue: first },
        lastAt: { timestampValue: nowIso },
        pg: { stringValue: String(pg || '').slice(0, 120) },
        type: { stringValue: kind }
      } })
    }, 1200);
  } catch (e) {}
}

/* ---------------- Netlify handler ---------------- */
function jsonResp(status, obj) {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    },
    body: JSON.stringify(obj)
  };
}

function readJsonBody(event) {
  let raw = event.body || '';
  if (event.isBase64Encoded) {
    try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (e) { return {}; }
  }
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}

function hdr(event, name) {
  const h = event.headers || {};
  return h[name] || h[name.toLowerCase()] || h[name.toUpperCase()] || '';
}

exports.handler = async function (event, context) {
  const method = String(event.httpMethod || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      },
      body: ''
    };
  }
  if (method !== 'POST') return jsonResp(200, { ok: true, v: 16, mem: true, hasKey: !!process.env.GEMINI_API_KEY });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return jsonResp(503, { error: 'no_key' });

  const b = readJsonBody(event);
  const REQ_T0 = Date.now();
  const q = String(b.q || '').slice(0, 500).trim();
  if (!q) return jsonResp(400, { error: 'empty' });
  const ctx = String(b.ctx || '').slice(0, 40000).trim();
  const gen = String(b.g || '').slice(0, 2).trim();
  const pg = String(b.pg || '').slice(0, 120);
  const genBlock = (gen === 'f')
    ? '\n\nجنس العميل: بنت. خاطبها بصيغة المؤنث في كل الردود («نورتي»، «عاملة إيه النهاردة»، «إنتِ»، «يا أستاذة»).'
    : (gen === 'm'
      ? '\n\nجنس العميل: ولد. خاطبه بصيغة المذكر («نورت»، «عامل إيه النهاردة»، «إنت»، «يا أستاذ»).'
      : '\n\nجنس العميل لسه مش معروف: ممنوع أي منادى مذكر زي «يا سيدي» أو «يا صديقي» أو «يا باشا» أو «يا أستاذ»، وممنوع تستنتجه من الاسم. استخدم «يا فندم» أو ابدأ من غير منادى، وبصيغة محايدة في الأفعال كمان.');
  const who = String(b.who || '').slice(0, 80).trim();

  /* الهوية من التوكن بس. أي uid أو اسم جاي في الـ body بيتجاهل تمامًا. */
  const h = String(hdr(event, 'authorization') || '');
  const tok = h.slice(0, 7).toLowerCase() === 'bearer ' ? h.slice(7).trim() : '';
  const ident = tok ? await verifyToken(tok) : null;
  const uid = ident ? ident.uid : null;
  const memP = uid ? memGet(uid, tok) : Promise.resolve(null);
  const ordP = (uid && ORDER_WORDS.test(q)) ? ordersGet(uid, tok) : Promise.resolve(undefined);
  const mem = await memP;
  const now = Date.now();
  const newSession = !!(mem && mem.lastSeenAt && (now - mem.lastSeenAt > SESSION_GAP_MS));

  const nm = (ident && ident.name) ? ident.name : who;
  let ordText = '';
  const ords = await ordP;
  if (ords && ords.length) ordText = ordersBlock(ords);
  else if (ords && !ords.length) ordText = 'مفيش أي طلبات مسجلة على حساب العميل ده في قاعدة البيانات.';

  /* هل اللي بيكلمنا صاحب المتجر؟ بنسأل قاعدة البيانات بتوكن العميل نفسه، مش بفلاج من المتصفح. */
  let isOwner = false;
  if (uid && tok) {
    try {
      const ad = await fetchT(FS_BASE + '/admins/' + encodeURIComponent(uid), { headers: { Authorization: 'Bearer ' + tok } }, 1500);
      isOwner = !!(ad && ad.ok);
    } catch (e) {}
  }
  const whoBlock = isOwner
    ? (nm
      ? ('اللي بتكلمه دلوقتي هو ' + nm + '، وهو صاحب المتجر «One Piece Store» بنفسه (مسجل دخول بحساب الأدمن). اتكلم معاه كصاحب المتجر: اعترف بيه، وناديه باسمه. ولو سأل عن أي حاجة إدارية زي الطلبات أو الأسعار أو ملفات المعرفة، قوله يشوفها من لوحة الأدمن.\n\n')
      : 'اللي بتكلمه دلوقتي هو صاحب المتجر «One Piece Store» بنفسه (مسجل دخول بحساب الأدمن). اعترف بيه واتكلم معاه كصاحب المتجر.\n\n')
    : (nm ? ('العميل الحالي اسمه: ' + nm + ' (مسجل وداخل على حسابه). ناديه باسمه في أول رد، وكل ما يناسب بعد كده من غير تكرار.\n\n') : '');
  const mb = memBlock(mem, newSession, now);
  const memText = mb.text;
  const sys = whoBlock + BASE + genBlock + (memText ? ('\n\n' + memText) : '') + (ordText ? ('\n\n' + ordText) : '') +
    '\n\nمعلومات المتجر (دي الحقيقة الوحيدة اللي تعتمد عليها):\n' +
    (ctx || 'لسه مفيش معلومات. وجّه العميل لواتساب.');

  const jobs = [answerCall(key, sys, q, newSession ? [] : b.hist, REQ_T0 + 16000)];
  jobs.push((uid && mem) ? extractFacts(key, mem, q, b.hist) : Promise.resolve(null));
  const out = await Promise.all(jobs);
  const ans = out[0];
  const patch = out[1];

  /* تحديث الذاكرة بعد الرد: أي فشل هنا بيتجاهل والشات بيكمل عادي */
  if (uid && mem && tok) {
    try {
      const items = patch ? mergeItems(mem.items, patch, now) : (mem.items || []).slice();
      if (mb.surfaced) {
        items.forEach(function (it) { if (it.t === mb.surfaced.t) it.ask = now; });
      }
      const changed = JSON.stringify(items) !== JSON.stringify(mem.items || []);
      const stale = !mem.lastSeenAt || (now - mem.lastSeenAt > TOUCH_MS);
      if ((changed || stale || !mem.exists) && (Date.now() - REQ_T0) < 15500) await memSet(uid, tok, items, now, now);
    } catch (e) {}
  }

  if (ans && ans.text) {
    const gd = guardReply(ans.text, gen);
    let outTxt = gd.text;
    let unkFlag = false;
    if (outTxt.indexOf('[[UNKNOWN]]') >= 0) { unkFlag = true; outTxt = outTxt.split('[[UNKNOWN]]').join('').trim(); }
    const body = { answer: outTxt, model: ans.model, ms: ans.ms };
    if (unkFlag) body.unknown = true;
    if (gd.v || gd.e) body.guard = { v: gd.v, e: gd.e };
    const noDocs = (b.nk === 1 || b.nk === true);
    const unsure = UNK_RE.test(gd.text);
    if (unsure) body.unknown = true;
    if (noDocs || unsure) { try { await logUnknown(q, pg, noDocs ? 'no_knowledge' : 'unsure'); } catch (e) {} }
    return jsonResp(200, body);
  }
  return jsonResp(502, { error: 'failed' });
};
