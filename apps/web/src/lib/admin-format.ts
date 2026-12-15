import { adminMessages } from "./admin-messages";
import { formatDateTime, formatNumber } from "./format";

export function formatMoney(amount: number, currency: string): string {
  if (currency === "IRT") {
    return `${formatNumber(amount)} ${adminMessages.currencyToman}`;
  }

  if (currency === "IRR") {
    return `${formatNumber(amount)} ${adminMessages.currencyRial}`;
  }

  return `${formatNumber(amount)} ${currency}`;
}

export function formatToman(amount: number): string {
  return formatMoney(amount, "IRT");
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return adminMessages.notAvailable;
  }

  return formatDateTime(isoDate);
}

export function formatOptionalDate(
  isoDate: string | null | undefined,
): string {
  return formatDate(isoDate);
}
