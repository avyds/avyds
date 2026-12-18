import { messages } from "./messages";

const numberFormatter = new Intl.NumberFormat("fa-IR", {
  maximumFractionDigits: 4,
});

const percentFormatter = new Intl.NumberFormat("fa-IR", {
  maximumFractionDigits: 2,
});

const signedPercentFormatter = new Intl.NumberFormat("fa-IR", {
  maximumFractionDigits: 2,
  signDisplay: "always",
});

// Pin the timezone so server and client always render the same text if this
// formatter is ever used during SSR (see the blog-date hydration fix, #150).
const dateTimeFormatter = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatPercent(value: number): string {
  return `${percentFormatter.format(value)}٪`;
}

export function formatSignedPercent(value: number): string {
  return `${signedPercentFormatter.format(value)}٪`;
}

export function formatDateTime(isoDate: string): string {
  return dateTimeFormatter.format(new Date(isoDate));
}

export function formatDurationMs(value: number): string {
  const roundedMilliseconds = Math.round(Math.max(0, value));

  if (roundedMilliseconds < 1000) {
    return `${formatNumber(roundedMilliseconds)} ${messages.forecastMilliseconds}`;
  }

  const totalSeconds = Math.round(roundedMilliseconds / 1000);

  if (totalSeconds < 60) {
    return `${formatNumber(totalSeconds)} ${messages.forecastSeconds}`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;

  if (remainingSeconds === 0) {
    return `${formatNumber(minutes)} ${messages.forecastMinutes}`;
  }

  return `${formatNumber(minutes)} ${messages.forecastMinutesAndSeconds} ${formatNumber(remainingSeconds)} ${messages.forecastSeconds}`;
}

export function getCurrencyLabel(currency: string): string {
  if (currency === "IRT") {
    return messages.plansCurrencyToman;
  }

  if (currency === "IRR") {
    return messages.plansCurrencyRial;
  }

  return currency;
}

export function getPlanLabel(planId: string): string {
  if (planId === "free") {
    return messages.planFree;
  }

  if (planId === "pro") {
    return messages.planPro;
  }

  return planId;
}