import { notFound } from "next/navigation";
import { parseOrderId } from "@/lib/commerce";
import OrderDetail from "@/components/order-detail";

export default async function Page({ params }: PageProps<"/dispute/[id]">) {
  const { id } = await params;
  if (parseOrderId(id) === null) notFound();
  return <OrderDetail id={id} dispute />;
}
