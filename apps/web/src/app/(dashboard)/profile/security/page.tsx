import type { Metadata } from "next";
import { SecurityContent } from "@/components/profile/security-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.tabSecurity,
};

export default function SecurityPage() {
  return <SecurityContent />;
}
