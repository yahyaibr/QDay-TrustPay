import { getAddress, zeroHash, type Hex } from "viem";
import { ESCROW } from "@/config/contracts";
import { parseOrderId, type Order } from "@/lib/commerce";

export function deliveryData(order: Order, evidenceHash: Hex, expiry: bigint) {
  const orderId = parseOrderId(order.order_id);
  if (orderId === null) throw new Error("Invalid order ID for delivery proof.");
  return {
    domain: { name: "QDay TrustPay", version: "1", chainId: 44005, verifyingContract: ESCROW.address },
    types: { Delivery: [
      { name: "orderId", type: "uint256" }, { name: "buyer", type: "address" },
      { name: "courier", type: "address" }, { name: "evidenceHash", type: "bytes32" },
      { name: "expiry", type: "uint256" },
    ] },
    primaryType: "Delivery",
    message: { orderId, buyer: getAddress(order.buyer), courier: getAddress(order.courier), evidenceHash, expiry },
  } as const;
}

export function parseProof(text: string, order: Order, now: bigint) {
  const value = JSON.parse(text);
  if (!value || value.orderId !== order.order_id || value.chainId !== 44005
    || typeof value.contract !== "string" || value.contract.toLowerCase() !== ESCROW.address.toLowerCase()
    || typeof value.evidenceHash !== "string" || !/^0x[0-9a-f]{64}$/i.test(value.evidenceHash)
    || value.evidenceHash.toLowerCase() === zeroHash || typeof value.signature !== "string"
    || !/^0x[0-9a-f]{130}$/i.test(value.signature) || typeof value.expiry !== "string"
    || !/^[0-9]{1,12}$/.test(value.expiry)) throw new Error("Invalid delivery proof for this order and network.");
  const expiry = BigInt(value.expiry);
  if (expiry <= now || expiry > BigInt(order.deadline)) throw new Error("Delivery proof is expired or exceeds the order deadline.");
  return { evidenceHash: value.evidenceHash as Hex, expiry, signature: value.signature as Hex };
}
