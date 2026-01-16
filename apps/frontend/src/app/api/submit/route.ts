// Where: apps/frontend/src/app/api/submit/route.ts
// What: Accept x402 v2 payment payloads and emit v2 headers.
// Why: Align the submit endpoint with the x402 v2 HTTP transport rules.
import { NextResponse } from "next/server";
import { hexToBytes, type Hex } from "viem";
import { Principal } from "@dfinity/principal";
import { getRelayerActor } from "@/lib/relayer-client";
import {
  buildPaymentRequired,
  decodeBase64Json,
  encodeBase64Json,
  getX402Defaults,
  parseCaip2ChainId,
  paymentAuthorizationSchema,
  paymentPayloadSchema,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  SIGN_IN_WITH_X_HEADER,
  verifySignInWithX,
  X402_VERSION,
} from "@/lib/x402.mjs";

export const dynamic = "force-dynamic";

// Accept a small clock skew for SIWx issuedAt validation.
const MAX_ISSUED_SKEW_MS = 5 * 60 * 1000;
const PAYMENT_REQUIRED_STATUS = 402;

const isHexString = (value: string): value is Hex =>
  /^0x[0-9a-fA-F]+$/.test(value);

const buildPaymentRequiredResponse = (
  requestUrl: URL,
  defaults: ReturnType<typeof getX402Defaults>,
) => {
  const accepts = [
    {
      scheme: defaults.scheme,
      network: defaults.network,
      amount: defaults.amount,
      asset: defaults.asset,
      payTo: defaults.payTo,
      maxTimeoutSeconds: defaults.maxTimeoutSeconds,
    },
  ];

  const required = buildPaymentRequired({
    url: requestUrl.toString(),
    description: defaults.description,
    website: defaults.website ?? requestUrl.origin,
    mimeType: defaults.mimeType,
    accepts,
    error: "No PAYMENT-SIGNATURE header provided",
  });

  const response = NextResponse.json(
    { error: required.error },
    { status: PAYMENT_REQUIRED_STATUS },
  );
  response.headers.set(PAYMENT_REQUIRED_HEADER, encodeBase64Json(required));
  return response;
};

export async function POST(request: Request) {
  const defaults = getX402Defaults();
  const url = new URL(request.url);
  const paymentHeader = request.headers.get(PAYMENT_SIGNATURE_HEADER);
  const signInHeader = request.headers.get(SIGN_IN_WITH_X_HEADER);

  if (!defaults.network || !defaults.asset || !defaults.amount || !defaults.scheme) {
    return NextResponse.json(
      { error: "x402 configuration is missing" },
      { status: 500 },
    );
  }
  if (!Number.isFinite(defaults.maxTimeoutSeconds) || defaults.maxTimeoutSeconds <= 0) {
    return NextResponse.json(
      { error: "x402 timeout configuration is invalid" },
      { status: 500 },
    );
  }

  let payload = null;
  let accepted = null;

  if (paymentHeader) {
    let decoded;
    try {
      decoded = decodeBase64Json(paymentHeader);
    } catch {
      return NextResponse.json(
        { error: "Invalid PAYMENT-SIGNATURE header" },
        { status: 400 },
      );
    }

    const parsed = paymentPayloadSchema.safeParse(decoded);
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      return NextResponse.json({ error: message }, { status: 400 });
    }

    if (parsed.data.x402Version !== X402_VERSION) {
      return NextResponse.json(
        { error: "Unsupported x402 version" },
        { status: 400 },
      );
    }

    payload = parsed.data.payload;
    accepted = parsed.data.accepted;
  } else if (signInHeader) {
    // SIWx allows a signed identity proof to unlock the endpoint without payment headers.
    let decoded;
    try {
      decoded = decodeBase64Json(signInHeader);
    } catch {
      return NextResponse.json(
        { error: "Invalid SIGN-IN-WITH-X header" },
        { status: 400 },
      );
    }

    const siwx = await verifySignInWithX(decoded, {
      domain: url.hostname,
      uri: url.origin,
      chainId: defaults.network,
      maxIssuedSkewMs: MAX_ISSUED_SKEW_MS,
    });
    if (!siwx.ok) {
      return NextResponse.json({ error: siwx.error }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = paymentAuthorizationSchema.safeParse(json);
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      return NextResponse.json({ error: message }, { status: 400 });
    }

    payload = parsed.data;
    accepted = {
      scheme: defaults.scheme,
      network: defaults.network,
      amount: defaults.amount,
      asset: defaults.asset,
      payTo: defaults.payTo,
      maxTimeoutSeconds: defaults.maxTimeoutSeconds,
    };
  } else {
    return buildPaymentRequiredResponse(url, defaults);
  }

  if (!payload || !accepted) {
    return NextResponse.json(
      { error: "Invalid payment payload" },
      { status: 400 },
    );
  }

  const chainId = parseCaip2ChainId(accepted.network);
  if (!chainId) {
    return NextResponse.json(
      { error: "Unsupported network format" },
      { status: 400 },
    );
  }
  if (defaults.network && accepted.network !== defaults.network) {
    return NextResponse.json(
      { error: "Network mismatch" },
      { status: 400 },
    );
  }
  if (defaults.asset && accepted.asset !== defaults.asset) {
    return NextResponse.json(
      { error: "Asset mismatch" },
      { status: 400 },
    );
  }

  if (!isHexString(payload.from) || !isHexString(payload.to)) {
    return NextResponse.json(
      { error: "Invalid address format" },
      { status: 400 },
    );
  }
  if (!isHexString(payload.nonce)) {
    return NextResponse.json(
      { error: "Invalid nonce format" },
      { status: 400 },
    );
  }
  if (!isHexString(payload.signature.r) || !isHexString(payload.signature.s)) {
    return NextResponse.json(
      { error: "Invalid signature format" },
      { status: 400 },
    );
  }

  const actor = await getRelayerActor();

  const result = await actor.submit_authorization({
    chain_id: BigInt(chainId),
    asset: Principal.fromText(payload.assetPrincipal),
    from: hexToBytes(payload.from),
    to: hexToBytes(payload.to),
    value: BigInt(payload.value),
    valid_after: BigInt(payload.validAfter ?? "0"),
    valid_before: BigInt(payload.validBefore),
    nonce: hexToBytes(payload.nonce),
    sig_v: payload.signature.v,
    sig_r: hexToBytes(payload.signature.r),
    sig_s: hexToBytes(payload.signature.s),
  });

  if ("Err" in result) {
    return NextResponse.json(
      { error: result.Err },
      { status: 502 },
    );
  }

  const response = NextResponse.json({ txHash: result.Ok });
  response.headers.set(
    PAYMENT_RESPONSE_HEADER,
    encodeBase64Json({ txHash: result.Ok }),
  );
  return response;
}
