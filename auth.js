/* auth.js — الدخول بجوجل أو بالبريد، إنشاء حساب، خروج
   نسخة 4: بتحفظ بيانات المستخدم في Firestore في مجموعة users */

(function () {
  "use strict";
  firebase.initializeApp(FIREBASE_CONFIG);
  const auth = firebase.auth();
  const db = firebase.firestore();
  const $ = function (id) { return document.getElementById(id); };
  const authCard = $("authCard");
  const profileCard = $("profileCard");
  const tabLogin = $("tabLogin");
  const tabSignup = $("tabSignup");
  const loginForm = $("loginForm");
  const signupForm = $("signupForm");
  const loginMsg = $("loginMsg");
  const signupMsg = $("signupMsg");

  const ERRORS = {
    "auth/invalid-email": "البريد مش صحيح.",
    "auth/missing-email": "اكتب البريد الإلكتروني.",
    "auth/invalid-credential": "البريد أو كلمة المرور غلط.",
    "auth/wrong-password": "كلمة المرور غلط.",
    "auth/user-not-found": "مفيش حساب بالبريد ده.",
    "auth/email-already-in-use": "البريد ده مستخدم بالفعل. جرّب تسجيل الدخول.",
    "auth/weak-password": "كلمة المرور قصيرة، خليها 6 حروف على الأقل.",
    "auth/network-request-failed": "في مشكلة في الاتصال بالنت.",
    "auth/too-many-requests": "محاولات كتير، استنى شوية وجرب تاني.",
    "auth/operation-not-allowed": "تسجيل الدخول بالبريد مش مفعّل في Firebase. فعّله من Authentication ← Sign-in method.",
    "auth/unauthorized-domain": "الدومين ده مش مسموح في Firebase.",
    "auth/invalid-api-key": "مفتاح API غلط في config.js.",
    "auth/api-key-not-valid": "مفتاح API غلط في config.js.",
    "auth/configuration-not-found": "إعدادات Auth مش مظبوطة في Firebase.",
    "auth/internal-error": "خطأ داخلي من Firebase، جرب تاني.",
    "auth/popup-closed-by-user": "قفلت نافذة جوجل قبل ما تخلص.",
    "auth/popup-blocked": "المتصفح منع نافذة جوجل، اسمح بالنوافذ المنبثقة.",
    "auth/cancelled-popup-request": "اتلغى طلب جوجل، جرب تاني.",
    "auth/account-exists-with-different-credential": "البريد ده مسجّل بطريقة دخول تانية.",
    "auth/requires-recent-login": "لازم تسجل دخول تاني عشان العملية دي."
  };

  function showMsg(el, text, type) {
    el.textContent = text;
    el.className = "form-msg" + (type ? " " + type : "");
  }

  function explain(err) {
    const code = (err && err.code) ? err.code : "unknown";
    return ERRORS[code] || ("خطأ: " + code);
  }

  /* ---------- حفظ المستخدم في Firestore ----------
     بتتعمل مرة واحدة عند أول دخول، وبعدها بتحدّث آخر دخول بس. */
  function ensureUserDoc(user, explicitName) {
    if (!user) return Promise.resolve();
    const ref = db.collection("users").doc(user.uid);
    return ref.get().then(function (snap) {
      const data = {
        name: explicitName || user.displayName || (snap.exists ? (snap.data().name || "") : ""),
        email: user.email || "",
        lastLogin: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (!snap.exists) {
        data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      }
      return ref.set(data, { merge: true });
    }).catch(function (err) {
      console.warn("users doc:", err.code || err.message);
    });
  }

  function setTab(which) {
    const isLogin = which === "login";
    tabLogin.classList.toggle("is-active", isLogin);
    tabSignup.classList.toggle("is-active", !isLogin);
    loginForm.classList.toggle("is-hidden", !isLogin);
    signupForm.classList.toggle("is-hidden", isLogin);
  }

  tabLogin.addEventListener("click", function () { setTab("login"); });
  tabSignup.addEventListener("click", function () { setTab("signup"); });

  /* الدخول بجوجل */
  $("googleBtn").addEventListener("click", function () {
    setTab("login");
    showMsg(loginMsg, "بنسجّل دخولك...", "");
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch(function (err) {
      showMsg(loginMsg, explain(err), "is-error");
    });
  });

  /* الدخول بالبريد */
  loginForm.addEventListener("submit", function (e) {
    e.preventDefault();
    const email = $("loginEmail").value.trim();
    const pass = $("loginPassword").value;
    const btn = loginForm.querySelector("button[type=submit]");
    if (!email || !pass) {
      showMsg(loginMsg, "اكتب البريد وكلمة المرور.", "is-error");
      return;
    }
    btn.disabled = true;
    showMsg(loginMsg, "بنسجّل دخولك...", "");
    auth.signInWithEmailAndPassword(email, pass)
      .catch(function (err) {
        showMsg(loginMsg, explain(err), "is-error");
      })
      .finally(function () { btn.disabled = false; });
  });

  /* إنشاء حساب */
  signupForm.addEventListener("submit", function (e) {
    e.preventDefault();
    const name = $("signupName").value.trim();
    const email = $("signupEmail").value.trim();
    const pass = $("signupPassword").value;
    const btn = signupForm.querySelector("button[type=submit]");
    if (!name || !email || !pass) {
      showMsg(signupMsg, "كمّل كل الحقول.", "is-error");
      return;
    }
    btn.disabled = true;
    showMsg(signupMsg, "بننشئ حسابك...", "");
    auth.createUserWithEmailAndPassword(email, pass)
      .then(function (cred) {
        return cred.user.updateProfile({ displayName: name })
          .then(function () { return ensureUserDoc(cred.user, name); });
      })
      .catch(function (err) {
        showMsg(signupMsg, explain(err), "is-error");
      })
      .finally(function () { btn.disabled = false; });
  });

  $("logoutBtn").addEventListener("click", function () { auth.signOut(); });

  auth.onAuthStateChanged(function (user) {
    if (user) {
      ensureUserDoc(user);
      const name = user.displayName || (user.email || "").split("@")[0];
      $("profileName").textContent = name;
      $("profileEmail").textContent = user.email || "";
      $("avatar").textContent = name.charAt(0).toUpperCase();
      authCard.classList.add("is-hidden");
      profileCard.classList.remove("is-hidden");
    } else {
      profileCard.classList.add("is-hidden");
      authCard.classList.remove("is-hidden");
      loginForm.reset();
      signupForm.reset();
      showMsg(loginMsg, "", "");
      showMsg(signupMsg, "", "");
      setTab("login");
    }
  });
})();
