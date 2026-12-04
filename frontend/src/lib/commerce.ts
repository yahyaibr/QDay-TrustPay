import { encodeAbiParameters, formatUnits, isAddress, keccak256, maxUint256, parseUnits, toHex, type Address, type Hex } from "viem";

export type Product = {
  id: string; name: string; category: string; description: string; image_url: string;
  seller: Address; price_raw: string; guarantee_raw: string; active: boolean;
};
export type Checkout = Product & { buyer: Address; courier: Address; product_hash: Hex; chain_id: number; escrow: Address };
export type EscrowEvent = { order_id: string; tx_hash: Hex; event: string; block: number; log_index: number; details: Record<string, string> };
export type Order = {
  order_id: string; status: string; buyer: Address; seller: Address; courier: Address;
  price_raw: string; seller_guarantee_raw: string; locked_amount_raw: string; deadline: number;
  product_hash: Hex; shipping_hash: Hex; delivery_hash: Hex; product: Product | null; events: EscrowEvent[];
};
export type OrderPage = {
  items: { order_id: string; status: string; product_name: string; price_raw: string; tx_hash: Hex }[];
  more: boolean; completed_sales_raw?: string | null; counts: Record<string, number>; indexed_through: number | null;
};
export type Evidence = { id: string; wallet: Address; kind: string; text: string; digest: Hex };
export type Stats = { total_locked_raw: string; total_orders: number; total_users: number; solvent: boolean };

export function agentPurchaseScope(product: Product, buyer: Address, courier: Address, escrow: Address) {
  const terms = {
    active: product.active, buyer: buyer.toLowerCase(), category: product.category,
    chain_id: 44005, courier: courier.toLowerCase(), description: product.description,
    escrow: escrow.toLowerCase(), guarantee_raw: product.guarantee_raw,
    id: product.id, image_url: product.image_url, name: product.name, price_raw: product.price_raw,
    seller: product.seller.toLowerCase(), version: 1,
  };
  // The backend hashes the same compact, key-sorted UTF-8 JSON.
  const digest = keccak256(toHex(JSON.stringify(terms, Object.keys(terms).sort())));
  return keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }],
    [keccak256(toHex(`TrustPay listing v1:${product.id}`)), BigInt(product.price_raw), BigInt(product.guarantee_raw), digest],
  ));
}

const tokenDecimals = 6;
const unsignedInteger = /^(0|[1-9][0-9]*)$/;

export function rawAmount(raw: unknown): bigint | null {
  if (typeof raw === "bigint") return raw >= 0n ? raw : null;
  if (typeof raw !== "string" || !unsignedInteger.test(raw)) return null;
  return BigInt(raw);
}

export function requireRawAmount(raw: unknown, label: string): bigint {
  if (typeof raw !== "string") throw new Error(`Missing or invalid ${label} in the API response.`);
  const amount = rawAmount(raw);
  if (amount === null || amount > maxUint256) {
    throw new Error(`Missing or invalid ${label} in the API response.`);
  }
  return amount;
}

export function tokenValue(amount: bigint) {
  return formatUnits(amount, tokenDecimals);
}

export function money(raw: unknown) {
  const amount = rawAmount(raw);
  return amount === null ? "Amount unavailable" : `${tokenValue(amount)} tUSD8`;
}

export function parseTokenInput(input: string): bigint | null {
  if (!/^[0-9]{1,78}(\.[0-9]{1,6})?$/.test(input)) return null;
  const amount = parseUnits(input, tokenDecimals);
  return amount <= maxUint256 ? amount : null;
}

export function parseOrderId(raw: unknown): bigint | null {
  if (typeof raw !== "string" || !/^[1-9][0-9]{0,77}$/.test(raw)) return null;
  const id = BigInt(raw);
  return id <= maxUint256 ? id : null;
}

export function validateProduct<T extends Product>(product: T): T {
  const price = requireRawAmount(product?.price_raw, "product price");
  const collateral = requireRawAmount(product?.guarantee_raw, "product collateral");
  if (price === 0n || collateral === 0n || collateral > price) {
    throw new Error("The API returned invalid product payment terms.");
  }
  if (typeof product.seller !== "string" || !isAddress(product.seller, { strict: false })
    || ![product.id, product.name, product.category, product.description, product.image_url].every((value) => typeof value === "string")
    || typeof product.active !== "boolean") {
    throw new Error("The API returned an invalid product.");
  }
  return product;
}

