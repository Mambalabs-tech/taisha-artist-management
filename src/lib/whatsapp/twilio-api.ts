/**
 * Twilio WhatsApp REST API client.
 *
 * Uses `fetch` (not the Twilio SDK) so the code runs on Cloudflare
 * Workers without Node.js-only dependencies. All Twilio API calls are
 * Basic-authenticated with Account SID + Auth Token.
 *
 * WhatsApp addresses use the `whatsapp:` prefix, e.g.
 * `whatsapp:+14155550123`. Callers are responsible for normalizing
 * phone numbers before passing them in.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from './encryption';

export interface TwilioCredentials {
  accountSid: string;
  authToken: string;
}

export interface TwilioSendResult {
  /** Twilio Message SID. */
  messageSid: string;
  /** Twilio status at send time. */
  status: string;
  /** To address as sent. */
  to: string;
  /** From address as sent. */
  from: string;
  /** Body text (for text messages). */
  body?: string | null;
  /** Error code if the send failed. */
  errorCode?: string | null;
  /** Error message if the send failed. */
  errorMessage?: string | null;
  /** Raw provider response (for debugging). */
  raw?: unknown;
}

export interface TwilioSendParams {
  to: string; // E.164 with optional whatsapp: prefix
  body?: string;
  mediaUrl?: string | null;
  messagingServiceSid?: string | null;
  contextMessageId?: string | null; // not used by Twilio, kept for parity
}

export interface TwilioMessageStatus {
  messageSid: string;
  status: string; // queued, sending, sent, delivered, read, failed, undelivered
  errorCode?: string | null;
  errorMessage?: string | null;
  dateUpdated?: string | null;
}

/**
 * Build the Twilio REST API base URL for an Account SID.
 */
function twilioBaseUrl(accountSid: string): string {
  return `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}`;
}

/**
 * Basic auth header for Twilio API calls.
 */
function twilioAuthHeader(accountSid: string, authToken: string): string {
  const token = `${accountSid}:${authToken}`;
  return `Basic ${btoa(token)}`;
}

/**
 * Send a text or media message via Twilio.
 */
export async function twilioSendMessage(
  credentials: TwilioCredentials,
  params: TwilioSendParams,
  from?: string | null,
  messagingServiceSid?: string | null,
): Promise<TwilioSendResult> {
  const url = `${twilioBaseUrl(credentials.accountSid)}/Messages.json`;

  const body = new URLSearchParams();
  body.set('To', params.to.startsWith('whatsapp:') ? params.to : `whatsapp:${params.to}`);
  // Twilio rejects a From + MessagingServiceSid pair on the same message:
  // a Messaging Service owns sender selection, otherwise use From directly.
  if (messagingServiceSid) {
    body.set('MessagingServiceSid', messagingServiceSid);
  } else if (from) {
    body.set('From', from.startsWith('whatsapp:') ? from : `whatsapp:${from}`);
  }
  if (params.body) body.set('Body', params.body);
  if (params.mediaUrl) body.set('MediaUrl', params.mediaUrl);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: twilioAuthHeader(credentials.accountSid, credentials.authToken),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  const response = (await res.json().catch(() => ({}))) as {
    sid?: string;
    status?: string;
    to?: string;
    from?: string;
    body?: string;
    error_code?: string | number | null;
    error_message?: string | null;
    // Twilio HTTP error responses use `code` / `message`.
    code?: string | number | null;
    message?: string | null;
  };

  if (!res.ok) {
    const rawCode = response.error_code ?? response.code ?? null;
    const errorCode =
      rawCode !== null && rawCode !== undefined && String(rawCode).length > 0
        ? String(rawCode)
        : `http_${res.status}`;
    return {
      messageSid: response.sid ?? '',
      status: response.status ?? 'failed',
      to: params.to,
      from: from ?? '',
      errorCode,
      errorMessage:
        response.error_message ?? response.message ?? `HTTP ${res.status}`,
      raw: response,
    };
  }

  return {
    messageSid: response.sid ?? '',
    status: response.status ?? 'sent',
    to: response.to ?? params.to,
    from: response.from ?? from ?? '',
    body: response.body ?? params.body ?? null,
    raw: response,
  };
}

/**
 * Fetch a single message's status from Twilio.
 */
export async function twilioFetchMessageStatus(
  credentials: TwilioCredentials,
  messageSid: string,
): Promise<TwilioMessageStatus | null> {
  const url = `${twilioBaseUrl(credentials.accountSid)}/Messages/${encodeURIComponent(messageSid)}.json`;

  const res = await fetch(url, {
    headers: {
      Authorization: twilioAuthHeader(credentials.accountSid, credentials.authToken),
    },
  });

  if (!res.ok) return null;

  const response = (await res.json().catch(() => ({}))) as {
    sid?: string;
    status?: string;
    error_code?: string | null;
    error_message?: string | null;
    date_updated?: string | null;
  };

  return {
    messageSid: response.sid ?? messageSid,
    status: response.status ?? 'unknown',
    errorCode: response.error_code ?? null,
    errorMessage: response.error_message ?? null,
    dateUpdated: response.date_updated ?? null,
  };
}

/**
 * Validate Twilio credentials by fetching the account resource.
 * Returns the account info if valid, null otherwise.
 */
export async function twilioValidateCredentials(
  credentials: TwilioCredentials,
): Promise<{ valid: true; accountSid: string; status: string; type: string } | { valid: false; reason: string }> {
  const url = `${twilioBaseUrl(credentials.accountSid)}.json`;

  const res = await fetch(url, {
    headers: {
      Authorization: twilioAuthHeader(credentials.accountSid, credentials.authToken),
    },
  });

  if (!res.ok) {
    if (res.status === 401) {
      return { valid: false, reason: 'invalid_credentials' };
    }
    return { valid: false, reason: `http_${res.status}` };
  }

  const response = (await res.json().catch(() => ({}))) as {
    sid?: string;
    status?: string;
    type?: string;
  };

  return {
    valid: true,
    accountSid: response.sid ?? credentials.accountSid,
    status: response.status ?? 'unknown',
    type: response.type ?? 'unknown',
  };
}

/**
 * Decrypt Twilio credentials stored in a whatsapp_config row.
 * Returns null when the row is not a Twilio config or decryption fails.
 */
export function decryptTwilioConfig(config: {
  provider?: string | null;
  account_sid?: string | null;
  auth_token?: string | null;
}): TwilioCredentials | null {
  if (config.provider !== 'twilio') return null;
  if (!config.account_sid || !config.auth_token) return null;

  let accountSid: string;
  let authToken: string;
  try {
    accountSid = decrypt(config.account_sid);
    authToken = decrypt(config.auth_token);
  } catch {
    return null;
  }

  return { accountSid, authToken };
}

/**
 * Normalize a phone number for Twilio WhatsApp: ensure `whatsapp:`
 * prefix and E.164 digits-only form.
 */
export function normalizeTwilioTo(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('whatsapp:')) return trimmed;
  return `whatsapp:${trimmed}`;
}

/**
 * Normalize a phone number for Twilio from E.164 digits-only to
 * `whatsapp:+E.164` form.
 */
export function formatTwilioTo(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  return `whatsapp:+${digits}`;
}
