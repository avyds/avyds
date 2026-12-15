import type { Metadata } from "next";
import { PaymentReceipt } from "@/components/profile/payment-receipt";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.receiptTitle,
};

export default async function PaymentReceiptPage({
  params,
}: {
  params: Promise<{ paymentId: string }>;
}) {
  const { paymentId } = await params;

  return <PaymentReceipt key={paymentId} paymentId={paymentId} />;
}
