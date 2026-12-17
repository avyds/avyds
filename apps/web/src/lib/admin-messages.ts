import type {
  AdminAuditAction,
  AdminAuditTargetType,
  AdminBlogPostStatus,
  AdminUserStatus,
} from "./admin-contracts";
import type {
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
  UserRole,
} from "./contracts";

export const adminMessages = {
  title: "پنل مدیریت",
  eyebrow: "مدیریت سیگنالو",
  lead: "کاربران، اشتراک‌ها، پرداخت‌ها، پلن‌ها و صف پردازش را از یک‌جا مدیریت کنید.",
  navLabel: "ناوبری مدیریت",
  skipToContent: "پرش به محتوای اصلی",
  backToApp: "بازگشت به برنامه",
  logout: "خروج",
  loggingOut: "در حال خروج...",
  account: "حساب مدیر",
  loading: "در حال بارگذاری...",
  retry: "تلاش دوباره",
  refresh: "به‌روزرسانی",
  cancel: "لغو",
  close: "بستن",
  confirm: "تأیید",
  save: "ذخیره",
  saving: "در حال ذخیره...",
  edit: "ویرایش",
  create: "ایجاد",
  search: "جست‌وجو",
  reset: "بازنشانی",
  apply: "اعمال فیلتر",
  actions: "اقدام‌ها",
  all: "همه",
  yes: "بله",
  no: "خیر",
  notAvailable: "—",
  success: "عملیات با موفقیت انجام شد.",
  errorGeneric: "عملیات انجام نشد. دوباره تلاش کنید.",
  networkError: "ارتباط با سرور برقرار نشد. دوباره تلاش کنید.",
  unauthorized: "نشست شما معتبر نیست. دوباره وارد شوید.",
  forbidden: "دسترسی به این بخش برای شما مجاز نیست.",
  notFound: "موردی پیدا نشد.",
  invalidRequest: "اطلاعات واردشده معتبر نیست. فیلدها را بررسی کنید.",
  conflict: "وضعیت داده تغییر کرده است. صفحه را به‌روزرسانی کنید.",
  tooManyRequests: "درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.",
  accessDeniedTitle: "دسترسی مدیریت ندارید",
  accessDeniedBody:
    "این بخش فقط برای مدیران سامانه در دسترس است. با حساب کاربری مدیر وارد شوید یا به داشبورد بازگردید.",
  goHome: "بازگشت به داشبورد",
  required: "این فیلد الزامی است.",
  optional: "اختیاری",
  reason: "دلیل",
  reasonPlaceholder: "دلیل این اقدام را برای ثبت در گزارش audit بنویسید...",
  reasonRequired: "نوشتن دلیل برای این اقدام الزامی است.",
  paginationLabel: "صفحه‌بندی",
  previousPage: "صفحه قبل",
  nextPage: "صفحه بعد",
  pageNumber: (page: string): string => `صفحه ${page}`,
  resultsCount: (count: string): string => `${count} مورد`,
  tableLoading: "در حال دریافت داده‌ها...",
  tableLabel: "جدول داده‌ها",
  tableEmpty: "موردی برای نمایش وجود ندارد.",
  tableError: "دریافت داده‌ها ممکن نشد.",
  operationInProgress: "در حال انجام...",
  requestFailed: "درخواست انجام نشد. دوباره تلاش کنید.",
  dateFrom: "از تاریخ",
  dateTo: "تا تاریخ",
  from: "از",
  to: "تا",
  details: "جزئیات",

  navOverview: "نمای کلی",
  navUsers: "کاربران",
  navSubscriptions: "اشتراک‌ها",
  navPayments: "پرداخت‌ها",
  navPlans: "پلن‌ها",
  navJobs: "پیش‌بینی‌ها",
  navAudit: "گزارش رویدادها (audit)",
  navOperations: "عملیات",

  overviewTitle: "نمای کلی",
  overviewLead: "وضعیت کلی کاربران، درآمد، پیش‌بینی‌ها و صف پردازش.",
  overviewLoadError: "دریافت نمای کلی ممکن نشد. دوباره تلاش کنید.",
  overviewUsersTotal: "کل کاربران",
  overviewUsersNew30d: "کاربران جدید ۳۰ روز",
  overviewUsersDisabled: "کاربران غیرفعال",
  overviewUsersUnverified: "ایمیل تأییدنشده",
  overviewUsersDeletionRequested: "درخواست حذف",
  overviewSubsActive: "اشتراک‌های فعال",
  overviewSubsExpiring: "انقضا در ۷ روز",
  overviewSubsByPlan: "اشتراک فعال به تفکیک پلن",
  overviewPaid30d: "پرداخت موفق ۳۰ روز",
  overviewPaid30dCount: "تعداد پرداخت موفق ۳۰ روز",
  overviewRefunded30d: "بازپرداخت ۳۰ روز",
  overviewRefunded30dCount: "تعداد بازپرداخت ۳۰ روز",
  overviewPendingPayments: "پرداخت‌های در انتظار",
  overviewStuckPayments: "پرداخت‌های PAID بدون اشتراک",
  overviewJobsLast24h: "پیش‌بینی ۲۴ ساعت اخیر",
  overviewJobsFailed: "پیش‌بینی ناموفق",
  overviewJobsByStatus: "پیش‌بینی به تفکیک وضعیت",
  overviewQueue: "صف پردازش",
  overviewQueueJobs: "طول صف کارها",
  overviewQueueDlq: "طول صف DLQ",
  overviewQueueUnavailable: "اطلاعات صف در دسترس نیست.",
  overviewRecentAudit: "آخرین رویدادهای مدیریتی",
  overviewRecentPayments: "آخرین پرداخت‌ها",
  overviewNoRecentAudit: "رویدادی ثبت نشده است.",
  overviewNoRecentPayments: "پرداختی ثبت نشده است.",
  overviewRecentAuditHint: "۶ رویداد آخر",
  overviewAuditLoadError: "دریافت آخرین رویدادهای مدیریتی ممکن نشد. دوباره تلاش کنید.",

  usersTitle: "کاربران",
  usersLead: "جست‌وجو، فیلتر و مدیریت حساب کاربران.",
  usersSearchLabel: "جست‌وجوی ایمیل",
  usersSearchPlaceholder: "ایمیل کاربر...",
  usersRoleFilter: "نقش",
  usersStatusFilter: "وضعیت",
  usersVerifiedFilter: "تأیید ایمیل",
  usersVerifiedYes: "تأییدشده",
  usersVerifiedNo: "تأییدنشده",
  usersPlanFilter: "پلن",
  usersColumnEmail: "ایمیل",
  usersColumnRole: "نقش",
  usersColumnStatus: "وضعیت",
  usersColumnPlan: "پلن",
  usersColumnPeriodEnd: "پایان دوره",
  usersColumnCreated: "تاریخ ساخت",
  usersColumnActions: "جزئیات",
  usersEmpty: "کاربری با این فیلترها پیدا نشد.",
  usersLoadError: "دریافت فهرست کاربران ممکن نشد. دوباره تلاش کنید.",
  usersOpen: "مشاهده کاربر",
  usersStatusActive: "فعال",
  usersStatusDisabled: "غیرفعال",
  usersStatusDeletionRequested: "درخواست حذف",

  roleUser: "کاربر",
  roleAdmin: "مدیر",

  userDetailTitle: "جزئیات کاربر",
  userDetailLead: "پروفایل، اشتراک، پرداخت‌ها، مصرف و امنیت حساب.",
  userDetailBack: "بازگشت به کاربران",
  userDetailLoadError: "دریافت اطلاعات کاربر ممکن نشد. دوباره تلاش کنید.",
  userDetailNotFound: "این کاربر پیدا نشد.",
  userDetailEmail: "ایمیل",
  userDetailDisplayName: "نام نمایشی",
  userDetailRole: "نقش",
  userDetailStatus: "وضعیت",
  userDetailVerified: "تأیید ایمیل",
  userDetailVerifiedYes: "تأییدشده",
  userDetailVerifiedNo: "تأییدنشده",
  userDetailLastLogin: "آخرین ورود",
  userDetailDeletionRequest: "درخواست حذف حساب",
  userDetailDeletionRequestedAt: "زمان درخواست حذف",
  userDetailCreatedAt: "تاریخ ساخت حساب",
  userDetailDisabledAt: "زمان غیرفعال‌سازی",
  userDetailCounts: "شمارش داده‌ها",
  userDetailCountsValue: (
    payments: string,
    jobs: string,
    apiKeys: string,
    sessions: string,
  ): string =>
    `${payments} پرداخت، ${jobs} پیش‌بینی، ${apiKeys} کلید API، ${sessions} نشست`,
  userDetailActions: "اقدام‌های مدیریتی",
  userDetailEditProfile: "ویرایش نام نمایشی",
  userDetailDisplayNameLabel: "نام نمایشی جدید",
  userDetailDisplayNamePlaceholder: "نام نمایشی کاربر",
  userDetailSaveProfile: "ذخیره نام",
  userDetailRoleLabel: "تغییر نقش",
  userDetailRoleHint: "تغییر نقش بلافاصله روی دسترسی کاربر اثر می‌گذارد.",
  userDetailSaveRole: "ذخیره نقش",
  userDetailDisable: "غیرفعال کردن",
  userDetailEnable: "فعال کردن",
  userDetailResendVerification: "ارسال دوباره تأیید ایمیل",
  userDetailSendPasswordReset: "ارسال ایمیل بازیابی رمز",
  userDetailRevokeSessions: "ابطال همه نشست‌ها",
  userDetailRevokeApiKeys: "ابطال همه کلیدهای API",
  userDetailCancelDeletion: "لغو درخواست حذف",
  userDetailProfileSaved: "نام نمایشی ذخیره شد.",
  userDetailRoleSaved: "نقش کاربر تغییر کرد.",
  userDetailDisabled: "کاربر غیرفعال شد.",
  userDetailEnabled: "کاربر فعال شد.",
  userDetailVerificationSent: "ایمیل تأیید دوباره ارسال شد.",
  userDetailPasswordResetSent: "ایمیل بازیابی رمز ارسال شد.",
  userDetailSessionsRevoked: "همه نشست‌های کاربر باطل شدند.",
  userDetailApiKeysRevoked: "همه کلیدهای API کاربر باطل شدند.",
  userDetailDeletionCanceled: "درخواست حذف حساب لغو شد.",
  userDetailActionError: "انجام این اقدام ممکن نشد. دوباره تلاش کنید.",
  userDetailDisableTitle: "غیرفعال کردن کاربر",
  userDetailDisableDescription:
    "با غیرفعال شدن حساب، تمام نشست‌ها باطل می‌شوند و کاربر نمی‌تواند وارد شود. دلیل برای audit الزامی است.",
  userDetailEnableTitle: "فعال کردن کاربر",
  userDetailEnableDescription: "دسترسی ورود این کاربر دوباره برقرار می‌شود.",
  userDetailRoleTitle: "تغییر نقش کاربر",
  userDetailRoleDescription:
    "با تغییر نقش، سطح دسترسی کاربر بلافاصله تغییر می‌کند. این اقدام در audit ثبت می‌شود.",
  userDetailRevokeSessionsTitle: "ابطال همه نشست‌ها",
  userDetailRevokeSessionsDescription:
    "همه نشست‌های فعال کاربر باطل می‌شوند و کاربر باید دوباره وارد شود.",
  userDetailRevokeApiKeysTitle: "ابطال همه کلیدهای API",
  userDetailRevokeApiKeysDescription:
    "همه کلیدهای API کاربر باطل می‌شوند. کلیدهای باطل‌شده قابل بازگردانی نیستند.",
  userDetailCancelDeletionTitle: "لغو درخواست حذف",
  userDetailCancelDeletionDescription:
    "درخواست حذف حساب لغو می‌شود اما حساب غیرفعال باقی می‌ماند؛ در صورت نیاز آن را جداگانه فعال کنید.",

  userTabsLabel: "بخش‌های جزئیات کاربر",
  userTabProfile: "مشخصات",
  userTabSubscription: "اشتراک",
  userTabPayments: "پرداخت‌ها",
  userTabUsage: "مصرف",
  userTabJobs: "پیش‌بینی‌ها",
  userTabSecurity: "امنیت",
  userTabAudit: "audit",
  userTabLoadError: "دریافت اطلاعات این بخش ممکن نشد.",
  userTabEmpty: "داده‌ای برای نمایش وجود ندارد.",

  userSubscriptionsTitle: "اشتراک‌های کاربر",
  userSubscriptionNone: "اشتراکی برای این کاربر ثبت نشده است.",
  userSubscriptionGrant: "اعطای اشتراک",
  userSubscriptionGrantHint:
    "اشتراک دستی بدون پرداخت ایجاد می‌شود و در audit ثبت خواهد شد.",
  userSubscriptionExtend: "تمدید اشتراک",
  userSubscriptionExtendHint:
    "تاریخ پایان دوره را برای تمدید وارد کنید.",
  userSubscriptionCancel: "لغو اشتراک",
  userSubscriptionCancelHint:
    "لغو اشتراک دستی است و مبلغی جابه‌جا نمی‌شود.",
  userSubscriptionPlan: "پلن",
  userSubscriptionPeriodEnd: "پایان دوره جدید",
  userSubscriptionReason: "دلیل",
  userSubscriptionGranted: "اشتراک اعطا شد.",
  userSubscriptionExtended: "اشتراک تمدید شد.",
  userSubscriptionCanceled: "اشتراک لغو شد.",
  userSubscriptionActionError: "عملیات اشتراک انجام نشد. دوباره تلاش کنید.",

  userSessionsTitle: "نشست‌های فعال",
  userSessionsEmpty: "نشست فعالی وجود ندارد.",
  userSessionUserAgent: "مرورگر / دستگاه",
  userSessionCreatedAt: "زمان ایجاد",
  userSessionLastUsedAt: "آخرین استفاده",
  userSessionCurrent: "نشست جاری",
  userApiKeysTitle: "کلیدهای API",
  userApiKeysEmpty: "کلید APIای وجود ندارد.",
  userApiKeyName: "نام",
  userApiKeyPrefix: "پیشوند",
  userApiKeyLastUsedAt: "آخرین استفاده",
  userApiKeyRevokedAt: "زمان ابطال",
  userApiKeyCreatedAt: "زمان ساخت",
  userApiKeyRevoked: "باطل‌شده",
  userApiKeyActive: "فعال",
  userUsageTitle: "مصرف و سهمیه",
  userUsageLoadError: "دریافت مصرف کاربر ممکن نشد.",
  userPaymentsTitle: "پرداخت‌های کاربر",
  userJobsTitle: "پیش‌بینی‌های کاربر",
  userAuditTitle: "رویدادهای این کاربر",
  userLoadMore: "موارد بیشتر",

  subscriptionsTitle: "اشتراک‌ها",
  subscriptionsLead: "فهرست سراسری اشتراک‌ها با فیلتر وضعیت، پلن و کاربر.",
  subscriptionsStatusFilter: "وضعیت اشتراک",
  subscriptionsPlanFilter: "پلن",
  subscriptionsUserFilter: "شناسه کاربر",
  subscriptionsUserFilterPlaceholder: "UUID کاربر",
  subscriptionsColumnUser: "کاربر",
  subscriptionsColumnPlan: "پلن",
  subscriptionsColumnStatus: "وضعیت",
  subscriptionsColumnPeriodStart: "شروع دوره",
  subscriptionsColumnPeriodEnd: "پایان دوره",
  subscriptionsColumnCreated: "تاریخ ایجاد",
  subscriptionsEmpty: "اشتراکی با این فیلترها پیدا نشد.",
  subscriptionsLoadError: "دریافت فهرست اشتراک‌ها ممکن نشد.",
  subscriptionsUserId: "شناسه کاربر",

  paymentsTitle: "پرداخت‌ها",
  paymentsLead:
    "پرداخت‌ها را بررسی کنید. بازپرداخت فقط به‌صورت دستی ثبت می‌شود و هیچ مبلغی به‌طور خودکار جابه‌جا نمی‌شود.",
  paymentsStatusFilter: "وضعیت پرداخت",
  paymentsProviderFilter: "درگاه",
  paymentsProviderPlaceholder: "مثلاً zarinpal",
  paymentsPlanFilter: "پلن",
  paymentsUserFilter: "شناسه کاربر",
  paymentsQueryFilter: "جست‌وجو",
  paymentsQueryPlaceholder: "ایمیل، شناسه یا شماره پیگیری",
  paymentsColumnUser: "کاربر",
  paymentsColumnPlan: "پلن",
  paymentsColumnAmount: "مبلغ",
  paymentsColumnStatus: "وضعیت",
  paymentsColumnProvider: "درگاه",
  paymentsColumnRefId: "شماره پیگیری",
  paymentsColumnPaidAt: "زمان پرداخت",
  paymentsColumnCreated: "زمان ایجاد",
  paymentsColumnActions: "اقدام‌ها",
  paymentsEmpty: "پرداختی با این فیلترها پیدا نشد.",
  paymentsLoadError: "دریافت فهرست پرداخت‌ها ممکن نشد.",
  paymentViewDetail: "جزئیات",
  paymentRefund: "بازپرداخت",
  paymentRefundTitle: "ثبت بازپرداخت دستی",
  paymentRefundDescription:
    "این اقدام فقط وضعیت پرداخت را به بازپرداخت‌شده تغییر می‌دهد. هیچ مبلغی به‌صورت خودکار جابه‌جا نمی‌شود و تسویه باید خارج از سامانه انجام شود.",
  paymentRefundReason: "دلیل بازپرداخت",
  paymentRefundReasonPlaceholder: "دلیل بازپرداخت دستی را بنویسید...",
  paymentRefundSuccess: "بازپرداخت دستی ثبت شد.",
  paymentRefundError: "ثبت بازپرداخت ممکن نشد. دوباره تلاش کنید.",
  paymentDetailTitle: "جزئیات پرداخت",
  paymentDetailLoadError: "دریافت جزئیات پرداخت ممکن نشد.",
  paymentDetailAmount: "مبلغ",
  paymentDetailCurrency: "واحد",
  paymentDetailStatus: "وضعیت",
  paymentDetailProvider: "درگاه",
  paymentDetailRefId: "شماره پیگیری",
  paymentDetailPlan: "پلن",
  paymentDetailSubscription: "اشتراک",
  paymentDetailPaidAt: "زمان پرداخت",
  paymentDetailCreatedAt: "زمان ایجاد",
  paymentDetailRefundedAt: "زمان بازپرداخت",
  paymentDetailRefundReason: "دلیل بازپرداخت",
  paymentDetailUser: "کاربر",
  paymentDetailId: "شناسه پرداخت",

  plansTitle: "پلن‌ها",
  plansLead: "همه پلن‌ها، شامل پلن‌های غیرفعال، را مدیریت کنید.",
  plansCreate: "پلن جدید",
  plansEdit: "ویرایش پلن",
  plansCreateTitle: "ایجاد پلن",
  plansEditTitle: "ویرایش پلن",
  plansColumnId: "شناسه",
  plansColumnName: "نام",
  plansColumnStatus: "وضعیت",
  plansColumnPrice: "قیمت",
  plansColumnMonthly: "سهمیه ماهانه",
  plansColumnDaily: "سهمیه روزانه",
  plansColumnCandles: "حداکثر کندل",
  plansColumnConcurrent: "هم‌زمانی",
  plansColumnActions: "اقدام‌ها",
  plansEmpty: "پلنی ثبت نشده است.",
  plansLoadError: "دریافت فهرست پلن‌ها ممکن نشد.",
  plansActive: "فعال",
  plansInactive: "غیرفعال",
  plansFieldId: "شناسه پلن",
  plansFieldIdHint: "شناسه پس از ایجاد قابل تغییر نیست.",
  plansFieldName: "نام پلن",
  plansFieldMonthlyQuota: "سهمیه ماهانه",
  plansFieldDailyQuota: "سهمیه روزانه",
  plansFieldMaxCandles: "حداکثر کندل",
  plansFieldMaxConcurrent: "حداکثر اجرای هم‌زمان",
  plansFieldAnalyses: "تحلیل‌های مجاز",
  plansFieldMethods: "روش‌های مجاز",
  forecastAnalysisTechnical: "تکنیکال",
  forecastAnalysisFundamental: "بنیادی",
  forecastAnalysisCandle: "کندل",
  forecastAnalysisIndicator: "اندیکاتور",
  forecastMethodMl: "یادگیری ماشین",
  forecastMethodDl: "یادگیری عمیق",
  plansFieldPrice: "قیمت",
  plansFieldCurrency: "واحد پول",
  plansFieldActive: "پلن فعال باشد",
  plansCurrencyIrt: "تومان (IRT)",
  plansCurrencyIrr: "ریال (IRR)",
  currencyToman: "تومان",
  currencyRial: "ریال",
  plansQuotaWarning:
    "تغییر سهمیه‌ها فوراً روی اشتراک‌های فعال اعمال می‌شود؛ دوره فعلی بازنشانی نمی‌شود.",
  plansDeactivationWarning:
    "غیرفعال‌سازی پلن زمانی که اشتراک فعال دارد مسدود می‌شود. پیش از غیرفعال کردن، وضعیت اشتراک‌ها را بررسی کنید.",
  plansFreeProtection:
    "پلن رایگان قابل غیرفعال‌سازی نیست و قیمت آن همیشه صفر می‌ماند.",
  plansCreateSuccess: "پلن جدید ایجاد شد.",
  plansUpdateSuccess: "پلن به‌روزرسانی شد.",
  plansSaveError: "ذخیره پلن ممکن نشد. دوباره تلاش کنید.",
  plansValidationError:
    "اطلاعات پلن کامل نیست. شناسه، نام و مقادیر عددی را بررسی کنید.",
  plansPriceHint: "برای پلن رایگان قیمت باید صفر باشد.",
  plansImmutableId: "شناسه در حالت ویرایش قابل تغییر نیست.",

  jobsTitle: "پیش‌بینی‌ها",
  jobsLead: "فهرست سراسری کارهای پیش‌بینی و تلاش دوباره برای کارهای ناموفق.",
  jobsStatusFilter: "وضعیت",
  jobsUserFilter: "شناسه کاربر",
  jobsUserFilterPlaceholder: "UUID کاربر",
  jobsColumnUser: "کاربر",
  jobsColumnSymbol: "نماد",
  jobsColumnTimeframe: "تایم‌فریم",
  jobsColumnStatus: "وضعیت",
  jobsColumnError: "خطا",
  jobsColumnCreated: "زمان ایجاد",
  jobsColumnActions: "اقدام‌ها",
  jobsEmpty: "پیش‌بینی‌ای با این فیلترها پیدا نشد.",
  jobsLoadError: "دریافت فهرست پیش‌بینی‌ها ممکن نشد.",
  jobsViewDetail: "جزئیات",
  jobsRetry: "تلاش دوباره",
  jobsRetryTitle: "تلاش دوباره برای پیش‌بینی",
  jobsRetryDescription:
    "این کار دوباره در صف اجرا قرار می‌گیرد. دلیل برای audit الزامی است.",
  jobsRetryReason: "دلیل تلاش دوباره",
  jobsRetryReasonPlaceholder: "دلیل اجرای دوباره را بنویسید...",
  jobsRetrySuccess: "درخواست تلاش دوباره ثبت شد.",
  jobsRetryError: "ثبت تلاش دوباره ممکن نشد.",
  jobsRetryOnlyTerminal:
    "تلاش دوباره فقط برای پیش‌بینی‌های ناموفق یا منقضی امکان‌پذیر است.",
  jobsDetailTitle: "جزئیات پیش‌بینی",
  jobsDetailLoadError: "دریافت جزئیات پیش‌بینی ممکن نشد.",
  jobsDetailId: "شناسه پیش‌بینی",
  jobsDetailMarket: "بازار",
  jobsDetailAnalyses: "تحلیل‌ها",
  jobsDetailMethods: "روش‌ها",
  jobsDetailCandles: "تعداد کندل",
  jobsDetailRequest: "درخواست",
  jobsDetailError: "خطا",
  jobsDetailErrorCode: "کد خطا",
  jobsDetailErrorMessage: "پیام خطا",
  jobsDetailRetryable: "قابل تلاش دوباره",
  jobsDetailAttempt: "تلاش",
  jobsDetailStartedAt: "زمان شروع",
  jobsDetailFinishedAt: "زمان پایان",
  jobsDetailNoError: "خطایی ثبت نشده است.",

  auditTitle: "گزارش رویدادها",
  auditLead: "تاریخ تغییرات مدیریتی با امکان بررسی متادیتای هر رویداد.",
  auditActionFilter: "نوع اقدام",
  auditActorFilter: "شناسه کاربر عامل",
  auditActorFilterPlaceholder: "UUID مدیر",
  auditTargetTypeFilter: "نوع هدف",
  auditTargetIdFilter: "شناسه هدف",
  auditTargetIdPlaceholder: "UUID یا شناسه هدف",
  auditColumnActor: "عامل",
  auditColumnAction: "اقدام",
  auditColumnTarget: "هدف",
  auditColumnTime: "زمان",
  auditColumnMetadata: "متادیتا",
  auditEmpty: "رویدادی با این فیلترها پیدا نشد.",
  auditLoadError: "دریافت گزارش رویدادها ممکن نشد.",
  auditViewMetadata: "نمایش متادیتا",
  auditMetadataTitle: "متادیتای رویداد",
  auditMetadataEmpty: "متادیتایی برای این رویداد ثبت نشده است.",
  auditTargetValue: (type: string, id: string | null): string =>
    id ? `${type} / ${id}` : type,

  operationsTitle: "عملیات",
  operationsLead: "وضعیت خواندنی صف پردازش و DLQ.",
  operationsLoadError: "دریافت وضعیت عملیات ممکن نشد.",
  operationsQueueJobs: "طول صف کارها",
  operationsQueueDlq: "طول صف DLQ",
  operationsReadOnlyNote:
    "این صفحه فقط خواندنی است. پخش مجدد DLQ در این نسخه در دسترس نیست و هیچ پیامی به‌صورت خودکار دوباره پردازش نمی‌شود.",
  operationsHealthNote:
    "برای مشاهده وضعیت سرویس از سلامت API استفاده کنید؛ این صفحه وضعیت سلامت را تغییر نمی‌دهد.",
  operationsCapturedAt: "زمان دریافت",

  paymentStatusPending: "در انتظار",
  paymentStatusPaid: "پرداخت‌شده",
  paymentStatusFailed: "ناموفق",
  paymentStatusCanceled: "لغو‌شده",
  paymentStatusRefunded: "بازپرداخت‌شده",

  subscriptionStatusActive: "فعال",
  subscriptionStatusPending: "در انتظار",
  subscriptionStatusCanceled: "لغو‌شده",
  subscriptionStatusExpired: "منقضی‌شده",

  jobStatusQueued: "در صف",
  jobStatusRunning: "در حال اجرا",
  jobStatusDone: "انجام شد",
  jobStatusFailed: "ناموفق",
  jobStatusExpired: "منقضی شد",
  jobStatusUnknown: "نامشخص",

  userStatusActive: "فعال",
  userStatusDisabled: "غیرفعال",
  userStatusDeletionRequested: "درخواست حذف",

  navBlog: "بلاگ",

  blogTitle: "بلاگ",
  blogLead: "پست‌های بلاگ را ایجاد، ویرایش، منتشر و حذف کنید.",
  blogCreate: "پست جدید",
  blogEdit: "ویرایش پست",
  blogDelete: "حذف پست",
  blogCreateTitle: "ایجاد پست",
  blogEditTitle: "ویرایش پست",
  blogDeleteTitle: "حذف پست",
  blogDeleteDescription:
    "این پست برای همیشه حذف می‌شود و قابل بازگردانی نیست. برای ادامه، حذف را تأیید کنید.",
  blogStatusFilter: "وضعیت انتشار",
  blogStatusDraft: "پیش‌نویس",
  blogStatusPublished: "منتشرشده",
  blogStatusArchived: "بایگانی‌شده",
  blogColumnTitle: "عنوان",
  blogColumnSlug: "نامک (slug)",
  blogColumnStatus: "وضعیت",
  blogColumnAuthor: "نویسنده",
  blogColumnTags: "برچسب‌ها",
  blogColumnUpdated: "آخرین به‌روزرسانی",
  blogColumnActions: "اقدام‌ها",
  blogEmpty: "پستی با این فیلترها پیدا نشد.",
  blogLoadError: "دریافت فهرست پست‌ها ممکن نشد.",
  blogFieldTitle: "عنوان",
  blogFieldSlug: "نامک (slug)",
  blogFieldSlugHint:
    "فقط حروف کوچک انگلیسی، عدد و خط تیره؛ حداکثر ۱۲۸ نویسه. مثلاً: signalo-launch",
  blogFieldExcerpt: "خلاصه",
  blogFieldContent: "متن",
  blogFieldCoverImageUrl: "آدرس تصویر شاخص",
  blogFieldAuthorName: "نام نویسنده",
  blogFieldStatus: "وضعیت انتشار",
  blogFieldTags: "برچسب‌ها",
  blogFieldTagsHint:
    "نامک لاتین برچسب‌های موجود را با ویرگول جدا کنید. مثلاً: news, analysis",
  blogFieldSeoTitle: "عنوان سئو",
  blogFieldSeoDescription: "توضیح سئو",
  blogNoTags: "بدون برچسب",
  blogValidationError:
    "اطلاعات پست کامل نیست. عنوان، نامک معتبر و متن را بررسی کنید.",
  blogCreateSuccess: "پست جدید ایجاد شد.",
  blogUpdateSuccess: "پست به‌روزرسانی شد.",
  blogDeleted: "پست حذف شد.",
  blogSaveError: "ذخیره پست ممکن نشد. دوباره تلاش کنید.",
  blogDeleteError: "حذف پست ممکن نشد. دوباره تلاش کنید.",
  blogTagsTitle: "برچسب‌ها",
  blogTagsLead: "برچسب‌ها را برای دسته‌بندی پست‌ها مدیریت کنید.",
  blogTagName: "نام برچسب",
  blogTagSlug: "نامک برچسب",
  blogTagSlugHint: "فقط حروف کوچک انگلیسی، عدد و خط تیره. مثلاً: news",
  blogTagCreate: "ایجاد برچسب",
  blogTagDelete: "حذف برچسب",
  blogTagDeleteTitle: "حذف برچسب",
  blogTagDeleteDescription:
    "این برچسب از همه پست‌ها جدا و برای همیشه حذف می‌شود.",
  blogTagPostsCount: "پست",
  blogTagsEmpty: "هنوز برچسبی ساخته نشده است.",
  blogTagsLoadError: "دریافت فهرست برچسب‌ها ممکن نشد.",
  blogTagCreateSuccess: "برچسب جدید ایجاد شد.",
  blogTagDeleted: "برچسب حذف شد.",
  blogTagSaveError: "ذخیره برچسب ممکن نشد. دوباره تلاش کنید.",
  blogTagDeleteError: "حذف برچسب ممکن نشد. دوباره تلاش کنید.",
  blogTagValidationError: "نام و نامک معتبر برچسب را بررسی کنید.",
} as const;

