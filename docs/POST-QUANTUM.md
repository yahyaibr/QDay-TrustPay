# Post-quantum evidence

The [official QDay PQC SDK](https://github.com/qday-io/qday-pqc-sdk) wraps liboqs and supports FIPS 204 ML-DSA-65. The [QDay precompile guide](https://wiki.qday.info/Knowledge/technical/developer-guide/precompiled-contracts/) describes lattice-signature verification as a phased capability. TrustPay includes an application-layer evidence tool using the same ML-DSA-65 algorithm through Node 24 and OpenSSL. The SDK itself is not a runtime dependency.

A merchant signs a domain-separated message binding Aevum, escrow, order, merchant address, evidence digest, expiry and random nonce. The verifier pins the merchant public key independently of the artifact, verifies expected order fields, checks expiry and consumes the nonce in its local replay directory. Keep that directory persistent and shared among verifiers that need one replay domain. The attestation remains supplemental evidence and requires an independently established merchant wallet-to-key association. It incurs no EVM verification gas and cannot release escrow or prove physical delivery.

```sh
node --test --test-isolation=none scripts/pq-delivery.test.mjs
openssl genpkey -algorithm ML-DSA-65 -out merchant.key
chmod 600 merchant.key
openssl pkey -in merchant.key -pubout -out merchant.pub
node scripts/pq-delivery.mjs sign merchant.key "$ORDER_ID" "$MERCHANT" "$EVIDENCE_HASH" attestation.json
node scripts/pq-delivery.mjs verify merchant.pub "$ORDER_ID" "$MERCHANT" "$EVIDENCE_HASH" attestation.json /var/lib/trustpay-attestations
```

Use a lowercase merchant address and evidence hash. Keep private keys in a protected directory. Owner and worker blockchain signatures use the conventional EVM path. There is no V3 on-chain PQ verifier.
