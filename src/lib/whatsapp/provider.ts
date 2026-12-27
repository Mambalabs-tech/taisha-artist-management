/**
 * Multi-provider WhatsApp abstraction.
 *
 * Defines a clean interface that both Meta (Cloud API) and Twilio
 * implement, so the CRM's conversation, contact, message, flow,
 * automation, and AI logic stays provider-agnostic.
 *
 * Meta implementation lives in the existing route handlers and
 * send-message core. Twilio implementation lives in the new
 * twilio-* files. This module holds the interface, result types,
 * and the resolver that picks the right provider from the account's
 * whatsapp_config row(s).
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type WhatsAppProviderName = 'meta' | 'twilio';

// ---------------------------------------------------------------------------
// Shared result types
// ---------------------------------------------------------------------------

export interface SendMessageResult {
  /** Provider message id: Meta wamid or Twilio Message SID. */
  providerMessageId: string;
  /** Provider that handled the send. */
  provider: WhatsAppProviderName;
}

export interface InboundMessage {
  /** Normalized sender (E.164 digits only, or BSUID for username-only). */
  sender: string;
  /** Sender type hint: 'phone' | 'bsuid'. */
  senderType: 'phone' | 'bsuid';
  /** Message body text (null for media-only / unsupported). */
  text: string | null;
  /** Media URL (publicly accessible, or proxy path). */
  mediaUrl: string | null;
  /** Media MIME type. */
  mediaType: string | null;
  /** Provider message id (Meta wamid or Twilio Message SID). */
  providerMessageId: string;
  /** Timestamp the message was sent (ISO). */
  receivedAt: string;
  /** Optional reply context parent message id. */
  replyToMessageId?: string | null;
  /** Content type for the messages table CHECK constraint. */
  contentType:
    | 'text'
    | 'image'
    | 'document'
    | 'audio'
    | 'video'
    | 'location'
    | 'template'
    | 'interactive';
  /** Interactive reply id (button/list tap). */
  interactiveReplyId?: string | null;
}

// ---------------------------------------------------------------------------
// Provider interface
// ---------------------------------------------------------------------------

export interface WhatsAppProvider {
  /** Provider name. */
  readonly name: WhatsAppProviderName;

  /** Validate stored credentials with the provider. */
  validateCredentials: (
    config: WhatsAppConfigRow,
  ) => Promise<{ valid: boolean; reason?: string }>;

  /** Send a text message. Returns provider message id. */
  sendText: (
    config: WhatsAppConfigRow,
    to: string, // E.164 digits-only
    text: string,
    contextMessageId?: string | null,
  ) => Promise<SendMessageResult>;

  /** Send a template message. */
  sendTemplate: (
    config: WhatsAppConfigRow,
    to: string,
    templateName: string,
    templateLanguage: string,
    params?: string[],
    contextMessageId?: string | null,
  ) => Promise<SendMessageResult>;

  /** Send a media message. */
  sendMedia: (
    config: WhatsAppConfigRow,
    to: string,
    kind: 'image' | 'document' | 'audio' | 'video',
    mediaUrl: string,
    caption?: string | null,
    filename?: string | null,
    contextMessageId?: string | null,
  ) => Promise<SendMessageResult>;

  /** Process an inbound webhook request into normalized messages. */
  processInbound: (
    request: Request,
    accountId: string,
    configOwnerUserId: string,
  ) => Promise<{ messages: InboundMessage[]; handled: boolean }>;

  /** Get connection status. */
  getConnectionStatus: (
    config: WhatsAppConfigRow,
  ) => Promise<{ connected: boolean; reason?: string }>;
}

// ---------------------------------------------------------------------------
// Config row shape (superset of the DB row)
// ---------------------------------------------------------------------------

export interface WhatsAppConfigRow {
  id: string;
  account_id: string;
  user_id: string;
  provider: WhatsAppProviderName;
  phone_number_id?: string | null;
  waba_id?: string | null;
  access_token?: string | null;
  verify_token?: string | null;
  account_sid?: string | null;
  auth_token?: string | null;
  from_number?: string | null;
  messaging_service_sid?: string | null;
  environment?: 'sandbox' | 'production' | null;
  status: 'connected' | 'disconnected';
  registered_at?: string | null;
  last_registration_error?: string | null;
}

// ---------------------------------------------------------------------------
// Provider resolver
// ---------------------------------------------------------------------------

