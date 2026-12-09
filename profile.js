/* ==========================================================
   profile.js — نافذة "كمّل بروفايلك" أول مرة
   ==========================================================
   بتظهر مرة واحدة بس لأي حساب لسه ناقصه بيانات أساسية
   (الاسم + النوع + رقم الموبايل). أول ما يحفظ أو يدوس
   "بعدين" بنعلّم على الحساب إنه خلّص، ومش بنسأله تاني.

   بتشتغل على أي صفحة بعد ما Firebase يتحمّل.
   لو الحساب عنده البيانات الأساسية أصلاً، بنعلّمه من غير
   ما نزعّجه بأي نافذة.
   ========================================================== */

(function () {
  "use strict";

  var CFG = {
    apiKey: "AIzaSyBhaC9J3taDLXt4YO9cVAxGBSrzoGUIn_g",
    authDomain: "one-piece-store-1.firebaseapp.com",
    projectId: "one-piece-store-1",
    storageBucket: "one-piece-store-1.firebasestorage.app",
    messagingSenderId: "410785321576",
    appId: "1:410785321576:web:59e2dc21dcef33b046a1dd",
    measurementId: "G-4HZEF1G70G"
  };

  var CSS =
    '.osp-mask{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:16px;' +
    'background:rgba(3,6,11,.78);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);overflow-y:auto}' +
    '.osp-mask.osp-off{display:none}' +
    '.osp-card{width:100%;max-width:400px;padding:20px 17px 16px;border-radius:22px;' +
    'background:linear-gradient(180deg,#111C2A,#0D1520);border:1px solid rgba(232,193,90,.2);' +
    'box-shadow:0 24px 60px rgba(0,0,0,.6);font-family:"Cairo","Segoe UI",Tahoma,sans-serif;' +
    'color:#F4F2EC;direction:rtl;text-align:right;line-height:1.6}' +
    '.osp-head h2{font-size:19px;font-weight:900;margin:0}' +
    '.osp-head p{font-size:12.5px;color:#8E9BAA;margin:3px 0 14px}' +
    '.osp-photo{display:flex;align-items:center;gap:11px;cursor:pointer;margin-bottom:12px}' +
    '.osp-prev{width:56px;height:56px;flex:0 0 auto;border-radius:50%;display:grid;place-items:center;' +
    'font-size:20px;font-weight:900;color:#12100A;overflow:hidden;' +
    'background:linear-gradient(160deg,#F7DE9A,#E8C15A 55%,#A87F27)}' +
    '.osp-prev img{width:100%;height:100%;object-fit:cover}' +
    '.osp-photo-t{font-size:12px;font-weight:800;color:#8E9BAA}' +
    '.osp-photo-t small{font-size:11px;opacity:.8}' +
    '.osp-fld{display:block;font-size:12px;font-weight:800;color:#8E9BAA;margin-bottom:11px}' +
    '.osp-fld input,.osp-fld select{width:100%;height:46px;margin-top:6px;padding:0 13px;' +
    'background:rgba(0,0,0,.32);border:1px solid rgba(255,255,255,.07);border-radius:12px;' +
    'color:#F4F2EC;font:inherit;font-size:14.5px;font-weight:600;box-sizing:border-box}' +
    '.osp-fld select{-webkit-appearance:none;appearance:none;padding-left:38px;' +
    'background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23E8C15A\' stroke-width=\'2.5\' stroke-linecap=\'round\'%3E%3Cpath d=\'M6 9l6 6 6-6\'/%3E%3C/svg%3E");' +
    'background-repeat:no-repeat;background-position:left 13px center;background-size:15px}' +
    '.osp-fld input:focus,.osp-fld select:focus{outline:none;border-color:rgba(232,193,90,.5);' +
    'box-shadow:0 0 0 3px rgba(232,193,90,.1)}' +
    '.osp-msg{font-size:12.5px;min-height:17px;color:#8E9BAA;margin:0 0 8px}' +
    '.osp-msg.osp-err{color:#F0705E}' +
    '.osp-actions{display:flex;gap:9px}' +
    '.osp-btn{flex:1;height:46px;border-radius:13px;font-weight:900;font-size:14px;cursor:pointer;' +
    'font-family:inherit;border:0;transition:.2s}' +
    '.osp-gold{background:linear-gradient(180deg,#F7DE9A,#E8C15A 55%,#A87F27);color:#12100A;' +
    'box-shadow:0 10px 26px rgba(232,193,90,.24)}' +
    '.osp-ghost{background:rgba(255,255,255,.03);border:1px solid rgba(232,193,90,.18);color:#F4F2EC}' +
    '.osp-btn:disabled{opacity:.55;cursor:default}';

  var shown = false;
  var photoData = "";
  var DB = null;

  function boot() {
    if (typeof firebase === "undefined" || !firebase.initializeApp) { setTimeout(boot, 250); return; }
    if (!firebase.apps || !firebase.apps.length) { firebase.initializeApp(CFG); }
    start();
  }

  function start() {
    var auth = firebase.auth();
    DB = firebase.firestore();

    auth.onAuthStateChanged(function (u) {
      if (!u || shown) return;
      shown = true;
      /* بنستنى لحظة عشان لو الصفحة نفسها بتكتب مستند المستخدم
         (زي تسجيل حساب جديد) تخلص الأول */
      setTimeout(function () { check(u); }, 1400);
    });

    function check(u) {
      DB.collection("users").doc(u.uid).get().then(function (snap) {
        var d = snap.exists ? (snap.data() || {}) : {};
        if (d.profileDone === true) return;
        /* عنده البيانات الأساسية أصلاً؟ نعلّمه وخلاص من غير نافذة */
        if (d.name && d.phone && d.gender) {
          DB.collection("users").doc(u.uid).set({ profileDone: true }, { merge: true }).catch(function () {});
          return;
        }
        open(u, d);
      }).catch(function () {});
    }
  }

  function el(id) { return document.getElementById(id); }

  function build(u, d) {
    if (el("ospMask")) return;
    var st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);

    var photo = d.photo || u.photoURL || "";
    photoData = photo;
    var name = d.name || u.displayName || "";
    var mask = document.createElement("div");
    mask.className = "osp-mask";
    mask.id = "ospMask";
    mask.setAttribute("role", "dialog");
    mask.setAttribute("aria-modal", "true");
    mask.innerHTML =
      '<div class="osp-card">' +
        '<div class="osp-head">' +
          '<h2>كمّل بروفايلك</h2>' +
          '<p>باقي شوية بيانات بسيطة، وبعدها بتتعبّى لوحدها في كل طلب.</p>' +
        '</div>' +
        '<label class="osp-photo" for="ospPhoto">' +
          '<span class="osp-prev" id="ospPrev">' + (photo ? '<img src="' + photo.replace(/"/g, "&quot;") + '" alt="">' : "؟") + '</span>' +
          '<span class="osp-photo-t">صورة البروفايل <small>(اختياري)</small></span>' +
        '</label>' +
        '<input type="file" id="ospPhoto" accept="image/*" hidden>' +
        '<label class="osp-fld">الاسم<input type="text" id="ospName" autocomplete="name" value="' + String(name).replace(/"/g, "&quot;") + '"></label>' +
        '<label class="osp-fld">النوع<select id="ospGender">' +
          '<option value="">اختر</option><option value="ذكر">ذكر</option><option value="أنثى">أنثى</option>' +
        '</select></label>' +
        '<label class="osp-fld">رقم الموبايل (واتساب)<input type="tel" id="ospPhone" inputmode="tel" maxlength="20" placeholder="01xxxxxxxxx" value="' +
          String(d.phone || "").replace(/"/g, "&quot;") + '"></label>' +
        '<p class="osp-msg" id="ospMsg" role="alert"></p>' +
        '<div class="osp-actions">' +
          '<button class="osp-btn osp-ghost" type="button" id="ospLater">بعدين</button>' +
          '<button class="osp-btn osp-gold" type="button" id="ospSave">حفظ</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    if (d.gender) el("ospGender").value = d.gender;

    el("ospPhoto").addEventListener("change", function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var im = new Image();
        im.onload = function () {
          var S = 240, c = document.createElement("canvas"), ctx = c.getContext("2d");
          var side = Math.min(im.width, im.height);
          c.width = S; c.height = S;
          ctx.drawImage(im, (im.width - side) / 2, (im.height - side) / 2, side, side, 0, 0, S, S);
          photoData = c.toDataURL("image/jpeg", 0.82);
          el("ospPrev").innerHTML = '<img src="' + photoData + '" alt="">';
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });

    function close() {
      var m = el("ospMask");
      if (m && m.parentNode) m.parentNode.removeChild(m);
    }

    function flag() {
      return DB.collection("users").doc(u.uid).set({ profileDone: true }, { merge: true }).catch(function () {});
    }

    el("ospLater").addEventListener("click", function () {
      flag();
      close();
    });

    el("ospSave").addEventListener("click", function () {
      var btn = this;
      var nm = el("ospName").value.trim();
      var gd = el("ospGender").value;
      var ph = el("ospPhone").value.replace(/[^0-9+]/g, "");
      var m = el("ospMsg");
      m.className = "osp-msg";
      if (!nm) { m.textContent = "اكتب اسمك الأول."; m.className = "osp-msg osp-err"; return; }
      if (!gd) { m.textContent = "اختار النوع."; m.className = "osp-msg osp-err"; return; }
      if (ph.length < 10) { m.textContent = "اكتب رقم موبايل صح."; m.className = "osp-msg osp-err"; return; }
      btn.disabled = true;
      m.textContent = "بنحفظ...";
      var data = { name: nm, gender: gd, phone: ph, profileDone: true };
      if (photoData) data.photo = photoData;
      if (nm !== (u.displayName || "")) {
        u.updateProfile({ displayName: nm }).catch(function () {});
      }
      DB.collection("users").doc(u.uid).set(data, { merge: true }).then(function () {
        m.textContent = "تم ✓";
        setTimeout(close, 600);
      }).catch(function (err) {
        btn.disabled = false;
        m.className = "osp-msg osp-err";
        m.textContent = "مشكلة في الحفظ: " + ((err && err.code) || (err && err.message) || "");
      });
    });
  }

  function open(u, d) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { build(u, d); });
    } else {
      build(u, d);
    }
  }

  boot();
})();
