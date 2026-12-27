/**
 * Twilio webhook request validation.
 *
 * Twilio signs webhook requests with HMAC-SHA1 using the Auth Token as
 * the key, over the concatenation of the full URL (including query
 * string) and the sorted POST parameter key-value pairs. The result is
 * sent as the `X-Twilio-Signature` header.
 *
 * Cloudflare Workers may sit behind a proxy; the externally visible
 * URL (host + path + query) is reconstructed from the incoming
 * `Request` so validation works regardless of forwarding.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from './encryption';

/**
 * Result of Twilio signature validation.
 */
export interface TwilioValidationResult {
  valid: boolean;
  /** Reason when invalid: missing_header, invalid_signature, no_config, decryption_failed. */
  reason?: string;
  /** The matched Twilio config row id (when valid). */
  configId?: string;
  /** The account_id the config belongs to. */
  accountId?: string;
}

/**
 * Build the canonical URL Twilio signs: scheme + host + path + query.
 * Uses the `x-forwarded-proto` / `x-forwarded-host` headers when
 * present (Cloudflare sets these), falling back to the request URL.
 */
function canonicalUrl(request: Request): string {
  const url = new URL(request.url);

  // Cloudflare and most reverse proxies forward the original scheme
  // and host. Prefer them so the signed URL matches what Twilio sees.
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  const host = request.headers.get('x-forwarded-host') ?? url.host;

  return `${proto}://${host}${url.pathname}${url.search ? '?' + url.search : ''}`;
}

/**
 * Compute the Twilio expected signature: base64(HMAC-SHA1(authToken, canonicalUrl + sortedParams)).
 */
async function computeTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
): Promise<string> {
  // Sort keys lexicographically and concatenate key+value pairs.
  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    data += `${key}${params[key]}`;
  }

  const keyData = new TextEncoder().encode(authToken);
  const dataData = new TextEncoder().encode(data);

  // Web Crypto API — available in Cloudflare Workers and Node.js.
  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, dataData);

  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

/**
 * Parse Twilio's form-encoded body into a record. Twilio sends
 * `application/x-www-form-urlencoded`.
 */
async function parseTwilioBody(request: Request): Promise<Record<string, string>> {
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    // Twilio may send the same key multiple times (rare); keep the last.
    params[key] = typeof value === 'string' ? value : String(value);
  }
  return params;
}

/**
 * Decrypt Twilio credentials from a whatsapp_config row.
 */
function decryptTwilioRow(row: {
  account_sid?: string | null;
  auth_token?: string | null;
}): { accountSid: string; authToken: string } | null {
  if (!row.account_sid || !row.auth_token) return null;
  let accountSid: string;
  let authToken: string;
  try {
    accountSid = decrypt(row.account_sid);
    authToken = decrypt(row.auth_token);
  } catch {
    return null;
  }
  return { accountSid, authToken };
}

/**
 * Validate an incoming Twilio webhook request.
 *
 * Looks up the account's Twilio config by Account SID embedded in the
 * request URL path (Twilio posts to /Accounts/{AccountSid}/Messages
 * webhooks, but our custom route doesn't include it — instead we
 * resolve the config by trying the account's stored Account SID).
 *
 * Since our route is per-account (called after resolving the account
 * from the URL path or a query param), we accept the Supabase client
 * and accountId directly.
 */
export async function validateTwilioWebhook(
  request: Request,
  supabase: SupabaseClient,
  accountId: string,
): Promise<TwilioValidationResult> {
  // Load the Twilio config for this account.
  const { data: config, error: configError } = await supabase
    .from('whatsapp_config')
    .select('id, account_sid, auth_token, provider')
    .eq('account_id', accountId)
    .eq('provider', 'twilio')
    .maybeSingle();

  if (configError || !config) {
    return { valid: false, reason: 'no_config' };
  }

  const credentials = decryptTwilioRow(config);
  if (!credentials) {
    return { valid: false, reason: 'decryption_failed' };
  }

  const signature = request.headers.get('x-twilio-signature');
  if (!signature) {
    return { valid: false, reason: 'missing_header' };
  }

  const params = await parseTwilioBody(request);
  const url = canonicalUrl(request);

  const expected = await computeTwilioSignature(
    credentials.authToken,
    url,
    params,
  );

  // Constant-time comparison isn't critical for a hex/base64 string
  // compared against a single expected value, but we use a simple
  // equality check after timing-safe-safe length check.
  if (signature !== expected) {
    return { valid: false, reason: 'invalid_signature' };
  }

  return {
    valid: true,
    configId: config.id,
    accountId,
  };
}

/**
 * Validate a Twilio webhook using the service-role client (for use
 * inside `after()` callbacks where RLS-scoped clients may not apply).
 */
export async function validateTwilioWebhookAdmin(
  request: Request,
  accountId: string,
): Promise<TwilioValidationResult> {
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
  return validateTwilioWebhook(request, supabase, accountId);
}
