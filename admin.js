/* ==========================================================
   admin.js — لوحة التحكم
   صفحة الألعاب (كروت) ← دوس على لعبة ← صفحتها لوحدها
   ========================================================== */

(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var gate = $("gate");
  var denied = $("denied");
  var panel = $("panel");
  var gamesView = $("gamesView");
  var gameView = $("gameView");
  var gamesList = $("gamesList");
  var pkgList = $("pkgList");
  var gameHero = $("gameHero");
  var gameModal = $("gameModal");
  var pkgModal = $("pkgModal");
  var gameMsg = $("gameMsg");
  var pkgMsg = $("pkgMsg");

  var currentGame = null;
  var pkgWatcher = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- 0) أي مشكلة تبان على الشاشة، مش تفضل الصفحة واقفة ---------- */
  function gateError(text) {
    if (!gate) return;
    gate.classList.remove("is-hidden");
    gate.innerHTML =
      '<p style="margin:0 0 16px;font-weight:700;color:#FFB4B4;line-height:1.9">' +
      esc(text) +
      "</p>";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-gold btn-sm";
    b.textContent = "حاول تاني";
    b.addEventListener("click", function () { location.reload(); });
    gate.appendChild(b);
  }

  window.addEventListener("error", function (e) {
    if (panel && !panel.classList.contains("is-hidden")) return;
    gateError("خطأ في الصفحة: " + (e.message || "غير معروف"));
  });

  if (typeof firebase === "undefined" || !firebase.initializeApp) {
    gateError("مكتبة Firebase مش محمّلة. اتأكد من النت واعمل ريفريش.");
    return;
  }
  if (typeof firebase.firestore !== "function") {
    gateError("مكتبة Firestore مش محمّلة. اعمل ريفريش وجرب تاني.");
    return;
  }

  /* ---------- 0.5) تأكد إن admin.html متطابق مع admin.js ---------- */
  var REQUIRED = ["gate","denied","panel","gamesView","gameView","gamesList","pkgList","gameHero","gameModal","pkgModal","gameMsg","pkgMsg","logoutBtn","backBtn","addGameBtn","cancelGame","gameModalX","gameForm","gameId","gName","gImage","gDesc","gSort","gActive","gameModalTitle","addPkgBtn","cancelPkg","pkgModalX","pkgForm","pkgId","pName","pAmount","pPrice","pSort","pActive","pkgModalTitle","adminWho"];
  var missing = REQUIRED.filter(function (id) { return !$(id); });
  if (missing.length) {
    gateError("ملف admin.html مش متطابق مع admin.js. العناصر الناقصة: " + missing.join("، ") + ". استبدل admin.html كمان بالنسخة اللي معايا.");
    return;
  }

  if (!firebase.apps || !firebase.apps.length) {
    firebase.initializeApp(FIREBASE_CONFIG);
  }
  var auth = firebase.auth();
  var db = firebase.firestore();

  function msg(el, text, ok) {
    el.textContent = text;
    el.className = "form-msg " + (ok ? "is-ok" : "is-error");
  }
  function clearMsg(el) { el.textContent = ""; el.className = "form-msg"; }

  function openModal(m) { m.classList.remove("is-hidden"); document.body.style.overflow = "hidden"; }
  function closeModal(m) { m.classList.add("is-hidden"); document.body.style.overflow = ""; }
  [gameModal, pkgModal].forEach(function (m) {
    m.addEventListener("click", function (e) { if (e.target === m) closeModal(m); });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeModal(gameModal); closeModal(pkgModal); }
  });

  /* ---------- 1) الحماية ---------- */
  var gateDone = false;
  var gateTimer = null;

  function stopTimer() {
    if (gateTimer) { clearTimeout(gateTimer); gateTimer = null; }
  }

  function showDenied() {
    gate.classList.add("is-hidden");
    denied.classList.remove("is-hidden");
  }

  function showPanel(user) {
    $("adminWho").textContent = user.email || user.uid;
    gate.classList.add("is-hidden");
    panel.classList.remove("is-hidden");
    watchGames();
  }

  function finish(user, isAdmin) {
    if (gateDone) return;
    gateDone = true;
    stopTimer();
    if (isAdmin) { showPanel(user); } else { showDenied(); }
  }

  /* نفس فحص زرار الأدمن في الهيدر: نسأل Firestore REST مباشرة */
  function restAdminCheck(user) {
    return user.getIdToken().then(function (token) {
      var url = "https://firestore.googleapis.com/v1/projects/" +
        encodeURIComponent(FIREBASE_CONFIG.projectId) +
        "/databases/(default)/documents/admins/" + encodeURIComponent(user.uid);
      return fetch(url, { headers: { Authorization: "Bearer " + token } });
    }).then(function (res) { return !!res && res.ok; });
  }

  auth.onAuthStateChanged(function (user) {
    if (!user) { location.replace("account.html"); return; }
    if (gateDone) return;

    db.collection("admins").doc(user.uid).get()
      .then(function (snap) { finish(user, snap.exists); })
      .catch(function (err) {
        /* لو الـSDK فشل، بنجرب REST قبل ما نقول مرفوض */
        restAdminCheck(user)
          .then(function (ok) { finish(user, ok); })
          .catch(function () {
            if (gateDone) return;
            gateDone = true;
            stopTimer();
            gateError("مش قادر أتأكد من صلاحيتك (" + (err.code || err.message || "خطأ") + "). اتأكد من النت وحاول تاني.");
          });
      });
  });

  /* لو الفحص علّق، منستناش للأبد */
  gateTimer = setTimeout(function () {
    if (gateDone) return;
    var u = auth.currentUser;
    if (!u) {
      gateDone = true;
      gateError("الصفحة مش عارفة تعرف حسابك. اعمل خروج وادخل تاني.");
      return;
    }
    restAdminCheck(u)
      .then(function (ok) { finish(u, ok); })
      .catch(function () {
        if (gateDone) return;
        gateDone = true;
        gateError("الصفحة واقفة بتأكد من صلاحيتك ومش بتوصل لـ Firestore. اتأكد من النت وحاول تاني.");
      });
  }, 10000);

  $("logoutBtn").addEventListener("click", function () { auth.signOut(); });

  /* ---------- 2) الألعاب ---------- */
  function watchGames() {
    db.collection("games").onSnapshot(function (snap) {
      var rows = [];
      snap.forEach(function (doc) {
        var d = doc.data() || {};
        rows.push({
          id: doc.id,
          name: d.name || "",
          desc: d.desc || "",
          image: d.image || "",
          sort: Number(d.sort) || 0,
          active: d.active !== false
        });
      });
      rows.sort(function (a, b) {
        return (a.sort - b.sort) || String(a.name).localeCompare(String(b.name));
      });
      renderGames(rows);
      if (currentGame) {
        var fresh = rows.filter(function (r) { return r.id === currentGame.id; })[0];
        if (fresh) { currentGame = fresh; renderHero(); }
      }
    }, function (err) {
      gamesList.innerHTML = '<p class="empty">مشكلة في القراءة: ' + esc(err.code || err.message) + "</p>";
    });
  }

  function ring(img, name) {
    return '<div class="gc-ring">' +
      (img
        ? '<img src="' + esc(img) + '" alt="">'
        : '<div class="gc-inner">' + esc((name || "?").charAt(0).toUpperCase()) + "</div>") +
      "</div>";
  }

  function renderGames(rows) {
    if (!rows.length) {
      gamesList.innerHTML = '<p class="empty">مفيش ألعاب لسه. اضغط "+ لعبة جديدة".</p>';
      return;
    }
    gamesList.innerHTML = "";
    rows.forEach(function (g) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "game-card" + (g.active ? "" : " is-off");
      card.innerHTML = ring(g.image, g.name) +
        '<span class="gc-name">' + esc(g.name || "بدون اسم") + "</span>";
      card.addEventListener("click", function () { openGame(g); });
      gamesList.appendChild(card);
    });
  }

  /* ---------- 3) صفحة اللعبة ---------- */
  function openGame(g) {
    currentGame = g;
    renderHero();
    gamesView.classList.add("is-hidden");
    gameView.classList.remove("is-hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (pkgWatcher) { pkgWatcher(); pkgWatcher = null; }
    watchPackages(g.id);
  }

  function goBack() {
    if (pkgWatcher) { pkgWatcher(); pkgWatcher = null; }
    currentGame = null;
    gameView.classList.add("is-hidden");
    gamesView.classList.remove("is-hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  $("backBtn").addEventListener("click", goBack);

  function renderHero() {
    var g = currentGame;
    if (!g) return;
    gameHero.innerHTML =
      '<div class="hero-ring">' +
        (g.image
          ? '<img src="' + esc(g.image) + '" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;background:#070D15">'
          : '<div class="gc-inner" style="width:100%;height:100%;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#070D15;font-size:32px;font-weight:900;color:var(--gold)">' + esc((g.name || "?").charAt(0).toUpperCase()) + "</div>") +
      "</div>" +
      '<div class="hero-info">' +
        "<h2>" + esc(g.name || "بدون اسم") + "</h2>" +
        "<p>" + esc(g.desc || "بدون وصف") + "</p>" +
        (g.active ? '<span class="pill on">مفعّلة</span>' : '<span class="pill off">موقوفة</span>') +
      "</div>" +
      '<div class="hero-actions">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-act="edit">تعديل اللعبة</button>' +
        '<button class="btn btn-danger btn-sm" type="button" data-act="del">حذف اللعبة</button>' +
      "</div>";

    gameHero.querySelector('[data-act="edit"]').addEventListener("click", function () { editGame(currentGame); });
    gameHero.querySelector('[data-act="del"]').addEventListener("click", function () { deleteGame(currentGame); });
  }

  /* ---------- 4) فورم اللعبة ---------- */
  function resetGameForm() {
    $("gameId").value = "";
    $("gName").value = "";
    $("gImage").value = "";
    $("gDesc").value = "";
    $("gSort").value = "0";
    $("gActive").checked = true;
    clearMsg(gameMsg);
  }

  function editGame(g) {
    $("gameId").value = g.id;
    $("gName").value = g.name;
    $("gImage").value = g.image;
    $("gDesc").value = g.desc;
    $("gSort").value = String(g.sort);
    $("gActive").checked = g.active;
    clearMsg(gameMsg);
    $("gameModalTitle").textContent = "تعديل اللعبة";
    openModal(gameModal);
  }

  $("addGameBtn").addEventListener("click", function () {
    resetGameForm();
    $("gameModalTitle").textContent = "لعبة جديدة";
    openModal(gameModal);
  });
  $("cancelGame").addEventListener("click", function () { closeModal(gameModal); });
  $("gameModalX").addEventListener("click", function () { closeModal(gameModal); });

  $("gameForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("gName").value.trim();
    if (!name) { msg(gameMsg, "اكتب اسم اللعبة.", false); return; }

    var data = {
      name: name,
      desc: $("gDesc").value.trim(),
      image: $("gImage").value.trim(),
      sort: Number($("gSort").value) || 0,
      active: $("gActive").checked
    };
    var id = $("gameId").value;
    var btn = $("gameForm").querySelector('button[type="submit"]');
    btn.disabled = true;

    var p = id
      ? db.collection("games").doc(id).update(data)
      : db.collection("games").add(Object.assign({}, data, {
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        }));

    p.then(function () {
      msg(gameMsg, id ? "اتعدّلت." : "اتضافت.", true);
      setTimeout(function () { closeModal(gameModal); resetGameForm(); }, 600);
    }).catch(function (err) {
      msg(gameMsg, "مشكلة: " + (err.code || err.message), false);
    }).finally(function () { btn.disabled = false; });
  });

  function deleteGame(g) {
    if (!g) return;
    if (!confirm('تحذف "' + g.name + '" وكل باقاتها؟ مفيش رجوع.')) return;
    var ref = db.collection("games").doc(g.id);
    ref.collection("packages").get()
      .then(function (snap) {
        var batch = db.batch();
        snap.forEach(function (doc) { batch.delete(doc.ref); });
        batch.delete(ref);
        return batch.commit();
      })
      .then(function () { goBack(); })
      .catch(function (err) { alert("مشكلة في الحذف: " + (err.code || err.message)); });
  }

  /* ---------- 5) الباقات ---------- */
  function watchPackages(gameId) {
    pkgWatcher = db.collection("games").doc(gameId).collection("packages")
      .onSnapshot(function (snap) {
        var rows = [];
        snap.forEach(function (doc) {
          var d = doc.data() || {};
          rows.push({
            id: doc.id,
            name: d.name || "",
            amount: Number(d.amount) || 0,
            priceEGP: Number(d.priceEGP) || 0,
            sort: Number(d.sort) || 0,
            active: d.active !== false
          });
        });
        rows.sort(function (a, b) {
          return (a.sort - b.sort) || (a.priceEGP - b.priceEGP);
        });
        renderPackages(rows);
      }, function (err) {
        pkgList.innerHTML = '<p class="empty">مشكلة في القراءة: ' + esc(err.code || err.message) + "</p>";
      });
  }

  function renderPackages(rows) {
    if (!rows.length) {
      pkgList.innerHTML = '<p class="empty">مفيش باقات لسه. اضغط "+ باقة".</p>';
      return;
    }
    pkgList.innerHTML = "";
    rows.forEach(function (p) {
      var el = document.createElement("article");
      el.className = "tile" + (p.active ? "" : " is-off");
      el.innerHTML =
        '<div class="tile-top">' +
          '<div class="tile-ph">' + esc(p.amount || "0") + "</div>" +
          '<div class="tile-meta">' +
            '<span class="tile-name">' + esc(p.name || "بدون اسم") + "</span>" +
            '<span class="tile-desc">' + esc(p.priceEGP) + " ج.م</span>" +
          "</div>" +
        "</div>" +
        '<div class="tile-foot">' +
          (p.active ? '<span class="pill on">مفعّلة</span>' : '<span class="pill off">موقوفة</span>') +
          '<div class="tile-actions">' +
            '<button class="btn btn-ghost btn-xs" type="button" data-act="edit">تعديل</button>' +
            '<button class="btn btn-danger btn-xs" type="button" data-act="del">حذف</button>' +
          "</div>" +
        "</div>";

      el.querySelector('[data-act="edit"]').addEventListener("click", function () { editPkg(p); });
      el.querySelector('[data-act="del"]').addEventListener("click", function () { deletePkg(p); });
      pkgList.appendChild(el);
    });
  }

  function resetPkgForm() {
    $("pkgId").value = "";
    $("pName").value = "";
    $("pAmount").value = "0";
    $("pPrice").value = "";
    $("pSort").value = "0";
    $("pActive").checked = true;
    clearMsg(pkgMsg);
  }

  function editPkg(p) {
    $("pkgId").value = p.id;
    $("pName").value = p.name;
    $("pAmount").value = String(p.amount);
    $("pPrice").value = String(p.priceEGP);
    $("pSort").value = String(p.sort);
    $("pActive").checked = p.active;
    clearMsg(pkgMsg);
    $("pkgModalTitle").textContent = "تعديل الباقة";
    openModal(pkgModal);
  }

  $("addPkgBtn").addEventListener("click", function () {
    if (!currentGame) return;
    resetPkgForm();
    $("pkgModalTitle").textContent = "باقة جديدة";
    openModal(pkgModal);
  });
  $("cancelPkg").addEventListener("click", function () { closeModal(pkgModal); });
  $("pkgModalX").addEventListener("click", function () { closeModal(pkgModal); });

  $("pkgForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!currentGame) return;

    var name = $("pName").value.trim();
    var price = Number($("pPrice").value);
    if (!name) { msg(pkgMsg, "اكتب اسم الباقة.", false); return; }
    if (!price || price <= 0) { msg(pkgMsg, "اكتب سعر صحيح.", false); return; }

    var data = {
      name: name,
      amount: Number($("pAmount").value) || 0,
      priceEGP: price,
      sort: Number($("pSort").value) || 0,
      active: $("pActive").checked
    };
    var id = $("pkgId").value;
    var col = db.collection("games").doc(currentGame.id).collection("packages");
    var btn = $("pkgForm").querySelector('button[type="submit"]');
    btn.disabled = true;

    var p = id ? col.doc(id).update(data) : col.add(data);

    p.then(function () {
      msg(pkgMsg, id ? "اتعدّلت." : "اتضافت.", true);
      setTimeout(function () { closeModal(pkgModal); resetPkgForm(); }, 600);
    }).catch(function (err) {
      msg(pkgMsg, "مشكلة: " + (err.code || err.message), false);
    }).finally(function () { btn.disabled = false; });
  });

  function deletePkg(p) {
    if (!currentGame) return;
    if (!confirm('تحذف باقة "' + p.name + '"؟')) return;
    db.collection("games").doc(currentGame.id).collection("packages").doc(p.id).delete()
      .catch(function (err) { alert("مشكلة في الحذف: " + (err.code || err.message)); });
  }

  /* ---------- 6) سنة الفوتر ---------- */
  var yearEl = $("year");
  if (yearEl) { yearEl.textContent = new Date().getFullYear(); }

})();