export function getRoleLabel(role: UserRole): string {
  return role === "ADMIN" ? adminMessages.roleAdmin : adminMessages.roleUser;
}

export function getPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case "PENDING":
      return adminMessages.paymentStatusPending;
    case "PAID":
      return adminMessages.paymentStatusPaid;
    case "FAILED":
      return adminMessages.paymentStatusFailed;
    case "CANCELED":
      return adminMessages.paymentStatusCanceled;
    case "REFUNDED":
      return adminMessages.paymentStatusRefunded;
    default:
      return status;
  }
}

export function getSubscriptionStatusLabel(
  status: SubscriptionStatus,
): string {
  switch (status) {
    case "ACTIVE":
      return adminMessages.subscriptionStatusActive;
    case "PENDING":
      return adminMessages.subscriptionStatusPending;
    case "CANCELED":
      return adminMessages.subscriptionStatusCanceled;
    case "EXPIRED":
      return adminMessages.subscriptionStatusExpired;
    default:
      return status;
  }
}

export function getJobStatusLabel(status: JobStatus): string {
  switch (status) {
    case "QUEUED":
      return adminMessages.jobStatusQueued;
    case "RUNNING":
      return adminMessages.jobStatusRunning;
    case "DONE":
      return adminMessages.jobStatusDone;
    case "FAILED":
      return adminMessages.jobStatusFailed;
    case "EXPIRED":
      return adminMessages.jobStatusExpired;
    default:
      return adminMessages.jobStatusUnknown;
  }
}

