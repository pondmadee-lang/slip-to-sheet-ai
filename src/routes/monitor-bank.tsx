import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { getDashboard } from "@/lib/slip.functions";
import { Nav } from "@/components/Nav";
import { PageHeader } from "@/components/PageHeader";
import { MasterAccounts } from "@/components/MasterAccounts";

const monitorQuery = queryOptions({
  queryKey: ["dashboard"],
  queryFn: () => getDashboard(),
  staleTime: 60_000,
  refetchInterval: 60_000,
  retry: false,
});

export const Route = createFileRoute("/monitor-bank")({
  head: () => ({ meta: [{ title: "Monitor Bank — ตารางเทพ" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(monitorQuery),
  component: MonitorBankPage,
});

function MonitorBankPage() {
  const { data } = useSuspenseQuery(monitorQuery);
  return (
    <div className="w-full px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <PageHeader title="Monitor Bank" sticker="shark" tilt="-rotate-6" subtitle={`${data.today} · ${data.accounts.length} บัญชี · เรียงเปอร์เซ็นต์ใช้วงเงินมากไปน้อย บัญชีเต็มหรือเกินวงเงินขึ้นก่อน · ยังไม่กำหนดวงเงินอยู่ท้าย · อัปเดตทุก 1 นาที`} />
      <MasterAccounts accounts={data.accounts} />
    </div>
  );
}
