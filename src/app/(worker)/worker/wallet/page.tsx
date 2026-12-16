import { Pay } from "@/components/v2/Pay";
import { requireUser } from "@/lib/auth";
export default async function Wallet() {
  await requireUser();
  return <Pay />;
}
