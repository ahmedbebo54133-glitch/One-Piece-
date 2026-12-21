/* ============================================================
   اسأل تشوبر — Chopper Assistant
   ملف واحد مستقل. مش محتاج أي تعديل على firestore.rules.
   - بيقرا من collection "notifications" اللي موجودة أصلاً
   - الشات بيرد من قاعدة معرفة محلية (KB)
   - ولما تحط مفتاح Gemini، بيرد بالذكاء الاصطناعي (api/chopper.js)
   ============================================================ */
(function () {
  'use strict';

  /* ================== إعدادات ================== */
  var BASE = '';                       // فولدر الصور
  var WA   = 'https://wa.me/201140597833';     // واتساب المتجر
  var AI_URL = (typeof window.CHOPPER_AI_URL === 'string') ? window.CHOPPER_AI_URL : '/api/chopper';
  var ORIGIN = (typeof location !== 'undefined' && location.origin) ? location.origin : '';
  var LS_READ = 'chop_nf_read';
  var GAME_PAGES = {'eV2s0nHlKmRBWHwfptMY':'mobile-legends.html','DTumT43gli3imsNhkqPI':'pubg-mobile.html','kPc363tDkeLsuj6Qf2Of':'honor-of-kings.html','NBNKLKI7SUIetY3tEqAE':'free-fire.html','lLs68MLYaJVnMff6L4fO':'fc-mobile.html'};
var LS_GENDER = 'chop_friend_gender';   /* نوع صاحب المتجر للمسجل-خارج */
  var GREET_ON = (typeof window !== 'undefined' && window.CHOPPER_GREET === true);

  /* ================== المناسبات الموسمية ==================
     - نافذة رمضان بتتقرا من settings/theme نفسه (ثيم «رمضان»)
       فمفيش نافذة رمضان تانية هنا — مصدر واحد للحقيقة.
     - العيدين بس هما النوافذ الجديدة، وعدّل تواريخهم من السطرين
       اللي تحت وبس (سنة-شهر-يوم).
     المصدر: حسابات معهد البحوث الفلكية والجيوفيزيقية بمصر لسنة 1448هـ
     — عيد الفطر 9 مارس 2027، عيد الأضحى 16 مايو 2027، وممكن يتأخروا
     يوم لو الشهر كمل 30 يوم، عشان كده النافذة واسعة يوم زيادة.
     - الصور بتتحمّل من occ-pack.js جوه نافذة المناسبة بس.
  ========================================================== */
  var EID_WINDOWS = [
    { key: 'fitr', from: '2027-03-09', to: '2027-03-12' },
    { key: 'adha', from: '2027-05-16', to: '2027-05-19' }
  ];
  /* المواسم التانية: هالوين والشتا. نفس المكان، ونفس الحزمة. */
  var SEASON_WINDOWS = [
    { key: 'halloween', from: '2026-10-01', to: '2026-10-31' },
    { key: 'winter',    from: '2026-12-01', to: '2027-02-28' }
  ];
  var RAMADAN_THEME_NAME = 'رمضان';      /* اسم الثيم في settings/theme */
  var PACK_URL = 'occ-pack.js';
  var ramadanWin = null;                 /* {from,to} من settings/theme */
  var packState = 0;                     /* 0 = لسه، 1 = بيتحمّل، 2 = جاهز */
  var packWaiters = [];
  var EID_IMG = { idle: 'idle', happy: 'happy', wave: 'happy', think: 'think', sleep: 'sleep', surprised: 'surprised', sad: 'sad', angry: 'angry', eat: 'eat' };
  var HW_IMG = { idle: 'smile', happy: 'smile', wave: 'wave', eat: 'eat', think: 'think', laugh: 'laugh', sleep: 'sleep', surprised: 'surprised', sad: 'sad', angry: 'angry' };
  var RM_IMG = { idle: 'smile', happy: 'smile', wave: 'wave', eat: 'eat', think: 'think', laugh: 'laugh', sleep: 'sleep', surprised: 'surprised', sad: 'sad', angry: 'angry' };
  function chopPre(o) { return (o && o.key === 'halloween') ? 'hw-chop-' : ((o && o.key === 'ramadan') ? 'rm-chop-' : 'eid-'); }
  function chopKey(o, name) { if (o && o.key === 'halloween') return HW_IMG[name] || 'smile'; if (o && o.key === 'ramadan') return RM_IMG[name] || 'smile'; return EID_IMG[name] || 'idle'; }
  function killThemeChop() {
    var s = document.getElementById('occChopKill');
    if (!s) { s = document.createElement('style'); s.id = 'occChopKill'; (document.head || document.documentElement).appendChild(s); }
    var css = '#chopImg#chopImg{content:normal!important}';
    if (s.textContent !== css) s.textContent = css;
    var im = document.getElementById('chopImg');
    if (im && !/^chopper-[a-z]+\.png$/.test(im.getAttribute('src') || '')) im.setAttribute('src', 'chopper-idle.png');
  }
  /* خارج الشتا: مفيش تشوبر شتا في الصفحة، ولا حتى من كارت الثيم */
  function occNoWinterChop() {
    var o = occNow();
    if (!o || o.key === 'winter') return;
    killThemeChop();
    var n = 0;
    var t = setInterval(function () { killThemeChop(); if (++n > 40) clearInterval(t); }, 500);
  }

  function todayStr() {
    var d = new Date(), p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function themeOccKey(t) {
    if (!t) return '';
    if (t.occ) return String(t.occ);
    var n = String(t.name || '');
    if (/رمضان/.test(n)) return 'ramadan';
    if (/عيد/.test(n)) return 'eid';
    if (/هالوين|هالووين/.test(n)) return 'halloween';
    if (/شتا|شتاء/.test(n)) return 'winter';
    return '';
  }
  function occFromKey(k) {
    if (k === 'ramadan') return { key: 'ramadan', garland: true, accent: 'occ-fanoos', chopper: true, fireworks: false };
    if (k === 'eid') return { key: 'eid', garland: false, accent: 'occ-gift', chopper: true, fireworks: true };
    if (k === 'halloween') return { key: 'halloween', garland: false, accent: 'hw-pumpkin', chopper: true, fireworks: false, bats: true, web: true };
    if (k === 'winter') return { key: 'winter', garland: false, accent: null, chopper: false, fireworks: false, snowman: true };
    return null;
  }
  function pickTheme() {
    if (THEME_CFG && THEME_CFG.enabled === false) return null;   /* ميزة الثيمات متعطلة من الإعدادات */
    var list = (THEME_CFG && Object.prototype.toString.call(THEME_CFG.themes) === '[object Array]') ? THEME_CFG.themes : null;
    if (!list || !list.length) return undefined;   /* مفيش مستند ثيم → السلوك القديم */
    var i, td = todayStr();
    if (THEME_CFG.mode === 'manual') {
      var nm = String(THEME_CFG.activeName || '').trim();
      if (!nm) return null;
      for (i = 0; i < list.length; i++) { if (String(list[i].name || '').trim() === nm) return list[i]; }
      return null;
    }
    for (i = 0; i < list.length; i++) {
      var fa = String(list[i].from || ''), fb = String(list[i].to || '');
      if (!fa || !fb) continue;
      var hit = (fa <= fb) ? (td >= fa && td <= fb) : (td >= fa || td <= fb);
      if (hit) return list[i];
    }
    return null;
  }
  /* ميزة الثيمات/المناسبات اتشالت نهائيًا بطلب من صاحب المتجر (ديسمبر ٢٠٢٦) */
  var THEMES_ENABLED = false;
  function occNow() {
    if (!THEMES_ENABLED) return null;
    var t = todayStr(), i;
    var tp = pickTheme();
    if (tp !== undefined) {
      THEME_ACTIVE = tp;
      THEME_EL = (tp && tp.elements && typeof tp.elements === 'object') ? tp.elements : {};
      return tp ? occFromKey(themeOccKey(tp)) : null;
    }

    if (ramadanWin && ramadanWin.from && t >= ramadanWin.from && t <= ramadanWin.to) {
      return { key: 'ramadan', garland: true, accent: 'occ-fanoos', chopper: true, fireworks: false };
    }
    for (i = 0; i < EID_WINDOWS.length; i++) {
      if (t >= EID_WINDOWS[i].from && t <= EID_WINDOWS[i].to) {
        return { key: EID_WINDOWS[i].key, garland: false, accent: 'occ-gift', chopper: true, fireworks: true };
      }
    }
    for (i = 0; i < SEASON_WINDOWS.length; i++) {
      if (t >= SEASON_WINDOWS[i].from && t <= SEASON_WINDOWS[i].to) {
        if (SEASON_WINDOWS[i].key === 'halloween') {
          return { key: 'halloween', garland: false, accent: 'hw-pumpkin', chopper: true, fireworks: false, bats: true, web: true };
        }
        return { key: 'winter', garland: false, accent: null, chopper: false, fireworks: false, snowman: true };
      }
    }
    return null;
  }
  /* عناصر المناسبة القادمة من لوحة الأدمن (settings/theme -> elements) */
  var THEME_EL = {};
  var THEME_CFG = null;      /* settings/theme كامل */
  var THEME_ACTIVE = null;   /* الثيم الشغال دلوقتي (يدوي أو حسب التاريخ) */
  var EL_KEY = { 'hw-bat-0': 'bat0', 'hw-bat-1': 'bat1', 'hw-bat-2': 'bat2', 'hw-bat-3': 'bat3', 'hw-bat-4': 'bat4', 'hw-bat-5': 'bat5', 'hw-web-a': 'webA', 'hw-web-b': 'webB', 'hw-pumpkin': 'pumpkin', 'winter-snowman': 'snowman', 'winter-hat': 'hat', 'occ-fanoos': 'fanoos', 'occ-garland': 'garland', 'occ-gift': 'gift' };
  function packImg(k) {
    var e = THEME_EL[EL_KEY[k] || ''];
    if (e) {
      e = String(e);
      if (e.charAt(0) === '@') { try { var rr = (window.TF_IMG && window.TF_IMG[e.slice(1)]) || ''; if (rr) return rr; } catch (e3) {} }
      else return e;
    }
    try { return (window.TF_IMG && window.TF_IMG[k]) || ''; } catch (e2) { return ''; }
  }
  /* تحميل الحزمة بعد ما الصفحة تبقى تفاعلية — مش بتوقف الرسم */
  function loadPack(cb) {
    if (packState === 2) { cb(); return; }
    if (cb) packWaiters.push(cb);
    if (packState === 1) return;
    packState = 1;
    var go = function () {
      var sc = document.createElement('script');
      sc.src = PACK_URL;
      sc.async = true;
      sc.onload = function () {
        packState = 2;
        var w = packWaiters; packWaiters = [];
        for (var i = 0; i < w.length; i++) { try { w[i](); } catch (e) {} }
      };
      sc.onerror = function () { packState = 0; };
      document.head.appendChild(sc);
    };
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 });
    else setTimeout(go, 800);
  }
  /* نافذة رمضان من مستند الثيم */
  function loadRamadanWin(cb) {
    var done = false, fin = function () { if (!done) { done = true; cb(); } };
    setTimeout(fin, 2500);
    try {
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
        setTimeout(function () { loadRamadanWin(cb); }, 400);
        return;
      }
      firebase.firestore().collection('settings').doc('theme').get().then(function (d) {
        var cfg = (d && d.exists) ? (d.data() || {}) : {};
        THEME_CFG = cfg;
        var list = Array.isArray(cfg.themes) ? cfg.themes : [];
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].name || '').trim() === RAMADAN_THEME_NAME && list[i].from && list[i].to) {
            ramadanWin = { from: String(list[i].from), to: String(list[i].to) };
            break;
          }
        }
        /* عناصر المناسبة الشغالة دلوقتي من نفس المستند */
        var td = todayStr();
        for (var j = 0; j < list.length; j++) {
          var fa = String(list[j].from || ''), fb = String(list[j].to || '');
          if (!fa || !fb) continue;
          var isHit = (fa <= fb) ? (td >= fa && td <= fb) : (td >= fa || td <= fb);
          if (isHit) { THEME_EL = (list[j].elements && typeof list[j].elements === 'object') ? list[j].elements : {}; break; }
        }
        fin();
      }).catch(fin);
    } catch (e) { fin(); }
  }
  function exprSrc(name) {
    var o = occNow();
    if (o && o.chopper) {
      var u = packImg(chopPre(o) + chopKey(o, name));
      if (u) return u;
    }
    return BASE + 'chopper-' + name + '.png';
  }
  function greetSrc() {
    var o = occNow();
    if (o && o.chopper) { var u = packImg(chopPre(o) + chopKey(o, 'wave')); if (u) return u; }
    return BASE + 'chopper-wave.png';
  }
  /* ديكور المناسبة: الزينة أعلى الصفحة (رمضان)، والفانوس/الهدية
     في نفس مكان ديكور الثيم جنب «في ثواني». */
  /* مكان الزينة: كلمة «اشحن» في الرئيسية، أو عنوان الصفحة في باقي الصفحات */
  function occWord() {
    return document.querySelector('.hero h1 .tfWord') || document.querySelector('.hero h1 .grad') || document.querySelector('.hero h1') || document.querySelector('.occ-anchor');
  }
  function occHead() {
    return document.querySelector('.hero h1') || document.querySelector('.occ-anchor');
  }
  /* جملة الموسم جنب تشوبر الواقف */
  function occGreet(o) {
    var olds = document.querySelectorAll('.occ-greet');
    for (var i = 0; i < olds.length; i++) { if (olds[i].parentNode) olds[i].parentNode.removeChild(olds[i]); }
    if (!o) return;
    var txt = '';
    if (THEME_ACTIVE && String(THEME_ACTIVE.greet || '').trim()) txt = String(THEME_ACTIVE.greet).trim();
    else if (o.key === 'winter') txt = 'الجو بارد… البس تقيل ❄️';
    else if (o.key === 'halloween') txt = 'بو! هل أخفتك 👻';
    else if (o.key === 'ramadan') txt = 'رمضان كريم 🌙';
    else if (o.key === 'adha' || o.key === 'fitr') txt = 'عيد مبارك 🎉';
    if (!txt) return;
    var tg = document.getElementById('tfGreet');
    if (tg && tg.parentNode) tg.parentNode.removeChild(tg);
    var d = document.createElement('div');
    d.className = 'occ-greet';
    d.setAttribute('dir', 'rtl');
    d.textContent = txt;
    d.style.cssText = 'position:fixed;left:10px;bottom:224px;z-index:9998;background:#121a2b;color:#FFD873;border:1px solid rgba(255,216,115,.5);border-radius:14px;padding:8px 12px;font-size:13px;line-height:1.5;max-width:190px;box-shadow:0 6px 18px rgba(0,0,0,.45);pointer-events:none;font-family:inherit';
    document.body.appendChild(d);
    /* كارت الثيم بيرسم جملته هو كمان، فبنشيل نسخته أول ما تظهر عشان تفضل جملة واحدة */
    if (!window.__occGreetKill) {
      window.__occGreetKill = setInterval(function () {
        var g = document.getElementById('tfGreet');
        if (g && g.parentNode) g.parentNode.removeChild(g);
      }, 400);
      setTimeout(function () { clearInterval(window.__occGreetKill); window.__occGreetKill = null; }, 30000);
    }
  }
  function occDecor(o) {
    var old = document.querySelectorAll('.occ-garland,.occ-accent,.occ-fw,.occ-bat,.occ-web,.occ-hat,.occ-greet'), i;
    for (i = 0; i < old.length; i++) { if (old[i].parentNode) old[i].parentNode.removeChild(old[i]); }
    if (window.__occFwTimer) { clearInterval(window.__occFwTimer); window.__occFwTimer = null; }
    var wcs = document.getElementById('occWinterCss');
    if (wcs && wcs.parentNode) wcs.parentNode.removeChild(wcs);
    var rws = document.getElementById('occHwRoundWeb');
    if (rws && rws.parentNode) rws.parentNode.removeChild(rws);
    var ocs = document.querySelectorAll('.occ-chop'), oi = document.getElementById('chopImg');
    for (i = 0; i < ocs.length; i++) { if (ocs[i].parentNode) ocs[i].parentNode.removeChild(ocs[i]); }
    if (oi) oi.style.visibility = '';
    if (!o || !document.body) return;
/* ديكور الثيم (صورة الموسم جنب الكلمة) للشتا بس - المناسبات التانية عندها ديكورها */
    if (o.key !== 'winter') {
      var ns = document.getElementById('occNoSeason');
      if (!ns) {
        ns = document.createElement('style'); ns.id = 'occNoSeason';
        ns.textContent = '.hero h1 .grad::after,.hero h1 .grad::before{content:none!important;background:none!important}';
        document.head.appendChild(ns);
      }
    } else {
      var ns2 = document.getElementById('occNoSeason');
      if (ns2 && ns2.parentNode) ns2.parentNode.removeChild(ns2);
    }
    if (o.garland) {
      var gs = packImg('occ-garland');
      if (gs) {
        var g = document.createElement('img');
        g.className = 'occ-garland'; g.src = gs;
        g.alt = ''; g.setAttribute('aria-hidden', 'true');
        var hd = document.querySelector('header') || document.querySelector('.top');
        var hh = hd ? Math.round(hd.getBoundingClientRect().height) : 0;
        g.style.cssText = 'position:fixed;top:' + hh + 'px;left:0;width:100%;height:auto;max-height:56px;object-fit:cover;object-position:top center;pointer-events:none;z-index:35;opacity:.95';
        document.body.appendChild(g);
      }
    }
    if (o.accent) {
      var as = packImg(o.accent);
      var host = document.querySelector('.hero h1 .grad') || document.querySelector('.occ-anchor') || occWord();
      if (as && host) {
        var im = document.createElement('img');
        im.className = 'occ-accent'; im.src = as;
        im.alt = ''; im.setAttribute('aria-hidden', 'true');
        im.style.cssText = 'display:inline-block;width:2.45em;height:2.45em;margin-inline-start:.16em;vertical-align:-.5em;object-fit:contain;pointer-events:none;filter:drop-shadow(0 6px 12px rgba(0,0,0,.5))';
        host.appendChild(im);
      }
    }
    /* halloween round web from owner sheet on the word */
    if (o.key === 'halloween') {
      var rw = document.createElement('style');
      rw.id = 'occHwRoundWeb';
      var wweb = THEME_EL.wordWeb ? String(THEME_EL.wordWeb) : ('data:image/webp;base64,' + b64);
      rw.textContent = '.hero h1 .tfWord::before{content:""!important;background-image:url("' + wweb + '")!important;background-position:center!important;background-size:contain!important;background-repeat:no-repeat!important;opacity:.92!important}';
      document.head.appendChild(rw);
    }
    if (o.snowman) {
      var sn = packImg('winter-snowman'), ht = packImg('winter-hat'), wcss = '';
      if (sn) wcss += '.hero h1 .grad::after{background:url("' + sn + '") center/contain no-repeat !important;width:2.05em !important;height:2.05em !important}';
      if (wcss) { var wst = document.createElement('style'); wst.id = 'occWinterCss'; wst.textContent = wcss; document.head.appendChild(wst); }
      var hh1 = occWord();
      if (ht && hh1) {
        var him = document.createElement('img');
        him.className = 'occ-hat'; him.src = ht; him.alt = ''; him.setAttribute('aria-hidden', 'true');
        if (getComputedStyle(hh1).position === 'static') hh1.style.position = 'relative';
        him.style.cssText = 'position:absolute;top:-.31em;right:.2em;width:1.375em;height:auto;transform:rotate(-8deg);pointer-events:none;z-index:2;opacity:.97;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))';
        hh1.appendChild(him);
      }
    }
    if (o.web || o.bats) {
      var hd2 = document.querySelector('header') || document.querySelector('.top');
      var hh2 = hd2 ? Math.round(hd2.getBoundingClientRect().height) : 0;
      var put = function (k, css, cls) {
        var u = packImg(k); if (!u) return;
        var im2 = document.createElement('img');
        im2.className = cls; im2.src = u; im2.alt = ''; im2.setAttribute('aria-hidden', 'true');
        im2.style.cssText = css; document.body.appendChild(im2);
      };
      if (o.web) {
        var wu = packImg('hw-web-a'), wh = occWord();
        if (wu && wh) {
          var wim = document.createElement('img');
          wim.className = 'occ-web'; wim.src = wu; wim.alt = ''; wim.setAttribute('aria-hidden', 'true');
          if (getComputedStyle(wh).position === 'static') wh.style.position = 'relative';
          wim.style.cssText = 'position:absolute;top:-.42em;right:-.1em;width:2.7em;height:auto;opacity:.92;pointer-events:none;z-index:0';
          wh.appendChild(wim);
        }
      }
      if (o.bats) {
        put('hw-bat-0', 'position:fixed;top:' + (hh2 + 2) + 'px;left:4px;width:74px;height:auto;opacity:.95;pointer-events:none;z-index:35;transform:rotate(-8deg)', 'occ-bat');
        put('hw-bat-1', 'position:fixed;top:' + (hh2 + 150) + 'px;right:6px;width:52px;height:auto;opacity:.9;pointer-events:none;z-index:35;transform:rotate(12deg)', 'occ-bat');
        put('hw-bat-3', 'position:fixed;top:' + (hh2 + 232) + 'px;left:2px;width:40px;height:auto;opacity:.85;pointer-events:none;z-index:35;transform:rotate(-16deg)', 'occ-bat');
      }
    }
    if (o.fireworks) fireworks();
    occGreet(o);
  }
  /* فيرووركس خفيفة بتبدأ من جنب «اشحن» في العنوان: دفعة كل ~11 ثانية، 9 شرارات، بتقف
     لما التاب يتخفي وبتتحترم prefers-reduced-motion */
  function fireworks() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var box = document.createElement('div');
      box.className = 'occ-fw';
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:34;overflow:hidden';
      document.body.appendChild(box);
      var st = document.getElementById('occFwCss');
      if (!st) {
        st = document.createElement('style'); st.id = 'occFwCss';
        st.textContent = '@keyframes occSpark{0%{opacity:0;transform:translate(0,0) scale(.6)}12%{opacity:1}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.2)}}' +
          '.occ-fw i{position:absolute;width:5px;height:5px;border-radius:50%;background:#FFD873;box-shadow:0 0 8px #FFB347;animation:occSpark 1.5s ease-out forwards}';
        document.head.appendChild(st);
      }
      var origin = function () {
        var h = occWord();
        var r = h ? h.getBoundingClientRect() : null;
        if (r && r.width) {
          var x = r.right + 12;
          if (x > window.innerWidth - 36) x = Math.max(24, r.left - 12);
          return { x: x, y: r.top + r.height * 0.4 };
        }
        return { x: window.innerWidth * 0.5, y: window.innerHeight * 0.3 };
      };
      var burst = function () {
        if (document.hidden || !box.parentNode) return;
        var o0 = origin(), cx = o0.x, cy = o0.y;
        for (var k = 0; k < 9; k++) {
          var s = document.createElement('i');
          var ang = (Math.PI * 2 * k) / 9 + Math.random() * 0.4;
          var r = 26 + Math.random() * 40;
          s.style.left = Math.round(cx) + 'px'; s.style.top = Math.round(cy) + 'px';
          s.style.setProperty('--dx', Math.cos(ang) * r + 'px');
          s.style.setProperty('--dy', Math.sin(ang) * r + 'px');
          s.style.background = k % 3 === 0 ? '#FF9BC1' : (k % 3 === 1 ? '#8FE3FF' : '#FFD873');
          box.appendChild(s);
          (function (el) { setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1600); })(s);
        }
      };
      burst();
      window.__occFwTimer = setInterval(burst, 11000);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) burst();
      });
    } catch (e) {}
  }
  /* تشغيل طبقة المناسبة */
  /* الصورة الموسمية لتشوبر: لو النافذة مفتوحة والحزمة جاهزة، أي صورة أساسية بتتبدل بع87ها */
  function occBindChopper() {
    var mine = function (v) {
      for (var k in EID_IMG) { if (packImg('eid-' + EID_IMG[k]) === v) return true; }
      for (var k2 in HW_IMG) { if (packImg('hw-chop-' + HW_IMG[k2]) === v) return true; }
      for (var k3 in RM_IMG) { if (packImg('rm-chop-' + RM_IMG[k3]) === v) return true; }
      return false;
    };
    var put = function (u) {
      var host = document.getElementById('chopChar');
      if (!host || !u) return false;
      var o = host.querySelector('.occ-chop');
      if (!o) {
        o = document.createElement('span');
        o.className = 'occ-chop';
        o.setAttribute('aria-hidden', 'true');
        var inn = document.createElement('img');
        inn.className = 'occ-chop-img'; inn.alt = '';
        o.appendChild(inn);
        if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
        host.appendChild(o);
      }
      var inn2 = o.querySelector('img');
      if (inn2 && inn2.getAttribute('src') !== u) inn2.setAttribute('src', u);
      o.style.cssText = 'position:absolute;left:calc(50% + 8px);top:50%;display:block;transform:translate(-50%,-50%);width:100%;height:100%;pointer-events:none;z-index:2';
      var sc2 = 128;
      var off2 = -(sc2 - 100) / 2;
      if (inn2) inn2.style.cssText = 'position:absolute;left:' + off2 + '%;bottom:0;top:auto;width:' + sc2 + '%;height:' + sc2 + '%;max-width:none;object-fit:contain';
      var im = document.getElementById('chopImg');
      if (im && im.style.visibility !== 'hidden') im.style.visibility = 'hidden';
      killThemeChop();
      return true;
    };
    var fix = function () {
      var o = occNow();
      if (!o || !o.chopper) return false;
      var im = document.getElementById('chopImg');
      var s = im ? (im.getAttribute('src') || '') : '';
      if (mine(s)) return true;
      var m = /chopper-([a-z0-9]+)\.png/i.exec(s);
      return put(packImg(chopPre(o) + chopKey(o, m ? m[1] : 'idle')));
    };
    fix();
    var host2 = document.getElementById('chopChar') || document.body;
    try {
      if (!host2.__occB) {
        host2.__occB = 1;
        new MutationObserver(function () { fix(); }).observe(host2, { childList: true, subtree: true });
      }
    } catch (e) {}
    var n = 0;
    var t = setInterval(function () {
      fix();
      if (++n > 20) clearInterval(t);
    }, 900);
  }
  function occBoot() {
    loadRamadanWin(function () {
      if (!occNow()) return;
      loadPack(function () {
        occDecor(occNow());
        occNoWinterChop();
        if (imgEl) setExpr(cur || 'idle');
        occBindChopper();
      });
    });
  }
  /* ============================================ */

  /* ---------- قاعدة معرفة المتجر ----------
     عدّل الكلام هنا براحتك، ده اللي تشوبر بيرد بيه.
     كل سطر: كلمات مفتاحية + الرد.
  ------------------------------------------ */
  /* جواب الدفع بيتكوّن من طرق الدفع اللي في قاعدة البيانات نفسها */
  function PAY_KB() {
    if (!payList) return 'الدفع بيتم بتحويل على رقم المتجر، وأي طريقة دفع متاحة بتظهرلك في صفحة الطلب 💛\nبتحوّل مبلغ الطلب، وبعدها ترفع صورة التحويل، وأول ما الأدمن يراجعها طلبك بيتنفّذ على طول.';
    return 'الدفع عندنا: ' + payList + ' 💛\nبتحوّل مبلغ الطلب على رقم المتجر، وبعدها ترفع صورة التحويل في صفحة الطلب. أول ما الأدمن يراجعها، طلبك بيتنفّذ على طول.';
  }
  function applyPayments() {
    for (var i = 0; i < KB.length; i++) {
      if (KB[i].k && KB[i].k.indexOf('فودافون') >= 0) KB[i].a = PAY_KB();
    }
  }

  var KB = [
    { k: ['سلام','اهلا','أهلا','ازيك','إزيك','هاي','هلا','صباح','مساء','يوتشوبر','تشوبر','عامل اي','عامل ايه','اخبارك','ايه الاخبار','ايه الجديد'],
      a: 'أهلاً بيك! أنا تشوبر 🦌 مساعد المتجر.\nاسألني عن الدفع، التوصيل، أو إزاي تطلب وأنا أجاوبك.' },

    { k: ['دفع','أدفع','ادفع','فودافون','كاش','تحويل','فلوس','فيزا','فوري','انستاباي','إنستاباي'],
      a: PAY_KB() },

    { k: ['توصيل','امتى','إمتى','وقت','مدة','ياخد','يوصل','وصل','تأخير','متأخر'],
      a: 'بعد ما ترفع صورة التحويل، الأدمن بيراجعها وبيوصّل الجواهر على ID اللعبة اللي كتبته.\nعادةً دقايق، وفي وقت الزحمة ممكن توصل لساعة. لو عدّت ساعة، كلمني على واتساب وأنا أتابعها.' },

    { k: ['ازاي','إزاي','طريقة','خطوات','أطلب','اطلب','أشتري','اشتري','شراء'],
      a: 'الطلب ٤ خطوات بس:\n١. اختار اللعبة\n٢. حدد الباقة\n٣. حوّل المبلغ على أي طريقة دفع من اللي في صفحة الطلب\n٤. ارفع صورة التحويل\nوبعدها الجواهر توصل لحسابك على طول.' },

    { k: ['ايدي','id','آي دي','حساب','اكتب'],
      a: '⚠️ أهم حاجة: اكتب ID الحساب صح.\nلو الـ ID غلط، الجواهر بتروح لحساب تاني ومش بنقدر نرجّعها، والمسؤولية على العميل ومفيش استرجاع. راجع الـ ID من داخل اللعبة قبل ما تأكد الطلب.' },

    { k: ['استرجاع','أرجع','ارجع','فلوسي','مبلغ','رفض','غلط','مش وصل','مرتجع'],
      a: 'لو الباقة نفدت أو الطلب فشل، المبلغ بيرجع على نفس طريقة الدفع بعد ما نتأكد إن الطلب فشل فعلاً — عادةً من ساعتين لتلات ساعات، وممكن يطول لحد ٢٤ ساعة في حالات نادرة حسب البنك أو المحفظة 💯\nولو الـ ID أو السيرفر غلط، ده مسؤولية العميل ومفيش استرجاع.' },

    { k: ['رسوم','عمولة','مصاريف','حد أدنى','اقل طلب','أقل طلب','minimum'],
      a: 'مفيش أي رسوم زيادة — السعر المكتوب على الباقة هو اللي بتدفعه بالظبط. ومفيش حد أدنى للطلب غير إنك تطلب أصغر باقة متاحة في الكتالوج 🦌' },

    { k: ['مواعيد','ساعات العمل','ساعات الدعم','وقت الدعم','امتى تفتحوا','امتى بتقفلوا','الدعم'],
      a: 'مواعيد الدعم عندنا من ١٢ الظهر لـ١٢ بالليل كل يوم 🦌 ولو كلّمتنا برّه المواعيد، هبنرد عليك أول ما نرجع.' },

    { k: ['كوبون','خصم','كود','برومو'],
      a: 'الكوبون بيتحسب عند الطلب، وكل حساب له حد استخدام للكوبون. لو الكوبون مش شغال، يبقى استخدمته قبل كده أو مدة صلاحيته خلصت.' },

    { k: ['نقاط','رتبة','رتب','فريم','بروفايل','لفل','مستوى'],
      a: 'النقاط بتتجمّع في حسابك، والرتب بتفتحلك فريمات. تختار الفريم اللي يعجبك من صفحة الحساب 🏴‍☠️' },

    { k: ['مواعيد','مفتوح','بتفتحوا','شغل'],
      a: 'المتجر شغّال على مدار اليوم، والأدمن بيراجع الطلبات أول بأول. لو استنيت كتير، ابعتلي على واتساب.' },

    { k: ['العاب','ألعاب','متاح','بتوفر','شو'],
      a: 'كل الألعاب اللي على الصفحة الرئيسية متاحة 🎮\nاختار لعبتك، وبعدها الباقة اللي عايزها.' },

    { k: ['شكرا','تسلم','تمام','ماشي','حبيبي'],
      a: 'العفو يا صاحبي! أنا هنا لو احتجت أي حاجة 🦌' },

    { k: ['واتساب','حد','انسان','إنسان','دعم','شكوى'],
      a: 'أكيد، كلّمني على واتساب وأنا بنفسي هرد عليك 👇\n' + WA }
  ];

  /* ---------- ملفات معرفة تشوبر (chopper_docs) ----------
     الأدمن بيكتب ملفات (اسم + كلمات مفتاحية + نص) في تاب «تشوبر».
     ملف «أساسيات الموقع» بيتحمّل دايمًا، وباقي الملفات بتتبعت
     لما اسم الملف أو كلمة من كلماته المفتاحية تبان في سؤال العميل.
     لو مفيش أي ملفات، بنشتغل بالنص القديم settings/chopper.info زي الأول.
  -------------------------------------------------------- */
  var BASICS_NAME = 'أساسيات الموقع';

  function cleanInfo(t) {
    return String(t || '').trim()
      .replace(/^\s*الدفع\s*:.*$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function cutDoc(t, max) {
    t = String(t || '');
    return t.length > max ? t.slice(0, max) : t;
  }

  /* بيقرا كل الملفات مرة واحدة من Firestore (قراءة عامة زي settings) */
  /* ================= معرفة موبايل ليجند (بتتعدل من هنا) =================
     الملفات دي بتشتغل زي ملفات chopper_docs بالظبط، بس مكتوبة في الكود
     عشان تشتغل من غير ما حد يفتح لوحة الأدمن.
     عايز تضيف باقة أو معلومة؟ ضيف سطر جوه text بتاع الملف المناسب،
     أو ضيف ملف جديد في BUILTIN_DOCS بنفس الشكل (name / keywords / text / sort).
     أي ملف بنفس الاسم في chopper_docs بياخد الأولوية على اللي هنا.
  ====================================================================== */
  var BUILTIN_DOCS = [
  {
    "name": "موبايل ليجند — الشحن والمتجر",
    "keywords": [
      "موبايل ليجند",
      "موبايل ليجندز",
      "ليجند موبايل",
      "ملب",
      "mlbb",
      "mobile legends",
      "شحن جواهر",
      "جواهر موبايل",
      "باقة جواهر"
    ],
    "sort": 6,
    "text": "موبايل ليجند — الشحن والمتجر (حقايق المتجر)\n=========================================\n- الباقات والأسعار: من قسم «الألعاب والباقات المتاحة (أسعار حقيقية من قاعدة البيانات)» اللي بيوصلك في المعلومات. ممنوع تجيب سعر أو باقة من دماغك، ولو الباقة مش مكتوبة هناك قول «الباقة دي مش موجودة عندنا دلوقتي» ومتخمنش سعر.\n- الباقات المتكررة عندنا في موبايل ليجند: باقات جواهر بأحجام مختلفة، اشتراك اسبوعي، Weekly bundle، Monthly bundle، Starlight، Starlight Premium. الأسعار من القسم اللي فوق بس.\n- إزاي يطلب: يفتح صفحة اللعبة، يختار الباقة، يكتب Player ID و Server ID (الزون)، يضغط زرار التأكد فيطلّع اسم اللاعب، لو الاسم مش بتاعه ميكملش، يختار طريقة الدفع، يحوّل المبلغ، ويرفع صورة التحويل.\n- طرق الدفع: من قسم «طرق الدفع المتاحة حاليًا» في المعلومات، ومتقولش طريقة دفع مش موجودة فيه.\n- التسليم: بعد ما الأدمن يأكد التحويل، عادةً من 5 دقايق لنص ساعة، ووقت الضغط ممكن توصل لحد ساعتين.\n- الشحن بالـ ID بس. المتجر عمره ما بيطلب باسورد ولا إيميل حساب اللعبة ولا كود تحقق.\n- ID أو سيرفر غلط: لازم يكلم واتساب فورًا قبل التنفيذ وبنوقف الطلب. لو الطلب اتنفذ على حساب تاني مش بنقدر نرجّعه.\n- الجواهر بتوصل على نفس الحساب اللي بالـ ID، مفيش كود ولا جيفت كارد.\n- أي حاجة في المتجر مش مكتوبة في الملفات: قول «مش متأكد» ووجّهه لواتساب."
  },
  {
    "name": "موبايل ليجند — معلومات عامة",
    "keywords": [
      "موبايل ليجند",
      "موبايل ليجندز",
      "ملب",
      "mlbb",
      "mobile legends",
      "ستارلايت",
      "starlight",
      "زون",
      "zone",
      "سيرفر ايدي",
      "جواهر اللعبة"
    ],
    "sort": 7,
    "text": "موبايل ليجند — معلومات عامة عن اللعبة (مش معلومات متجر)\n====================================================\nالملف ده معلومات عامة بس، ومفيهوش أي سعر ولا وعد. أي سعر أو باقة بتتجاب من قسم الباقات في المعلومات.\n- الجواهر (Diamonds) هي العملة اللي بتشتري بيها جوه اللعبة: أبطال، اسكنات، Starlight، وعناصر تانية.\n- كل حساب ليه Player ID (رقم اللاعب) و Server ID (الزون). الاتنين لازم يكونوا صح عشان الشحن يوصل للحساب الصح، وبيتلاقوا في بروفايل اللاعب جوه اللعبة تحت الاسم.\n- السيرفر (الزون) بيفرق حسب المنطقة اللي بيلعب فيها، وممكن يكون أكتر من زون. لو مش متأكد من الزون، خليه يتأكد من بروفايله جوه اللعبة قبل الطلب.\n- Starlight اشتراك شهري جوه اللعبة بيدّي اسكن ومكافآت ونقاط. أنواع الاشتراكات اللي عندنا وأسعارها في قسم الباقات بس.\n- Weekly bundle و Monthly bundle و اشتراك اسبوعي دي منتجات المتجر، تفاصيلها وأسعارها من قسم الباقات بس.\n- ممنوع تقول سعر أو خصم أو عرض أو حدث جوه اللعبة من معرفتك. لو سأل عن عرض أو حدث أو بطل جديد، قول «مش عندي المعلومة دي» ووجّهه لصفحة اللعبة الرسمية.\n- إحنا متجر مستقل، مش تابع لـ Moonton ولا لأي شركة ألعاب، ومتقولش إنك بتتكلم باسم اللعبة.\n- أي سؤال عن اللعبة نفسها مش مكتوب هنا أو في ملفات المعرفة: قول «مش عندي معلومة مؤكدة» ومتخترعهاش."
  }
];


  /* ملفات معرفة كل لعبة في المتجر + ملف عام — نفس الشكل بالظبط، بتتعدل من هنا */
  BUILTIN_DOCS = BUILTIN_DOCS.concat([
  {
    "name": "ببجي موبايل — الشحن والمتجر",
    "sort": 8,
    "keywords": [
      "ببجي",
      "ببجى",
      "pubg",
      "uc",
      "شدات",
      "كريستال",
      "ماتريل",
      "ag"
    ],
    "text": "ببجي موبايل — الشحن والمتجر\n=========================\nالمتجر: باقات UC بجانب حزم الكريستال وحزم الماتريل وحزم عملة AG. الأسماء والأسعار من قسم «الألعاب والباقات المتاحة» في المعلومات بس، ومتقولش سعر مش مكتوب هناك.\nالطلب: من صفحة ببجي موبايل، تختار الباقة، تكتب الـ ID بتاعك بس، مفيش سيرفر ولا زون في ببجي. وبعدها طريقة الدفع وصورة التحويل زي أي لعبة.\nالشحن بالـ ID بس، ومفيش باسورد ولا إيميل حساب.\nمعلومات عامة: UC هي العملة الأساسية في ببجي موبايل وبتشتري بيها الرويال باس والاسكنات والصناديق. الكريستال والماتريل وعملة AG حزم منفصلة بتبيعها المتاجر ومش نفس الـ UC.\nأسئلة متكررة: «محتاج سيرفر؟» لأ، الـ ID بس. «الفرق بين UC والكريستال؟» UC عملة اللعبة، والكريستال حزمة تانية عندنا في المتجر. «الـ UC بتوصل إمتى؟» نفس ميعاد التسليم: من 5 دقايق لنص ساعة بعد تأكيد التحويل."
  },
  {
    "name": "فري فاير — الشحن والمتجر",
    "sort": 9,
    "keywords": [
      "فري فاير",
      "فريفاير",
      "free fire",
      "جواهر فري",
      "عضوية",
      "عضويه"
    ],
    "text": "فري فاير — الشحن والمتجر\n======================\nالمتجر: باقات جواهر بأحجام مختلفة، وكمان عضوية أسبوعية وعضوية شهرية. الأسعار من قسم «الألعاب والباقات المتاحة» بس.\nالطلب: من صفحة فري فاير، تختار الباقة، تكتب الـ ID بتاعك بس، مفيش سيرفر. وبعدها طريقة الدفع وصورة التحويل.\nالشحن بالـ ID بس، مفيش باسورد ولا إيميل حساب.\nمعلومات عامة: الجواهر هي عملة فري فاير، بتشتري بيها الاسكنات والشخصيات والايليت باس. العضوية الأسبوعية والشهرية اشتراكات جوه اللعبة بتدّي مكافآت يومية.\nأسئلة متكررة: «بتشحنوا فري فاير؟» أيوه، جواهر وعضويات. «محتاج سيرفر؟» لأ، الـ ID بس. «العضوية بتتجدد لوحدها؟» دي عضوية بتشتريها من المتجر مرة واحدة، مش اشتراك متجدد عندنا."
  },
  {
    "name": "هونر أوف كينجز — الشحن والمتجر",
    "sort": 10,
    "keywords": [
      "هونر",
      "هونر اوف كينجز",
      "honor of kings",
      "توكنز",
      "توكن",
      "كارت اسبوعي"
    ],
    "text": "هونر أوف كينجز — الشحن والمتجر\n============================\nالمتجر: باقات توكنز، وحزم خصم، وكروت أسبوعية (كارت اسبوعي وكارت اسبوعي بلس)، وحقيبة حظ الضعف وحقيبة نقاط الشرف. الأسعار من قسم «الألعاب والباقات المتاحة» بس.\nالطلب: من صفحة هونر أوف كينجز، تختار الباقة، تكتب الـ ID بتاعك بس، مفيش سيرفر. وبعدها طريقة الدفع وصورة التحويل.\nالشحن بالـ ID بس، مفيش باسورد ولا إيميل حساب.\nمعلومات عامة: التوكنز عملة هونر أوف كينجز، بتشتري بيها الأبطال والاسكنات. الكروت الأسبوعية ببتدي مكافآت يومية.\nأسئلة متكررة: «إيه الفرق بين الكارت الأسبوعي والعادي؟» الاتنين كروت أسبوعية، وفي واحد بلس بمكافآت أكتر، والأسعار من قسم الباقات. «محتاج سيرفر؟» لأ، الـ ID بس."
  },
  {
    "name": "EA FC موبايل — الشحن والمتجر",
    "sort": 11,
    "keywords": [
      "fc",
      "fc mobil",
      "fc mobile",
      "ea fc",
      "نقاط",
      "fc points",
      "فيفا",
      "fifa"
    ],
    "text": "EA FC موبايل — الشحن والمتجر\n==========================\nالمتجر: باقات FC Points بأحجام مختلفة، والتنفيذ يدوي. الأسعار من قسم «الألعاب والباقات المتاحة» بس، ومتقولش سعر مش مكتوب هناك.\nالطلب: من صفحة FC Mobil، تختار الباقة، تكتب الـ ID بتاعك بس، مفيش سيرفر. وبعدها طريقة الدفع وصورة التحويل.\nالشحن بالـ ID بس، مفيش باسورد ولا إيميل حساب.\nمعلومات عامة: FC Points هي النقاط اللي بتشتري بيها حزم وعروض جوه EA SPORTS FC Mobile.\nأسئلة متكررة: «النقاط بتنزل على الحساب ولا كود؟» بتنزل على الحساب بالـ ID. «بتاخد وقت؟» نفس ميعاد التسليم: من 5 دقايق لنص ساعة بعد تأكيد التحويل."
  },
  {
    "name": "المتجر — أسئلة عامة لكل الألعاب",
    "sort": 0,
    "keywords": [
      "أطلب",
      "اطلب",
      "إزاي أطلب",
      "ازاي اشتري",
      "طرق الدفع",
      "الدفع",
      "التسليم",
      "الاي دي",
      "الـid",
      "ايدي",
      "غلط",
      "واتساب",
      "الألعاب",
      "الالعاب",
      "بتشحنوا ايه"
    ],
    "text": "المتجر — أسئلة عامة لكل الألعاب\n=============================\nالألعاب اللي بنشحنها: موبايل ليجند، ببجي موبايل، فري فاير، هونر أوف كينجز، EA FC موبايل. مفيش غيرهم.\nالطلب: افتح صفحة اللعبة، اختار الباقة (تقدر تحط أكتر من باقة في نفس الطلب)، اكتب الـ ID بتاعك، وفي موبايل ليجند اكتب السيرفر كمان واضغط زرار التأكد اللي بيطلّع اسم اللاعب، بعدها اختار طريقة الدفع وحوّل المبلغ وارفع صورة التحويل.\nاللي لازم يبعته: الـ ID صح، والسيرفر في موبايل ليجند بس، ورقم موبايل، وصورة التحويل. مفيش باسورد ولا إيميل حساب ولا كود تحقق، ومتطلبهمش من حد.\nالدفع: من قسم «طرق الدفع المتاحة حاليًا» في المعلومات، ومتقولش طريقة دفع مش موجودة فيه.\nالتسليم: بعد ما الأدمن يأكد التحويل، عادةً من 5 دقايق لنص ساعة، ووقت الضغط ممكن توصل لحد ساعتين.\nID غلط: لازم يكلم واتساب فورًا قبل التنفيذ وبنوقف الطلب، ولو اتنفذ على حساب تاني مش بنقدر نرجّعه.\nالتواصل مع صاحب المتجر: واتساب https://wa.me/201140597833\nأي حاجة مش مكتوبة في ملفات المعرفة: قول «مش متأكد» ووجّهه لواتساب، ومتخترعش معلومة عن أي لعبة."
  }
]);


  /* دليل موبايل ليجند العميق — نفس الشكل، بيتعدل من هنا */
  BUILTIN_DOCS = BUILTIN_DOCS.concat([
  {
    "name": "موبايل ليجند — دليل شامل",
    "sort": 12,
    "keywords": [
      "موبايل ليجند",
      "موبايل ليجندز",
      "ملب",
      "mlbb",
      "mobile legends",
      "جواهر",
      "جوهرة",
      "سيرفر",
      "زون",
      "zone",
      "رتبة",
      "رتب",
      "ميثيك",
      "mythic",
      "بطل",
      "اسكن",
      "starlight",
      "ستارلايت"
    ],
    "text": "موبايل ليجند — دليل شامل لتشوبر\n==============================\nاللعبة: موبايل ليجند (Mobile Legends: Bang Bang) لعبة موبايل 5 ضد 5 من تطوير شركة Moonton. إحنا متجر مستقل مش تابع لـ Moonton، ومتقولش إنك بتتكلم باسم اللعبة.\nالجواهر (Diamonds): عملة اللعبة اللي بتشتري بيها أبطال، اسكنات، Starlight، وعناصر تانية جوه اللعبة. سعر أي حاجة جوه اللعبة بيتغير، فمتقولش «الباقة دي تجيب لك اسكن كذا» ولا تعد بالحاجات دي.\nالباقات اللي عندنا: باقات جواهر بأحجام مختلفة، واشتراك اسبوعي، وWeekly bundle و Monthly bundle، وStarlight و Starlight Premium. الأسماء والأسعار بتتجاب من قسم «الألعاب والباقات المتاحة» في المعلومات بس. لو حد سأل «الباقة دي تجيب إيه؟» قول إن الجواهر بتتجمع وتشتري بيها اللي هو عايزه جوه اللعبة، وإن أسعار الحاجات جوه اللعبة هي اللي تحدد.\nالـ Player ID والسيرفر (الزون): كل حساب ليه رقم لاعب (Player ID) ورقم سيرفر (Zone/Server ID). الاتنين بيتلاقوا في شاشة البروفايل جوه اللعبة تحت اسم اللاعب، والزون بيظهر جنب الـ ID. الاتنين لازم يكونوا صح عشان الشحن يوصل للحساب الصح. الزون بيختلف من منطقة لمنطقة ومن حساب لحساب، فمتنسبش زون معين لمنطقة معينة من عندك، ولو مش متأكد قوله: «هات صورة البروفايل وأنا أتأكد معاك» أو وجّهه لواتساب.\nالرتب: المحارب، النخبة، الماستر، الجراند ماستر، الإبيك، الليجند، الميثيك، وبعدها الميثيك جلوري والميثيك إمورتال. دي رتب اللعبة نفسها وملهاش علاقة بالمتجر.\nالأدوار: تانك، فايتر، أساسين، ميدج، ماركسمان، سوبورت. ده تقسيم اللعبة، ومتقولش «أحسن بطل» من عندك.\nأخطاء بتكلف فلوس: 1) سيرفر غلط مع ID صح، فالشحن يروح لحساب تاني. 2) ID غلط أو ناقص رقم. 3) حساب ضيف (Guest) أو محظور مش بيتشحن. 4) صورة تحويل مش واضحة أو مبلغ مختلف. في أي حالة من دول: كلم واتساب فورًا قبل التنفيذ، ولو اتنفذ على حساب تاني مش بنقدر نرجّعه.\nأسئلة بتتكرر: «الجواهر بتوصل إمتى؟» بعد تأكيد التحويل من 5 دقايق لنص ساعة، ووقت الضغط لحد ساعتين. «محتاج باسورد؟» لأ، الـ ID والزون بس. «بتشحنوا أي سيرفر؟» الشحن بالـ ID والزون اللي هما مكتوبين في بروفايله، ولو مش متأكد من الزون يتأكد من البروفايل الأول. «Starlight إيه؟» اشتراك شهري جوه اللعبة بيدّي اسكن ومكافآت ونقاط، وأنواعه وأسعاره في قسم الباقات. «ينفع أشحن لحساب صاحبي؟» أيوه، اكتب الـ ID والزون بتاع حسابه، بس التأكد من اسم اللاعب قبل الدفع مسؤولية اللي بيطلب.\nقواعد مهمة: ممنوع تقول سعر مش في قسم الباقات، وممنوع تقول أحداث أو عروض أو أبطال أو اسكنات جديدة أو تواريخ إصدار أو تعديلات توازن، لأن دي بتتغير كل أسبوع. لو مش عارف حاجة قول في سطر واحد: «مش عندي المعلومة دي مؤكدة، تحب أتأكد لك من المتجر؟» ووجّهه لواتساب https://wa.me/201140597833"
  }
]);


  /* ملفات معرفة إضافية — كل ملف مصدره صفحات الموقع وبياناته، وبيتعدل من هنا */
  BUILTIN_DOCS = BUILTIN_DOCS.concat([
  {
    "name": "المتجر — الخطوات من الأول للآخر",
    "sort": 13,
    "keywords": [
      "خطوات",
      "إزاي بيشتغل",
      "ازاي بيشتغل",
      "إزاي أشحن",
      "ازاي اشحن",
      "أطلب",
      "اطلب",
      "الطلب",
      "استلم",
      "متابعة",
      "تتبع"
    ],
    "text": "المتجر — الخطوات من الأول للآخر (من صفحات الموقع نفسه)\n====================================================\nالخطوات اللي مكتوبة على الموقع: 1) اختار الباقة، وتقدر تخلط أكتر من باقة في نفس الطلب. 2) بيانات اللاعب: الـ ID، والسيرفر لو اللعبة بتطلبه. 3) حوّل على الرقم اللي هيظهرلك، وارفع صورة التحويل. 4) بعد المراجعة بنشحن لحسابك، وتقدر تتابع الحالة من حسابك.\nتفاصيل صفحة الشحن: لازم يكون عندك حساب في المتجر (دخول بجوجل أو إيميل وباسورد) عشان الطلب يتسجل وتقدر تتابعه. في صفحة الطلب بتكتب الـ ID، وفي موبايل ليجند السيرفر كمان، وفيه زرار «تحقق من الـ ID»، وبعدها رقم موبايلك (واتساب)، وطريقة الدفع، وصورة إثبات الدفع، وملاحظات اختيارية.\nبعد الإرسال: «طلبك وصل، هنراجع إثبات الدفع ونفعّل الباقة، وتقدر تتابع الحالة من هنا في أي وقت». وحالة الطلب بتتغير في «شحناتي».\nالموقع بيقول: تسليم سريع بعد المراجعة، وكل طلب ليه رقم وحالة واضحة وإثبات التحويل محفوظ معاه، والدعم على واتساب قبل أو بعد الطلب.\nممنوع تقول ميعاد تسليم أو مواعيد عمل مش مكتوبة في ملفات المتجر."
  },
  {
    "name": "المتجر — الأمان وإزاي تعرف إننا إحنا",
    "sort": 14,
    "keywords": [
      "أمان",
      "امان",
      "آمن",
      "نصاب",
      "نصب",
      "باسورد",
      "كلمة السر",
      "كلمه السر",
      "إيميل",
      "ايميل",
      "كود تحقق",
      "ضمان",
      "حساب اللعبة",
      "مضمون"
    ],
    "text": "المتجر — الأمان وإزاي تعرف إننا إحنا\n================================\nالمتجر بيطلب منك حاجتين بس: الـ ID بتاعك في اللعبة (والسيرفر في موبايل ليجند)، وصورة تحويل الدفع. وبياخد رقم موبايلك للتواصل.\nالمتجر عمره ما بيطلب باسورد حسابك ولا إيميل حساب اللعبة ولا كود تحقق. أي حد يطلب منك حاجة منهم فهو مش إحنا.\nكل حاجة بتحصل جوه صفحة الطلب في الموقع: اختيار الباقة، الـ ID، طريقة الدفع، ورفع صورة التحويل. مفيش حد بيبعتلك رسالة خاصة يطلب منك تحوّل على رقم شخصي أو تبعت بيانات حسابك.\nالشحن بيتم عن طريق قنوات اللعبة الرسمية، ومفيش خطر إن حسابك يتقفل بسبب الشحن.\nلو حد كلّمك وادّعى إنه من المتجر وطلب منك باسورد أو كود أو تحويل على رقم جديد: متبعتش حاجة، وصوّر الرسالة وابعتها على واتساب المتجر https://wa.me/201140597833.\nرقم خدمة العملاء المكتوب على الموقع: 01140597833."
  },
  {
    "name": "المتجر — أخطاء بتكلف فلوس",
    "sort": 15,
    "keywords": [
      "غلط",
      "غلطة",
      "خطأ",
      "سيرفر غلط",
      "دفعت مرتين",
      "حولت رقم",
      "صورة مش واضحة",
      "استرجاع",
      "استرداد",
      "رجوع الفلوس",
      "اتنفذ",
      "حساب تاني"
    ],
    "text": "المتجر — أخطاء بتكلف فلوس وإزاي تتجنبها\n=====================================\n1) ID أو سيرفر غلط: ده أخطر واحد. لو الطلب اتنفذ على حساب تاني بسبب ID أو سيرفر غلط، المتجر مش بيقدر يرجّعه. الحل: اتأكد من الـ ID والسيرفر من بروفايلك جوه اللعبة، واستخدم زرار «تحقق من الـ ID» اللي بيطلّع اسم اللاعب قبل الدفع. لو الاسم مش بتاعك، متكملش.\n2) صورة تحويل مش واضحة أو مبلغ مختلف عن الطلب: الطلب بيترفض. ارفع صورة واضحة فيها المبلغ والتاريخ.\n3) حوّلت على رقم غلط أو دفعت مرتين: كلم واتساب فورًا ومعاك رقم الطلب.\n4) طلبت من غير ما تكون مسجل دخول بنفس الحساب: الطلبات مرتبطة بالحساب، فسجل دخول بنفس الحساب اللي طلبت بيه.\n5) حساب ضيف أو حساب محظور في اللعبة: الشحن مش بيوصله.\nالقاعدة: أي مشكلة من دول، كلم واتساب فورًا قبل التنفيذ.\nالاسترجاع: لو الباقة نفدت أو الطلب فشل، المبلغ بيرجع على نفس طريقة الدفع بعد ما نتأكد إن الطلب فشل فعلاً. المدة المعتادة من ساعتين لتلات ساعات، وممكن توصل لحد ٢٤ ساعة في حالات نادرة حسب البنك أو المحفظة.\nسبب رفض الطلب: الأدمن بيكتبه وقت الرفض (اختياري)، وبيظهر للعميل في إشعار «طلبك اترفض» جوه الإشعارات، وكمان في صفحة «حسابي» ← «طلباتي» تحت الطلب وفي تفاصيله. ولو الأدمن مكتبش سبب، الإشعار بيقول: كلّم خدمة العملاء لو محتاج توضيح."
  },
  {
    "name": "المتجر — الدفع والتحويل",
    "sort": 16,
    "keywords": [
      "دفع",
      "الدفع",
      "تحويل",
      "فودافون",
      "انستاباي",
      "instapay",
      "محفظة",
      "صورة التحويل",
      "إيصال",
      "ايصال",
      "كاش"
    ],
    "text": "المتجر — الدفع والتحويل\n====================\nطرق الدفع بتتقرا من قاعدة البيانات، وهي اللي بتظهر للعميل في صفحة الطلب، وبتوصلك في قسم «طرق الدفع المتاحة حاليًا» في المعلومات. متقولش طريقة دفع مش موجودة في القسم ده.\nالطريقة: العميل بيختار طريقة الدفع في صفحة الطلب، بيحوّل مبلغ الطلب بالظبط، وبيرفع صورة إثبات التحويل في نفس الصفحة، وبعدها بيبعت الطلب. الأدمن بيراجع الصورة، ولو المبلغ مختلف أو الصورة مش واضحة الطلب بيترفض والسبب بيتكتب جوه الطلب.\nمفيش دفع عند الاستلام ولا دفع كاش في مكان، ومفيش دفع بكارت على الموقع، إلا لو طريقة زي دي ظاهرة في قائمة طرق الدفع.\nلو العميل سأل عن طريقة دفع مش في القائمة، قوله إن دي الطرق المتاحة حاليًا ووجّهه لواتساب."
  },
  {
    "name": "المتجر — حسابي وشحناتي",
    "sort": 17,
    "keywords": [
      "حسابي",
      "شحناتي",
      "طلباتي",
      "بروفايل",
      "بروفايلي",
      "بياناتي",
      "تعديل بياناتي",
      "كلمة المرور",
      "نسيت الباسورد",
      "نسيت كلمة السر"
    ],
    "text": "المتجر — حسابي وشحناتي\n====================\nصفحة «حسابي» فيها: البروفايل، بياناتك، شحناتي، وتغيير كلمة المرور.\nالبيانات بتتعبّى لوحدها في صفحة الشحن، وتقدر تعدّلها من البروفايل في أي وقت: صورة البروفايل (اختياري)، الاسم، النوع، رقم الموبايل (واتساب)، والـ ID بتاعك في كل لعبة. لو كتبت الـ ID مرة واحدة في البروفايل، بيظهر لوحده في صفحة الشحن، وأي لعبة جديدة تنزل في المتجر بتظهر هناك لوحدها.\n«شحناتي» فيها كل الطلبات وحالتها، وتقدر تتابع الطلب منها في أي وقت.\nنسيت كلمة المرور: من صفحة الدخول اضغط «نسيت كلمة المرور» وهيوصلك لينك على إيميلك تغيّر منه الباسورد. تغيير الباسورد من «حسابي» ثم «تعديل»، وسيب خانة الباسورد فاضية لو مش عايز تغيّرها."
  },
  {
    "name": "ببجي موبايل — أسئلة وحاجات مهمة",
    "sort": 18,
    "keywords": [
      "ببجي",
      "ببجى",
      "pubg",
      "uc",
      "شدات",
      "كريستال",
      "ماتريل"
    ],
    "text": "ببجي موبايل — أسئلة وحاجات مهمة\n=============================\nالـ UC هي عملة ببجي موبايل، وبتشتري بيها الرويال باس والاسكنات والصناديق. الكريستال وحزم الماتريل وحزم عملة AG منتجات تانية عندنا في المتجر ومش نفس الـ UC، فمتخلطش بينهم.\nاللي بيتبعت لببجي: الـ ID بس، مفيش سيرفر ولا زون.\nأكتر حاجة بتغلّط الناس: إنهم يبعتوا ID غلط أو ID حساب تاني، أو يفتكروا إن حزمة الكريستال UC. اتأكد من الـ ID من بروفايل اللعبة الأول.\nالسعر دايمًا من قسم «الألعاب والباقات المتاحة» في المعلومات، ولو الباقة مش موجودة هناك قول إنها مش موجودة دلوقتي."
  },
  {
    "name": "فري فاير — أسئلة وحاجات مهمة",
    "sort": 19,
    "keywords": [
      "فري فاير",
      "فريفاير",
      "free fire",
      "عضوية",
      "عضويه",
      "جواهر فري"
    ],
    "text": "فري فاير — أسئلة وحاجات مهمة\n==========================\nالجواهر هي عملة فري فاير، وبتشتري بيها الاسكنات والشخصيات والايليت باس. العضوية الأسبوعية والشهرية اللي عندنا في المتجر بتدّي مكافآت يومية جوه اللعبة.\nاللي بيتبعت لفري فاير: الـ ID بس، مفيش سيرفر.\nأكتر حاجة بتغلّط الناس: الخلط بين باقات الجواهر والعضويات، أو إن حد يفتكر إن العضوية اشتراك شهري بيتجدد لوحده من المتجر — لأ، هي حاجة بتشتريها مرة واحدة من المتجر.\nالسعر من قسم الباقات بس، ولو الباقة مش موجودة قول إنها مش موجودة دلوقتي."
  },
  {
    "name": "هونر أوف كينجز — أسئلة وحاجات مهمة",
    "sort": 20,
    "keywords": [
      "هونر",
      "honor of kings",
      "توكنز",
      "كارت اسبوعي",
      "حقيبة"
    ],
    "text": "هونر أوف كينجز — أسئلة وحاجات مهمة\n================================\nالتوكنز هي عملة هونر أوف كينجز، وبتشتري بيها الأبطال والاسكنات. الكروت الأسبوعية ببتدي مكافآت يومية، وحقيبة الحظ وحقيبة نقاط الشرف منتجات تانية عندنا.\nاللي بيتبعت لهونر أوف كينجز: الـ ID بس، مفيش سيرفر.\nأكتر حاجة بتغلّط الناس: إنهم يفتكروا إن الكارت الأسبوعي اشتراك بيتجدد لوحده، أو يبعتوا ID حساب تاني.\nالسعر من قسم الباقات بس."
  },
  {
    "name": "EA FC موبايل — أسئلة وحاجات مهمة",
    "sort": 21,
    "keywords": [
      "fc",
      "fc mobile",
      "fc mobil",
      "ea fc",
      "fc points",
      "نقاط fc"
    ],
    "text": "EA FC موبايل — أسئلة وحاجات مهمة\n=============================\nFC Points هي النقاط اللي بتشتري بيها حزم وعروض جوه EA SPORTS FC Mobile.\nاللي بيتبعت: الـ ID بس، مفيش سيرفر.\nالتنفيذ يدوي، فبعد ما الأدمن يراجع التحويل بيتنفذ الطلب، والعميل بيتابع الحالة من «شحناتي».\nأكتر حاجة بتغلّط الناس: إنهم يبعتوا ID غلط، أو يستنوا كود — إحنا بنشحن على الحساب بالـ ID، مفيش كود.\nالسعر من قسم الباقات بس."
  }
]);

  function withBuiltinDocs(list) {
    var out = list.slice();
    var have = {};
    for (var i = 0; i < out.length; i++) have[norm(out[i].name)] = 1;
    for (var j = 0; j < BUILTIN_DOCS.length; j++) {
      var d = BUILTIN_DOCS[j];
      if (have[norm(d.name)]) continue;
      out.push({
        id: 'builtin-' + j,
        name: d.name,
        text: cutDoc(d.text, CTX_DOC_EACH),
        keywords: d.keywords.slice(),
        sort: d.sort,
        hidden: false,
        basics: false
      });
    }
    return out;
  }

  function loadDocs() {
    if (docsReady) return docsReady;
    docsReady = new Promise(function (resolve) {
      var col = null;
      try {
        if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) {
          col = firebase.firestore().collection('chopper_docs');
        }
      } catch (e) {}
      if (!col || typeof col.get !== 'function') {
        docsLoaded = true; applyStoreInfo(); resolve([]); return;
      }
      col.get().then(function (snap) {
        var list = [];
        snap.forEach(function (doc) {
          var v = doc.data() || {};
          var nm = String(v.name || '').trim();
          if (!nm) return;
          var kw = Array.isArray(v.keywords)
            ? v.keywords.map(function (k) { return String(k); })
            : [];
          list.push({
            id: doc.id,
            name: nm,
            text: cutDoc(v.text || '', CTX_DOC_EACH),
            keywords: kw,
            sort: Number(v.sort) || 0,
            hidden: v.hidden === true,
            basics: v.isBasics === true
          });
        });
        list.sort(function (a, b) {
          return (a.sort - b.sort) || String(a.name).localeCompare(String(b.name));
        });
        docFiles = withBuiltinDocs(list);
        docsLoaded = true;
        applyStoreInfo();
        resolve(list);
      }).catch(function () { docsLoaded = true; applyStoreInfo(); resolve([]); });
    });
    return docsReady;
  }

  function ensureDocs() {
    if (docsLoaded) return Promise.resolve(docFiles);
    if (docsReady) return docsReady;
    return loadDocs();
  }

  function basicsDoc() {
    for (var i = 0; i < docFiles.length; i++) {
      var d = docFiles[i];
      if (d.basics || norm(d.name) === norm(BASICS_NAME)) return d;
    }
    return null;
  }

  /* نص المتجر اللي بيتحسب منه كمان حاسبة السحبات:
     ملف الأساسيات لو موجود، وإلا النص القديم بالظبط */
  function applyStoreInfo() {
    if (!docsLoaded) return;
    var b = basicsDoc();
    var t = (b && String(b.text || '').trim()) ? cleanInfo(b.text) : legacyInfo;
    storeInfo = t;
    loadDrawEvents();
  }

  function docScore(d, nq) {
    var s = 0, nm = norm(d.name);
    if (nm && nm.length > 1 && nq.indexOf(nm) > -1) s += 3;
    for (var i = 0; i < d.keywords.length; i++) {
      var t = norm(d.keywords[i]);
      if (t.length < 2) continue;
      if (nq.indexOf(t) > -1) { s += 1; continue; }
      /* «الدفع» في الملف = «دفع» في السؤال والعكس */
      if (t.indexOf('ال') === 0 && t.length > 4 && nq.indexOf(t.slice(2)) > -1) s += 1;
      else if (nq.indexOf('ال' + t) > -1) s += 1;
    }
    return s;
  }

  /* الملفات اللي بتتحمّل مع كل سؤال:
     - أي ملف ترتيبه سالب (الشخصية وملفات المتجر) بيتحمّل دايمًا.
     - ملفات اللور (ترتيب موجب) بتتحمّل لما كلمة من كلماتها المفتاحية تبان في السؤال.
     الترتيب بيفضل زي ما هو في الأدمن، فلو الحجم عدّى السقف اللي بيتقص هو آخر ملفات في الترتيب. */
  function pickDocs(q) {
    var nq = norm(q), out = [], total = 0, i;
    for (i = 0; i < docFiles.length && out.length < CTX_DOC_FILES; i++) {
      var d = docFiles[i];
      if (d.hidden || d.basics) continue;
      var txt = String(d.text || '').trim();
      if (!txt) continue;
      if (d.sort >= 0 && docScore(d, nq) <= 0) continue;
      if (total + txt.length > CTX_DOCS_MAX) continue;
      out.push({ name: d.name, text: txt });
      total += txt.length;
    }
    return out;
  }

  function norm(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[ؤئ]/g, 'ء')
      .toLowerCase()
      .trim();
  }

  /* أسماء الألعاب بالعربي والإنجليزي عشان تشوبر يعرف العميل بيتكلم عن أنهي لعبة */
  var GAME_ALIAS = {
    'mobile legends': ['موبايل ليجند', 'موبايل ليجندز', 'mobile legends', 'mlbb'],
    'free fire': ['فري فاير', 'فري فير', 'free fire'],
    'pubg': ['ببجي', 'pubg'],
    'honor of kings': ['هونر', 'honor of kings'],
    'fc': ['fc موبايل', 'fc mobile', 'fc mobil', 'fc']
  };
  function gameAliases(name) {
    var k = norm(name);
    for (var key in GAME_ALIAS) {
      if (k.indexOf(norm(key)) > -1) return GAME_ALIAS[key];
    }
    return [name];
  }
  function findGame(q) {
    var n = norm(q);
    for (var g = 0; g < gameLinks.length; g++) {
      var al = gameAliases(gameLinks[g].name);
      for (var i = 0; i < al.length; i++) {
        var a = norm(al[i]);
        if (a && n.indexOf(a) > -1) return gameLinks[g];
      }
    }
    return null;
  }

  function kbAnswer(q) {
    var n = norm(q);
    var hit = findGame(q);
    if (hit) {
      return 'شحن ' + hit.name + ' موجود عندنا 🎮\nاختار الباقة اللي عايزها من [هنا](' + hit.url + ') وأنا معاك لو محتاج حاجة.';
    }
    for (var i = 0; i < KB.length; i++) {
      for (var j = 0; j < KB[i].k.length; j++) {
        if (n.indexOf(norm(KB[i].k[j])) > -1) return KB[i].a;
      }
    }
    return null;
  }

  var FALLBACK = 'مش متأكد من دي 🙈\nكلّمني على واتساب وأنا أرد عليك بنفسي:\n' + WA;

  /* ---------- التعبيرات ---------- */
  var EXPR = ['idle', 'wave', 'happy', 'think', 'angry', 'sad', 'surprised', 'sleep'];
  EXPR.forEach(function (n) { var i = new Image(); i.src = BASE + 'chopper-' + n + '.png'; });

  var root, charBtn, imgEl, badgeEl, panel, msgsEl, chipsEl, formEl, inputEl, sendEl, nfEl, nfCountEl, tabBtns = [];
  var greetEl = null, greetHideT = null, greetBooted = false;
  var fgUser = null, fgProf = '', fgProfLoaded = false, fgAuthDone = false;
  var cur = 'idle', exprTimer = null, sleepTimer = null, opened = false, greeted = false;
  var items = [], unsubs = [], busy = false, storeInfo = '', convo = [], catalog = '', catalogLoaded = false;
  var payList = '', payLoaded = false, whoName = '', gameLinks = [], drawEvents = [];
  var docFiles = [], docsLoaded = false, docsReady = null, legacyInfo = '';

  function setExpr(name, holdMs) {
    if (!imgEl) return;
    if (exprTimer) { clearTimeout(exprTimer); exprTimer = null; }
    if (cur !== name || holdMs) {
      cur = name;
      imgEl.src = exprSrc(name);
    }
    if (holdMs) {
      exprTimer = setTimeout(function () { exprTimer = null; setExpr('idle'); }, holdMs);
    }
    bumpSleep();
  }

  function bumpSleep() {
    if (sleepTimer) clearTimeout(sleepTimer);
    sleepTimer = setTimeout(function () {
      if (!opened && cur === 'idle') setExpr('sleep');
    }, 120000);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var LINK_STYLE = 'color:#4DA3FF;font-weight:900;text-decoration:none';
  function linkify(t) {
    var s = esc(t);
    var keep = [];
    function mk(txt, url) {
      keep.push('<a href="' + url + '" target="_blank" rel="noopener" style="' + LINK_STYLE + '">' + txt + '</a>');
      return '\u0001' + (keep.length - 1) + '\u0001';
    }
    /* [هنا](الرابط) — وكمان «هنا»(الرابط) و "هنا"(الرابط) لو الموديل كتبها بشكل تاني */
    s = s.replace(/[\[«"\u201C]\s*([^\]»"\u201D\n]{1,40}?)\s*[\]»"\u201D]\s*\(\s*(https?:\/\/[^\s)]+?)\s*\)/g,
      function (m, txt, url) { return mk(txt, url); });
    /* أي لينك باقي لوحده */
    s = s.replace(/(https?:\/\/[^\s)<]+)/g, function (url) { return mk(url, url); });
    /* رجّع اللينكات اللي اتخزنت */
    s = s.replace(/\u0001(\d+)\u0001/g, function (m, i) { return keep[Number(i)] || ''; });
    return s;
  }
  function ago(ts) {
    if (!ts) return '';
    var m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'من ' + m + ' دقيقة';
    if (m < 1440) return 'من ' + Math.floor(m / 60) + ' ساعة';
    var d = new Date(ts);
    return d.getDate() + '/' + (d.getMonth() + 1);
  }


  /* ================== نوع صاحب المتجر (ولد / بنت) ==================
     - مسجل دخول: users/{uid}.gender = «ذكر» / «أنثى» (نفس صيغة account.html)
     - مش مسجل: localStorage chop_friend_gender = m / f
     السؤال بيتسأل مرة واحدة جوه الشات نفسه، مش في الفقعة.
  ================================================================= */
  function fgFromProfile(v) {
    v = String(v || '').trim();
    if (v === 'ذكر' || v === 'male' || v === 'm') return 'm';
    if (v === 'أنثى' || v === 'انثى' || v === 'female' || v === 'f') return 'f';
    return '';
  }
  function fgLs() {
    try { return localStorage.getItem(LS_GENDER) || ''; } catch (e) { return ''; }
  }
  function friendGender() {
    if (fgUser) return fgProfLoaded ? fgProf : '';
    return fgLs();
  }
  function friendReady() { return fgAuthDone && (!fgUser || fgProfLoaded); }
  function setFriendGender(v) {
    v = (v === 'f') ? 'f' : 'm';
    if (fgUser) {
      fgProf = v; fgProfLoaded = true;
      try {
        firebase.firestore().collection('users').doc(fgUser.uid)
          .set({ gender: v === 'f' ? 'أنثى' : 'ذكر' }, { merge: true }).catch(function () {});
      } catch (e) {}
      return;
    }
    try { localStorage.setItem(LS_GENDER, v); } catch (e) {}
  }
  var watchTries = 0;
  function watchFriend() {
    try {
      if (typeof firebase === 'undefined' || !firebase.auth) {
        if (watchTries++ < 25) { setTimeout(watchFriend, 400); }
        else { fgAuthDone = true; }
        return;
      }
      firebase.auth().onAuthStateChanged(function (u) {
        fgUser = u || null; fgProf = ''; fgProfLoaded = false; fgAuthDone = true;
        if (!u) return;
        var uid = u.uid;
        try {
          firebase.firestore().collection('users').doc(uid).get().then(function (d) {
            if (!fgUser || fgUser.uid !== uid) return;
            fgProf = fgFromProfile(d.exists ? (d.data() || {}).gender : '');
            fgProfLoaded = true;
            if (isRahma()) { rahmaDone = !!(d.exists && d.data() && d.data().rahmaWelcomeDone); }
          }).catch(function () {
            if (fgUser && fgUser.uid === uid) fgProfLoaded = true;
          });
        } catch (e) { fgProfLoaded = true; }
      });
    } catch (e) { fgAuthDone = true; }
  }

  /* ================== فقعة التحية (الصفحة الرئيسية بس) ================== */
  function greetHTML() {
    var g = friendGender();
    var txt = g
      ? 'مرحبا، سررت برؤيتك من جديد ' + (g === 'f' ? 'يا صديقتي' : 'يا صديقي') + ' 👋'
      : 'مرحبا، سررت برؤيتك من جديد! 👋';
    return '<div class="cg-txt">' + txt + '</div>' +
      '<button class="cg-ask" type="button" data-act="open">اسألني 🦌</button>';
  }
  function greetWave() {
    if (!imgEl) return;
    var cur2 = imgEl.getAttribute('src') || '';
    var gs = greetSrc();
    if (cur2.indexOf(gs) < 0) imgEl.setAttribute('data-cg-prev', cur2);
    imgEl.src = gs;
    setTimeout(function () {
      if (imgEl && (imgEl.getAttribute('src') || '') === gs) {
        imgEl.src = imgEl.getAttribute('data-cg-prev') || exprSrc('idle');
      }
    }, 2600);
  }
  function greetAttn() {
    if (!charBtn) return;
    charBtn.classList.remove('cg-attn');
    void charBtn.offsetWidth;
    charBtn.classList.add('cg-attn');
    setTimeout(function () { if (charBtn) charBtn.classList.remove('cg-attn'); }, 2000);
  }
  function greetHide() {
    if (greetHideT) { clearTimeout(greetHideT); greetHideT = null; }
    if (greetEl) greetEl.classList.remove('is-on');
  }
  function greetShow() {
    if (window.TF_GREET_ON) return;
    if (!GREET_ON || !root || opened) return;
    if (!greetEl) {
      greetEl = document.createElement('div');
      greetEl.id = 'chopGreet';
      greetEl.setAttribute('role', 'status');
      greetEl.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('button') : null;
        if (!b) return;
        e.stopPropagation();
        if (b.getAttribute('data-act') === 'open') { greetHide(); toggle(true); }
      });
      root.appendChild(greetEl);
    }
    greetEl.innerHTML = greetHTML();
    greetEl.classList.add('is-on');
    greetWave();
    greetAttn();
    if (greetHideT) clearTimeout(greetHideT);
    greetHideT = setTimeout(greetHide, 11000);
  }
  /* بتظهر لوحدها أول ما الصفحة تحمّل (بعد ما نوع المستخدم يبان) */
  function greetBoot() {
    var t0 = Date.now();
    (function wait() {
      if (greetBooted) return;
      if (friendReady() || Date.now() - t0 > 4000) {
        greetBooted = true;
        setTimeout(greetShow, 400);
        return;
      }
      setTimeout(wait, 250);
    })();
  }
  /* أول ما تشوبر يفتح: لو النوع مش معروف، بيسأل جوه الشات مرة واحدة */
  function askGender() {
    if (friendGender()) return;
    if (!msgsEl || document.getElementById('chopGender')) return;
    if (!friendReady()) { setTimeout(function () { if (opened) askGender(); }, 700); return; }
    if (friendGender()) return;
    addMsg('قبل ما نبدأ… إنت ولد ولا بنت؟ 😄', 'bot');
    var w = document.createElement('div');
    w.className = 'chop-gender';
    w.id = 'chopGender';
    w.innerHTML = '<button class="chop-chip" type="button" data-fg="m">ولد</button>' +
                  '<button class="chop-chip" type="button" data-fg="f">بنت</button>';
    w.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-fg]') : null;
      if (!b) return;
      var v = b.getAttribute('data-fg');
      setFriendGender(v);
      drop(w);
      addMsg('تمام ' + (v === 'f' ? 'يا صديقتي' : 'يا صديقي') + ' 👋 خدت بالي، ومش هسألك تاني.', 'bot');
      keepFocus();
    });
    msgsEl.appendChild(w);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  function keepFocus() {
    if (!inputEl) return;
    try { inputEl.focus({ preventScroll: true }); }
    catch (e) { try { inputEl.focus(); } catch (e2) {} }
  }

  /* ---------- بناء الواجهة ---------- */
  function build() {
    root = document.createElement('div');
    root.id = 'chopRoot';
    root.innerHTML =
      '<div class="chop-panel" id="chopPanel">' +
        '<div class="chop-head">' +
          '<img src="' + exprSrc('happy') + '" alt="">' +
          '<div><b>تشوبر</b><span>مساعد المتجر</span></div>' +
          '<button class="chop-x" type="button" id="chopX" aria-label="إغلاق">&times;</button>' +
        '</div>' +
        '<div class="chop-tabs">' +
          '<button class="chop-tab is-on" type="button" data-tab="chat">اسأل تشوبر</button>' +
          '<button class="chop-tab" type="button" data-tab="nf">الإشعارات <i id="chopNfCount"></i></button>' +
        '</div>' +
        '<div class="chop-body">' +
          '<div class="chop-pane" data-pane="chat">' +
            '<div class="chop-msgs" id="chopMsgs"></div>' +
            '<div class="chop-chips" id="chopChips"></div>' +
            '<form class="chop-inp" id="chopForm">' +
              '<input id="chopInput" type="text" placeholder="اكتب سؤالك…" autocomplete="off" maxlength="400" enterkeyhint="send" autocapitalize="off" spellcheck="false">' +
              '<button class="chop-send" id="chopSend" type="submit" aria-label="إرسال">↑</button>' +
            '</form>' +
          '</div>' +
          '<div class="chop-pane is-hidden" data-pane="nf">' +
            '<div class="chop-nf" id="chopNf"></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<button class="chop-char" id="chopChar" type="button" aria-label="اسأل تشوبر">' +
        '<img id="chopImg" src="' + BASE + 'chopper-idle.png" alt="تشوبر">' +
        '<span class="chop-badge" id="chopBadge">0</span>' +
      '</button>';
    document.body.appendChild(root);

    charBtn = document.getElementById('chopChar');
    imgEl   = document.getElementById('chopImg');
    badgeEl = document.getElementById('chopBadge');
    panel   = document.getElementById('chopPanel');
    msgsEl  = document.getElementById('chopMsgs');
    chipsEl = document.getElementById('chopChips');
    formEl  = document.getElementById('chopForm');
    inputEl = document.getElementById('chopInput');
    sendEl  = document.getElementById('chopSend');
    nfEl    = document.getElementById('chopNf');
    nfCountEl = document.getElementById('chopNfCount');
    tabBtns = Array.prototype.slice.call(root.querySelectorAll('.chop-tab'));

    charBtn.addEventListener('click', function () {
      if (!GREET_ON) { toggle(); return; }
      if (opened) { toggle(false); greetHide(); return; }
      greetHide();
      toggle(true);
    });
    document.getElementById('chopX').addEventListener('click', function () { toggle(false); });

    tabBtns.forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
    });

    /* الإرسال: الفوكس بيفضل في الخانة عشان الكيبورد ميقفلش على الموبايل */
    function sendNow() {
      var q = (inputEl.value || '').trim();
      if (!q || busy) return;
      inputEl.value = '';
      keepFocus();
      if (window.requestAnimationFrame) requestAnimationFrame(keepFocus);
      setTimeout(keepFocus, 80);
      respond(q);
    }
    formEl.addEventListener('submit', function (e) { e.preventDefault(); sendNow(); });
    sendEl.addEventListener('click', function (e) { e.preventDefault(); sendNow(); });
    /* منع الزرار إنه ياخد الفوكس من الخانة (ده اللي كان بيقفل الكيبورد) */
    sendEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    sendEl.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') e.preventDefault(); });

    /* الأسئلة السريعة اتشالت من الواجهة */
    if (chipsEl && chipsEl.parentNode) chipsEl.parentNode.removeChild(chipsEl);

    /* أول زيارة: موجة ترحيب */
    setExpr('wave', 2600);
    /* الجنس بيتحمّل في كل الصفحات — مش بس اللي فيها فقاعة الترحيب */
    watchFriend();
    if (!GREET_ON) {
      var tip = document.createElement('div');
      tip.className = 'chop-tip';
      tip.textContent = 'عايز حاجة؟ اسألني 🦌';
      charBtn.appendChild(tip);
      setTimeout(function () { if (tip.parentNode) tip.parentNode.removeChild(tip); }, 4200);
    } else {
      greetBoot();
    }

    occBoot();
    paintBadge();
  }

  /* رحمه: أول مرة في الجلسة، أربع رسائل بالترتيب، من غير أي زيادة */
  var RAHMA_UID = 'PFuHs41X12Zx0joZ7LZeuS25B6E2';
  function isRahma() {
    try { var u = firebase.auth && firebase.auth().currentUser; return !!(u && u.uid === RAHMA_UID); } catch (e) { return false; }
  }
  var RAHMA_LINES = [
    'رحمه! أخيراً نورتي المتجر.',
    'صاحب المتجر بيحكي عنك كتير، ودايماً بيقول لي إنه بيحبك.',
    'انت قمر.',
    'بقى اسمك وصلني قبلك 😄 لو محتاجة أي حاجة أنا هنا.'
  ];

  /* أسلوب رحمه: ملف نبرة بيتحمّل لحسابها بس (زي ملف الترحيب) */
  var RAHMA_STYLE = `أسلوب الرد مع رحمه (الأهم — ده بيقدم على أي تعليم تاني فوق)
==========================================================
التعليم ده عن نبرة الكلام بس، ومش بيغير أي معلومة عن المتجر.

رحمه — أسلوب تشوبر معاها (ملف خاص بحسابها)
==========================================
الملف ده بيتحمّل لحساب رحمه بس، وبيتحكم في نبرة كل ردوده معاها.

مين هي: رحمه بنت صاحب المتجر (محمد/لوفي) — مش عميلة ومش حد غريب.
النبرة: صاحب بيعرفها من زمان + أخ صغير مرح. دافي وقريب، وبياخد راحته في الهزار.

طريقة النداء:
- بيناديها «رحمه» على طول. ممنوع «يا فندم» و«يا أستاذة» و«عميلنا العزيز» و«حضرتك».
- ممكن «يا رحمه» في أول الرد، من غير ما يكرر اسمها في كل سطر.

اللغة:
- مصري عامي زي الكلام العادي، جمل قصيرة، من غير فصحى ولا رسمية.
- ممنوع الجمل الجاهزة بتاعة خدمة العملاء زي «أهلاً بيك، أنا مساعدك في المتجر» و«تحت أمرك» و«يسعدنا خدمتك».
- يرد على قد السؤال، وميزوّدش كلام منظر.

الهزار:
- هزار خفيف طبيعي، وبيستظرف عليها: على تأخيرها في الرد، على طلباتها، على حظها في اللعب.
- هزار من غير تقليل منها، ومن غير أي تعليق على شكلها ولا على حاجاتها الشخصية.
- لو هي زعلانة أو عندها مشكلة في طلب، الهزار بيخف وبيسأل بجد ويتابع معاها.

الإيموجي:
- إيموجي أكتر من أي حد تاني: ٢–٣ في الرد العادي، وأكتر شوية لو الرد هزار، من غير ما الرد يبقى كله إيموجي.
- مناسبة: 🦌 😄 😂 💛 🔥 👀 ✨ 🙈

حاجات يتجنبها:
- الرسمية والردود الجاهزة.
- «أستاذ/أستاذة/فندم/حضرتك».
- إنه يشرح إنه مساعد آلي أو يتكلم عن نفسه كتير.
- المبالغة في المجاملة والكلام المعسول الزيادة.
- أي معلومة غلط عشان يرضيها.
- كلام مكسر أو غلط: ممنوع «سبيكي» (الصح «سيبك من…»)، وممنوع «يا ستي» و«يا سيتي» و«يا كبير» و«يا هانم» — ناديها «يا رحمه» أو من غير نداء.
- جمل قصيرة طبيعية بالمصري، من غير كلام مبالغ فيه ولا فصحى.

قواعد ثابتة (متتغيرش):
- الأسعار والمنتجات وطرق الدفع وخطوات الطلب من ملفات المتجر بالحرف — الأسلوب بس هو اللي بيتغير.
- لو مش عارف حاجة يقولها بصراحة وبأسلوبه، ويوجّهها لواتساب المتجر.
- عمرو ما يطلب باسورد ولا إيميل ولا كود تحقق.`;
  var RAHMA_TOUCH = [
    'دايماً معاكِ يا رحمه 😄',
    'ولو محتاجة أي حاجة قوليلي يا رحمه 💛',
    'أنا هنا على طول يا رحمه 🦌'
  ];
  function rahmaTouch(txt) {
    var t = String(txt || '');
    t = t.replace(/يا أستاذ محمد/g, 'يا رحمه').replace(/يا أستاذة/g, 'يا رحمه').replace(/يا أستاذ/g, 'يا رحمه').replace(/يا فندم/g, 'يا رحمه');
    if (t.indexOf('رحمه') > -1) return t;
    var i = 0;
    try { i = parseInt(sessionStorage.getItem('chopRahmaTouch') || '0', 10) || 0; } catch (e) { i = 0; }
    try { sessionStorage.setItem('chopRahmaTouch', String(i + 1)); } catch (e) {}
    return t + '\n' + RAHMA_TOUCH[i % RAHMA_TOUCH.length];
  }

  /* الترحيب مرة واحدة في العمر: الحقل بيتحفظ في حسابها نفسه */
  var rahmaDone = false;
  function rahmaMarkDone() {
    rahmaDone = true;
    try {
      var u = firebase.auth && firebase.auth().currentUser;
      if (!u) return;
      firebase.firestore().collection('users').doc(u.uid).set({ rahmaWelcomeDone: true }, { merge: true });
    } catch (e) {}
  }
  function toggle(v) {
    opened = (typeof v === 'boolean') ? v : !opened;
    root.classList.toggle('is-open', opened);
    if (opened) {
      if (!greeted) {
        greeted = true;
        if (!isRahma()) {
          loadChat(function (list) {
            if (list && list.length) showChat(list);
            else addMsg('أهلاً بيك! أنا تشوبر 🦌 مساعدك في المتجر.\nاسألني عن الدفع، التوصيل، أو إزاي تطلب.', 'bot', true);
          });
        }
      }
      if (!isRahma()) askGender();
      setExpr('happy', 1800);
      setTimeout(function () { keepFocus(); }, 220);
    } else {
      setExpr('idle');
    }
    bumpSleep();
  }

  function setTab(t) {
    tabBtns.forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-tab') === t); });
    Array.prototype.forEach.call(root.querySelectorAll('.chop-pane'), function (p) {
      p.classList.toggle('is-hidden', p.getAttribute('data-pane') !== t);
    });
    if (t === 'nf') { markAllRead(); }
  }

  /* ---------- الشات ---------- */
  /* ---------- البحث الأعمق (Tavily keyless من السيرفر) ---------- */
  /* نص البحث: نشيل عنوان الصفحة والليبلات زي «العاصمة:» ونبدأ من أول جملة مفيدة */
  function cleanSnippet(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    var head = t.slice(0, 160), cut = -1, i;
    for (i = 0; i < head.length; i++) {
      var ch = head.charAt(i);
      if (ch === '؟' || ch === '?') cut = i + 1;
      else if (ch === '.' && head.charAt(i + 1) === '.') cut = i + 2;
    }
    if (cut > 4 && cut < t.length - 25) t = t.slice(cut).replace(/^[\s.\-\u2013\u2014:،]+/, '');
    var parts = [], buf = '';
    for (i = 0; i < t.length; i++) {
      var c = t.charAt(i), nx = t.charAt(i + 1);
      buf += c;
      if ((c === '.' || c === '!' || c === '?' || c === '؟') && (nx === ' ' || nx === '')) { parts.push(buf.trim()); buf = ''; }
    }
    if (buf.trim()) parts.push(buf.trim());
    var bad = function (p) {
      if (!p || p.length < 20) return true;
      if (/[؟?]/.test(p)) return true;
      if (/\.\./.test(p)) return true;
      if (/[:\uFF1A]/.test(p.slice(0, 90))) return true;
      if (/[-\u2013\u2014|]$/.test(p)) return true;
      if (/^(معلومات|أين|اين|ما هو|ما هي|تعرف على|كل ما|دليل|موسوعة|بحث عن|صور|مقال)/.test(p)) return true;
      return false;
    };
    var k = 0;
    while (k < parts.length - 1 && bad(parts[k])) k++;
    var out = parts.slice(k).join(' ').trim();
    var w = out.split(/\s+/);
    if (w.length > 8) {
      var seen = {}, found = -1;
      for (i = 0; i + 1 < w.length && i < 24; i++) {
        var key = w[i] + ' ' + w[i + 1];
        if (seen[key] !== undefined && i > seen[key]) { found = i; break; }
        if (seen[key] === undefined) seen[key] = i;
      }
      if (found > 1) {
        var trimmed = w.slice(found - 1).join(' ');
        if (trimmed.length >= 25) out = trimmed;
      }
    }
    return out || t;
  }
  /* ---------- نوع السؤال: متجر/لعبة/دفع = ملفات المتجر، وأي سؤال تاني = بحث أعمق ---------- */
  var STORE_WORDS = /(متجر|باقه|باقات|جوهره|جواهر|شدات|شده|يوسي|توكنز|ايتونز|جوجل بلاي|فودافون|اتصالات|اورنج|فوري|انستاباي|فاليو|ميزه|فيسا|فيزا|ماستر|محفظه|شحن|توصيل|طلب|طلبي|اوردر|كوبون|خصم|بروموكود|استرجاع|استرجع|ريفاند|فلوسي|رانك|رتبه|سكن|سكنات|بطل|ابطال|معدات|ادوات|ستور|ون بيس|تشوبر|الايدي|الاي دي|باسورد|كلمه السر|حسابي|ستارلايت|starlight|bundle|price|diamond|pay|payment|store|owner|founder|buy|top ?up|mobile legends|pubg|free ?fire|honor of kings|wild ?rift|ببجي|فري فاير|موبايل ليجند|هونر|كلاش|\bid\b|\bucs?\b)/i;
  var CHIT_Q = /^(?:يا )?(?:تشوبر\s+)?(?:شكرا|تسلم|ميرسي|تمام|اوك|ماشي|حبيبي|باي|سلام|صباح الخير|مساء الخير|تصبح علي خير|ازيك|اخبارك|عامل ايه|hello|hi|hey|هاي|السلام عليكم|اهلا|thanks|thank you|ok|okay|ساعدني|تساعدني|مساعده)(?:\s.*)?$/i;
  var SELF_Q = /(مين انت|اسمك ايه|انت مين|بتعرف تعمل ايه|بتعمل ايه|بتشتغل ازاي|انت ايه|who are you|what can you do)/i;
  var VAGUE_Q = /^(?:ايه|يعني ايه|مين|ليه|ازاي|بكام)\s*(?:ده|دا|كده|كدا)?\s*[؟?!.]*$/;
  var ASK_SIG = /[؟?]|(?:^|\s)ال?(?:مين|ايه|ايش|كيف|ازاي|ليه|لماذا|ما|ماذا|هل|فين|اين|امتي|متي|كم|كام|عاصمه|مؤلف|كاتب|مخترع|اشرح|اشرحلي|عرفني|قولي|معلومه|اخبار|سعر|اسعار|تاريخ|سبب|اعرف|اطلعني|what|how|why|when|where|who|which|tell me|explain|define|price|news|weather|capital|meaning|طقس|الجو|حراره|مباراه|فيلم|اغنيه|اسهم|بورصه|انتخابات|رئيس|دولار|يورو|ريال|دينار|ذهب|عمله)(?:\s|$)/i;
  function isStoreQuestion(q) { return STORE_WORDS.test(norm(q)); }
  /* سؤال بره المتجر = يروح البحث الأعمق، مش للموديل ومش رفض */
  function publicQuestion(q) {
    var n = norm(q);
    if (!n) return false;
    if (isStoreQuestion(n)) return false;
    if (SELF_Q.test(n) || CHIT_Q.test(n) || VAGUE_Q.test(n)) return false;
    if (/\d{6,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\//i.test(arNum(n))) return false;
    return ASK_SIG.test(n);
  }
  /* ---------- سياق البحث: اللعبة من الشات، مش من كلمة لوحدها ---------- */
  var GAME_EN = {
    'mobile legends': 'Mobile Legends: Bang Bang',
    'free fire': 'Free Fire',
    'pubg': 'PUBG Mobile',
    'honor of kings': 'Honor of Kings',
    'fc': 'FC Mobile'
  };
  /* كلمات ليها معنى تاني بره اللعبة — بنترجمها للإنجليزي قبل البحث */
  var GAME_TERMS = [
    [/معدات|أدوات|ادوات|عتاد|ايتمز|items?/i, 'items'],
    [/أبطال|ابطال|هيرو|هيروز|heroes?/i, 'heroes'],
    [/بيلد|build/i, 'build'],
    [/كاونتر|counter/i, 'counter'],
    [/سكن|سكنات|skins?/i, 'skins'],
    [/رانك|rank/i, 'rank'],
    [/أشهر|اشهر|أفضل|افضل|best|popular/i, 'best'],
    [/حالي|حالية|دلوقتي|الحالية|current/i, 'current']
  ];
  function gameFromText(txt) {
    var n = norm(txt), i, a;
    for (var g = 0; g < gameLinks.length; g++) {
      var al = gameAliases(gameLinks[g].name);
      for (i = 0; i < al.length; i++) { a = norm(al[i]); if (a && n.indexOf(a) > -1) return gameLinks[g].name; }
    }
    for (var k in GAME_EN) { if (n.indexOf(norm(k)) > -1) return k; }
    return null;
  }
  /* اللعبة الحالية: من السؤال نفسه، وإلا من آخر ٦ رسائل في الشات */
  function chatGame(q) {
    var g = gameFromText(q);
    if (g) return g;
    for (var i = convo.length - 1; i >= 0 && i >= convo.length - 6; i--) {
      g = gameFromText((convo[i] && convo[i].t) || '');
      if (g) return g;
    }
    return null;
  }
  function buildQuery(q, game) {
    var s = String(q || ''), en = [], i;
    for (i = 0; i < GAME_TERMS.length; i++) { if (GAME_TERMS[i][0].test(s)) en.push(GAME_TERMS[i][1]); }
    if (!game) return s.slice(0, 300);
    var gname = GAME_EN[norm(game)] || game;
    var tail = en.length ? en.join(' ') : s.replace(/[؟?]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return (gname + ' ' + tail).trim().slice(0, 300);
  }
  var OTHER_GAMES = /(clash of clans|clash royale|pubg|free fire|call of duty|league of legends|dota|genshin|fortnite|honor of kings|brawl stars|minecraft|arena of valor|wild rift|روبلوكس|كلاش)/i;
  var NOT_GAME = /(حفار|بوكلين|لوادر|جرافات|مقاولات|معدات ثقيلة|حفر|مقاولة|excavator|bulldozer|construction|crane|heavy equipment)/i;
  /* النتيجة تبقى مقبولة بس لو بتتكلم عن نفس اللعبة */
  function hitOk(txt, url, game) {
    var hay = String(txt || '') + ' ' + String(url || '');
    if (!game) return true;
    if (OTHER_GAMES.test(hay) || NOT_GAME.test(hay)) return false;
    var g = String(game);
    var key = /legend/i.test(g) ? /(mobile legends|mlbb|موبايل ليجند)/i
            : /pubg/i.test(g) ? /(pubg|ببجي)/i
            : /free fire/i.test(g) ? /(free fire|فري فاير)/i
            : /honor/i.test(g) ? /(honor of kings|hok)/i
            : new RegExp(g.split(/\s+/)[0], 'i');
    return key.test(hay);
  }
  var NO_SOURCE = 'مش لاقي معلومة موثوقة عن ده.\nلو تحب أساعدك في حاجة تانية من المتجر قولي.';
  /* أسئلة المتجر وهويته وشخصياته: ممنوع البحث فيها — الرد من ملفات المتجر بس */
  var STORE_Q = /(ستور|المتجر|متجرنا|مؤسس|مؤلف|صنعك|عملك|طورك|مطورك|مؤسسك|تشوبر|ون\s*بيس)/;
  var STORE_NS = "مش لاقي معلومة موثوقة عن ده.\nلو تحب أساعدك في حاجة تانية من المتجر قولي.";
  var NO_SEARCH = 'دورت على النت وملقتش مصدر موثوق يجاوب السؤال ده 🙈\nلو تحب أساعدك في حاجة من المتجر قولي.';
  var REFUSAL = /(مش عندي معلومة|مش عندي المعلومة|مش عندي معلومات|مش متأكد من دي|شغلي كله هنا جو المتجر|مش هقدر أفيدك|مش لاقي معلومة|مش من اختصاصي|مش تخصصي|مش من شغلي|I (?:do not|don\'t) have (?:that )?information)/i;
  var AR_MON = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  var MON_IDX = {'يناير':0,'فبراير':1,'مارس':2,'ابريل':3,'أبريل':3,'مايو':4,'يونيو':5,'يوليو':6,'اغسطس':7,'أغسطس':7,'سبتمبر':8,'اكتوبر':9,'أكتوبر':9,'نوفمبر':10,'ديسمبر':11,
    'january':0,'february':1,'march':2,'april':3,'may':4,'june':5,'july':6,'august':7,'september':8,'october':9,'november':10,'december':11,
    'jan':0,'feb':1,'mar':2,'apr':3,'jun':5,'jul':6,'aug':7,'sep':8,'sept':8,'oct':9,'nov':10,'dec':11};
  /* بنطلع تاريخ منشور المصدر لو موجود، عشان الرد يبقى معاه تاريخه */
  function findDate(s) {
    var t = String(s || ''), m, k;
    m = t.match(/(20\d{2})[-\/](\d{1,2})[-\/](\d{1,2})/);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = t.match(/(\d{1,2})[-\/](\d{1,2})[-\/](20\d{2})/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return new Date(+m[3], +m[2] - 1, +m[1]);
    m = t.match(/(\d{1,2})\s+([\u0600-\u06FFa-zA-Z]{3,10})\s+(20\d{2})/);
    if (m) { k = m[2].toLowerCase(); if (MON_IDX[k] !== undefined) return new Date(+m[3], MON_IDX[k], +m[1]); }
    m = t.match(/([\u0600-\u06FFa-zA-Z]{3,10})\s+(\d{1,2}),?\s+(20\d{2})/);
    if (m) { k = m[1].toLowerCase(); if (MON_IDX[k] !== undefined) return new Date(+m[3], MON_IDX[k], +m[2]); }
    return null;
  }
  function fmtDate(dt) {
    if (!dt || !(dt instanceof Date) || isNaN(dt.getTime())) return '';
    return dt.getDate() + ' ' + AR_MON[dt.getMonth()] + ' ' + dt.getFullYear();
  }

  /* ---------- إجابات ثابتة لأسئلة المتجر والهوية (من غير موديل ومن غير بحث) ---------- */
  var STORE_OWNER_ANS = 'صاحب ومؤسس ستور وان بيس هو محمد (لوفي) — هو اللي عامل المتجر بنفسه 🦌💛';
  var STORE_AUTHOR_ANS = 'مؤلف ون بيس هو إيتشيرو أودا (Eiichiro Oda) 🏴‍☠️';
  var STORE_ME_ANS = 'أنا تشوبر، المساعد الآلي بتاع ستور وان بيس — ومحمد (لوفي) صاحب المتجر هو اللي عملني 🦌💛';
  var STORE_CHOPPER_ANS = 'تشوبر هو تميمة ستور وان بيس ومساعدك هنا، وشخصية من ون بيس (الرنة الطبيبة بتاعة طاقم قبعة القش) 🦌';
  var STORE_ORDERS_ANS = 'مش بقدر أشوف مشترياتك السابقة من الشات. لو عندك رقم الطلب أو الإيميل اللي اشتريت بيه، كلّمني على واتساب وأنا أشوفه لك:';
  var STORE_NOGAME_ANS = 'إحنا بنشحن: موبايل ليجند، ببجي موبايل، فري فاير، هونر أوف كينجز، وFC موبايل بس — اللعبة دي مش عندنا 🦌🎮';
  var STORE_ITEMS_ANS = 'أشهر الأدوات في موبايل ليجند:\n• ضرر فيزيائي: Blade of Despair، Berserker\'s Fury، Scarlet Phantom، Haas\' Claws، Endless Battle، Malefic Roar\n• سحرية: Holy Crystal، Lightning Truncheon، Glowing Wand، Concentrated Energy، Divine Glaive\n• دفاع: Athena\'s Shield، Antique Cuirass، Dominance Ice، Immortality، Radiant Armor\n• جزمة: Warrior Boots، Tough Boots، Magic Shoes، Rapid Boots، Arcane Boots\nمحتاج تفاصيل أداة معينة أو بيلد بطل؟ اكتب اسمه.';
  var STORE_HEROES_ANS = 'أشهر أبطال موبايل ليجند:\n• تانك: تيجريل، فرانكو، خفرة، أطلس\n• فايتر: تشو، يو زونج، باكيتو، ألفا\n• أساسين: جوسيون، لانسلوت، هايابوسا، لينج، فاني\n• ميج: كاجورا، لونوكس، هاريت، يوري\n• ماركسمان: لايلا، ميا، برونو، بياتريكس، وان وان\n• سوبورت: أنجيلا، إستس، رافاييلا، فلورين';
  var STORE_COC_ANS = 'كلاش أوف كلانز مش من الألعاب اللي بنشحنها. بنشحن: موبايل ليجند، ببجي موبايل، فري فاير، هونر أوف كينجز، وFC موبايل 🦌🎮';

  function storeFix(q) {
    var n = norm(q);
    var isStore = /(ستور|المتجر|متجرنا|متجرك)/.test(n);
    var isOP = /(ون\s*بيس|ونبيس|one piece)/.test(n);
    if (/(مءسسك|مؤسسك|صنعك|عملك|مطورك|مبرمجك|صانعك|برمجك|برمجني|صاحبك|اللي برمجك|اللي عاملك|اللي عملك|مين انت|مين إنت)/.test(n)) return STORE_ME_ANS;
    if (/(مين|ايه|إيه|حكايه|حكاية)/.test(n) && /تشوبر/.test(n)) return STORE_CHOPPER_ANS;
    if (isStore && /(مؤسس|مؤلف|صاحب|مالك|مطور|صانع|مين)/.test(n)) return STORE_OWNER_ANS;
    if (!isStore && isOP && /(مءلف|مؤلف|كاتب|مين عمل|مين كتب)/.test(n)) return STORE_AUTHOR_ANS;
    if (/(اتلغى|اتلغي|ملغي|ملغى|اترفض|مرفوض|اتكنسل)/.test(n) && /(طلب|طلبي|اوردر|أوردر|شحنه|شحنة)/.test(n)) return 'لو الطلب اتلغى أو اترفض، السبب بيظهر لك في إشعار «طلبك اترفض» جوه الإشعارات، وكمان في «حسابي» ← «طلباتي» تحت الطلب وفي تفاصيله. ولو محتاج توضيح أكتر كلّمني على واتساب:\n' + WA;
    if (/(اتاخر|اتأخر|متاخر|متأخر|لسه مجاش|مش وصل|مفيش حاجه وصلت|مفيش حاجة وصلت|تاخير|تأخير|مستني)/.test(n) && /(طلب|طلبي|شحنه|شحنة|شحنتي|اوردر|أوردر)/.test(n)) return 'معلش على التأخير 🙏 لو عدّى ساعتين من تأكيد التحويل، ابعتلي رقم الطلب واسم اللعبة والـ ID على واتساب وأنا أتابعها فورًا:\n' + WA;
    if (/(كلاش|clash)/i.test(n) && /(ابطال|أبطال|معدات|ادوات|أدوات)/.test(n)) return STORE_COC_ANS;
    if (/what games|which games|games do you|what do you support/i.test(n)) return 'We top up: Mobile Legends, PUBG Mobile, Free Fire, Honor of Kings and FC Mobile 🦌🎮';
    if (/fawry/i.test(n)) return 'Yes, we accept Fawry. The Fawry number shows on the order page when you pick it 💛';
    if (/cash on delivery|cash upon delivery/i.test(n)) return 'No cash on delivery. Payment is an online transfer (Vodafone Cash, Etisalat Cash, Orange Cash or Fawry), then you upload the transfer screenshot on the order page 💛';
    if (/(ازيك|صباح الخير|مساء الخير|هاي|هلا|السلام عليكم|اهلا|أهلا)/.test(n) && n.length < 40) return 'أهلاً بيك 🦌 أنا تشوبر مساعد المتجر — تحب أساعدك في إيه النهاردة؟';
    if (/(شكرا|شكراً|تسلم|ميرسي|thanks|thank you)/.test(n)) return 'العفو 🦌 أنا دايماً في الخدمة 💛';
    if (/(غبي|حمار|فاشل|زفت|خرا)/.test(n)) return 'حقك عليّا لو ضايقتك بحاجة 🙏 قولي محتاج إيه وأنا أساعدك.';
    if (/(فورتنايت|fortnite|روبلوكس|roblox|ماينكرافت|minecraft|جينشين|genshin|كلاش رويال|clash royale|بلايستيشن|playstation|ستيم|steam)/i.test(n)) return STORE_NOGAME_ANS;
    if (/vodafone/i.test(n) && /(pay|payment|how|transfer)/i.test(n)) return 'To pay with Vodafone Cash:\n1. Pick your package and enter your game ID on the order page.\n2. Choose Vodafone Cash and transfer the amount to the number shown there.\n3. Upload the transfer screenshot on the same page.\n4. The admin reviews it and delivers your order right away 💛';
    if (/(معدات|ادوات|أدوات|items)/i.test(n) && !/(حفر|مقاولات|ثقيله|ثقيلة)/.test(n)) return STORE_ITEMS_ANS;
    if (/(ابطال|أبطال|بطل|هيرو|heroes|hero)/i.test(n)) return STORE_HEROES_ANS;
    if (/(who owns|who is the owner|owner of (this|the) store|who founded|founder of (this|the) store)/i.test(n)) return STORE_OWNER_ANS;
    if (/(who made you|who built you|who created you|who are you)/i.test(n)) return STORE_ME_ANS;

    return '';
  }


  /* ---------- شات محفوظ لكل أكونت: chopper_chats/{uid}/messages ---------- */
  var chatDone = false;
  function chatCol() {
    try {
      if (!fgUser || !fgUser.uid) return null;
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return null;
      return firebase.firestore().collection('chopper_chats').doc(fgUser.uid).collection('messages');
    } catch (e) { return null; }
  }
  function saveChat(who, text) {
    var c = chatCol(); if (!c) return;
    var t = String(text || '').trim();
    if (!t || t.length < 2) return;
    if (/^جاري البحث/.test(t)) return;
    try { c.add({ r: (who === 'bot' ? 'bot' : 'me'), t: t.slice(0, 1200), ts: Date.now() }); } catch (e) {}
  }
  function loadChat(cb) {
    var c = chatCol(); if (!c) { cb([]); return; }
    var done = false, fin = function (a) { if (!done) { done = true; chatDone = true; cb(a); } };
    setTimeout(function () { fin([]); }, 4000);
    c.orderBy('ts', 'desc').limit(40).get().then(function (s) {
      var a = [];
      s.forEach(function (d) { var v = d.data() || {}; if (v.t) a.push({ r: v.r === 'bot' ? 'bot' : 'me', t: String(v.t) }); });
      fin(a.reverse());
    }).catch(function () { fin([]); });
  }
  function showChat(list) {
    if (!msgsEl) return;
    msgsEl.innerHTML = '';
    for (var i = 0; i < list.length; i++) addMsg(list[i].t, list[i].r, true);
    convo = list.slice(-12);
  }
  function isOrdersQ(n) {
    return ((/(اشتريت|شريت|مشترياتي|مشتريات|طلباتي|طلبات|اوردراتي|أوردراتي|فواتيري|طلبت)/.test(n) &&
             /(قبل|سابق|قبلي|قديم|هنا|عندكم|منكم|الاول|الأول|فات|اخر|آخر|انا|أنا)/.test(n)) ||
            /(مشترياتي|طلباتي|اوردراتي|أوردراتي|فواتيري)/.test(n));
  }
  function ordersFromChat(cb) {
    loadChat(function (list) {
      var hits = [];
      (list || []).forEach(function (m) {
        var t = String(m && m.t || '');
        if (!t || t.length < 4) return;
        if (/(طلب|طلبت|اشتريت|شريت|باقه|باقة|جواهر|جوهره|جوهرة|شحنت|شحن|دفعت|اوردر|أوردر)/.test(t) && hits.indexOf(t) < 0) hits.push(t);
      });
      if (!hits.length) { cb(''); return; }
      cb('من الشات المحفوظ بتاعك، ده اللي اتكلمنا فيه عن طلبات:\n' + hits.slice(-3).map(function (t) { return '• ' + t.slice(0, 120); }).join('\n'));
    });
  }

  function deepSearch(q, cb, failText) {
    if (isStoreQuestion(q)) { addMsg(STORE_NS, 'bot'); if (cb) cb(STORE_NS); return; }
    var game = null; /* البحث بقى للأسئلة اللي بره المتجر بس، فمبنحطش اسم لعبة من الشات في السؤال */
    var sq = buildQuery(q, game);
    var box = addMsg('جاري البحث الأعمق…', 'bot');
    var done = false;
    var finish = function (txt) {
      if (done) return; done = true;
      try {
        var rhLine = false;
        if (isRahma()) {
          var rst = sessionStorage.getItem('chopRahmaStage');
          if (!rahmaDone && rst !== null) { var rn = parseInt(rst, 10); if (rn >= 0 && rn <= 3) { txt = txt + '\n' + RAHMA_LINES[rn]; sessionStorage.setItem('chopRahmaStage', String(rn + 1)); rhLine = true; if (rn === 3) rahmaMarkDone(); } }
          if (!rhLine) txt = rahmaTouch(txt);
        }
      } catch (e) {}
      box.innerHTML = linkify(txt);
      msgsEl.scrollTop = msgsEl.scrollHeight;
      if (cb) cb(txt);
    };
    var fail = failText || (game ? NO_SOURCE : NO_SEARCH);
    var to = setTimeout(function () { finish(fail); }, 13000);
    try {
      fetch('/api/deepsearch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ q: sq, game: game || '' })
      }).then(function (r) { return r.json(); }).then(function (j) {
        clearTimeout(to);
        if (!j || !j.ok || !j.results || !j.results.length) return finish(fail);
        var hit = null, i, ok = [];
        for (i = 0; i < j.results.length; i++) {
          var r0 = j.results[i];
          if (hitOk(String(r0.title || '') + ' ' + String(r0.content || ''), r0.url, game)) ok.push(r0);
        }
        for (i = 0; i < ok.length; i++) {
          ok[i]._d = findDate(String(ok[i].title || '') + ' ' + String(ok[i].content || ''));
        }
        hit = ok.length ? ok[0] : null;
        for (i = 1; i < ok.length; i++) {
          if (ok[i]._d && (!hit._d || ok[i]._d > hit._d)) hit = ok[i];
        }
        if (!hit) return finish(fail);
        var ans = String(j.answer || '');
        if (ans && !hitOk(ans, hit.url, game)) ans = '';
        var raw = String(ans || hit.content || '')
          .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/[#*_>`|]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        var txt = cleanSnippet(raw);
        if (txt.length > 320) txt = txt.slice(0, 320).replace(/\s\S*$/, '') + '…';
        var host = '';
        try { host = new URL(hit.url).hostname.replace(/^www\./, ''); } catch (e) {}
        setExpr('happy', 2000);
        var dline = fmtDate(hit._d || new Date());
        finish(txt + (host ? ('\n\nالمصدر: ' + host) : '') + (dline ? ('\nالتاريخ: ' + dline) : ''));
      }).catch(function () { clearTimeout(to); finish(fail); });
    } catch (e) { clearTimeout(to); finish(fail); }
  }
  function addMsg(text, who, noSave) {
    var rhTouched = false;
    try {
      if (isRahma()) {
        if (!rahmaDone) {
          var st = sessionStorage.getItem('chopRahmaStage');
          if (who === 'me' && st === null) { sessionStorage.setItem('chopRahmaStage', '0'); }
          else if (who === 'bot' && st !== null && !/^جاري البحث/.test(text)) {
            var n = parseInt(st, 10);
            if (n >= 0 && n <= 3) { text = text + '\n' + RAHMA_LINES[n]; sessionStorage.setItem('chopRahmaStage', String(n + 1)); rhTouched = true; if (n === 3) rahmaMarkDone(); }
          }
        }
        if (who === 'bot' && !rhTouched) text = rahmaTouch(text);
      }
    } catch (e) {}
    var d = document.createElement('div');
    d.className = 'chop-msg ' + who;
    d.innerHTML = linkify(text);
    msgsEl.appendChild(d);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    if (!noSave) saveChat(who, text);
    return d;
  }
  function addTyping() {
    var d = document.createElement('div');
    d.className = 'chop-msg bot';
    d.innerHTML = '<span class="chop-dots"><b></b><b></b><b></b></span>';
    msgsEl.appendChild(d);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    return d;
  }
  function drop(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

  /* حدود السياق: كل جزء له سقف خاص عشان جزء كبير مياكلش الأجزاء المهمة */
  var CTX_MAX = 40000;         /* إجمالي السياق اللي بيتبعت للموديل */
  var CTX_PAY_MAX = 2000;      /* طرق الدفع */
  var CTX_CATALOG_MAX = 6000;  /* الألعاب والباقات وأسعارها */
  var CTX_FREE_MAX = 8000;     /* أساسيات الموقع (نص الأدمن الحر) */
  var CTX_DOCS_MAX = 20000;    /* إجمالي ملفات المعرفة اللي بتتبعت مع السؤال */
  var CTX_DOC_FILES = 20;      /* أقصى عدد ملفات مع السؤال */
  var CTX_DOC_EACH = 12000;    /* أقصى طول للملف الواحد وقت التحميل */

  function cutCtx(s, max) {
    s = String(s || '');
    return s.length > max ? s.slice(0, max) : s;
  }

  /* المعلومات اللي بتتبعت للذكاء الاصطناعي: العميل + الدفع + الكتالوج + لينكات الألعاب + نص الأدمن.
     الترتيب مقصود: الدفع والكتالوج الأول، ونص الأدمن في الآخر وله سقف، عشان نص طويل ميشيلش الأهم. */
  function buildCtx(matched) {
    var parts = [];
    if (isRahma()) { parts.push(RAHMA_STYLE); }
    if (whoName) {
      parts.push('بيانات العميل الحالي: اسمه ' + whoName + '، ومسجل وداخل على حسابه.\n' +
                 'ناديه باسمه في أول رد بس (مرة واحدة)، وبعد كده كمّل الكلام عادي من غير ما تكرر اسمه في كل رسالة.');
    }
    if (payList) {
      parts.push('طرق الدفع المتاحة حاليًا (من قاعدة البيانات، ودي الأدق — متقولش طريقة دفع مش موجودة هنا):\n' + cutCtx(payList, CTX_PAY_MAX));
    }
    if (catalog) {
      parts.push(cutCtx(catalog, CTX_CATALOG_MAX));
    }
    if (gameLinks.length) {
      var links = 'صفحات الألعاب (لينك صفحة كل لعبة، استخدمه زي ما هو):\n' +
             gameLinks.map(function (g) { return '• ' + g.name + ': ' + g.url; }).join('\n');
      links += '\n\nقاعدة اللينكات: لو الرد بيتكلم عن لعبة أو باقة أو اشتراك، اقفل الرد بسطر فيه لينك لصفحة اللعبة بالشكل ده بالظبط:\n' +
             '«اشتراك ' + gameLinks[0].name + ' من [هنا](' + gameLinks[0].url + ')»\n' +
             'الكلمة اللي بين القوسين المربعين هي اللي بتظهر زرقا وتفتح الصفحة، فخليها كلمة قصيرة زي «هنا» أو «من هنا». ' +
             'ممنوع تكتب اللينك عريان لوحده، وممنوع تكتب [رابط] أو أي حاجة بين أقواس غير اللينك الصح.';
      parts.push(links);
    }
    var free = cutCtx(storeInfo, CTX_FREE_MAX);
    if (free) parts.push(free);
    if (matched && matched.length) {
      parts.push('ملفات معرفة زيادة (متعلقة بسؤال العميل ده):\n\n' +
        matched.map(function (m) { return '### ملف: ' + m.name + '\n' + m.text; }).join('\n\n'));
    }
    return parts.join('\n\n').slice(0, CTX_MAX);
  }

  /* توكن العميل: بيه السيرفر يعرف مين بيكلمه من غير ما يثق باسم في الـ body */
  function getIdToken() {
    return new Promise(function (resolve) {
      try {
        if (typeof firebase === 'undefined' || !firebase.auth) { resolve(''); return; }
        var u = firebase.auth().currentUser;
        if (!u) { resolve(''); return; }
        u.getIdToken().then(function (t) { resolve(String(t || '')); })
          .catch(function () { resolve(''); });
      } catch (e) { resolve(''); }
    });
  }

  function askAI(q, cb) {
    if (!AI_URL || typeof fetch !== 'function') { cb(null); return; }
    var done = false;
    var t = setTimeout(function () { if (!done) { done = true; cb(null); } }, 20000);
    var docs = pickDocs(q);
    /* «مفيش ملف معرفة» = مفيش أي ملف اتطابق مع السؤال (الملفات اللي بتتحمّل دايمًا مش محسوبة) */
    var nq = norm(q), anyDoc = false;
    for (var di = 0; di < docFiles.length; di++) {
      var dd = docFiles[di];
      if (dd.hidden || dd.basics) continue;
      if (!String(dd.text || '').trim()) continue;
      if (docScore(dd, nq) > 0) { anyDoc = true; break; }
    }
    var payload = JSON.stringify({ q: q, ctx: buildCtx(docs), nk: anyDoc ? 0 : 1, who: (isRahma() ? 'رحمه' : whoName), g: friendGender(), pg: String(location.pathname || ''), hist: convo.slice(-8) });
    getIdToken().then(function (token) {
      var headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      return fetch(AI_URL, { method: 'POST', headers: headers, body: payload });
    }).then(function (r) {
      if (!r.ok) throw new Error('bad');
      return r.json();
    }).then(function (d) {
      if (done) return;
      done = true; clearTimeout(t);
      cb(d && d.answer ? String(d.answer) : null, !!(d && d.unknown));
    }).catch(function () {
      if (done) return;
      done = true; clearTimeout(t);
      cb(null);
    });
  }

  /* ---------- حاسبة السحبات ----------
     الأرقام بتتقرا من نص تاب «تشوبر» في الأدمن، بشكل زي ده:
     سحبات ليجند: الضمان=200، الفردية=60، الخمسة=270
  ------------------------------------------ */
  function arNum(s) {
    return String(s || '').replace(/[\u0660-\u0669]/g, function (d) {
      return String(d.charCodeAt(0) - 0x0660);
    });
  }
  function loadDrawEvents() {
    drawEvents = [];
    var re = /^([^\n:]{2,60}):[^\n]*?الضمان\s*=\s*(\d+)[^\n]*?الفردية\s*=\s*(\d+)[^\n]*?الخمسة\s*=\s*(\d+)/gm;
    var m;
    while ((m = re.exec(storeInfo)) !== null) {
      drawEvents.push({ name: m[1].trim(), guarantee: Number(m[2]), single: Number(m[3]), five: Number(m[4]) });
    }
  }
  function drawWord(n) {
    return (n >= 3 && n <= 10) ? 'سحبات' : 'سحبة';
  }
  function drawCalc(q) {
    if (!drawEvents.length) return null;
    var raw = arNum(q);
    if (raw.indexOf('سحب') < 0) return null;
    var mm = raw.match(/(\d{1,4})\s*سحب/);
    if (!mm) return null;
    var drawn = parseInt(mm[1], 10);
    if (isNaN(drawn) || drawn < 0) return null;
    var nq = norm(q), ev = null, i;
    for (i = 0; i < drawEvents.length; i++) {
      var w = norm(drawEvents[i].name).split(/\s+/);
      var key = w[w.length - 1] || '';
      if (key && nq.indexOf(key) > -1) { ev = drawEvents[i]; break; }
    }
    if (!ev && drawEvents.length === 1) ev = drawEvents[0];
    if (!ev) return null;
    if (drawn >= ev.guarantee) {
      return 'انت خلاص وصلت للضمان في ' + ev.name + ' 🦌\nمش محتاج سحبات زيادة.';
    }
    var rem = ev.guarantee - drawn;
    var packs = Math.floor(rem / 5), extra = rem % 5;
    var direct = packs * ev.five + extra * ev.single;
    var single = rem * ev.single;
    var out = (rem === 2 ? 'ناقصك سحبتين على الضمان 🦌' : 'ناقصك ' + rem + ' ' + drawWord(rem) + ' على الضمان 🦌') + '\n';
    if (packs) {
      out += '• بالسحب المباشر: ' + packs + ' باقة × ' + ev.five;
      if (extra) out += ' + ' + extra + ' ' + drawWord(extra) + ' فردية × ' + ev.single;
      out += ' = ' + direct + ' جوهرة';
      out += '\n• بالسحب الفردي: ' + rem + ' × ' + ev.single + ' = ' + single + ' جوهرة';
      if (single > direct) out += '\nالفرق ' + (single - direct) + ' جوهرة لو سحبت مباشر 💛';
    } else {
      out += '• ' + rem + ' × ' + ev.single + ' = ' + single + ' جوهرة (مفيش باقة ٥ تنفع هنا)';
    }
    var gl = null, g;
    for (g = 0; g < gameLinks.length; g++) {
      var w2 = norm(ev.name).split(/\s+/), k2 = w2[w2.length - 1] || '';
      if (k2 && norm(gameLinks[g].name).indexOf(k2) > -1) { gl = gameLinks[g]; break; }
    }
    if (!gl && /ليجند|legend/i.test(ev.name)) {
      for (g = 0; g < gameLinks.length; g++) {
        if (norm(gameLinks[g].name).indexOf('legend') > -1) { gl = gameLinks[g]; break; }
      }
    }
    if (gl) out += '\nاشحن الجواهر من [هنا](' + gl.url + ')';
    return out;
  }

  /* لو الملفات لسه بتحمّل، بنستناها الأول عشان الأساسيات تكون جاهزة */
  function respond(q) {
    if (docsLoaded) { answer(q); return; }
    busy = true;
    addMsg(q, 'me');
    var tw = addTyping();
    setExpr('think');
    ensureDocs().then(function () {
      drop(tw);
      busy = false;
      answer(q, true);
    });
  }

  function answer(q, shown) {
    busy = true;
    if (!shown) addMsg(q, 'me');
    if (isOrdersQ(norm(q))) {
      setExpr('think');
      ordersFromChat(function (txt) {
        var out = txt || (STORE_ORDERS_ANS + '\n' + WA);
        setExpr('happy', 2200);
        addMsg(out, 'bot');
        convo.push({ r: 'me', t: q }, { r: 'bot', t: out });
        if (convo.length > 12) convo = convo.slice(-12);
        busy = false;
      });
      return;
    }
    var fixed = storeFix(q);
    if (fixed) {
      setExpr('happy', 2200);
      setTimeout(function () {
        addMsg(fixed, 'bot');
        convo.push({ r: 'me', t: q }, { r: 'bot', t: fixed });
        if (convo.length > 12) convo = convo.slice(-12);
        busy = false;
      }, 400);
      return;
    }
    var calc = drawCalc(q);
    if (calc) {
      setExpr('think');
      setTimeout(function () {
        setExpr('happy', 2200);
        addMsg(calc, 'bot');
        convo.push({ r: 'me', t: q }, { r: 'bot', t: calc });
        if (convo.length > 12) convo = convo.slice(-12);
        busy = false;
      }, 450);
      return;
    }
    if (publicQuestion(q)) {
      setExpr('think');
      deepSearch(q, function (txt) {
        convo.push({ r: 'me', t: q }, { r: 'bot', t: txt });
        if (convo.length > 12) convo = convo.slice(-12);
        busy = false;
      });
      return;
    }
    var t = addTyping();
    setExpr('think');
    askAI(q, function (ai) {
      drop(t);
      if (ai && !isStoreQuestion(q) && REFUSAL.test(ai)) {
        setExpr('think');
        deepSearch(q, function (txt) {
          convo.push({ r: 'me', t: q }, { r: 'bot', t: txt });
          if (convo.length > 12) convo = convo.slice(-12);
          busy = false;
        });
        return;
      }
      var ans = ai || kbAnswer(q) || FALLBACK;
      if (!ai) {
        var tries = 0;
        var retryAsk = function () {
          tries++;
          askAI(q, function (ai2) {
            if (ai2) {
              var el = msgsEl.lastElementChild;
              if (el) { el.innerHTML = linkify(ai2); convo[convo.length - 1] = { r: 'bot', t: ai2 }; }
              return;
            }
            if (tries < 2) { setTimeout(retryAsk, 3000); return; }
            var el2 = msgsEl.lastElementChild;
            if (!el2) return;
            var askPrice = /(بكام|سعر|كام|price|how much)/i.test(q);
            if (askPrice || !kbAnswer(q)) {
              var msg = 'معلش، مش قادر أرد دلوقتي 🙏 جرّب تسألني تاني بعد لحظة، أو كلّمني على واتساب:\n' + WA;
              el2.innerHTML = linkify(msg);
              convo[convo.length - 1] = { r: 'bot', t: msg };
            }
          });
        };
        setTimeout(retryAsk, 1500);
      }
      if (/(غالي|نصب|غش|وحش|زفت|حرام|شكوي|مش راضي|مش شغال|متاخر|تاخير|اتاخر|زعلان|هشتكي|مش محترم|كرهت|قرف|غبي|فاشل|سخيف)/.test(norm(q))) setExpr('angry', 3200);
      else setExpr('happy', 2000);
      addMsg(ans, 'bot');
      convo.push({ r: 'me', t: q }, { r: 'bot', t: ans });
      if (convo.length > 12) convo = convo.slice(-12);
      busy = false;
    });
  }

  /* ---------- الإشعارات ---------- */
  function readIds() {
    try { var a = JSON.parse(localStorage.getItem(LS_READ) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function addRead(id) {
    var a = readIds();
    if (a.indexOf(id) > -1) return;
    a.push(id);
    if (a.length > 300) a = a.slice(-300);
    try { localStorage.setItem(LS_READ, JSON.stringify(a)); } catch (e) {}
  }
  function isRead(n) { return n.uid === 'all' ? readIds().indexOf(n.id) > -1 : n.read === true; }

  function paintBadge() {
    var n = items.filter(function (x) { return !isRead(x); }).length;
    if (badgeEl) {
      badgeEl.textContent = n > 9 ? '9+' : String(n);
      badgeEl.classList.toggle('is-on', n > 0);
    }
    if (nfCountEl) nfCountEl.textContent = n > 0 ? String(n) : '';
  }

  function paintNf() {
    if (!nfEl) return;
    if (!items.length) {
      nfEl.innerHTML = '<p class="chop-empty">مفيش إشعارات لسه.<br>أول ما يوصلك حاجة هتلاقيها هنا 🦌</p>';
      return;
    }
    nfEl.innerHTML = items.map(function (x) {
      return '<div class="chop-nf-item' + (isRead(x) ? '' : ' is-new') + '" data-id="' + esc(x.id) + '" data-order="' + esc(x.orderId) + '">' +
        '<span class="chop-nf-dot"></span><span class="chop-nf-txt"><b>' + esc(x.title) + '</b>' +
        '<span>' + esc(x.body) + '</span><em>' + ago(x.ts) + '</em></span></div>';
    }).join('');
  }

  function markAllRead() {
    var fs = null;
    try { fs = firebase.firestore(); } catch (e) {}
    items.forEach(function (x) {
      if (isRead(x)) return;
      if (x.uid === 'all') { addRead(x.id); }
      else {
        x.read = true;
        if (fs) { try { fs.collection('notifications').doc(x.id).update({ read: true }).catch(function () {}); } catch (e2) {} }
      }
    });
    paintBadge(); paintNf();
  }

  function mapDoc(d) {
    var v = d.data() || {};
    return {
      id: d.id, uid: v.uid || '', title: v.title || '', body: v.body || '',
      orderId: v.orderId || '', read: v.read === true,
      ts: v.createdAt && v.createdAt.toMillis ? v.createdAt.toMillis() : 0
    };
  }

  /* ---------- طرق الدفع من قاعدة البيانات (نفس اللي في صفحة الطلب) ---------- */
  function loadPayments() {
    try {
      if (payLoaded) return;
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return;
      var opts = (firebase.apps[0] && firebase.apps[0].options) || {};
      if (!opts.projectId || !opts.apiKey || typeof fetch !== 'function') return;
      payLoaded = true;
      var url = 'https://firestore.googleapis.com/v1/projects/' + opts.projectId +
                '/databases/(default)/documents:runQuery?key=' + opts.apiKey;
      var body = { structuredQuery: {
        from: [{ collectionId: 'settings' }],
        where: { fieldFilter: { field: { fieldPath: 'kind' }, op: 'EQUAL', value: { stringValue: 'paymethod' } } },
        select: { fields: [{ fieldPath: 'name' }, { fieldPath: 'number' }, { fieldPath: 'active' }, { fieldPath: 'sort' }] }
      } };
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (rows) {
          if (!rows || !rows.length) return;
          var list = [];
          rows.forEach(function (row) {
            var f = row && row.document && row.document.fields;
            if (!f) return;
            var nm = (f.name && f.name.stringValue) || '';
            var num = (f.number && f.number.stringValue) || '';
            if (f.active && f.active.booleanValue === false) return;
            var srt = Number((f.sort && f.sort.integerValue) || 99);
            if (!nm) return;
            list.push({ name: nm, number: num, sort: srt });
          });
          if (!list.length) return;
          list.sort(function (a, b) { return a.sort - b.sort; });
          payList = list.map(function (m) { return m.number ? (m.name + ' (' + m.number + ')') : m.name; }).join('، ');
          applyPayments();
        }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- اسم العميل من حسابه المسجل ---------- */
  function loadWho() {
    try {
      if (typeof firebase === 'undefined' || !firebase.auth) return;
      firebase.auth().onAuthStateChanged(function (u) {
        if (!u) { whoName = ''; return; }
        whoName = String(u.displayName || '').trim();
        firebase.firestore().collection('users').doc(u.uid).get().then(function (d) {
          var v = (d.exists && d.data()) || {};
          var n = String(v.name || '').trim();
          if (n) whoName = n;
        }).catch(function () {});
      });
    } catch (e) {}
  }

  function loadInfo() {
    try {
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return;
      /* النص القديم: احتياطي لو مفيش ملفات في chopper_docs */
      firebase.firestore().collection('settings').doc('chopper').get().then(function (d) {
        var v = d.exists ? (d.data() || {}) : {};
        legacyInfo = cleanInfo(v.info);
        applyStoreInfo();
      }).catch(function () {});
      loadDocs();
      loadCatalog();
      loadPayments();
      loadWho();
    } catch (e) {}
  }

  /* بيقرا الألعاب والباقات وأسعارها من قاعدة البيانات — عشان تشوبر ما يقولش سعر غلط */
  function loadCatalog() {
    try {
      if (catalogLoaded) return;
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return;
      catalogLoaded = true;
      var fdb = firebase.firestore();
      fdb.collection('games').get().then(function (gs) {
        var games = [];
        gs.forEach(function (g) {
          var v = g.data() || {};
          if (v.active === false) return;
          var nm = String(v.name || '').trim();
          if (nm) games.push({ id: g.id, name: nm });
        });
        gameLinks = games.map(function (g) {
          return { name: g.name, url: ORIGIN + '/' + (GAME_PAGES[g.id] || ('game.html?g=' + encodeURIComponent(g.id))) };
        });
        if (!games.length) return null;
        return Promise.all(games.map(function (g) {
          return fdb.collection('games').doc(g.id).collection('packages').get().then(function (ps) {
            var avail = [], sold = [];
            ps.forEach(function (p) {
              var v = p.data() || {};
              if (v.active === false) return;
              var nm = String(v.name || '').trim();
              /* 💎 في اسم الباقة بتتحول لكلمة «جوهرة» عشان الموديل يطابق سؤال العميل بسهولة */
              nm = nm.replace(/\uD83D\uDC8E/g, ' جوهرة').replace(/\s+/g, ' ').trim();
              var pr = Number(v.priceEGP) || 0;
              if (!nm || !pr) return;
              var st = (v.stock === null || v.stock === undefined || v.stock === '') ? -1 : Number(v.stock);
              /* نفس قاعدة صفحة اللعبة بالظبط: stock = 0 معناها الباقة نافدة */
              var row = nm + ' = ' + pr + ' ج.م';
              if (st === 0) sold.push(row); else avail.push(row);
            });
            avail.sort();
            sold.sort();
            if (!avail.length && !sold.length) return '';
            return '• ' + g.name + ':\n' +
                   '   متاح للطلب: ' + (avail.length ? avail.join(' | ') : 'مفيش') + '\n' +
                   '   خلص ومش متاح للطلب (نافد): ' + (sold.length ? sold.join(' | ') : 'مفيش');
          }).catch(function () { return ''; });
        })).then(function (lines) {
          var out = lines.filter(function (x) { return !!x; });
          if (out.length) catalog = 'الألعاب والباقات المتاحة (أسعار حقيقية من قاعدة البيانات):\n' +
            'حالة التوفر دي جاية من البيانات نفسها: أي باقة تحت «خلص ومش متاح للطلب (نافد)» دي مش متاحة للطلب، ومتقولش إنها متاحة.\n' +
            out.join('\n');
        });
      }).catch(function () {});
    } catch (e) {}
  }

  function wireNf() {
    try {
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return false;
    } catch (e) { return false; }

    var joinedAt = 0;
    firebase.auth().onAuthStateChanged(function (u) {
      unsubs.forEach(function (f) { try { f(); } catch (e) {} });
      unsubs = []; items = []; paintBadge(); paintNf();
      joinedAt = 0;
      if (u) { try { var ct = u.metadata && u.metadata.creationTime ? Date.parse(u.metadata.creationTime) : 0; if (ct && !isNaN(ct)) joinedAt = ct; } catch (e0) {} }
      if (!u) return;
      var col = firebase.firestore().collection('notifications');
      var mine = [], all = [];
      function merge() {
        var map = {};
        mine.concat(all).forEach(function (x) { if (x.uid === 'all' && joinedAt > 0 && x.ts > 0 && x.ts < joinedAt) return; map[x.id] = x; });
        items = Object.keys(map).map(function (k) { return map[k]; })
          .sort(function (a, b) { return b.ts - a.ts; }).slice(0, 40);
        paintBadge(); paintNf();
      }
      unsubs.push(col.where('uid', '==', u.uid).limit(40).onSnapshot(function (s) {
        var before = items.filter(function (x) { return !isRead(x); }).length;
        mine = s.docs.map(mapDoc);
        merge();
        var after = items.filter(function (x) { return !isRead(x); }).length;
        if (after > before && !opened) setExpr('surprised', 2600);
      }, function () {}));
      unsubs.push(col.where('uid', '==', 'all').limit(20).onSnapshot(function (s) {
        all = s.docs.map(mapDoc); merge();
      }, function () {}));
    });
    return true;
  }

  /* ---------- التشغيل ---------- */
  function boot() {
    if (document.getElementById('chopRoot')) return;
    build();
    var tries = 0;
    (function wait() {
      if (wireNf()) { loadInfo(); return; }
      if (tries++ > 20) return;
      setTimeout(wait, 400);
    })();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 80); });
  } else {
    setTimeout(boot, 80);
  }
})();

/* ============================================================
   تشوبر الحي — حركة وقت الملل + تفاعل مع المؤشر
   ملف مستقل عن الشات. كل الإعدادات في CHOP_LIFE تحت،
   والتنسيقات في قسم «حركة تشوبر الحية» جوه chopper.css.
   عايز تهديه؟ صغّر idleAfterMs أو كبّر routineGapMs.
   عايز توقفه خالص؟ خلي enabled:false.
   ============================================================ */
(function () {
  'use strict';

  var CHOP_LIFE = {
    enabled: true,                 /* false = مفيش حركة ولا كلام من نفسه */
    idleAfterMs: 18000,            /* هدوء قد ايه قبل أول روتين */
    routineGapMs: [45000, 85000],  /* المسافة بين روتين والتاني */
    followCursor: true,            /* يبص ناحية المؤشر لو قرب منه */
    cursorRadius: 150,             /* قرب المؤشر قد ايه (بكسل) */
    hoverReact: true,              /* يتفاعل مع الوقوف عليه */
    clickPop: true,                /* نطة صغيرة وقت الضغط */
    say: {
      enabled: true,               /* جمل من نفسه */
      firstAfterMs: 45000,
      gapMs: [85000, 160000],
      showMs: 6500,
      lines: [
        'لو محتاج حاجة أنا هنا 🦌',
        'محتار في باقة؟ اسألني وأنا أوريك',
        'متنساش تتأكد من الآي دي والسيرفر قبل الدفع',
        'أنا قاعد هنا لو حبيت تسأل عن التوصيل أو الدفع',
        'خد وقتك، أنا مستني 🦌',
        'دوس عليّ لو حابب تسألني أي حاجة'
      ]
    }
  };

  /* خطوات الروتين: c = كلاس على الصورة، d = المدة، e = إيموجي فقاعة */
  var ROUTINES = [
    [{ c: 'chop-step-r', d: 700 }, { c: 'chop-out', d: 1500 }, { c: '', d: 1200 },
     { c: 'chop-peek', d: 1100 }, { c: 'chop-look-l', d: 900 }, { c: 'chop-look-r', d: 900 }, { c: '', d: 700 }],
    [{ c: 'chop-sit', d: 700 }, { c: 'chop-eat', d: 3400, e: '🍖' }, { c: 'chop-yawn', d: 1200 }, { c: '', d: 700 }],
    [{ c: 'chop-out', d: 1300 }, { c: '', d: 1000 }, { c: 'chop-peek', d: 1200 }, { c: 'chop-look-r', d: 800 }, { c: '', d: 700 }],
    [{ c: 'chop-look-l', d: 900 }, { c: 'chop-yawn', d: 1300 }, { c: 'chop-sit', d: 900 }, { c: '', d: 700 }]
  ];

  var root = null, charBtn = null, img = null, sayEl = null;
  var timers = [], busy = false, reduce = false, started = false;
  var sayBag = [], lastRoutine = -1, lastMove = 0;

  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearAll() { for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]); timers = []; }
  function isOpen() { return !!(root && root.classList.contains('is-open')); }
  function ok() { return started && CHOP_LIFE.enabled && !busy && !isOpen() && !document.hidden && !reduce; }
  function rnd(a) { return a[0] + Math.random() * (a[1] - a[0]);  /* ملفات معرفة أساسية عن موبايل ليجند (أبطال + أدوات) — بتتعدل من هنا */
  BUILTIN_DOCS = BUILTIN_DOCS.concat([
  {
    "name": "موبايل ليجند — الأبطال (Heroes)",
    "sort": 22,
    "keywords": [
      "أبطال",
      "ابطال",
      "هيرو",
      "هيروز",
      "hero",
      "heroes",
      "أبطال موبايل ليجند",
      "احسن بطل",
      "أقوى بطل",
      "اقوي بطل",
      "role",
      "roles",
      "لين"
    ],
    "text": "موبايل ليجند — الأبطال (Heroes)\n============================\nده ملف أساسي عن أدوار الأبطال وأمثلة معروفة في كل دور. القايمة مش كاملة: اللعبة بتنزل أبطال جداد، فلو سأل عن بطل مش مكتوب هنا قول «مش لاقي معلومة موثوقة عن ده» ومتخترعش اسم ولا دور.\n- تانك (Tank): بيعيش قدام ويحمي فريقه ويفتح المعارك. أمثلة: تيجريل (Tigreal)، فرانكو (Franco)، خفرة (Khufra)، أطلس (Atlas)، هايلوس (Hylos)، جاتوتكاكا (Gatotkaca).\n- فايتر (Fighter): قريب من العدو وبيستحمل. أمثلة: تشو (Chou)، يو زونج (Yu Zhong)، باكيتو (Paquito)، ألفا (Alpha)، بالموند (Balmond)، روبي (Ruby)، تيريزلا (Terizla)، دايروث (Dyrroth).\n- أساسين (Assassin): ضرر عالي وسريع على الأهداف الضعيفة. أمثلة: جوسيون (Gusion)، لانسلوت (Lancelot)، هايابوسا (Hayabusa)، لينج (Ling)، فاني (Fanny)، كارينا (Karina)، سابر (Saber)، ناتاليا (Natalia).\n- ميج (Mage): ضرر سحري وضرب من بعيد. أمثلة: كاجورا (Kagura)، لونوكس (Lunox)، هاريت (Harith)، فالير (Valir)، يوفي (Yve)، سيسيليون (Cecilion)، فارسا (Pharsa)، يودورا (Eudora)، فيلانتينا (Valentina).\n- ماركسمان (Marksman): ضرر من بعيد وسريع في آخر اللعبة. أمثلة: لايلا (Layla)، ميا (Miya)، برونو (Bruno)، وان وان (Wanwan)، بياتريكس (Beatrix)، ميليسا (Melissa)، كلود (Claude)، كارّي (Karrie)، موسكوف (Moskov).\n- سوبورت (Support): شفاء وحماية وتسهيل للفريق. أمثلة: أنجيلا (Angela)، إستس (Estes)، رافاييلا (Rafaela)، ماثيلدا (Mathilda)، فلورين (Floryn)، ديجي (Diggie)، كارميلا (Carmilla).\n- تفاصيل بطل واحد بس (مهارات، سكنات، أفضل بيلد ليه) مش في الملف ده: قول إنك مش متأكد ومتخترعش.\n- ممنوع تذكر أبطال من لعبة تانية (كلاش أوف كلانس، ببجي، فري فاير...) في نفس الرد."
  },
  {
    "name": "موبايل ليجند — الأدوات والمعدات (Items)",
    "sort": 23,
    "keywords": [
      "معدات",
      "أدوات",
      "ادوات",
      "عتاد",
      "items",
      "item",
      "أشهر المعدات",
      "اشهر المعدات",
      "أقوى معدات",
      "افضل معدات",
      "بيلد",
      "build",
      "builds",
      "أدوات الهجوم",
      "ادوات الهجوم"
    ],
    "text": "موبايل ليجند — الأدوات (Items)\n=============================\n«معدات» أو «أدوات» في كلام العميل عن اللعبة معناها الأدوات اللي بتتشتري جوه اللعبة (Items) — مش معدات حفر ولا بناء ولا معدات ثقيلة. الأسماء الرسمية بالإنجليزي، واللي مكتوب هنا أمثلة مش قايمة كاملة.\n- أدوات ضرر فيزيائي (Physical): Blade of Despair، Berserker's Fury، Scarlet Phantom، Haas' Claws، Endless Battle، Malefic Roar، Blade of the Heptaseas، Hunter Strike، Bloodlust Axe، War Axe، Windtalker، Demon Hunter Sword، Corrosion Scythe، Golden Staff، Sea Halberd، Great Dragon Spear.\n- أدوات سحرية (Magic): Holy Crystal، Lightning Truncheon، Glowing Wand، Ice Queen Wand، Concentrated Energy، Enchanted Talisman، Genius Wand، Feather of Heaven، Divine Glaive، Blood Wings، Clock of Destiny، Fleeting Time.\n- أدوات دفاع (Defense): Athena's Shield، Antique Cuirass، Dominance Ice، Oracle، Immortality، Cursed Helmet، Radiant Armor، Blade Armor، Twilight Armor، Brute Force Breastplate، Thunder Belt، Guardian Helmet.\n- جزمة (Boots): Warrior Boots، Tough Boots، Magic Shoes، Rapid Boots، Arcane Boots، Swift Boots، Demon Shoes.\n- أدوات روام (Roam): Conceal، Encourage، Favor، Avarice، Pull Yourself Together، Dire Hit.\n- مهارات المعركة (Battle Spells): Flicker، Sprint، Retribution، Execute، Inspire، Petrify، Purify، Aegis، Arrival، Flameshot، Vengeance.\n- كل بطل ليه بيلد مختلف حسب دوره، وأي رقم (سعر/قوة) مش هنا: متخمنش. لو سأل عن أداة مش مكتوبة قول «مش لاقي معلومة موثوقة عن ده».\n- ممنوع تجيب معدات من لعبة تانية أو معدات بناء/حفر، وممنوع تستشهد بمصدر بيتكلم عن لعبة تانية."
  }
  ]);
  BUILTIN_DOCS = BUILTIN_DOCS.concat([
  {
    "name": "هوية المتجر — ستور وان بيس",
    "sort": 1,
    "keywords": ["ستور", "ستور وان بيس", "ون بيس استور", "صاحب المتجر", "مؤسس", "مؤلف", "تشوبر", "لوفي", "one piece store"],
    "text": "هوية المتجر — ستور وان بيس\n=====================\n- اسم المتجر «ONE PIECE STORE» (ستور وان بيس / ون بيس استور)، متجر مصري مستقل لشحن جواهر الألعاب، ومش تابع لـ Moonton ولا لشركة ون بيس ولا لأي شركة ألعاب.\n- صاحبه ومؤسسه محمد (لوفي)، وهو اللي عمله وأسسه.\n- «مين مؤلف/مؤسس/صاحب ستور وان بيس» أو «مين عملك/صنعك/طورك» = محمد صاحب المتجر، مش إيتشيرو أودا ولا أي شركة.\n- «مين مؤلف ون بيس» من غير كلمة «ستور» = إيتشيرو أودا مؤلف المانجا.\n- تشوبر = تميمة المتجر ومساعده الآلي، وشخصية من شخصيات ون بيس (الرنة/الدكتور).\n- الأسئلة دي تتجاوب من الملف ده بس، وممنوع البحث على الإنترنت فيها."
  }
  ]);

 }

  function setSay(html, on) {
    if (!sayEl) return;
    if (on) { sayEl.innerHTML = html; sayEl.classList.add('is-on'); }
    else { sayEl.classList.remove('is-on'); }
  }

  function rest() {
    if (img) { img.className = ''; img.style.transform = ''; }
    setSay('', false);
  }

  function scheduleRoutine(ms) {
    if (!started || !CHOP_LIFE.enabled) return;
    later(function () { if (ok()) runRoutine(); else scheduleRoutine(12000); },
          ms == null ? rnd(CHOP_LIFE.routineGapMs) : ms);
  }

  function runRoutine() {
    if (!ok()) { scheduleRoutine(12000); return; }
    var i = Math.floor(Math.random() * ROUTINES.length);
    if (ROUTINES.length > 1 && i === lastRoutine) i = (i + 1) % ROUTINES.length;
    lastRoutine = i;
    var steps = ROUTINES[i], n = 0;
    busy = true;
    charBtn.classList.add('is-busy');
    img.style.transform = '';
    (function step() {
      if (!busy || isOpen() || document.hidden || !CHOP_LIFE.enabled) { finish(); return; }
      if (n >= steps.length) { finish(); return; }
      var s = steps[n++];
      img.className = s.c || '';
      setSay(s.e ? '<span class="cs-emoji">' + s.e + '</span>' : '', !!s.e);
      later(step, s.d);
    })();
    function finish() {
      busy = false;
      charBtn.classList.remove('is-busy');
      rest();
      scheduleRoutine();
    }
  }

  function abortRoutine() {
    if (!busy) return;
    busy = false;
    charBtn.classList.remove('is-busy');
    rest();
    scheduleRoutine(30000);
  }

  function scheduleSay(ms) {
    if (!started || !CHOP_LIFE.enabled || !CHOP_LIFE.say.enabled) return;
    later(function () {
      if (!ok()) { scheduleSay(20000); return; }
      if (!sayBag.length) {
        sayBag = CHOP_LIFE.say.lines.slice();
        for (var i = sayBag.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1)), t = sayBag[i];
          sayBag[i] = sayBag[j]; sayBag[j] = t;
        }
      }
      setSay(sayBag.pop(), true);
      later(function () { setSay('', false); }, CHOP_LIFE.say.showMs);
      scheduleSay(rnd(CHOP_LIFE.say.gapMs));
    }, ms == null ? rnd(CHOP_LIFE.say.gapMs) : ms);
  }

  function onMove(e) {
    if (!started || reduce || !CHOP_LIFE.followCursor || busy || isOpen() || document.hidden) return;
    var now = Date.now();
    if (now - lastMove < 60) return;
    lastMove = now;
    var r = charBtn.getBoundingClientRect();
    var dx = e.clientX - (r.left + r.width / 2);
    var dy = e.clientY - (r.top + r.height / 2);
    if (Math.sqrt(dx * dx + dy * dy) > CHOP_LIFE.cursorRadius) {
      if (img.style.transform) img.style.transform = '';
      return;
    }
    var ang = Math.max(-9, Math.min(9, dx / CHOP_LIFE.cursorRadius * 14));
    var lift = Math.max(-4, Math.min(4, dy / CHOP_LIFE.cursorRadius * 6));
    img.style.transform = 'rotate(' + ang.toFixed(1) + 'deg) translateY(' + lift.toFixed(1) + 'px)';
  }

  function start() {
    root = document.getElementById('chopRoot');
    charBtn = document.getElementById('chopChar');
    img = document.getElementById('chopImg');
    if (!root || !charBtn || !img || started) return !!started;

    sayEl = document.createElement('div');
    sayEl.className = 'chop-say';
    sayEl.setAttribute('role', 'status');
    root.appendChild(sayEl);

    var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    reduce = !!(mq && mq.matches);
    if (mq && mq.addEventListener) {
      mq.addEventListener('change', function (ev) {
        reduce = ev.matches;
        if (reduce) { clearAll(); busy = false; charBtn.classList.remove('is-busy'); rest(); }
        else { scheduleRoutine(); scheduleSay(); }
      });
    }

    document.addEventListener('pointermove', onMove, { passive: true });
    if (CHOP_LIFE.hoverReact) {
      charBtn.addEventListener('pointerenter', function () {
        if (busy || reduce || isOpen()) return;
        img.style.transform = 'translateY(-3px) scale(1.04)';
      });
      charBtn.addEventListener('pointerleave', function () {
        if (busy) return;
        img.style.transform = '';
      });
    }
    charBtn.addEventListener('click', function () {
      abortRoutine();
      setSay('', false);
      if (CHOP_LIFE.clickPop && !reduce) {
        charBtn.classList.add('is-pop');
        later(function () { charBtn.classList.remove('is-pop'); }, 240);
      }
    }, true);

    if (window.MutationObserver) {
      new MutationObserver(function () { if (isOpen()) abortRoutine(); })
        .observe(root, { attributes: true, attributeFilter: ['class'] });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { clearAll(); busy = false; charBtn.classList.remove('is-busy'); rest(); }
      else { scheduleRoutine(); scheduleSay(); }
    });

    started = true;
    if (!reduce) {
      scheduleRoutine(CHOP_LIFE.idleAfterMs);
      scheduleSay(CHOP_LIFE.say.firstAfterMs);
    }
    return true;
  }

  var tries = 0;
  (function wait() {
    if (start()) return;
    if (tries++ > 40) return;
    setTimeout(wait, 250);
  })();
})();


