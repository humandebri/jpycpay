// Where: apps/frontend/src/lib/x402.mjs
// What: x402 v2 helpers for payload validation, headers, and CAIP-2 parsing.
// Why: centralize protocol parsing/encoding so routes stay small and consistent.
import { z } from "zod";
import { verifyMessage } from "viem";

export const X402_VERSION = 2;

export const PAYMENT_SIGNATURE_HEADER = "PAYMENT-SIGNATURE";
export const PAYMENT_REQUIRED_HEADER = "PAYMENT-REQUIRED";
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";
export const SIGN_IN_WITH_X_HEADER = "SIGN-IN-WITH-X";

const addressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/);
const hexSchema = z.string().regex(/^0x[0-9a-fA-F]+$/);
const hex32Schema = z.string().regex(/^0x[0-9a-fA-F]{64}$/);

export const paymentAuthorizationSchema = z.object({
  assetPrincipal: z.string().min(1),
  from: addressSchema,
  to: addressSchema,
  value: z.string().min(1),
  validAfter: z.string().default("0"),
  validBefore: z.string().min(1),
  nonce: hexSchema,
  signature: z.object({
    v: z.number().int().min(0).max(255),
    r: hex32Schema,
    s: hex32Schema,
  }),
});

export const paymentRequirementSchema = z.object({
  scheme: z.string().min(1),
  network: z.string().min(1),
  amount: z.string().min(1),
  asset: z.string().min(1),
  payTo: z.string().min(1),
  maxTimeoutSeconds: z.number().int().min(1),
  schema: z.record(z.unknown()).optional(),
  extra: z.record(z.unknown()).optional(),
});

export const paymentRequiredSchema = z.object({
  x402Version: z.number().int(),
  error: z.string().min(1),
  resource: z.object({
    url: z.string().url(),
    description: z.string().min(1),
    website: z.string().url().optional(),
    mimeType: z.string().min(1).optional(),
  }),
  accepts: z.array(paymentRequirementSchema).min(1),
  extensions: z.record(z.unknown()).optional(),
});

export const paymentPayloadSchema = z.object({
  x402Version: z.number().int(),
  payload: paymentAuthorizationSchema,
  accepted: paymentRequirementSchema,
  extensions: z.record(z.unknown()).optional(),
});

const signInWithXSchema = z.object({
  domain: z.string().min(1),
  address: addressSchema,
  statement: z.string().optional(),
  uri: z.string().url(),
  version: z.string().min(1),
  chainId: z.string().min(1),
  nonce: z.string().min(1),
  issuedAt: z.string().min(1),
  expirationTime: z.string().optional(),
  notBefore: z.string().optional(),
  requestId: z.string().optional(),
  resources: z.array(z.string().url()).optional(),
  signature: hexSchema,
  signatureScheme: z.string().min(1).optional(),
});

export function encodeBase64Json(value) {
  const json = JSON.stringify(value);
  return Buffer.from(json, "utf8").toString("base64");
}

export function decodeBase64Json(value) {
  const decoded = Buffer.from(value, "base64").toString("utf8");
  return JSON.parse(decoded);
}

export function parseCaip2ChainId(network) {
  const match = /^eip155:(\d+)$/.exec(network);
  if (!match) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function buildPaymentRequired({
  url,
  description,
  website,
  mimeType,
  accepts,
  error,
  extensions,
}) {
  return {
    x402Version: X402_VERSION,
    error,
    resource: {
      url,
      description,
      website,
      mimeType,
    },
    accepts,
    extensions,
  };
}

export function getX402Defaults() {
  const chainIdValue =
    process.env.X402_CHAIN_ID ?? process.env.NEXT_PUBLIC_CHAIN_ID ?? "";
  const network =
    process.env.X402_NETWORK ??
    (chainIdValue ? `eip155:${chainIdValue}` : "");

  // Defaults are intentionally conservative; override with env for production.
  return {
    scheme: process.env.X402_SCHEME ?? "exact",
    network,
    amount: process.env.X402_AMOUNT ?? "0",
    asset:
      process.env.X402_ASSET ?? process.env.NEXT_PUBLIC_JPYC_ADDRESS ?? "",
    payTo:
      process.env.X402_PAY_TO ??
      process.env.NEXT_PUBLIC_FACILITATOR_ADDRESS ??
      "merchant",
    maxTimeoutSeconds: Number.parseInt(
      process.env.X402_MAX_TIMEOUT_SECONDS ?? "60",
      10,
    ),
    description:
      process.env.X402_RESOURCE_DESCRIPTION ?? "JPYC gasless transfer",
    mimeType: process.env.X402_RESOURCE_MIME_TYPE ?? "application/json",
    website: process.env.X402_RESOURCE_WEBSITE,
  };
}

export function formatSiwxMessage(info) {
  const header = [
    `${info.domain} wants you to sign in with your account:`,
    info.address,
  ].join("\n");
  const statement = info.statement ? `\n\n${info.statement}` : "";
  const fields = [
    `URI: ${info.uri}`,
    `Version: ${info.version}`,
    `Chain ID: ${info.chainId}`,
    `Nonce: ${info.nonce}`,
    `Issued At: ${info.issuedAt}`,
  ];

  if (info.expirationTime) {
    fields.push(`Expiration Time: ${info.expirationTime}`);
  }
  if (info.notBefore) {
    fields.push(`Not Before: ${info.notBefore}`);
  }
  if (info.requestId) {
    fields.push(`Request ID: ${info.requestId}`);
  }
  if (info.resources && info.resources.length > 0) {
    fields.push("Resources:");
    info.resources.forEach((resource) => {
      fields.push(`- ${resource}`);
    });
  }

  return `${header}${statement}\n\n${fields.join("\n")}`;
}

export async function verifySignInWithX(value, expected) {
  const parsed = signInWithXSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: "Invalid SIGN-IN-WITH-X payload" };
  }

  const info = parsed.data;
  const signatureScheme = info.signatureScheme ?? "eip191";
  if (signatureScheme !== "eip191") {
    return { ok: false, error: "Unsupported signature scheme" };
  }

  if (expected.domain && info.domain !== expected.domain) {
    return { ok: false, error: "Domain mismatch" };
  }

  if (expected.uri && info.uri !== expected.uri) {
    return { ok: false, error: "URI mismatch" };
  }

  if (expected.chainId && info.chainId !== expected.chainId) {
    return { ok: false, error: "ChainId mismatch" };
  }

  const issuedAt = Date.parse(info.issuedAt);
  if (Number.isNaN(issuedAt)) {
    return { ok: false, error: "Invalid issuedAt" };
  }

  const now = Date.now();
  const skew = expected.maxIssuedSkewMs;
  if (skew && Math.abs(now - issuedAt) > skew) {
    return { ok: false, error: "issuedAt outside allowed window" };
  }

  if (info.expirationTime) {
    const expirationTime = Date.parse(info.expirationTime);
    if (Number.isNaN(expirationTime) || expirationTime <= now) {
      return { ok: false, error: "Signature expired" };
    }
  }

  if (info.notBefore) {
    const notBefore = Date.parse(info.notBefore);
    if (Number.isNaN(notBefore) || notBefore > now) {
      return { ok: false, error: "Signature not yet valid" };
    }
  }

  // Note: nonce uniqueness is not enforced without external storage.
  const message = formatSiwxMessage(info);
  const verified = await verifyMessage({
    address: info.address,
    message,
    signature: info.signature,
  });

  if (!verified) {
    return { ok: false, error: "Signature verification failed" };
  }

  return { ok: true, info };
}