export function getUserStatusLabel(status: AdminUserStatus): string {
  switch (status) {
    case "ACTIVE":
      return adminMessages.userStatusActive;
    case "DISABLED":
      return adminMessages.userStatusDisabled;
    case "DELETION_REQUESTED":
      return adminMessages.userStatusDeletionRequested;
    default:
      return status;
  }
}

export function getAuditActionLabel(action: AdminAuditAction): string {
  switch (action) {
    case "USER_ROLE_CHANGED":
      return "تغییر نقش کاربر";
    case "USER_DISABLED":
      return "غیرفعال‌سازی کاربر";
    case "USER_ENABLED":
      return "فعال‌سازی کاربر";
    case "USER_PROFILE_UPDATED":
      return "ویرایش پروفایل کاربر";
    case "USER_VERIFICATION_RESENT":
      return "ارسال دوباره تأیید ایمیل";
    case "USER_PASSWORD_RESET_SENT":
      return "ارسال ایمیل بازیابی رمز";
    case "USER_SESSIONS_REVOKED":
      return "ابطال نشست‌های کاربر";
    case "USER_API_KEYS_REVOKED":
      return "ابطال کلیدهای API کاربر";
    case "USER_DELETION_CANCELED":
      return "لغو درخواست حذف کاربر";
    case "SUBSCRIPTION_GRANTED":
      return "اعطای اشتراک";
    case "SUBSCRIPTION_EXTENDED":
      return "تمدید اشتراک";
    case "SUBSCRIPTION_CANCELED":
      return "لغو اشتراک";
    case "PAYMENT_REFUNDED":
      return "بازپرداخت پرداخت";
    case "PLAN_CREATED":
      return "ایجاد پلن";
    case "PLAN_UPDATED":
      return "ویرایش پلن";
    case "JOB_RETRIED":
      return "تلاش دوباره پیش‌بینی";
    case "DLQ_REPLAYED":
      return "پخش مجدد DLQ";
    case "BLOG_POST_CREATED":
      return "ایجاد پست بلاگ";
    case "BLOG_POST_UPDATED":
      return "ویرایش پست بلاگ";
    case "BLOG_POST_PUBLISHED":
      return "انتشار پست بلاگ";
    case "BLOG_POST_DELETED":
      return "حذف پست بلاگ";
    case "BLOG_TAG_CREATED":
      return "ایجاد برچسب بلاگ";
    case "BLOG_TAG_DELETED":
      return "حذف برچسب بلاگ";
    default:
      return action;
  }
}

export function getAuditTargetLabel(
  target: AdminAuditTargetType,
): string {
  switch (target) {
    case "USER":
      return "کاربر";
    case "SUBSCRIPTION":
      return "اشتراک";
    case "PAYMENT":
      return "پرداخت";
    case "PLAN":
      return "پلن";
    case "JOB":
      return "پیش‌بینی";
    case "QUEUE":
      return "صف";
    case "BLOG":
      return "بلاگ";
    default:
      return target;
  }
}

export function getBlogStatusLabel(status: AdminBlogPostStatus): string {
  switch (status) {
    case "DRAFT":
      return adminMessages.blogStatusDraft;
    case "PUBLISHED":
      return adminMessages.blogStatusPublished;
    case "ARCHIVED":
      return adminMessages.blogStatusArchived;
    default:
      return status;
  }
}
