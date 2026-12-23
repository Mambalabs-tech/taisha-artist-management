import crypto from 'crypto';

/** Slack rejects request timestamps older than five minutes by default. */
export const SLACK_SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verify a Slack `X-Slack-Signature` header using the signing secret.
 *
 * Slack signs `v0:<unix_timestamp>:<raw_body>` with HMAC-SHA256 and
 * sends `v0=<hex>`. Verification is fail-closed: missing secret,
 * missing headers, malformed timestamp, stale timestamp, or any
 * signature mismatch returns false. Comparison is constant-time.
 *
 * `rawBody` MUST be the exact unparsed request bytes — re-serialising
 * JSON changes whitespace and invalidates the signature.
 */
export function verifySlackSignature(options: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  signingSecret: string | undefined;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const {
    rawBody,
    signature,
    timestamp,
    signingSecret,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = SLACK_SIGNATURE_TOLERANCE_SECONDS,
  } = options;

  if (!signingSecret || !signature || !timestamp) return false;
  if (!/^\d{10,11}$/.test(timestamp)) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return false;
  }

  const expected =
    'v0=' +
    crypto
      .createHmac('sha256', signingSecret)
      .update(`v0:${timestamp}:${rawBody}`, 'utf8')
      .digest('hex');

  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Compute the signature header value (used by tests and local tooling). */
export function signSlackBody(
  rawBody: string,
  signingSecret: string,
  timestampSeconds: number,
): string {
  return (
    'v0=' +
    crypto
      .createHmac('sha256', signingSecret)
      .update(`v0:${timestampSeconds}:${rawBody}`, 'utf8')
      .digest('hex')
  );
}

/** Constant-time comparison for Slack OAuth `state` and other tokens. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/** Deterministic idempotency key (SHA-256 hex) for a Slack event. */
export function slackEventKey(input: {
  accountId: string;
  eventType: string;
  resourceId?: string;
  discriminator?: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      [
        input.accountId,
        input.eventType,
        input.resourceId ?? '',
        input.discriminator ?? '',
      ].join('|'),
      'utf8',
    )
    .digest('hex');
}
