/* ==========================================================
   إعدادات المشروع
   ==========================================================
   ملاحظة: إعدادات Firebase دي مش سر.
   أي حد يفتح الموقع بيشوفها، وده طبيعي ومش مشكلة.
   الحماية الحقيقية في Security Rules على Firestore.
   الممنوع: أي مفتاح سري (API Secret أو Service Account) يتحط هنا.
   ========================================================== */

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBhaC9J3taDLXt4YO9cVAxGBSrzoGUIn_g",
  authDomain: "one-piece-store-1.firebaseapp.com",
  projectId: "one-piece-store-1",
  storageBucket: "one-piece-store-1.firebasestorage.app",
  messagingSenderId: "410785321576",
  appId: "1:410785321576:web:59e2dc21dcef33b046a1dd",
  measurementId: "G-4HZEF1G70G"
};

/* Cloudinary: رفع الصور من المتصفح
   cloudName: اسم الحساب
   uploadPreset: بريست غير موقّع، مقيّد بصور فقط وحد أقصى للحجم وفولدر ثابت
   البريست ده بيبان في الكود، عشان كده لازم يكون مقيّد من لوحة Cloudinary. */
const CLOUDINARY_CONFIG = {
  cloudName: "PUT_CLOUD_NAME",
  uploadPreset: "PUT_UNSIGNED_PRESET",
  folder: "proofs"
};

/* بيانات المتجر */
const STORE_CONFIG = {
  name: "ONE PIECE STORE",
  currency: "ج.م",
  supportWhatsapp: ""
};

/* حالات الطلب: نفس الأسماء اللي في قاعدة البيانات بالظبط */
const ORDER_STATUS = {
  PENDING: "pending",
  PAID: "paid",
  DELIVERED: "delivered",
  REJECTED: "rejected"
};

const ORDER_STATUS_LABELS = {
  pending: "بانتظار المراجعة",
  paid: "تم الدفع",
  delivered: "تم التسليم",
  rejected: "مرفوض"
};
