import type { Metadata } from "next";
import { SubscriptionContent } from "@/components/profile/subscription-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.tabSubscription,
};

export default function ProfileSubscriptionPage() {
  return <SubscriptionContent />;
}
