import type { Metadata } from "next";
import { PlansContent } from "@/components/plans/plans-content";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: messages.plans,
};

interface PlansPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PlansPage({ searchParams }: PlansPageProps) {
  const params = await searchParams;
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") {
      query.set(key, value);
    }
  }

  const initialSearch = query.toString();

  return (
    <PlansContent initialSearch={initialSearch ? `?${initialSearch}` : ""} />
  );
}
