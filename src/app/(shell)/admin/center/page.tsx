import { Center } from "@/components/v2/Center";
import { requireManager } from "@/lib/auth";
export default async function CenterPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; period?: string }>;
}) {
  await requireManager();
  const query = await searchParams;
  return (
    <Center
      period={
        query.section === "growth"
          ? query.period === "day"
            ? "day"
            : "week"
          : undefined
      }
    />
  );
}
