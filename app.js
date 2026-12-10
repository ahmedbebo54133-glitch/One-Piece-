/* ============================================
   سكربت الصفحة الرئيسية
   ============================================ */

(function () {
  "use strict";

  /* قائمة الموبايل */
  const navToggle = document.getElementById("navToggle");
  const mainNav = document.getElementById("nav");

  if (navToggle && mainNav) {
    navToggle.addEventListener("click", function () {
      const isOpen = mainNav.classList.toggle("is-open");
      navToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });

    mainNav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        mainNav.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* سنة الفوتر */
  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }
})();
/* deploy trigger 2026-12-10T15:08:50.872Z */
