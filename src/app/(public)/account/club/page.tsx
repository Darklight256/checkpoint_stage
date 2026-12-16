import { Club } from "@/components/v2/Club";
import { requireCustomerPage } from "@/lib/customer-auth";
export default async function ClubPage({
  searchParams,
}: {
  searchParams: Promise<{ device?: string; invite?: string }>;
}) {
  const { device, invite } = await searchParams;
  const query = new URLSearchParams();
  if (device) query.set("device", device);
  if (invite) query.set("invite", invite);
  await requireCustomerPage("/account/club" + (query.size ? "?" + query : ""));
  return <Club />;
}
