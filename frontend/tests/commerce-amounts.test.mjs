import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import ts from "typescript";

const sourceUrl = new URL("../src/lib/commerce.ts", import.meta.url);
const loader = registerHooks({
  load(url, context, next) {
    if (url !== sourceUrl.href) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(sourceUrl, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const commerce = await import(sourceUrl.href);
loader.deregister();

const { completedSalesVolume, money, parseOrderId, parseTokenInput,
  requireRawAmount, validateOrder, validateOrderPage, validateStats, validateProduct } = commerce;
const orderFeed = { more: false, counts: {}, indexed_through: 4807421, items: [] };
const address = "0x1111111111111111111111111111111111111111";

test("an order feed without the seller-only field cannot reach the old BigInt(undefined) path", () => {
  assert.throws(() => BigInt(orderFeed.completed_sales_raw), /undefined/);
  assert.equal(validateOrderPage(orderFeed), orderFeed);
  for (const role of ["mine", "courier", "disputes", "arbitrator"]) {
    assert.equal(completedSalesVolume(orderFeed, role), null);
  }
  assert.equal(completedSalesVolume(orderFeed, "seller"), "Amount unavailable");
  assert.equal(completedSalesVolume({ ...orderFeed, completed_sales_raw: null }, "seller"), "Amount unavailable");
  assert.equal(completedSalesVolume({ ...orderFeed, completed_sales_raw: "1e6" }, "seller"), "Amount unavailable");
  assert.equal(completedSalesVolume({ ...orderFeed, completed_sales_raw: "0" }, "seller"), "0 tUSD8");
  assert.equal(completedSalesVolume({ ...orderFeed, indexed_through: null, completed_sales_raw: "0" }, "seller"), "Amount unavailable");
});

test("invalid amount formats remain unavailable and cannot become a transaction amount", () => {
  for (const raw of [undefined, null, "", " ", "1.2", "1e6", "0x10", "-1", "001", "1\n", 0, 9007199254740992, false]) {
    assert.equal(money(raw), "Amount unavailable");
    assert.throws(() => requireRawAmount(raw, "payment"), /Missing or invalid payment/);
  }
});

test("tUSD8 display and transaction values preserve all six decimals beyond safe JS integers", () => {
  const raw = "9007199254740993";
  assert.equal(requireRawAmount(raw, "payment"), 9007199254740993n);
  assert.equal(money(raw), "9007199254.740993 tUSD8");
  assert.equal(money(1n), "0.000001 tUSD8");
  assert.equal(money("0"), "0 tUSD8");
  assert.equal(parseTokenInput("9007199254.740993"), 9007199254740993n);
  assert.equal(parseTokenInput("0.0000009"), null);
  assert.equal(parseTokenInput("1e-6"), null);
});

test("required API amounts fail validation before rendering payment controls", () => {
  assert.throws(() => validateOrderPage({ ...orderFeed, items: [{ order_id: "1", price_raw: null }] }), /indexed order price/);
  assert.throws(() => validateStats({ total_locked_raw: undefined }), /protocol locked funds/);
  assert.throws(() => validateProduct({ price_raw: "100", guarantee_raw: "101" }), /payment terms/);
  assert.throws(() => validateOrder({ price_raw: "100", seller_guarantee_raw: "50", locked_amount_raw: "0.1" }), /locked amount/);
  const order = { order_id: "1", buyer: address, seller: address, courier: address, status: "Completed",
    price_raw: "100", seller_guarantee_raw: "50", locked_amount_raw: "0", deadline: 1760000000, events: [] };
  assert.equal(validateOrder(order), order);
  assert.throws(() => validateOrder({ ...order, deadline: null }), /deadline/);
});

test("order IDs and on-chain amounts fit uint256 without numeric coercion", () => {
  const largest = (2n ** 256n - 1n).toString();
  const overflow = (2n ** 256n).toString();
  assert.equal(parseOrderId(largest), BigInt(largest));
  assert.equal(parseOrderId(overflow), null);
  assert.equal(parseOrderId(0), null);
  assert.equal(parseOrderId("0"), null);
  assert.throws(() => requireRawAmount(overflow, "payment"), /Missing or invalid payment/);
});
