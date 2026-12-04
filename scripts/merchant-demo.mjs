const base = new URL(process.env.TRUSTPAY_API_URL ?? "http://127.0.0.1:3000/api/backend/");
if (!base.pathname.endsWith("/")) base.pathname += "/";
if (base.protocol !== "https:" && !(base.protocol === "http:" && base.hostname === "127.0.0.1")) {
  throw new Error("Use HTTPS or a local loopback URL");
}

const token = process.env.TRUSTPAY_MERCHANT_TOKEN;
if (!token) throw new Error("Sign in with a merchant wallet and supply a short-lived JWT");

async function get(path) {
  const response = await fetch(new URL(path, base), {
    headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Merchant request failed with HTTP ${response.status}`);
  return response.json();
}

const listings = await get("commerce/seller/products");
const orders = await get("commerce/orders?role=seller");
const [latest] = orders.items;
const receiptTimeline = latest
  ? (await get(`commerce/orders/${encodeURIComponent(latest.order_id)}`)).events
  : [];
console.log(JSON.stringify({
  listings: listings.items.map(({ id, name, active, price_raw }) => ({ id, name, active, price_raw })),
  indexed_through: orders.indexed_through,
  orders: orders.items,
  receiptTimeline,
}, null, 2));
