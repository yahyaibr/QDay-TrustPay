import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { signDelivery, verifyDelivery } from "./pq-delivery.mjs";

const signer = generateKeyPairSync("ml-dsa-65");
const other = generateKeyPairSync("ml-dsa-65");
const expected = { merchant: `0x${"1".repeat(40)}`, orderId: "10", evidenceHash: `0x${"e".repeat(64)}` };
const now = 1700000000;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "trustpay-pq-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const artifact = signDelivery(signer.privateKey, expected.orderId, expected.merchant, expected.evidenceHash, now + 60);
  return { dir, artifact };
}

test("valid ML-DSA-65 delivery attestation is verified exactly once", (t) => {
  const { dir, artifact } = fixture(t);
  assert.deepEqual(verifyDelivery(artifact, signer.publicKey, expected, dir, now), artifact.intent);
  assert.throws(() => verifyDelivery(artifact, signer.publicKey, expected, dir, now), /consumed/);
});

test("modified message and signature fail verification", (t) => {
  const { dir, artifact } = fixture(t);
  assert.throws(() => verifyDelivery({ ...artifact, intent: { ...artifact.intent, expiresAt: now + 61 } },
    signer.publicKey, expected, dir, now), /rejected/);
  const signature = Buffer.from(artifact.signature, "base64");
  signature[0] ^= 1;
  assert.throws(() => verifyDelivery({ ...artifact, signature: signature.toString("base64") },
    signer.publicKey, expected, dir, now), /rejected/);
});

test("wrong key, wrong merchant and expiration fail verification", (t) => {
  const { dir, artifact } = fixture(t);
  assert.throws(() => verifyDelivery(artifact, other.publicKey, expected, dir, now), /rejected/);
  assert.throws(() => verifyDelivery(artifact, signer.publicKey, { ...expected, merchant: `0x${"2".repeat(40)}` },
    dir, now), /rejected/);
  assert.throws(() => verifyDelivery(artifact, signer.publicKey, expected, dir, now + 60), /rejected/);
});
