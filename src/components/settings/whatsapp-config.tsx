'use client';

import {
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import { toast } from 'sonner';
import {
  Eye,
  EyeOff,
  Copy,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  AlertTriangle,
  RotateCcw,
  Zap,
  Phone,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from './settings-panel-head';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import type { WhatsAppConfig as WhatsAppConfigType } from '@/types';
import { cn } from '@/lib/utils';

const MASKED_TOKEN = '••••••••••••••••';

type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';
type ResetReason = 'token_corrupted' | 'meta_api_error' | null;
type ProviderName = 'meta' | 'twilio';

type WabaSubscription = {
  checked: boolean;
  subscribed: boolean | null;
  app_id_match: boolean | null;
  error?: string;
};

type MetaErrorMeta = {
  code: number | null;
  subcode: number | null;
  fbtrace_id: string | null;
  step: string;
  field?: string | null;
  message?: string | null;
};

type MetaFailure = { message: string; meta: MetaErrorMeta | null };

const META_ID_RE = /^\d+$/;

export function WhatsAppConfig() {
  const t = useTranslations('Settings.whatsapp');
  const supabase = createClient();
  const {
    user,
    accountId,
    loading: authLoading,
    profileLoading,
    canEditSettings,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [configsByProvider, setConfigsByProvider] = useState<
    Partial<Record<ProviderName, WhatsAppConfigType>>
  >({});
  const [connectionByProvider, setConnectionByProvider] = useState<
    Record<ProviderName, ConnectionStatus>
  >({ meta: 'unknown', twilio: 'unknown' });
  const [messageByProvider, setMessageByProvider] = useState<
    Record<ProviderName, string>
  >({ meta: '', twilio: '' });
  const [resetReasonByProvider, setResetReasonByProvider] = useState<
    Record<ProviderName, ResetReason>
  >({ meta: null, twilio: null });
  const [statusMeta, setStatusMeta] = useState<MetaErrorMeta | null>(null);
  const [saveFailure, setSaveFailure] = useState<MetaFailure | null>(null);
  const [wabaSubscription, setWabaSubscription] =
    useState<WabaSubscription | null>(null);

  const loadedAccountIdRef = useRef<string | null>(null);

  // Meta form fields
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [pin, setPin] = useState('');
  const [tokenEdited, setTokenEdited] = useState(false);
  const [verifyEdited, setVerifyEdited] = useState(false);

  // Twilio form fields
  const [twilioAccountSid, setTwilioAccountSid] = useState('');
  const [twilioAuthToken, setTwilioAuthToken] = useState('');
  const [twilioAccountSidEdited, setTwilioAccountSidEdited] = useState(false);
  const [twilioFromNumber, setTwilioFromNumber] = useState('');
  const [twilioMessagingServiceSid, setTwilioMessagingServiceSid] =
    useState('');
  const [twilioEnvironment, setTwilioEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [twilioTokenEdited, setTwilioTokenEdited] = useState(false);
  const [twilioShowToken, setTwilioShowToken] = useState(false);

  // Inbound-media mirror
  const [mirrorMedia, setMirrorMedia] = useState(true);
  const [savingMirror, setSavingMirror] = useState(false);

  // Active provider selection
  const [activeProvider, setActiveProvider] = useState<ProviderName | null>(
    null
  );

  const metaConfig = configsByProvider.meta ?? null;
  const twilioConfig = configsByProvider.twilio ?? null;
  const config = activeProvider === 'twilio' ? twilioConfig : metaConfig;
  const connectionStatus: ConnectionStatus =
    connectionByProvider[activeProvider ?? 'meta'];
  const statusMessage = messageByProvider[activeProvider ?? 'meta'] ?? '';
  const resetReason = resetReasonByProvider[activeProvider ?? 'meta'] ?? null;

  const isRegistered = Boolean(metaConfig?.registered_at);
  const lastRegistrationError = metaConfig?.last_registration_error ?? null;

  const [verifyingRegistration, setVerifyingRegistration] = useState(false);
  type RegistrationProbe = {
    live: boolean;
    checks: Record<string, boolean | null>;
    errors?: string[];
    last_registration_error?: string | null;
    registered_at?: string | null;
    subscribed_apps_at?: string | null;
  };
  const [registrationProbe, setRegistrationProbe] =
    useState<RegistrationProbe | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '';

  const twilioWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/twilio/webhook`
      : '';

  const twilioStatusUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/twilio/status`
      : '';

  const setProviderConnection = (
    provider: ProviderName,
    status: ConnectionStatus
  ) => {
    setConnectionByProvider((prev) => ({ ...prev, [provider]: status }));
  };
  const setProviderMessage = (provider: ProviderName, message: string) => {
    setMessageByProvider((prev) => ({ ...prev, [provider]: message }));
  };
  const setProviderResetReason = (
    provider: ProviderName,
    reason: ResetReason
  ) => {
    setResetReasonByProvider((prev) => ({ ...prev, [provider]: reason }));
  };

  const fetchConfig = useCallback(async (acctId: string) => {
    setLoading(true);
    try {
      // Try with provider ordering first (requires migration 084).
      // Fall back to unordered query if the provider column doesn't exist
      // yet on the production database.
      let { data, error } = await supabase
        .from('whatsapp_config')
        .select('*')
        .eq('account_id', acctId)
        .order('provider', { ascending: true });

      if (error && error.message && (
        error.message.includes('provider') ||
        error.message.includes('column')
      )) {
        console.warn('provider column not found, retrying without order:', error.message);
        ({ data, error } = await supabase
          .from('whatsapp_config')
          .select('*')
          .eq('account_id', acctId));
      }

      if (error) {
        console.error('Failed to load config rows:', error);
      }

      const rows = (Array.isArray(data) ? data : []) as WhatsAppConfigType[];
      const metaRow = rows.find((c) => (c.provider ?? 'meta') === 'meta') ?? null;
      const twilioRow = rows.find((c) => c.provider === 'twilio') ?? null;

      setConfigsByProvider({
        meta: metaRow ?? undefined,
        twilio: twilioRow ?? undefined,
      });

      // Prefer the persisted active row (migration 085), then a connected
      // row, then the first row.
      const activeRow =
        rows.find((c) => c.is_active === true) ??
        rows.find((c) => c.status === 'connected') ??
        rows[0] ??
        null;
      setActiveProvider(
        activeRow ? ((activeRow.provider ?? 'meta') as ProviderName) : null
      );

      // Load Meta form fields from the Meta row (if any).
      if (metaRow) {
        setPhoneNumberId(metaRow.phone_number_id || '');
        setWabaId(metaRow.waba_id || '');
        setAccessToken(MASKED_TOKEN);
        setVerifyToken(metaRow.verify_token ? MASKED_TOKEN : '');
        setVerifyEdited(false);
        setPin('');
        setTokenEdited(false);
      } else {
        setPhoneNumberId('');
        setWabaId('');
        setAccessToken('');
        setVerifyToken('');
        setPin('');
        setTokenEdited(false);
        setVerifyEdited(false);
      }

      // Load Twilio form fields from the Twilio row (if any). Stored
      // secrets render masked; unchanged masked fields are omitted when
      // saving so the server reuses the encrypted values.
      if (twilioRow) {
        setTwilioAccountSid(twilioRow.account_sid ? MASKED_TOKEN : '');
        setTwilioAuthToken(twilioRow.auth_token ? MASKED_TOKEN : '');
        setTwilioFromNumber(twilioRow.from_number || '');
        setTwilioMessagingServiceSid(twilioRow.messaging_service_sid || '');
        setTwilioEnvironment(
          (twilioRow.environment as 'sandbox' | 'production') || 'sandbox'
        );
        setTwilioAccountSidEdited(false);
        setTwilioTokenEdited(false);
      } else {
        setTwilioAccountSid('');
        setTwilioAuthToken('');
        setTwilioFromNumber('');
        setTwilioMessagingServiceSid('');
        setTwilioEnvironment('sandbox');
        setTwilioAccountSidEdited(false);
        setTwilioTokenEdited(false);
      }

      setMirrorMedia(metaRow?.mirror_inbound_media !== false);
      setRegistrationProbe(null);

      // Verify each configured provider's health independently so the
      // status for one never masks the other.
      const providerRows: Array<[ProviderName, WhatsAppConfigType]> = [];
      if (metaRow) providerRows.push(['meta', metaRow]);
      if (twilioRow) providerRows.push(['twilio', twilioRow]);

      const nextConnections: Record<ProviderName, ConnectionStatus> = {
        meta: 'disconnected',
        twilio: 'disconnected',
      };
      const nextMessages: Record<ProviderName, string> = { meta: '', twilio: '' };
      const nextReset: Record<ProviderName, ResetReason> = {
        meta: null,
        twilio: null,
      };
      let metaErrorValue: MetaErrorMeta | null = null;
      let wabaValue: WabaSubscription | null = null;

      await Promise.all(
        providerRows.map(async ([provider]) => {
          try {
            const res = await fetch(
              `/api/whatsapp/config?provider=${provider}`,
              { method: 'GET', cache: 'no-store' }
            );
            const payload = await res.json();

            if (payload.connected) {
              nextConnections[provider] = 'connected';
              nextReset[provider] = null;
              nextMessages[provider] = '';
              if (provider === 'meta') {
                metaErrorValue = null;
                wabaValue = payload.waba_subscription ?? null;
              }
            } else {
              nextConnections[provider] = 'disconnected';
              const reason: ResetReason = payload.needs_reset
                ? 'token_corrupted'
                : payload.reason === 'meta_api_error'
                  ? 'meta_api_error'
                  : null;
              nextReset[provider] = reason;
              nextMessages[provider] = payload.message || '';
              if (provider === 'meta') {
                metaErrorValue = payload.meta ?? null;
                wabaValue = null;
              }
            }
          } catch (err) {
            console.error('Health check failed:', provider, err);
            nextConnections[provider] = 'disconnected';
          }
        })
      );

      setConnectionByProvider(nextConnections);
      setMessageByProvider(nextMessages);
      setResetReasonByProvider(nextReset);
      setStatusMeta(metaErrorValue);
      setWabaSubscription(wabaValue);
    } catch (err) {
      console.error('fetchConfig error:', err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!user || !accountId) {
      loadedAccountIdRef.current = null;
      setLoading(false);
      return;
    }
    if (loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    fetchConfig(accountId);
  }, [authLoading, profileLoading, user?.id, accountId, fetchConfig]);

  // ====================================================================
  // Meta handlers (existing behaviour preserved)
  // ====================================================================

  async function handleToggleMirrorMedia(next: boolean) {
    if (!metaConfig || !accountId || savingMirror) return;
    const previous = mirrorMedia;
    setMirrorMedia(next);
    setSavingMirror(true);
    try {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ mirror_inbound_media: next })
        .eq('account_id', accountId)
        .eq('provider', 'meta');
      if (error) throw new Error(error.message);
      setConfigsByProvider((prev) => ({
        ...prev,
        meta: prev.meta ? { ...prev.meta, mirror_inbound_media: next } : prev.meta,
      }));
    } catch (error) {
      console.error('Failed to update media retention setting:', error);
      setMirrorMedia(previous);
      toast.error(t('mirrorInboundSaveFailed'));
    } finally {
      setSavingMirror(false);
    }
  }

  async function handleSave() {
    if (!phoneNumberId.trim()) {
      toast.error(t('phoneNumberIdRequired'));
      return;
    }
    if (!META_ID_RE.test(phoneNumberId.trim())) {
      toast.error(t('phoneNumberIdNotNumeric'));
      return;
    }
    if (wabaId.trim() && !META_ID_RE.test(wabaId.trim())) {
      toast.error(t('wabaIdNotNumeric'));
      return;
    }
    if (!metaConfig && (!accessToken.trim() || !tokenEdited)) {
      toast.error(t('accessTokenRequired'));
      return;
    }

    try {
      setSaving(true);

      const payload: Record<string, unknown> = {
        provider: 'meta',
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim() || null,
        ...(verifyEdited &&
        verifyToken.trim() &&
        verifyToken.trim() !== MASKED_TOKEN
          ? { verify_token: verifyToken.trim() }
          : {}),
        pin: pin.trim() || null,
      };

      if (
        tokenEdited &&
        accessToken !== MASKED_TOKEN &&
        accessToken.trim()
      ) {
        payload.access_token = accessToken.trim();
      } else if (metaConfig) {
        toast.error(t('reenterAccessToken'));
        setSaving(false);
        return;
      }

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        setSaveFailure({
          message: data.error || t('saveFailed'),
          meta: data.meta ?? null,
        });
        toast.error(data.error || t('saveFailed'), { duration: 10000 });
        setSaving(false);
        return;
      }
      setSaveFailure(null);

      if (data.registered === false && data.registration_error) {
        setSaveFailure({
          message: t('savedButRegistrationFailed', {
            error: data.registration_error,
          }),
          meta: data.meta ?? null,
        });
        toast.error(
          t('savedButRegistrationFailed', { error: data.registration_error }),
          { duration: 12000 }
        );
      } else if (data.registration_skipped) {
        toast.success(t('savedRegistrationSkipped'), {
          duration: 10000,
        });
        setPin('');
      } else {
        toast.success(
          data.phone_info?.verified_name
            ? t('liveWithName', { name: data.phone_info.verified_name })
            : t('connectedGeneric')
        );
        setPin('');
      }

      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('Save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    try {
      setTesting(true);
      const res = await fetch('/api/whatsapp/config?provider=meta', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await res.json();

      if (payload.connected) {
        setProviderConnection('meta', 'connected');
        setProviderResetReason('meta', null);
        setProviderMessage('meta', '');
        setStatusMeta(null);
        setWabaSubscription(payload.waba_subscription ?? null);
        toast.success(
          payload.phone_info?.verified_name
            ? t('connectedTo', { name: payload.phone_info.verified_name })
            : t('apiConnectionOk')
        );
      } else {
        setProviderConnection('meta', 'disconnected');
        setProviderResetReason(
          'meta',
          payload.needs_reset
            ? 'token_corrupted'
            : payload.reason === 'meta_api_error'
              ? 'meta_api_error'
              : null
        );
        setProviderMessage('meta', payload.message || '');
        setStatusMeta(payload.meta ?? null);
        setWabaSubscription(null);
        toast.error(payload.message || t('apiConnectionFailed'), {
          duration: 10000,
        });
      }
    } catch (err) {
      console.error('Test connection error:', err);
      setProviderConnection('meta', 'disconnected');
      toast.error(t('connectionTestFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyRegistration() {
    setVerifyingRegistration(true);
    setRegistrationProbe(null);
    try {
      const res = await fetch('/api/whatsapp/config/verify-registration', {
        method: 'GET',
      });
      const data = (await res.json()) as RegistrationProbe;
      setRegistrationProbe(data);
      if (data.live) {
        toast.success(t('fullyWired'));
      } else {
        toast.error(t('notFullyRegistered'), { duration: 8000 });
      }
      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('verify-registration failed:', err);
      toast.error(t('verifyEndpointUnreachable'));
    } finally {
      setVerifyingRegistration(false);
    }
  }

  async function handleReset() {
    if (!confirm(t('resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);
      const res = await fetch('/api/whatsapp/config?provider=meta', {
        method: 'DELETE',
      });
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }

      toast.success(t('resetDone'));
      if (accountId) {
        await fetchConfig(accountId);
      } else {
        setConfigsByProvider((prev) => ({ ...prev, meta: undefined }));
        setPhoneNumberId('');
        setWabaId('');
        setAccessToken('');
        setVerifyToken('');
        setTokenEdited(false);
        setVerifyEdited(false);
        setProviderConnection('meta', 'disconnected');
        setProviderResetReason('meta', null);
        setProviderMessage('meta', '');
        setStatusMeta(null);
        setSaveFailure(null);
        setWabaSubscription(null);
      }
    } catch (err) {
      console.error('Reset error:', err);
      toast.error(t('resetFailed'));
    } finally {
      setResetting(false);
    }
  }

  // ====================================================================
  // Twilio handlers
  // ====================================================================

  async function handleSaveTwilio() {
    const needsSid = !twilioConfig || twilioAccountSidEdited;
    const needsToken = !twilioConfig || twilioTokenEdited;
    if (
      !twilioFromNumber.trim() ||
      (needsSid &&
        (!twilioAccountSid.trim() || twilioAccountSid === MASKED_TOKEN)) ||
      (needsToken &&
        (!twilioAuthToken.trim() || twilioAuthToken === MASKED_TOKEN))
    ) {
      toast.error(t('twilioCredentialsRequired'));
      return;
    }

    try {
      setSaving(true);

      const payload: Record<string, unknown> = {
        provider: 'twilio',
        from_number: twilioFromNumber.trim(),
        messaging_service_sid: twilioMessagingServiceSid.trim() || null,
        environment: twilioEnvironment,
      };
      if (!twilioConfig || twilioAccountSidEdited) {
        payload.account_sid = twilioAccountSid.trim();
      }
      if (!twilioConfig || twilioTokenEdited) {
        payload.auth_token = twilioAuthToken.trim();
      }

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('saveFailed'), { duration: 10000 });
        setSaving(false);
        return;
      }

      toast.success(t('connectedGeneric'));
      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('Twilio save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestTwilioConnection() {
    try {
      setTesting(true);
      const res = await fetch('/api/whatsapp/config?provider=twilio', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await res.json();

      if (payload.connected && payload.provider === 'twilio') {
        setProviderConnection('twilio', 'connected');
        setProviderResetReason('twilio', null);
        setProviderMessage('twilio', '');
        toast.success(
          t('connectedTo', { name: payload.account_sid || 'Twilio' })
        );
      } else {
        setProviderConnection('twilio', 'disconnected');
        setProviderResetReason(
          'twilio',
          payload.needs_reset ? 'token_corrupted' : null
        );
        setProviderMessage('twilio', payload.message || '');
        toast.error(payload.message || t('apiConnectionFailed'), {
          duration: 10000,
        });
      }
    } catch (err) {
      console.error('Twilio test connection error:', err);
      setProviderConnection('twilio', 'disconnected');
      toast.error(t('connectionTestFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function handleResetTwilio() {
    if (!confirm(t('resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);
      const res = await fetch(
        '/api/whatsapp/config?provider=twilio',
        { method: 'DELETE' }
      );
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }

      toast.success(t('resetDone'));
      setTwilioAccountSid('');
      setTwilioAuthToken('');
      setTwilioAccountSidEdited(false);
      setTwilioFromNumber('');
      setTwilioMessagingServiceSid('');
      setTwilioEnvironment('sandbox');
      setTwilioTokenEdited(false);
      if (accountId) {
        await fetchConfig(accountId);
      } else {
        setConfigsByProvider((prev) => ({ ...prev, twilio: undefined }));
        setProviderConnection('twilio', 'disconnected');
        setProviderResetReason('twilio', null);
        setProviderMessage('twilio', '');
      }
    } catch (err) {
      console.error('Twilio reset error:', err);
      toast.error(t('resetFailed'));
    } finally {
      setResetting(false);
    }
  }

  function handleCopyWebhookUrl(url: string) {
    navigator.clipboard.writeText(url);
    toast.success(t('webhookCopied'));
  }

  if (loading) {
    return (
      <section className="animate-in fade-in-50 duration-200">
        <SettingsPanelHead title={t("title")} description={t("description")} />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      </section>
    );
  }

  const showResetBanner = resetReason === 'token_corrupted';

  async function handleSelectProvider(provider: ProviderName) {
    setActiveProvider(provider);
    const row = configsByProvider[provider];
    if (!row || row.is_active || !accountId || !canEditSettings) return;

    try {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ is_active: true })
        .eq('account_id', accountId)
        .eq('provider', provider);
      if (error) throw new Error(error.message);
      setConfigsByProvider((prev) => ({
        meta: prev.meta
          ? { ...prev.meta, is_active: provider === 'meta' }
          : prev.meta,
        twilio: prev.twilio
          ? { ...prev.twilio, is_active: provider === 'twilio' }
          : prev.twilio,
      }));
    } catch (err) {
      console.error('Failed to switch active provider:', err);
      toast.error(t('saveFailed'));
    }
  }

  const renderMetaDetails = (meta: MetaErrorMeta) => (
    <div className="mt-2 space-y-0.5 text-[11px] leading-relaxed text-muted-foreground break-all">
      <p>
        {t('metaErrorStep')}: <code>{meta.step}</code>
        {meta.code !== null && meta.code !== undefined && (
          <>
            {' · '}
            {t('metaErrorCode')}:{' '}
            <code>
              {meta.code}
              {meta.subcode !== null && meta.subcode !== undefined ? `/${meta.subcode}` : ''}
            </code>
          </>
        )}
      </p>
      {meta.fbtrace_id && (
        <>
          {' · '}
          {t('metaErrorTrace')}: <code>{meta.fbtrace_id}</code>
        </>
      )}
      {meta.message && (
        <p>{t('metaErrorMessage')}: {meta.message}</p>
      )}
      <p>{t('metaErrorDetailsHint')}</p>
    </div>
  );

  return (
    <section className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* Provider selection cards */}
        <div className="space-y-6 min-w-0">
          {/* Corrupted-token reset banner */}
          {showResetBanner && (
            <Alert className="bg-amber-950/40 border-amber-600/40">
              <div className="flex items-start gap-3">
                <AlertTriangle className="size-5 text-amber-400 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <AlertTitle className="text-amber-200 mb-1">
                    {t('tokenCorrupted')}
                  </AlertTitle>
                  <AlertDescription className="text-amber-100/80 text-sm">
                    {statusMessage}
                  </AlertDescription>
                  <Button
                    onClick={
                      activeProvider === 'twilio'
                        ? handleResetTwilio
                        : handleReset
                    }
                    disabled={resetting}
                    size="sm"
                    className="mt-3 bg-amber-600 hover:bg-amber-700 text-white"
                  >
                    {resetting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        {t('resetting')}
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" />
                        {t('resetConfig')}
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </Alert>
          )}

          {/* Last save failed */}
          {saveFailure && (
            <Alert className="bg-red-950/30 border-red-700/50">
              <div className="flex items-start gap-3">
                <XCircle className="size-5 text-red-400 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <AlertTitle className="text-red-200 mb-1">
                    {t('lastSaveFailed')}
                  </AlertTitle>
                  <AlertDescription className="text-red-100/80 text-sm">
                    {saveFailure.message}
                  </AlertDescription>
                  {saveFailure.meta && renderMetaDetails(saveFailure.meta)}
                </div>
              </div>
            </Alert>
          )}

          {/* Provider cards */}
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">
                {t('providerSelectionTitle')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('providerSelectionDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2 md:items-stretch">
                {(['meta', 'twilio'] as const).map((provider) => {
                  const selected = activeProvider === provider;
                  const providerConfig =
                    provider === 'meta' ? metaConfig : twilioConfig;
                  const isConnected =
                    Boolean(providerConfig) &&
                    connectionByProvider[provider] === 'connected';
                  const name =
                    provider === 'meta'
                      ? t('providerMetaName')
                      : t('providerTwilioName');
                  const description =
                    provider === 'meta'
                      ? t('providerMetaDesc')
                      : t('providerTwilioDesc');

                  return (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => handleSelectProvider(provider)}
                      aria-pressed={selected}
                      className={cn(
                        'flex h-full min-w-0 flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-foreground hover:bg-muted/50'
                      )}
                    >
                      <span className="flex w-full min-w-0 items-center gap-2">
                        <Phone className="size-5 shrink-0" />
                        <span className="font-semibold min-w-0 truncate">
                          {name}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'line-clamp-2 min-h-8 text-xs leading-relaxed',
                          selected
                            ? 'text-primary-foreground/80'
                            : 'text-muted-foreground'
                        )}
                      >
                        {description}
                      </span>
                      <span className="mt-auto flex min-h-5 w-full flex-wrap items-center gap-1.5 pt-1 text-xs">
                        {selected && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-emerald-700">
                            {t('active')}
                          </span>
                        )}
                        {isConnected && (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1',
                              selected
                                ? 'text-primary-foreground/90'
                                : 'text-muted-foreground'
                            )}
                          >
                            <CheckCircle2 className="size-3.5 shrink-0" />
                            {t('credentialsValid')}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Connection status */}
          <Alert className="bg-card border-border">
            <div className="flex items-center gap-2">
              {connectionStatus === 'connected' ? (
                <CheckCircle2 className="size-4 text-primary" />
              ) : (
                <XCircle className="size-4 text-red-500" />
              )}
              <AlertTitle className="text-foreground mb-0">
                {connectionStatus === 'connected'
                  ? t('credentialsValid')
                  : t('notConnected')}
              </AlertTitle>
            </div>
            <AlertDescription className="text-muted-foreground">
              {connectionStatus === 'connected'
                ? t('connectedDesc')
                : statusMessage || t('notConnectedDesc')}
            </AlertDescription>
            {activeProvider === 'meta' &&
              connectionStatus === 'connected' &&
              wabaSubscription?.checked && (
                <p className="mt-1 text-xs">
                  {wabaSubscription.subscribed === false
                    ? t('wabaNotSubscribed')
                    : wabaSubscription.subscribed === true
                      ? t('wabaSubscribed')
                      : wabaSubscription.error}
                </p>
              )}
            {activeProvider === 'meta' &&
              connectionStatus !== 'connected' &&
              statusMeta &&
              renderMetaDetails(statusMeta)}
          </Alert>

          {/* Registration status (Meta only) */}
          {activeProvider === 'meta' && metaConfig && (
            <Alert
              className={
                isRegistered
                  ? 'bg-emerald-950/30 border-emerald-700/50'
                  : 'bg-amber-950/30 border-amber-700/50'
              }
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {isRegistered ? (
                    <CheckCircle2 className="size-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="size-4 text-amber-400" />
                  )}
                  <AlertTitle
                    className={
                      'mb-0 ' +
                      (isRegistered ? 'text-emerald-200' : 'text-amber-200')
                    }
                  >
                    {isRegistered ? t('registered') : t('notRegistered')}
                  </AlertTitle>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleVerifyRegistration}
                  disabled={verifyingRegistration}
                  className="border-border bg-transparent text-foreground hover:bg-muted h-7"
                >
                  {verifyingRegistration ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Zap className="size-3.5" />
                  )}
                  {t('verifyWithMeta')}
                </Button>
              </div>
              <AlertDescription className="text-muted-foreground mt-2 text-xs leading-relaxed">
                {isRegistered ? (
                  <span
                    dangerouslySetInnerHTML={{
                      __html: t('subscribedSince', {
                        date: metaConfig.registered_at
                          ? new Date(metaConfig.registered_at).toLocaleString()
                          : t('unknownDate'),
                      }),
                    }}
                  />
                ) : lastRegistrationError ? (
                  <>
                    {t('lastAttemptFailed')}
                    <span className="text-red-300">
                      &quot;{lastRegistrationError}&quot;
                    </span>
                    . {t('retryHint')}
                  </>
                ) : (
                  <>{t('noRegistrationHint')}</>
                )}
              </AlertDescription>

              {registrationProbe && (
                <div className="mt-3 rounded border border-border bg-card/60 px-3 py-2 space-y-1.5 text-[11px]">
                  <p className="font-medium text-foreground">
                    {t('diagnosticLastRun')}
                    <span className={
                      registrationProbe.live ? 'text-emerald-400' : 'text-amber-400'
                    }>
                      {registrationProbe.live ? t('live') : t('notLive')}
                    </span>
                  </p>
                  <ul className="space-y-0.5 text-muted-foreground">
                    {Object.entries(registrationProbe.checks).map(([k, v]) => (
                      <li key={k} className="flex items-center gap-1.5">
                        {v === true ? (
                          <CheckCircle2 className="size-3 text-emerald-400 shrink-0" />
                        ) : v === false ? (
                          <XCircle className="size-3 text-red-400 shrink-0" />
                        ) : (
                          <span className="size-3 rounded-full border border-border shrink-0" />
                        )}
                        <code className="text-muted-foreground">{k}</code>
                      </li>
                    ))}
                  </ul>
                  {(registrationProbe.errors ?? []).length > 0 && (
                    <ul className="pt-1 space-y-0.5 text-red-300">
                      {registrationProbe.errors?.map((e) => (
                        <li key={e}>• {e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Alert>
          )}
        </div>

        {/* Meta configuration form */}
        {activeProvider === 'meta' && (
          <div className="space-y-6">
            {/* API Credentials */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('apiCredentialsTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('apiCredentialsDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('phoneNumberId')}
                  </Label>
                  <Input
                    placeholder={t('phoneNumberIdPlaceholder')}
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('wabaId')}</Label>
                  <Input
                    placeholder={t('wabaIdPlaceholder')}
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('accessToken')}</Label>
                  <div className="relative">
                    <Input
                      type={showToken ? 'text' : 'password'}
                      placeholder={t('accessTokenPlaceholder')}
                      value={accessToken}
                      onChange={(e) => {
                        setAccessToken(e.target.value);
                        setTokenEdited(true);
                      }}
                      onFocus={() => {
                        if (accessToken === MASKED_TOKEN) {
                          setAccessToken('');
                          setTokenEdited(true);
                        }
                      }}
                      className="bg-muted border-border text-foreground placeholder:text-muted-foreground pr-10 max-w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken(!showToken)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {config && !tokenEdited && (
                    <p className="text-xs text-muted-foreground">
                      {t('tokenHidden')}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('webhookVerifyToken')}
                  </Label>
                  <Input
                    placeholder={t('webhookVerifyTokenPlaceholder')}
                    value={verifyToken}
                    onChange={(e) => {
                      setVerifyToken(e.target.value);
                      setVerifyEdited(true);
                    }}
                    onFocus={() => {
                      if (verifyToken === MASKED_TOKEN) {
                        setVerifyToken('');
                        setVerifyEdited(true);
                      }
                    }}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                  <p className="text-xs text-muted-foreground">
                    {config?.verify_token && !verifyEdited
                      ? t('webhookVerifyTokenSaved')
                      : t('webhookVerifyTokenHint')}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('twoStepPin')}
                    <span className="ml-1 text-muted-foreground">{t('optional')}</span>
                  </Label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={t('pinPlaceholder')}
                    value={pin}
                    onChange={(e) =>
                      setPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground tracking-widest max-w-full"
                  />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <span dangerouslySetInnerHTML={{ __html: t('pinHint') }} />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Webhook URL */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">{t('webhookTitle')}</CardTitle>
                <CardDescription className="text-muted-foreground">{t('webhookDesc')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('webhookUrl')}</Label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={webhookUrl}
                      className="bg-muted border-border text-muted-foreground font-mono text-sm break-all max-w-full"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => handleCopyWebhookUrl(webhookUrl)}
                      className="shrink-0 border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Attachment retention */}
            {config && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">{t('mediaTitle')}</CardTitle>
                  <CardDescription className="text-muted-foreground">{t('mediaDesc')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {t('mirrorInbound')}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t('mirrorInboundDesc')}
                      </p>
                      {!mirrorMedia && (
                        <p className="mt-1 text-xs text-amber-600 dark:text-amber-500">
                          {t('mirrorInboundOffWarning')}
                        </p>
                      )}
                    </div>
                    <Switch
                      checked={mirrorMedia}
                      onCheckedChange={handleToggleMirrorMedia}
                      disabled={savingMirror || !canEditSettings}
                      aria-label={t('mirrorInbound')}
                    />
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-3">
              <Button
                onClick={handleSave}
                disabled={saving}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('saving')}
                  </>
                ) : (
                  t('saveConfig')
                )}
              </Button>
              <Button
                variant="outline"
                onClick={handleTestConnection}
                disabled={testing || !config}
                className="border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                {testing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('testing')}
                  </>
                ) : (
                  <>
                    <Zap className="size-4" />
                    {t('testConnection')}
                  </>
                )}
              </Button>
              {config && (
                <Button
                  variant="outline"
                  onClick={handleReset}
                  disabled={resetting}
                  className="border-red-900 text-red-400 hover:text-red-300 hover:bg-red-950/40"
                >
                  {resetting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t('resetting')}
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" />
                      {t('resetConfig')}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Twilio configuration form */}
        {activeProvider === 'twilio' && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">{t('twilioCredentialsTitle')}</CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('twilioCredentialsDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('twilioAccountSid')}</Label>
                  <Input
                    placeholder={t('twilioAccountSidPlaceholder')}
                    value={twilioAccountSid}
                    onChange={(e) => {
                      setTwilioAccountSid(e.target.value);
                      setTwilioAccountSidEdited(true);
                    }}
                    onFocus={() => {
                      if (twilioAccountSid === MASKED_TOKEN) {
                        setTwilioAccountSid('');
                        setTwilioAccountSidEdited(false);
                      }
                    }}
                    onBlur={() => {
                      if (twilioConfig?.account_sid && !twilioAccountSid.trim()) {
                        setTwilioAccountSid(MASKED_TOKEN);
                        setTwilioAccountSidEdited(false);
                      }
                    }}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('twilioAuthToken')}</Label>
                  <div className="relative">
                    <Input
                      type={twilioShowToken ? 'text' : 'password'}
                      placeholder={t('twilioAuthTokenPlaceholder')}
                      value={twilioAuthToken}
                      onChange={(e) => {
                        setTwilioAuthToken(e.target.value);
                        setTwilioTokenEdited(true);
                      }}
                      onFocus={() => {
                        if (twilioAuthToken === MASKED_TOKEN) {
                          setTwilioAuthToken('');
                          setTwilioTokenEdited(false);
                        }
                      }}
                      onBlur={() => {
                        if (twilioConfig?.auth_token && !twilioAuthToken.trim()) {
                          setTwilioAuthToken(MASKED_TOKEN);
                          setTwilioTokenEdited(false);
                        }
                      }}
                      className="bg-muted border-border text-foreground placeholder:text-muted-foreground pr-10 max-w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setTwilioShowToken(!twilioShowToken)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {twilioShowToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {twilioConfig && !twilioTokenEdited && (
                    <p className="text-xs text-muted-foreground">
                      {t('tokenHidden')}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('twilioFromNumber')}</Label>
                  <Input
                    placeholder={t('twilioFromNumberPlaceholder')}
                    value={twilioFromNumber}
                    onChange={(e) => setTwilioFromNumber(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('twilioFromNumberHint')}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('twilioMessagingServiceSid')}</Label>
                  <Input
                    placeholder={t('twilioMessagingServiceSidPlaceholder')}
                    value={twilioMessagingServiceSid}
                    onChange={(e) => setTwilioMessagingServiceSid(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground max-w-full"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('twilioMessagingServiceSidHint')}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('twilioEnvironment')}</Label>
                  <div className="flex gap-2">
                    <Button
                      variant={twilioEnvironment === 'sandbox' ? 'default' : 'outline'}
                      onClick={() => setTwilioEnvironment('sandbox')}
                      size="sm"
                    >
                      {t('twilioSandbox')}
                    </Button>
                    <Button
                      variant={twilioEnvironment === 'production' ? 'default' : 'outline'}
                      onClick={() => setTwilioEnvironment('production')}
                      size="sm"
                    >
                      {t('twilioProduction')}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Twilio webhook URLs */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">{t('twilioWebhookTitle')}</CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('twilioWebhookDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-muted-foreground text-xs">
                      {t('twilioInboundWebhook')}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={twilioWebhookUrl}
                        className="bg-muted border-border text-muted-foreground font-mono text-sm break-all max-w-full"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => handleCopyWebhookUrl(twilioWebhookUrl)}
                        className="shrink-0 border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                      >
                        <Copy className="size-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('twilioInboundWebhookHint')}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-muted-foreground text-xs">
                      {t('twilioStatusCallback')}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={twilioStatusUrl}
                        className="bg-muted border-border text-muted-foreground font-mono text-sm break-all max-w-full"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => handleCopyWebhookUrl(twilioStatusUrl)}
                        className="shrink-0 border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                      >
                        <Copy className="size-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('twilioStatusCallbackHint')}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-3">
              <Button
                onClick={handleSaveTwilio}
                disabled={saving}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('saving')}
                  </>
                ) : (
                  t('saveConfig')
                )}
              </Button>
              <Button
                variant="outline"
                onClick={handleTestTwilioConnection}
                disabled={testing || !twilioConfig}
                className="border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                {testing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('testing')}
                  </>
                ) : (
                  <>
                    <Zap className="size-4" />
                    {t('testConnection')}
                  </>
                )}
              </Button>
              {twilioConfig && (
                <Button
                  variant="outline"
                  onClick={handleResetTwilio}
                  disabled={resetting}
                  className="border-red-900 text-red-400 hover:text-red-300 hover:bg-red-950/40"
                >
                  {resetting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t('resetting')}
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" />
                      {t('resetConfig')}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Setup instructions sidebar */}
        <div className="min-w-0">
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground text-base">
                {t('setupInstructions')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('setupInstructionsDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Accordion>
                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        1
                      </span>
                      {t('step1')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-decimal list-inside space-y-1 text-sm">
                      <li dangerouslySetInnerHTML={{ __html: t('step1_1') }} />
                      <li>{t('step1_2')}</li>
                      <li>{t('step1_3')}</li>
                      <li>{t('step1_4')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        2
                      </span>
                      {t('step2')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-decimal list-inside space-y-1 text-sm">
                      <li>{t('step2_1')}</li>
                      <li>{t('step2_2')}</li>
                      <li>{t('step2_3')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        3
                      </span>
                      {t('step3')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-decimal list-inside space-y-1 text-sm">
                      <li>{t('step3_1')}</li>
                      <li dangerouslySetInnerHTML={{ __html: t.raw('step3_2') }} />
                      <li dangerouslySetInnerHTML={{ __html: t.raw('step3_3') }} />
                      <li dangerouslySetInnerHTML={{ __html: t.raw('step3_4') }} />
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        4
                      </span>
                      {t('step4')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-decimal list-inside space-y-1 text-sm">
                      <li>{t('step4_1')}</li>
                      <li>{t('step4_2')}</li>
                      <li dangerouslySetInnerHTML={{ __html: t.raw('step4_3') }} />
                      <li dangerouslySetInnerHTML={{ __html: t.raw('step4_4') }} />
                      <li>{t('step4_5')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              <div className="mt-4 pt-4 border-t border-border">
                <a
                  href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 transition-colors"
                >
                  <ExternalLink className="size-3.5" />
                  {t('metaDocs')}
                </a>
              </div>
            </CardContent>
          </Card>

          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="text-foreground text-base">
                {t('twilioSetupTitle')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('twilioSetupDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
                <li>{t('twilioStep1')}</li>
                <li>{t('twilioStep2')}</li>
                <li>{t('twilioStep3')}</li>
                <li>{t('twilioStep4')}</li>
                <li>{t('twilioStep5')}</li>
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}
