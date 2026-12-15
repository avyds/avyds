"use client";

import { useParams } from "next/navigation";
import { AdminUserDetailPage } from "@/components/admin/pages/user-detail-page";

export default function AdminUserDetailRoute() {
  const params = useParams<{ userId: string }>();
  const userId = typeof params.userId === "string" ? params.userId : "";

  return <AdminUserDetailPage key={userId} userId={userId} />;
}