export function validateProductPage<T extends { items: Product[] }>(page: T): T {
  if (!Array.isArray(page?.items)) throw new Error("The API returned an invalid product list.");
  page.items.forEach(validateProduct);
  return page;
}

export function validateOrder(order: Order): Order {
  requireRawAmount(order?.price_raw, "order price");
  requireRawAmount(order.seller_guarantee_raw, "order collateral");
  requireRawAmount(order.locked_amount_raw, "locked amount");
  if (parseOrderId(order.order_id) === null) throw new Error("The API returned an invalid order ID.");
  if (!Number.isSafeInteger(order.deadline) || order.deadline < 0 || order.deadline > 8_640_000_000_000) {
    throw new Error("The API returned an invalid order deadline.");
  }
  if (![order.buyer, order.seller, order.courier].every((address) => typeof address === "string" && isAddress(address, { strict: false }))
    || typeof order.status !== "string") {
    throw new Error("The API returned invalid order participants or status.");
  }
  validateEvents(order.events);
  return order;
}

export function validateEvents(events: EscrowEvent[]): EscrowEvent[] {
  if (!Array.isArray(events) || !events.every((event) => typeof event?.event === "string"
    && parseOrderId(event.order_id) !== null && typeof event.tx_hash === "string"
    && validCount(event.block) && validCount(event.log_index))) {
    throw new Error("The API returned an invalid escrow timeline.");
  }
  return events;
}

export function validateOrderPage(page: OrderPage): OrderPage {
  if (!Array.isArray(page?.items)) throw new Error("The API returned an invalid order list.");
  if (typeof page.more !== "boolean" || (page.indexed_through !== null && !validCount(page.indexed_through))
    || !page.counts || typeof page.counts !== "object" || Array.isArray(page.counts)
    || !Object.values(page.counts).every(validCount)) {
    throw new Error("The API returned invalid order totals.");
  }
  for (const item of page.items) {
    requireRawAmount(item?.price_raw, "indexed order price");
    if (parseOrderId(item.order_id) === null) throw new Error("The API returned an invalid indexed order ID.");
  }
  return page;
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function validateStats(stats: Stats): Stats {
  requireRawAmount(stats?.total_locked_raw, "protocol locked funds");
  if (!validCount(stats.total_orders) || !validCount(stats.total_users) || typeof stats.solvent !== "boolean") {
    throw new Error("The API returned invalid protocol statistics.");
  }
  return stats;
}

export function completedSalesVolume(page: OrderPage, role: string): string | null {
  if (role !== "seller") return null;
  return money(page.indexed_through === null ? undefined : page.completed_sales_raw);
}

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export async function api<T>(path: string, token?: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (typeof options?.body === "string") headers.set("Content-Type", "application/json");
  const timeout = path.startsWith("/ai/orders/") ? 125000 : 18000;
  const response = await fetch(`/api/backend${path}`, {
    ...options, headers, cache: "no-store",
    signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${response.status})`);
  }
  return response.json();
}

export function describe(error: unknown) {
  if (!(error instanceof Error)) return "Request failed";
  if (error.name === "TimeoutError") return "The request timed out. Try again.";
  if ("shortMessage" in error && typeof error.shortMessage === "string") return error.shortMessage;
  return error.message;
}

export function resolveOrderRole(
  address: string | undefined,
  chainId: number | undefined,
  order: Pick<Order, "buyer" | "seller" | "courier" | "status"> | undefined,
  buyerAccount: string | undefined,
  arbitrator: boolean,
) {
  if (!address || !order || chainId !== 44005) return undefined;

  const same = (a: string, b: string) =>
    a.toLowerCase() === b.toLowerCase();

  const ownsBuyer = !!buyerAccount && same(buyerAccount, order.buyer);

  if (ownsBuyer && same(address, order.seller) &&
      ["Created", "Accepted"].includes(order.status)) {
    return "seller";
  }

  if (ownsBuyer) return "buyer";

  return (["buyer", "seller", "courier"] as const)
    .find((role) => same(address, order[role]))
    ?? (arbitrator ? "arbitrator" : undefined);
}
