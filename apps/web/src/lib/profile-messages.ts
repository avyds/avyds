import type { PaymentStatus, SubscriptionStatus } from "./contracts";

export const profileMessages = {
  profileTitle: "حساب کاربری",
  profileEyebrow: "پروفایل و امنیت",
  profileLead:
    "مشخصات، امنیت، اشتراک، پرداخت‌ها و کلیدهای API حساب خود را در یک جا مدیریت کنید.",

  tabProfile: "مشخصات",
  tabSecurity: "امنیت",
  tabSubscription: "اشتراک",
  tabPayments: "پرداخت‌ها",
  tabApiKeys: "کلیدهای API",

  profileDetailsTitle: "مشخصات حساب",
  profileDetailsLead: "نام نمایشی خود را ویرایش کنید. ایمیل حساب از این بخش قابل تغییر نیست.",
  displayName: "نام نمایشی",
  displayNameHint: "اختیاری؛ حداکثر ۸۰ کاراکتر",
  displayNameTooLong: "نام نمایشی حداکثر ۸۰ کاراکتر است.",
  profileSave: "ذخیره تغییرات",
  profileSaving: "در حال ذخیره...",
  profileSaved: "مشخصات با موفقیت ذخیره شد.",
  profileSaveError: "ذخیره مشخصات ممکن نشد. دوباره تلاش کنید.",
  emailReadonlyNote:
    "ایمیل حساب قابل ویرایش نیست. برای تغییر آن، از بخش امنیت درخواست تغییر ایمیل بدهید.",
  memberSince: "عضو از",
  emailVerifiedBadge: "ایمیل تأیید شده",
  emailUnverifiedBadge: "ایمیل تأیید نشده",
  emailVerifyLink: "تأیید ایمیل",
  currentPlanTitle: "پلن فعلی",
  currentPlanEmpty: "پلنی برای نمایش نیست.",
  currentPlanLoadError: "دریافت پلن فعلی ممکن نشد.",
  managePlans: "مدیریت پلن‌ها",

  securityTitle: "امنیت حساب",
  securityLead:
    "رمز عبور، ایمیل و نشست‌های فعال خود را مدیریت کنید و در صورت نیاز حساب را حذف کنید.",

  changePasswordTitle: "تغییر رمز عبور",
  changePasswordLead:
    "پس از تغییر رمز، سایر نشست‌های شما بسته می‌شوند و همین دستگاه فعال می‌ماند.",
  currentPassword: "رمز عبور فعلی",
  newPassword: "رمز عبور جدید",
  confirmPassword: "تکرار رمز عبور جدید",
  passwordMismatch: "تکرار رمز عبور با رمز جدید یکسان نیست.",
  passwordChangeSubmit: "تغییر رمز عبور",
  passwordChanging: "در حال تغییر...",
  passwordChanged: "رمز عبور تغییر کرد. سایر نشست‌ها بسته شدند.",
  passwordChangeWrongCurrent: "رمز عبور فعلی درست نیست.",
  passwordChangeError: "تغییر رمز عبور ممکن نشد. دوباره تلاش کنید.",

  emailVerificationTitle: "تأیید ایمیل",
  emailVerifiedDescription: "ایمیل شما تأیید شده است.",
  emailUnverifiedDescription:
    "ایمیل شما هنوز تأیید نشده است. برای امنیت بیشتر، لینک تأیید را دوباره بفرستید.",
  resendVerification: "ارسال دوباره لینک تأیید",
  resendingVerification: "در حال ارسال...",
  verificationSent: "لینک تأیید ارسال شد.",
  resendVerificationError: "ارسال لینک تأیید ممکن نشد. دوباره تلاش کنید.",

  emailChangeTitle: "تغییر ایمیل",
  emailChangeLead:
    "برای تغییر ایمیل، رمز عبور فعلی و نشانی جدید را وارد کنید. لینک تأیید به نشانی جدید ارسال می‌شود و تا تأیید آن، ایمیل فعلی تغییر نمی‌کند.",
  newEmail: "ایمیل جدید",
  emailChangeSubmit: "درخواست تغییر ایمیل",
  emailChangePending: "در حال ارسال...",
  emailChangeSent:
    "لینک تأیید به ایمیل جدید ارسال شد. تا تأیید لینک، ایمیل فعلی تغییر نمی‌کند.",
  emailChangeConflict: "این ایمیل قبلاً برای حساب دیگری استفاده شده است.",
  emailChangeWrongPassword: "رمز عبور فعلی درست نیست.",
  emailChangeError: "درخواست تغییر ایمیل ممکن نشد. دوباره تلاش کنید.",
  emailSameError: "ایمیل جدید با ایمیل فعلی یکسان است.",

  sessionsTitle: "نشست‌های فعال",
  sessionsLead: "دستگاه‌هایی که با حساب شما وارد شده‌اند. نشست ناشناس را ببندید.",
  sessionsEmpty: "نشست فعالی برای نمایش نیست.",
  sessionsLoadError: "دریافت نشست‌ها ممکن نشد. دوباره تلاش کنید.",
  sessionCurrent: "نشست فعلی",
  sessionCreatedAt: "شروع",
  sessionLastUsedAt: "آخرین استفاده",
  sessionUnknownDevice: "دستگاه ناشناس",
  revokeSession: "بستن نشست",
  revokeSessionConfirm: "تأیید بستن نشست",
  sessionRevokeTitle: "بستن این نشست",
  sessionRevokeDescription:
    "این نشست بسته می‌شود و آن دستگاه برای ادامه باید دوباره وارد شود. نشست بسته‌شده قابل بازگردانی نیست.",
  sessionRevoked: "نشست بسته شد.",
  sessionRevokeError: "بستن نشست ممکن نشد. دوباره تلاش کنید.",
  cancel: "انصراف",

  logoutAllTitle: "خروج از همه دستگاه‌ها",
  logoutAllLead:
    "همه نشست‌های فعال بسته می‌شوند و برای ادامه باید دوباره وارد شوید.",
  logoutAllConfirmDescription:
    "همه نشست‌های فعال، از جمله همین دستگاه، بسته می‌شوند و برای ادامه باید دوباره وارد شوید. این اقدام قابل بازگشت نیست.",
  logoutAll: "خروج از همه دستگاه‌ها",
  logoutAllConfirm: "تأیید خروج از همه دستگاه‌ها",
  logoutAllError: "خروج از همه دستگاه‌ها ممکن نشد. دوباره تلاش کنید.",

  deleteAccountTitle: "حذف حساب",
  deleteAccountLead:
    "درخواست حذف حساب، دسترسی شما را بلافاصله غیرفعال و همه نشست‌ها را می‌بندد. سوابق مالی حفظ می‌شود. برای تأیید، رمز عبور و عبارت DELETE را وارد کنید.",
  deleteConfirmationLabel: "برای تأیید، عبارت DELETE را وارد کنید",
  deleteConfirmationHint: "این عملیات بازگشت‌پذیر نیست مگر با پیگیری پشتیبانی.",
  deleteConfirmationError: "برای تأیید باید عبارت DELETE را وارد کنید.",
  deleteAccountSubmit: "ثبت درخواست حذف",
  deleteAccountPending: "در حال ثبت...",
  deleteAccountWrongPassword: "رمز عبور درست نیست.",
  deleteAccountError: "ثبت درخواست حذف ممکن نشد. دوباره تلاش کنید.",

  subscriptionTitle: "اشتراک و سهمیه",
  subscriptionLead:
    "پلن فعال، مصرف فعلی و تاریخچه اشتراک‌های حساب خود را ببینید.",
  subscriptionCurrentTitle: "اشتراک فعلی",
  subscriptionCurrentEmpty: "اشتراک فعالی برای نمایش نیست.",
  subscriptionHistoryTitle: "تاریخچه اشتراک",
  subscriptionHistoryTableLabel: "جدول تاریخچه اشتراک",
  subscriptionHistoryEmpty: "تاریخچه‌ای برای نمایش نیست.",
  subscriptionHistoryLoadError: "دریافت تاریخچه اشتراک ممکن نشد.",
  subscriptionLoadError: "دریافت اطلاعات اشتراک ممکن نشد. دوباره تلاش کنید.",
  subscriptionPeriod: "دوره",
  subscriptionRenew: "تمدید یا تغییر پلن",
  subscriptionUsageTitle: "مصرف فعلی",
  subscriptionUsageUnavailable: "اطلاعات مصرف فعلی در دسترس نیست.",
  subscriptionStatusActive: "فعال",
  subscriptionStatusPending: "در انتظار",
  subscriptionStatusCanceled: "لغو شده",
  subscriptionStatusExpired: "منقضی شده",

  paymentsTitle: "پرداخت‌ها",
  paymentsLead: "سابقه پرداخت‌ها و رسید هر تراکنش را ببینید.",
  paymentsTableCaption: "فهرست پرداخت‌های حساب",
  paymentsTableLabel: "جدول پرداخت‌ها",
  paymentsEmpty: "پرداختی برای نمایش نیست.",
  paymentsLoadError: "دریافت پرداخت‌ها ممکن نشد. دوباره تلاش کنید.",
  paymentsLoadMoreError: "دریافت صفحه بعد پرداخت‌ها ممکن نشد.",
  paymentPlan: "پلن",
  paymentAmount: "مبلغ",
  paymentStatus: "وضعیت",
  paymentCreatedAt: "زمان ایجاد",
  paymentPaidAt: "زمان پرداخت",
  paymentReceipt: "رسید",
  viewReceipt: "مشاهده رسید",
  loadMore: "نمایش بیشتر",
  loadingMore: "در حال بارگذاری...",
  paymentStatusPending: "در انتظار",
  paymentStatusPaid: "پرداخت شد",
  paymentStatusFailed: "ناموفق",
  paymentStatusCanceled: "لغو شد",
  paymentStatusRefunded: "بازپرداخت شد",

  receiptTitle: "رسید پرداخت",
  receiptLead: "جزئیات تراکنش انتخاب‌شده.",
  receiptBack: "بازگشت به پرداخت‌ها",
  receiptLoadError: "دریافت رسید ممکن نشد. دوباره تلاش کنید.",
  receiptNotFound:
    "این پرداخت پیدا نشد یا به حساب کاربری شما تعلق ندارد.",
  receiptRefId: "شماره پیگیری",
  receiptProvider: "درگاه پرداخت",
  receiptPaymentId: "شناسه پرداخت",

  apiKeysTitle: "کلیدهای API",
  apiKeysTableLabel: "جدول کلیدهای API",
  apiKeyCreatedCodeLabel: "کلید API ساخته‌شده",
  apiKeysLead:
    "برای اتصال ابزارهای خط فرمان یا سرویس‌ها، کلید API بسازید. کلید کامل فقط یک بار نمایش داده می‌شود.",
  apiKeyName: "نام کلید",
  apiKeyNameHint: "برای شناسایی کلید، یک نام کوتاه وارد کنید؛ حداکثر ۶۴ کاراکتر.",
  apiKeyNameRequired: "نام کلید را وارد کنید.",
  apiKeyNameTooLong: "نام کلید حداکثر ۶۴ کاراکتر است.",
  apiKeyCreate: "ساخت کلید",
  apiKeyCreating: "در حال ساخت...",
  apiKeyCreateError: "ساخت کلید API ممکن نشد. دوباره تلاش کنید.",
  apiKeyOnceTitle: "کلید جدید شما",
  apiKeyOnceWarning:
    "این کلید فقط یک بار نمایش داده می‌شود. آن را در جای امن ذخیره کنید؛ پس از بستن این پیام دیگر قابل مشاهده نیست.",
  apiKeyCopy: "کپی کلید",
  apiKeyCopied: "کپی شد",
  apiKeyCopyError: "کپی ممکن نشد؛ کلید را دستی انتخاب و کپی کنید.",
  apiKeyDismiss: "ذخیره کردم",
  apiKeysEmpty: "کلیدی برای نمایش نیست.",
  apiKeysLoadError: "دریافت کلیدهای API ممکن نشد. دوباره تلاش کنید.",
  apiKeysLoadMore: "نمایش کلیدهای بیشتر",
  apiKeysLoadingMore: "در حال دریافت...",
  apiKeyPrefix: "پیشوند",
  apiKeyCreatedAt: "زمان ساخت",
  apiKeyLastUsedAt: "آخرین استفاده",
  apiKeyNeverUsed: "هرگز استفاده نشده",
  apiKeyStatus: "وضعیت",
  apiKeyActive: "فعال",
  apiKeyRevoked: "لغو شده",
  apiKeyRevoke: "لغو کلید",
  apiKeyRevokeConfirm: "تأیید لغو",
  apiKeyRevokeTitle: "لغو این کلید API",
  apiKeyRevokeDescription:
    "این کلید API لغو می‌شود و سرویس‌هایی که با آن کار می‌کنند دسترسی خود را از دست می‌دهند. کلید لغوشده قابل بازگردانی نیست.",
  apiKeyRevokedMessage: "کلید API لغو شد.",
  apiKeyRevokeError: "لغو کلید API ممکن نشد. دوباره تلاش کنید.",

  accountMenu: "منوی حساب کاربری",
  accountFallbackName: "کاربر سیگنالو",
  profileLink: "مشخصات من",
  adminLink: "پنل مدیریت",
  emailVerificationBanner:
    "ایمیل شما تأیید نشده است. برای امنیت حساب، ایمیل خود را تأیید کنید.",

  sessionExpired: "نشست شما معتبر نیست. لطفاً دوباره وارد شوید.",
  emailNotConfigured: "ارسال ایمیل در این نسخه فعال نیست.",
  emailDeliveryFailed: "ارسال ایمیل با خطا مواجه شد. دوباره تلاش کنید.",

  forgotTitle: "فراموشی رمز عبور",
  forgotSubtitle:
    "ایمیل حساب خود را وارد کنید تا در صورت وجود حساب، لینک بازیابی ارسال شود.",
  forgotSubmit: "ارسال لینک بازیابی",
  forgotSending: "در حال ارسال...",
  forgotAccepted:
    "اگر حسابی با این ایمیل وجود داشته باشد، لینک بازیابی ارسال شده است. صندوق ایمیل خود را بررسی کنید.",
  forgotError: "ارسال لینک بازیابی ممکن نشد. دوباره تلاش کنید.",
  backToLogin: "بازگشت به ورود",

  resetTitle: "تعیین رمز عبور جدید",
  resetSubtitle:
    "رمز عبور جدید خود را وارد کنید. پس از ذخیره، همه نشست‌ها و کلیدهای API بسته می‌شوند و باید دوباره وارد شوید.",
  resetSubmit: "ذخیره رمز عبور جدید",
  resetSaving: "در حال ذخیره...",
  resetSuccess:
    "رمز عبور تغییر کرد و همه کلیدهای API لغو شدند. حالا می‌توانید وارد شوید.",
  resetInvalidToken:
    "لینک بازیابی معتبر نیست یا منقضی شده است. لینک جدید بگیرید.",
  resetMissingToken:
    "لینک بازیابی ناقص است. از صفحه فراموشی رمز عبور لینک جدید بگیرید.",
  resetError: "تغییر رمز عبور ممکن نشد. دوباره تلاش کنید.",
  requestNewLink: "دریافت لینک جدید",

  verifyEmailTitle: "تأیید ایمیل",
  verifyEmailSubtitle: "در حال تأیید ایمیل شما...",
  verifyEmailSuccess: "ایمیل شما با موفقیت تأیید شد.",
  verifyEmailInvalid:
    "لینک تأیید معتبر نیست یا منقضی شده است. از بخش امنیت لینک جدید بگیرید.",
  verifyEmailMissingToken:
    "لینک تأیید ناقص است. از بخش امنیت لینک جدید بگیرید.",
  verifyEmailError: "تأیید ایمیل ممکن نشد. دوباره تلاش کنید.",
  verifyEmailSentTitle: "ایمیل خود را تأیید کنید",
  verifyEmailSentSubtitle:
    "حساب شما ساخته شد؛ برای ورود باید نشانی ایمیل‌تان را تأیید کنید.",
  verifyEmailSentBody:
    "لینک تأیید به ایمیل شما ارسال شد. صندوق ورودی (و پوشه اسپم) را بررسی کنید و بعد از تأیید وارد حساب شوید.",
  verifyEmailSentEmailLabel: "ایمیل:",
  verifyEmailSentBackToRegister: "بازگشت به ثبت‌نام",
  goToProfile: "رفتن به حساب کاربری",
  loginLink: "ورود به حساب",
  verifyEmailSecurityCta: "رفتن به امنیت حساب",
  verifyEmailLoginHint: "ایمیل شما تأیید شد. برای ادامه وارد حساب خود شوید.",
  verifyEmailLoginHintError:
    "برای دریافت لینک جدید یا بررسی وضعیت ایمیل، وارد حساب خود شوید.",

  confirmEmailChangeTitle: "تأیید تغییر ایمیل",
  confirmEmailChangeSubtitle: "در حال تأیید نشانی ایمیل جدید...",
  confirmEmailChangeSuccess:
    "ایمیل حساب شما تغییر کرد. لطفاً با ایمیل جدید وارد شوید.",
  confirmEmailChangeInvalid:
    "لینک تأیید تغییر ایمیل معتبر نیست یا منقضی شده است.",
  confirmEmailChangeMissingToken:
    "لینک تأیید تغییر ایمیل ناقص است. از بخش امنیت درخواست جدید بدهید.",
  confirmEmailChangeError: "تأیید تغییر ایمیل ممکن نشد. دوباره تلاش کنید.",
};

export function getPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case "PENDING":
      return profileMessages.paymentStatusPending;
    case "PAID":
      return profileMessages.paymentStatusPaid;
    case "FAILED":
      return profileMessages.paymentStatusFailed;
    case "CANCELED":
      return profileMessages.paymentStatusCanceled;
    case "REFUNDED":
      return profileMessages.paymentStatusRefunded;
    default:
      return status;
  }
}

export function getSubscriptionStatusLabel(
  status: SubscriptionStatus,
): string {
  switch (status) {
    case "ACTIVE":
      return profileMessages.subscriptionStatusActive;
    case "PENDING":
      return profileMessages.subscriptionStatusPending;
    case "CANCELED":
      return profileMessages.subscriptionStatusCanceled;
    case "EXPIRED":
      return profileMessages.subscriptionStatusExpired;
    default:
      return status;
  }
}
