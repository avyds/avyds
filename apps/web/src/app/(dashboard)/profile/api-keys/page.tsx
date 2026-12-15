import type { Metadata } from "next";
import { ApiKeysContent } from "@/components/profile/api-keys-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.tabApiKeys,
};

export default function ProfileApiKeysPage() {
  return <ApiKeysContent />;
}
