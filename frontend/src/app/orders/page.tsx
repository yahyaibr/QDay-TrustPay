import { Heading } from "@/components/commerce-ui";
import { OrderList } from "@/components/order-list";

export default function Orders() {
  return <div className="stack"><Heading title="My orders" description="Track purchases, sales and deliveries associated with your wallet." /><OrderList /></div>;
}
