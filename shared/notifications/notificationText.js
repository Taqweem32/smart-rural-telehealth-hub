// Phase 7A. Text for in-app notifications, by event type. The server stores
// only the type and a few names/times; the reader's language is applied here.

const titles = {
  "appointment-approved": "Visit approved. You can now complete payment.",
  "appointment-reminder": "Upcoming visit",
  "visit-record-ready": "Your doctor added notes for your visit",
  "lab-report-ready": "Your lab report is ready",
  "lab-order-cancelled": "The laboratory cancelled your test booking",
  "pharmacy-prescription-approved": "The pharmacy approved your prescription",
  "pharmacy-prescription-rejected": "The pharmacy did not accept your prescription",
  "pharmacy-order-ready": "Your medicines are ready for pickup",
  "pharmacy-order-out-for-delivery": "Your medicines are on the way",
  "pharmacy-order-cancelled": "The pharmacy cancelled your order",
  "appointment-requested": "New appointment booked",
  "appointment-cancelled-by-patient": "A patient cancelled a visit",
  "appointment-rescheduled-by-patient": "A patient moved a visit to a new time",
  "records-shared": "A patient shared earlier visit records with you",
  "forum-question-answered": "A doctor answered your health question",
};

export const notificationTitle = (item) => {
  if (item.type === "payment-received") {
    return item.params?.test === "yes"
      ? "Test payment recorded. No money was charged."
      : "Payment received";
  }
  if (item.type === "appointment-cancelled") {
    return item.params?.by === "admin"
      ? "Your visit was cancelled by the clinic team"
      : "Your visit was cancelled by the doctor";
  }
  return titles[item.type] || "Update";
};

export const notificationUrdu = {
  "Visit approved. You can now complete payment.": "ملاقات منظور ہو گئی۔ اب آپ ادائیگی کر سکتے ہیں۔",
  "Upcoming visit": "آنے والی ملاقات",
  "Your doctor added notes for your visit": "ڈاکٹر نے آپ کی ملاقات کے نوٹس شامل کر دیے",
  "Your lab report is ready": "آپ کی لیب رپورٹ تیار ہے",
  "The laboratory cancelled your test booking": "لیبارٹری نے آپ کی ٹیسٹ بکنگ منسوخ کر دی",
  "The pharmacy approved your prescription": "فارمیسی نے آپ کا نسخہ منظور کر لیا",
  "The pharmacy did not accept your prescription": "فارمیسی نے آپ کا نسخہ قبول نہیں کیا",
  "Your medicines are ready for pickup": "آپ کی دوائیں لینے کے لیے تیار ہیں",
  "Your medicines are on the way": "آپ کی دوائیں راستے میں ہیں",
  "The pharmacy cancelled your order": "فارمیسی نے آپ کا آرڈر منسوخ کر دیا",
  "New appointment booked": "نئی اپائنٹمنٹ بُک ہوئی",
  "A patient cancelled a visit": "ایک مریض نے ملاقات منسوخ کر دی",
  "A patient moved a visit to a new time": "ایک مریض نے ملاقات کا وقت تبدیل کر دیا",
  "A patient shared earlier visit records with you": "ایک مریض نے اپنی پچھلی ملاقاتوں کے ریکارڈ آپ کے ساتھ شیئر کیے",
  "A doctor answered your health question": "ایک ڈاکٹر نے آپ کے صحت کے سوال کا جواب دیا",
  "Your visit was cancelled by the clinic team": "کلینک ٹیم نے آپ کی ملاقات منسوخ کر دی",
  "Your visit was cancelled by the doctor": "ڈاکٹر نے آپ کی ملاقات منسوخ کر دی",
  "Update": "اپ ڈیٹ",
  "Payment received": "ادائیگی موصول ہو گئی",
  "Test payment recorded. No money was charged.": "آزمائشی ادائیگی درج ہوئی۔ کوئی رقم نہیں کاٹی گئی۔",
  "Notifications": "اطلاعات",
  "Open notifications": "اطلاعات کھولیں",
  "Close notifications": "اطلاعات بند کریں",
  "Mark all as read": "سب کو پڑھا ہوا نشان زد کریں",
  "No notifications yet.": "ابھی کوئی اطلاع نہیں۔",
  "Load more": "مزید دکھائیں",
  "Loading...": "لوڈ ہو رہا ہے...",
  "unread": "غیر پڑھی",
  "For": "برائے",
  "Notifications appear here in the app. SMS and email are not connected yet.":
    "اطلاعات یہاں ایپ میں دکھائی دیتی ہیں۔ SMS اور ای میل ابھی منسلک نہیں ہیں۔",
  "Could not load notifications.": "اطلاعات لوڈ نہیں ہو سکیں۔",
};
