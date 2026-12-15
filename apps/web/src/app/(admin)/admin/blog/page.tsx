import type { Metadata } from "next";
import { AdminBlogPage } from "@/components/admin/pages/blog-page";

export const metadata: Metadata = {
  title: "بلاگ",
};

export default function AdminBlogRoute() {
  return <AdminBlogPage />;
}
