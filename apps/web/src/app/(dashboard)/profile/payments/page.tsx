import type { Metadata } from "next";
import { PaymentsContent } from "@/components/profile/payments-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.tabPayments,
};

export default function ProfilePaymentsPage() {
  return <PaymentsContent />;
}
