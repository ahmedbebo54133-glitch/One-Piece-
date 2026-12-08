/* header-auth.js — صورة الحساب في الهيدر بعد الدخول
   + زرار "لوحة الأدمن" لو المستخدم أدمن
   محتاج config.js قبله. */

(function () {
  "use strict";
  if (typeof firebase === "undefined" || typeof FIREBASE_CONFIG === "undefined") return;

  if (!firebase.apps || !firebase.apps.length) {
    firebase.initializeApp(FIREBASE_CONFIG);
  }
  const auth = firebase.auth();

  const loginBtn = document.getElementById("hdrLogin");
  const userBtn = document.getElementById("hdrUser");
  const img = document.getElementById("hdrUserImg");
  const letter = document.getElementById("hdrUserLetter");
  if (!loginBtn || !userBtn) return;

  /* زرار لوحة الأدمن — بيتعمل من هنا عشان مفيش داعي نعدّل index.html */
  const adminBtn = document.createElement("a");
  adminBtn.className = "btn btn-ghost btn-sm is-hidden";
  adminBtn.id = "hdrAdmin";
  adminBtn.href = "admin.html";
  adminBtn.textContent = "لوحة الأدمن";
  userBtn.parentNode.insertBefore(adminBtn, userBtn);

  function setAdmin(on) {
    adminBtn.classList.toggle("is-hidden", !on);
  }

  /* بنسأل Firestore مباشرة: هل المستخدم ده عنده مستند في admins؟ */
  function checkAdmin(user) {
    setAdmin(false);
    if (!user) return;
    user.getIdToken().then(function (token) {
      const url = "https://firestore.googleapis.com/v1/projects/" +
        encodeURIComponent(FIREBASE_CONFIG.projectId) +
        "/databases/(default)/documents/admins/" + encodeURIComponent(user.uid);
      return fetch(url, { headers: { Authorization: "Bearer " + token } });
    }).then(function (res) {
      setAdmin(!!res && res.ok);
    }).catch(function () {
      setAdmin(false);
    });
  }

  auth.onAuthStateChanged(function (user) {
    if (!user) {
      userBtn.classList.add("is-hidden");
      loginBtn.classList.remove("is-hidden");
      setAdmin(false);
      return;
    }

    const name = user.displayName || (user.email || "").split("@")[0] || "";
    function paint(photo) {
      if (photo) {
        img.src = photo;
        img.alt = name;
        img.classList.remove("is-hidden");
        letter.classList.add("is-hidden");
      } else {
        letter.textContent = name.charAt(0).toUpperCase() || "؟";
        letter.classList.remove("is-hidden");
        img.classList.add("is-hidden");
      }
    }
    paint(user.photoURL || "");
    firebase.firestore().collection("users").doc(user.uid).get().then(function (snap) {
      const d = snap.exists ? (snap.data() || {}) : {};
      paint(d.photo || user.photoURL || "");
    }).catch(function () {});

    loginBtn.classList.add("is-hidden");
    userBtn.classList.remove("is-hidden");
    checkAdmin(user);
  });
})();
