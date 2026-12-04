import { createPrivateKey, createPublicKey, randomBytes, sign, verify } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const escrow = "0x14189945a10b4f41d8ca7ec8780f00a04269ccdd";
const fields = ["version", "chainId", "escrow", "orderId", "merchant", "evidenceHash", "nonce", "expiresAt"];

export function deliveryMessage(intent) {
  if (!intent || Object.keys(intent).length !== fields.length || intent.version !== 1
    || intent.chainId !== 44005 || intent.escrow !== escrow
    || !/^[1-9][0-9]{0,77}$/.test(intent.orderId) || typeof intent.orderId !== "string"
    || BigInt(intent.orderId) >= 2n ** 256n
    || !/^0x[a-f0-9]{40}$/.test(intent.merchant) || /^0x0{40}$/.test(intent.merchant)
    || !/^0x[a-f0-9]{64}$/.test(intent.evidenceHash) || /^0x0{64}$/.test(intent.evidenceHash)
    || !/^[a-f0-9]{64}$/.test(intent.nonce)
    || !Number.isSafeInteger(intent.expiresAt)) throw new Error("Invalid delivery attestation");
  return Buffer.from(JSON.stringify(["TrustPay merchant evidence", ...fields.map((field) => intent[field])]));
}

export function signDelivery(privateKey, orderId, merchant, evidenceHash, expiresAt) {
  if (privateKey.asymmetricKeyType !== "ml-dsa-65") throw new Error("ML-DSA-65 key required");
  const intent = { version: 1, chainId: 44005, escrow, orderId, merchant, evidenceHash,
    nonce: randomBytes(32).toString("hex"), expiresAt };
  return { intent, signature: sign(null, deliveryMessage(intent), privateKey).toString("base64") };
}

export function verifyDelivery({ intent, signature }, publicKey, expected, replayDir, now = Math.floor(Date.now() / 1000)) {
  const message = deliveryMessage(intent);
  if (publicKey.asymmetricKeyType !== "ml-dsa-65"
    || intent.merchant !== expected.merchant || intent.orderId !== expected.orderId
    || intent.evidenceHash !== expected.evidenceHash || intent.expiresAt <= now
    || intent.expiresAt > now + 86400 || typeof signature !== "string" || signature.length !== 4412
    || !verify(null, message, publicKey, Buffer.from(signature, "base64"))) {
    throw new Error("Delivery attestation rejected");
  }
  mkdirSync(replayDir, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(resolve(replayDir, `${intent.merchant}-${intent.nonce}`), message, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("Delivery attestation already consumed");
    throw error;
  }
  return intent;
}

function main([action, keyPath, orderId, merchant, evidenceHash, artifactPath, replayDir]) {
  const key = readFileSync(keyPath);
  if (action === "sign") {
    const artifact = signDelivery(createPrivateKey(key), orderId, merchant, evidenceHash, Math.floor(Date.now() / 1000) + 3600);
    writeFileSync(artifactPath, JSON.stringify(artifact), { mode: 0o600, flag: "wx" });
  } else if (action === "verify") {
    const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
    verifyDelivery(artifact, createPublicKey(key), { orderId, merchant, evidenceHash }, replayDir);
    process.stdout.write("Merchant evidence attestation verified and consumed.\n");
  } else {
    throw new Error("Use sign or verify with a key file, order ID, merchant, evidence hash and artifact file");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