/**
 * Resolve the active WhatsApp provider for an account.
 *
 * Looks up the account's whatsapp_config row(s) and returns the
 * provider implementation matching the stored `provider` column.
 * Falls back to 'meta' for legacy rows without a provider.
 *
 * Returns null when no config exists for the account.
 */
export async function resolveWhatsAppProvider(
  db: SupabaseClient,
  accountId: string,
): Promise<{ provider: WhatsAppProvider; config: WhatsAppConfigRow } | null> {
  const { data: configs, error } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .order('provider', { ascending: true });

  if (error || !configs || configs.length === 0) return null;

  // Prefer an explicitly connected config. If both Meta and Twilio are
  // present, pick the one with status='connected'. If both are
  // connected, Meta wins (preserves existing behaviour for accounts
  // that only ever used Meta). If neither is connected, pick the first.
  const connected = configs.find((c) => c.status === 'connected');
  const config = connected ?? configs[0];
  const providerName = (config.provider as WhatsAppProviderName) ?? 'meta';

  const provider = createProvider(providerName);
  if (!provider) return null;

  return { provider, config: config as WhatsAppConfigRow };
}

/**
 * Resolve a specific provider by name for an account.
 */
export async function resolveWhatsAppProviderByName(
  db: SupabaseClient,
  accountId: string,
  providerName: WhatsAppProviderName,
): Promise<{ provider: WhatsAppProvider; config: WhatsAppConfigRow } | null> {
  const { data: config, error } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .eq('provider', providerName)
    .maybeSingle();

  if (error || !config) return null;

  const provider = createProvider(providerName);
  if (!provider) return null;

  return { provider, config: config as WhatsAppConfigRow };
}

/**
 * Factory: create a provider implementation by name.
 */
