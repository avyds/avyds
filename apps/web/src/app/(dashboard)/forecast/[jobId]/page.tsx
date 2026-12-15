import type { Metadata } from "next";
import { ForecastResultContent } from "@/components/forecast/forecast-result-content";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: messages.forecastResult,
};

export default async function ForecastResultPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;

  return <ForecastResultContent key={jobId} jobId={jobId} />;
}
