// Where: apps/frontend/src/lib/x402.test.mjs
// What: Node test coverage for base64 and CAIP-2 parsing helpers.
// Why: ensure protocol helpers stay stable without extra test dependencies.
import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeBase64Json,
  encodeBase64Json,
  parseCaip2ChainId,
} from "./x402.mjs";

test("base64 roundtrip keeps JSON payload intact", () => {
  const payload = { x402Version: 2, data: { ok: true, count: 3 } };
  const encoded = encodeBase64Json(payload);
  const decoded = decodeBase64Json(encoded);
  assert.deepEqual(decoded, payload);
});

test("parseCaip2ChainId handles eip155 identifiers", () => {
  assert.equal(parseCaip2ChainId("eip155:137"), 137);
  assert.equal(parseCaip2ChainId("eip155:1"), 1);
});

test("parseCaip2ChainId rejects unknown formats", () => {
  assert.equal(parseCaip2ChainId("137"), null);
  assert.equal(parseCaip2ChainId("solana:devnet"), null);
});
