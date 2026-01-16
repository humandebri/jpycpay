// Where: apps/frontend/src/lib/x402.d.ts
// What: TypeScript declarations for the x402 helpers used in routes and tests.
// Why: keep route handlers type-safe without introducing any/unknown casts.
import type { ZodType } from "zod";

export type PaymentAuthorization = {
  assetPrincipal: string;
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
  signature: {
    v: number;
    r: string;
    s: string;
  };
};

export type PaymentRequirement = {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  schema?: Record<string, unknown>;
  extra?: Record<string, unknown>;
};

export type PaymentRequired = {
  x402Version: number;
  error: string;
  resource: {
    url: string;
    description: string;
    website?: string;
    mimeType?: string;
  };
  accepts: PaymentRequirement[];
  extensions?: Record<string, unknown>;
};

export type PaymentPayload = {
  x402Version: number;
  payload: PaymentAuthorization;
  accepted: PaymentRequirement;
  extensions?: Record<string, unknown>;
};

export type SignInWithX = {
  domain: string;
  address: string;
  statement?: string;
  uri: string;
  version: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
  notBefore?: string;
  requestId?: string;
  resources?: string[];
  signature: string;
  signatureScheme?: string;
};

export type SignInWithXVerifyOptions = {
  domain?: string;
  uri?: string;
  chainId?: string;
  maxIssuedSkewMs?: number;
};

export type SignInWithXVerifyResult =
  | { ok: true; info: SignInWithX }
  | { ok: false; error: string };

export const X402_VERSION: number;

export const PAYMENT_SIGNATURE_HEADER: string;
export const PAYMENT_REQUIRED_HEADER: string;
export const PAYMENT_RESPONSE_HEADER: string;
export const SIGN_IN_WITH_X_HEADER: string;

export const paymentAuthorizationSchema: ZodType<PaymentAuthorization>;
export const paymentRequirementSchema: ZodType<PaymentRequirement>;
export const paymentRequiredSchema: ZodType<PaymentRequired>;
export const paymentPayloadSchema: ZodType<PaymentPayload>;

export function encodeBase64Json(value: unknown): string;
export function decodeBase64Json(value: string): unknown;
export function parseCaip2ChainId(network: string): number | null;
export function buildPaymentRequired(args: {
  url: string;
  description: string;
  website?: string;
  mimeType?: string;
  accepts: PaymentRequirement[];
  error: string;
  extensions?: Record<string, unknown>;
}): PaymentRequired;
export function getX402Defaults(): {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  description: string;
  mimeType: string;
  website?: string;
};
export function formatSiwxMessage(info: SignInWithX): string;
export function verifySignInWithX(
  value: unknown,
  expected: SignInWithXVerifyOptions,
): Promise<SignInWithXVerifyResult>;