function createProvider(name: WhatsAppProviderName): WhatsAppProvider | null {
  switch (name) {
    case 'meta':
      return createMetaProvider();
    case 'twilio':
      return createTwilioProvider();
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Meta provider (thin adapter over existing Meta code)
// ---------------------------------------------------------------------------

function createMetaProvider(): WhatsAppProvider {
  return {
    name: 'meta',
    validateCredentials: async (config: WhatsAppConfigRow) => {
      const { verifyPhoneNumber } = await import('./meta-api');
      const { decrypt } = await import('./encryption');

      let accessToken: string;
      try {
        accessToken = decrypt(config.access_token!);
      } catch {
        return { valid: false, reason: 'decryption_failed' };
      }

      try {
        await verifyPhoneNumber({
          phoneNumberId: config.phone_number_id!,
          accessToken,
        });
        return { valid: true };
      } catch (err) {
        return {
          valid: false,
          reason: err instanceof Error ? err.message : 'meta_error',
        };
      }
    },

    sendText: async (config, to, text, contextMessageId) => {
      const { sendTextMessage } = await import('./meta-api');
      const { decrypt } = await import('./encryption');

      const accessToken = decrypt(config.access_token!);
      const result = await sendTextMessage({
        phoneNumberId: config.phone_number_id!,
        accessToken,
        to,
        text,
        contextMessageId: contextMessageId ?? undefined,
      });
      return {
        providerMessageId: result.messageId,
        provider: 'meta',
      };
    },

    sendTemplate: async (config, to, templateName, templateLanguage, params, contextMessageId) => {
      const { sendTemplateMessage } = await import('./meta-api');
      const { decrypt } = await import('./encryption');

      const accessToken = decrypt(config.access_token!);
      const result = await sendTemplateMessage({
        phoneNumberId: config.phone_number_id!,
        accessToken,
        to,
        accountId: config.account_id,
        templateName,
        language: templateLanguage,
        template: undefined,
        messageParams: undefined,
        params: params || [],
        contextMessageId: contextMessageId ?? undefined,
      });
      return {
        providerMessageId: result.messageId,
        provider: 'meta',
      };
    },

    sendMedia: async (config, to, kind, mediaUrl, caption, filename, contextMessageId) => {
      const { sendMediaMessage } = await import('./meta-api');
      const { decrypt } = await import('./encryption');

      const accessToken = decrypt(config.access_token!);
      const result = await sendMediaMessage({
        phoneNumberId: config.phone_number_id!,
        accessToken,
        accountId: config.account_id,
        to,
        kind,
        link: mediaUrl,
        caption: caption || undefined,
        filename: filename || undefined,
        contextMessageId: contextMessageId ?? undefined,
      });
      return {
        providerMessageId: result.messageId,
        provider: 'meta',
      };
    },

    processInbound: async () => {
      // Meta inbound is handled by the existing Meta webhook route
      // (/api/whatsapp/webhook), not through this provider interface.
      return { messages: [], handled: false };
    },

    getConnectionStatus: async (config) => {
      const { decrypt } = await import('./encryption');
      let accessToken: string;
      try {
        accessToken = decrypt(config.access_token!);
      } catch {
        return { connected: false, reason: 'decryption_failed' };
      }
      try {
        const { verifyPhoneNumber } = await import('./meta-api');
        await verifyPhoneNumber({ phoneNumberId: config.phone_number_id!, accessToken });
        return { connected: true };
      } catch {
        return { connected: false, reason: 'meta_api_error' };
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Twilio provider
// ---------------------------------------------------------------------------

function createTwilioProvider(): WhatsAppProvider {
  return {
    name: 'twilio',
    validateCredentials: async (config: WhatsAppConfigRow) => {
      const { twilioValidateCredentials, decryptTwilioConfig } = await import(
        './twilio-api'
      );

      const creds = decryptTwilioConfig({
        provider: config.provider,
        account_sid: config.account_sid ?? null,
        auth_token: config.auth_token ?? null,
      });
      if (!creds) {
        return { valid: false, reason: 'decryption_failed' };
      }

      const result = await twilioValidateCredentials(creds);
      if (result.valid) {
        return { valid: true };
      }
      return { valid: false, reason: result.reason };
    },

    sendText: async (config, to, text, contextMessageId) => {
      const { twilioSendMessage, decryptTwilioConfig, formatTwilioTo } = await import(
        './twilio-api'
      );

      const creds = decryptTwilioConfig({
        provider: config.provider,
        account_sid: config.account_sid ?? null,
        auth_token: config.auth_token ?? null,
      });
      if (!creds) {
        throw new Error('Twilio credentials not available');
      }

      const result = await twilioSendMessage(
        creds,
        { to: formatTwilioTo(to), body: text },
        config.from_number ?? undefined,
        config.messaging_service_sid ?? undefined,
      );

      if (result.errorCode) {
        throw new Error(result.errorMessage ?? `Twilio send failed: ${result.errorCode}`);
      }

      return {
        providerMessageId: result.messageSid,
        provider: 'twilio',
      };
    },

    sendTemplate: async () => {
      // Twilio doesn't use Meta-style templates. Twilio WhatsApp uses
      // Message Services or Template SIDs configured in the Twilio
      // Console. For now throw a clear error.
      throw new Error('Template messages not yet supported for Twilio provider');
    },

    sendMedia: async (config, to, kind, mediaUrl, caption, filename, contextMessageId) => {
      const { twilioSendMessage, decryptTwilioConfig, formatTwilioTo } = await import(
        './twilio-api'
      );

      const creds = decryptTwilioConfig({
        provider: config.provider,
        account_sid: config.account_sid ?? null,
        auth_token: config.auth_token ?? null,
      });
      if (!creds) {
        throw new Error('Twilio credentials not available');
      }

      const result = await twilioSendMessage(
        creds,
        { to: formatTwilioTo(to), body: caption || undefined, mediaUrl },
        config.from_number ?? undefined,
        config.messaging_service_sid ?? undefined,
      );

      if (result.errorCode) {
        throw new Error(result.errorMessage ?? `Twilio send failed: ${result.errorCode}`);
      }

      return {
        providerMessageId: result.messageSid,
        provider: 'twilio',
      };
    },

    processInbound: async () => {
      // Twilio inbound is handled by the dedicated Twilio webhook route
      // (/api/whatsapp/twilio/webhook).
      return { messages: [], handled: false };
    },

    getConnectionStatus: async (config) => {
      const { twilioValidateCredentials, decryptTwilioConfig } = await import(
        './twilio-api'
      );

      const creds = decryptTwilioConfig({
        provider: config.provider,
        account_sid: config.account_sid ?? null,
        auth_token: config.auth_token ?? null,
      });
      if (!creds) {
        return { connected: false, reason: 'decryption_failed' };
      }

      const result = await twilioValidateCredentials(creds);
      return result.valid
        ? { connected: true }
        : { connected: false, reason: result.reason };
    },
  };
}
