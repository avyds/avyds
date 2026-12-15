import type { MailMessage } from './mail.types';

const APP_NAME = 'سیگنالو';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildLink(webPublicUrl: string, path: string, token: string): string {
  const base = new URL(webPublicUrl);

  if (!base.pathname.endsWith('/')) {
    base.pathname = `${base.pathname}/`;
  }

  const url = new URL(path.replace(/^\//, ''), base);
  url.searchParams.set('token', token);

  return url.toString();
}

function wrapHtml(title: string, body: string): string {
  return [
    '<!doctype html>',
    '<html lang="fa" dir="rtl">',
    '<head><meta charset="utf-8"><title>' +
      escapeHtml(title) +
      '</title></head>',
    '<body style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#141815;background:#f4f3ed;padding:24px">',
    '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e3e1d7;border-radius:16px;padding:24px">',
    body,
    '<p style="margin-top:28px;color:#6b7269;font-size:12px">' +
      APP_NAME +
      ' — این پیام خودکار است.</p>',
    '</div>',
    '</body>',
    '</html>',
  ].join('');
}

function actionHtml(label: string, href: string): string {
  return (
    '<p style="margin:24px 0">' +
    '<a href="' +
    escapeHtml(href) +
    '" style="display:inline-block;background:#1ebe77;color:#141815;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold">' +
    escapeHtml(label) +
    '</a></p>' +
    '<p style="color:#6b7269;font-size:12px;word-break:break-all">' +
    escapeHtml(href) +
    '</p>'
  );
}

export function verificationEmail(
  webPublicUrl: string,
  to: string,
  token: string,
): MailMessage {
  const link = buildLink(webPublicUrl, 'verify-email', token);
  const subject = `تأیید ایمیل ${APP_NAME}`;

  return {
    to,
    subject,
    text: [
      `سلام،`,
      ``,
      `برای تأیید ایمیل حساب ${APP_NAME} روی لینک زیر بزنید:`,
      link,
      ``,
      `اگر این درخواست را شما نداده‌اید، این پیام را نادیده بگیرید.`,
    ].join('\n'),
    html: wrapHtml(
      subject,
      `<h1 style="font-size:20px;margin:0 0 12px">تأیید ایمیل</h1>
       <p>برای تأیید ایمیل حساب ${APP_NAME} روی دکمه زیر بزنید.</p>
       ${actionHtml('تأیید ایمیل', link)}
       <p style="color:#6b7269">اگر این درخواست را شما نداده‌اید، این پیام را نادیده بگیرید.</p>`,
    ),
  };
}

export function emailChangeEmail(
  webPublicUrl: string,
  to: string,
  token: string,
): MailMessage {
  const link = buildLink(webPublicUrl, 'confirm-email-change', token);
  const subject = `تأیید تغییر ایمیل ${APP_NAME}`;

  return {
    to,
    subject,
    text: [
      `سلام،`,
      ``,
      `درخواست تغییر ایمیل حساب ${APP_NAME} به این آدرس ثبت شده است.`,
      `برای تأیید، روی لینک زیر بزنید:`,
      link,
      ``,
      `اگر این درخواست را شما نداده‌اید، این پیام را نادیده بگیرید.`,
    ].join('\n'),
    html: wrapHtml(
      subject,
      `<h1 style="font-size:20px;margin:0 0 12px">تأیید تغییر ایمیل</h1>
       <p>درخواست تغییر ایمیل حساب ${APP_NAME} به این آدرس ثبت شده است.</p>
       ${actionHtml('تأیید ایمیل جدید', link)}
       <p style="color:#6b7269">اگر این درخواست را شما نداده‌اید، این پیام را نادیده بگیرید.</p>`,
    ),
  };
}

export function passwordResetEmail(
  webPublicUrl: string,
  to: string,
  token: string,
): MailMessage {
  const link = buildLink(webPublicUrl, 'reset-password', token);
  const subject = `بازیابی رمز عبور ${APP_NAME}`;

  return {
    to,
    subject,
    text: [
      `سلام،`,
      ``,
      `برای تعیین رمز عبور جدید حساب ${APP_NAME} روی لینک زیر بزنید:`,
      link,
      ``,
      `این لینک یک‌بارمصرف و محدود به زمان است.`,
      `اگر این درخواست را شما نداده‌اید، رمز فعلی شما امن است و نیازی به اقدام نیست.`,
    ].join('\n'),
    html: wrapHtml(
      subject,
      `<h1 style="font-size:20px;margin:0 0 12px">بازیابی رمز عبور</h1>
       <p>برای تعیین رمز عبور جدید حساب ${APP_NAME} روی دکمه زیر بزنید.</p>
       ${actionHtml('تعیین رمز جدید', link)}
       <p style="color:#6b7269">این لینک یک‌بارمصرف و محدود به زمان است. اگر این درخواست را شما نداده‌اید، رمز فعلی شما امن است.</p>`,
    ),
  };
}

export function passwordChangedEmail(to: string): MailMessage {
  const subject = `رمز عبور ${APP_NAME} تغییر کرد`;

  return {
    to,
    subject,
    text: `رمز عبور حساب ${APP_NAME} شما تغییر کرد. اگر این تغییر را انجام نداده‌اید، فوراً از طریق پشتیبانی اقدام کنید.`,
    html: wrapHtml(
      subject,
      `<h1 style="font-size:20px;margin:0 0 12px">رمز عبور تغییر کرد</h1>
       <p>رمز عبور حساب ${APP_NAME} شما تغییر کرد.</p>
       <p>اگر این تغییر را انجام نداده‌اید، فوراً از طریق پشتیبانی اقدام کنید.</p>`,
    ),
  };
}

export function emailChangedEmail(
  to: string,
  oldEmail: string,
  newEmail: string,
): MailMessage {
  const subject = `ایمیل ${APP_NAME} تغییر کرد`;

  return {
    to,
    subject,
    text: [
      `ایمیل حساب ${APP_NAME} شما از ${oldEmail} به ${newEmail} تغییر کرد.`,
      ``,
      `اگر این تغییر را انجام نداده‌اید، فوراً از طریق پشتیبانی اقدام کنید.`,
    ].join('\n'),
    html: wrapHtml(
      subject,
      `<h1 style="font-size:20px;margin:0 0 12px">ایمیل تغییر کرد</h1>
       <p>ایمیل حساب ${APP_NAME} شما از <span dir="ltr">${escapeHtml(oldEmail)}</span> به <span dir="ltr">${escapeHtml(newEmail)}</span> تغییر کرد.</p>
       <p>اگر این تغییر را انجام نداده‌اید، فوراً از طریق پشتیبانی اقدام کنید.</p>`,
    ),
  };
}
