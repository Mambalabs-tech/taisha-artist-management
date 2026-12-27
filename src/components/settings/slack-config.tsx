'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, ExternalLink, Loader2, Zap } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from './settings-panel-head';
import {
  DEFAULT_SLACK_EVENT_TYPES,
  type SlackChannelMapping,
} from '@/lib/slack/types';

type SlackConnectionStatus = 'connected' | 'disconnected' | 'error' | 'unknown';

interface SlackConnection {
  id: string;
  account_id: string;
  team_id: string;
  team_name: string | null;
  app_id: string | null;
  bot_user_id: string | null;
  scopes: string[];
  ai_assistant_enabled: boolean;
  notifications_enabled: boolean;
  status: SlackConnectionStatus;
  installed_by_user_id: string | null;
  connected_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}

interface DeliveryRow {
  id: string;
  account_id: string;
  event_key: string;
  event_type: string;
  channel_id: string | null;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  last_error: string | null;
  slack_ts: string | null;
  sent_at: string | null;
  created_at: string | null;
}

export function SlackConfig() {
  const t = useTranslations('Settings.slack');
  const { user, accountId, loading: authLoading, profileLoading, canEditSettings } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [status, setStatus] = useState<SlackConnectionStatus>('unknown');
  const [connection, setConnection] = useState<SlackConnection | null>(null);
  const [oauthConfigured, setOauthConfigured] = useState<boolean | null>(null);
  const [mappings, setMappings] = useState<SlackChannelMapping[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);

  const fetchConnection = useCallback(async () => {
    if (!accountId) return;
    try {
      setLoading(true);
      const [connRes, mapRes, delRes] = await Promise.all([
        fetch(`/api/slack/connections?account_id=${accountId}`),
        fetch(`/api/slack/channels?account_id=${accountId}`),
        fetch(`/api/slack/deliveries?account_id=${accountId}&limit=25`),
      ]);
      const [connData, mapData, delData] = await Promise.all([
        connRes.json(),
        mapRes.json(),
        delRes.json(),
      ]);

      setOauthConfigured(
        typeof connData.oauthConfigured === 'boolean' ? connData.oauthConfigured : null
      );
      if (connRes.ok && connData.connection) {
        setConnection(connData.connection);
        setStatus(connData.connection.status === 'connected' ? 'connected' : 'disconnected');
      } else {
        setConnection(null);
        setStatus('disconnected');
      }
      setMappings(Array.isArray(mapData.mappings) ? mapData.mappings : []);
      setDeliveries(Array.isArray(delData.deliveries) ? delData.deliveries : []);
    } catch (err) {
      console.error('[slack config] load failed:', err);
      setStatus('error');
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [accountId, t]);

  useEffect(() => {
    if (authLoading || profileLoading || !user || !accountId) return;
    fetchConnection();
  }, [authLoading, profileLoading, user, user?.id, accountId, fetchConnection]);

  async function handleConnect() {
    if (!canEditSettings || oauthConfigured === false) return;
    try {
      setConnecting(true);
      const res = await fetch('/api/slack/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: accountId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || t('connectFailed'));
        return;
      }
      toast.success(t('connectStarted'));
      // Poll-ish: give Slack redirect a moment, then refresh on return.
      setConnecting(false);
      window.location.href = data.authorizeUrl;
    } catch (err) {
      setConnecting(false);
      console.error('[slack config] connect failed:', err);
      toast.error(t('connectFailed'));
    }
  }

  async function handleDisconnect() {
    if (!canEditSettings) return;
    if (!confirm(t('disconnectConfirm'))) return;
    try {
      const res = await fetch('/api/slack/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: accountId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || t('disconnectFailed'));
        return;
      }
      toast.success(t('disconnected'));
      setConnection(null);
      setStatus('disconnected');
      setMappings([]);
      setDeliveries([]);
    } catch (err) {
      console.error('[slack config] disconnect failed:', err);
      toast.error(t('disconnectFailed'));
    }
  }

  async function handleToggleNotifications(next: boolean) {
    if (!canEditSettings || !connection?.id) return;
    setSaving(true);
    try {
      const res = await fetch('/api/slack/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connection_id: connection.id,
          notifications_enabled: next,
        }),
      });
      if (!res.ok) throw new Error('toggle failed');
      setConnection({ ...connection, notifications_enabled: next });
    } catch (err) {
      console.error('[slack config] toggle notifications failed:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAiAssistant(next: boolean) {
    if (!canEditSettings || !connection?.id) return;
    setSaving(true);
    try {
      const res = await fetch('/api/slack/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connection_id: connection.id,
          ai_assistant_enabled: next,
        }),
      });
      if (!res.ok) throw new Error('toggle failed');
      setConnection({ ...connection, ai_assistant_enabled: next });
    } catch (err) {
      console.error('[slack config] toggle AI assistant failed:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleAddChannel() {
    if (!canEditSettings || !connection?.id) return;
    const channelId = window.prompt(t('channelIdPrompt'));
    if (!channelId?.trim()) return;
    const channelName = window.prompt(t('channelNamePrompt'));
    try {
      const res = await fetch('/api/slack/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: accountId,
          channel_id: channelId.trim(),
          channel_name: channelName?.trim() || null,
          event_types: [...DEFAULT_SLACK_EVENT_TYPES],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || t('channelAddFailed'));
        return;
      }
      toast.success(t('channelAdded'));
      await fetchConnection();
    } catch (err) {
      console.error('[slack config] add channel failed:', err);
      toast.error(t('channelAddFailed'));
    }
  }

  async function handleRemoveChannel(mappingId: string) {
    if (!canEditSettings) return;
    if (!confirm(t('channelRemoveConfirm'))) return;
    try {
      const res = await fetch(`/api/slack/channels/${mappingId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('remove failed');
      setMappings(mappings.filter((m) => m.id !== mappingId));
      toast.success(t('channelRemoved'));
    } catch (err) {
      console.error('[slack config] remove channel failed:', err);
      toast.error(t('channelRemoveFailed'));
    }
  }

  const copyWebhookUrl = useCallback(() => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}/api/slack/events` : '';
    navigator.clipboard.writeText(url);
    toast.success(t('webhookCopied'));
  }, [t]);

  const canManage = canEditSettings && Boolean(accountId);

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

  return (
    <section className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      {/* Not configured state */}
      {!connection && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-foreground">{t("notConnectedTitle")}</CardTitle>
            <CardDescription className="text-muted-foreground">
              {t("notConnectedDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {oauthConfigured === false ? (
              <Alert className="bg-amber-950/40 border-amber-600/40">
                <AlertTitle className="text-amber-200">{t("oauthNotConfiguredTitle")}</AlertTitle>
                <AlertDescription className="text-amber-100/80 text-sm mt-1">
                  {t("oauthNotConfiguredDesc")}
                </AlertDescription>
              </Alert>
            ) : (
              <Alert className="bg-amber-950/40 border-amber-600/40">
                <AlertTitle className="text-amber-200">{t("configureFirst")}</AlertTitle>
                <AlertDescription className="text-amber-100/80 text-sm mt-1">
                  {t("configureFirstDesc")}
                </AlertDescription>
              </Alert>
            )}
            <div className="mt-6 flex gap-3">
              <Button
                onClick={handleConnect}
                disabled={connecting || !canManage || oauthConfigured === false}
                title={oauthConfigured === false ? t("oauthNotConfiguredTitle") : undefined}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {connecting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t("connecting")}
                  </>
                ) : (
                  <>
                    <Zap className="size-4" />
                    {t("connectToSlack")}
                  </>
                )}
              </Button>
              <Button variant="outline" onClick={copyWebhookUrl} disabled={!canManage}>
                <Copy className="size-4" />
                {t("copyWebhookUrl")}
              </Button>
              <p className="text-xs text-muted-foreground self-center">
                {t("webhookUrlHint")}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Connected state */}
      {connection && (
        <>
          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <div className="space-y-6">
              {/* Status card */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between py-4">
                  <div>
                    <CardTitle className="text-foreground text-sm font-medium">{t("status")}</CardTitle>
                    <CardDescription className="text-muted-foreground text-xs">
                      {connection.team_name ? connection.team_name : connection.team_id}
                    </CardDescription>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold ${
                      status === 'connected'
                        ? 'bg-emerald-900/20 text-emerald-300 border border-emerald-700/50'
                        : 'bg-amber-900/20 text-amber-300 border border-amber-700/50'
                    }`}
                  >
                    {status === 'connected' ? t("connected") : t("disconnected")}
                  </span>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1 text-sm text-muted-foreground">
                    <p><span className="font-medium text-foreground">{t("teamId")}:</span> {connection.team_id}</p>
                    {connection.app_id && (
                      <p><span className="font-medium text-foreground">{t("appId")}:</span> {connection.app_id}</p>
                    )}
                    {connection.bot_user_id && (
                      <p><span className="font-medium text-foreground">{t("botUserId")}:</span> {connection.bot_user_id}</p>
                    )}
                    {connection.connected_at && (
                      <p><span className="font-medium text-foreground">{t("connectedAt")}:</span> {new Date(connection.connected_at).toLocaleString()}</p>
                    )}
                    {connection.last_error && (
                      <p className="text-red-500"><span className="font-medium text-foreground">{t("lastError")}:</span> {connection.last_error}</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={handleDisconnect}
                      disabled={saving || !canManage}
                      className="border-red-900 text-red-400 hover:text-red-300 hover:bg-red-950/40"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          {t("disconnecting")}
                        </>
                      ) : (
                        <>
                          <Zap className="size-3.5" />
                          {t("disconnect")}
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Toggles */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">{t("preferences")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">{t("notifications")}</p>
                      <p className="text-xs text-muted-foreground">{t("notificationsDesc")}</p>
                    </div>
                    <Switch
                      checked={connection.notifications_enabled}
                      onCheckedChange={handleToggleNotifications}
                      disabled={saving || !canManage}
                      aria-label={t("notifications")}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">{t("aiAssistant")}</p>
                      <p className="text-xs text-muted-foreground">{t("aiAssistantDesc")}</p>
                    </div>
                    <Switch
                      checked={connection.ai_assistant_enabled}
                      onCheckedChange={handleToggleAiAssistant}
                      disabled={saving || !canManage}
                      aria-label={t("aiAssistant")}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Channel mappings */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-foreground">{t("channelMappings")}</CardTitle>
                  <CardDescription className="text-muted-foreground text-xs">
                    {t("channelMappingsDesc")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleAddChannel}
                      disabled={!canManage}
                    >
                      <Zap className="size-3.5" /> {t("addChannel")}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {mappings.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t("noChannels")}</p>
                    ) : (
                      mappings.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-2 p-2 rounded border border-border bg-muted/50">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              {m.channel_name || m.channel_id}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {m.channel_id} · {m.event_types.join(', ')}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => handleRemoveChannel(m.id)}
                            disabled={!canManage}
                            className="text-muted-foreground hover:text-foreground hover:bg-muted"
                            aria-label={t("removeChannel")}
                          >
                            <span className="sr-only">{t("removeChannel")}</span>
                            <span>×</span>
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Delivery history */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">{t("deliveryHistory")}</CardTitle>
                </CardHeader>
                <CardContent>
                  {deliveries.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("noDeliveries")}</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {deliveries.map((d) => (
                        <div key={d.id} className="flex items-center justify-between gap-2 p-2 rounded border border-border bg-muted/50">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              {d.event_type.replace(/_/g, ' ')}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {d.status === 'sent' ? d.slack_ts : d.event_key}
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${
                              d.status === 'sent'
                                ? 'bg-emerald-900/20 text-emerald-300 border border-emerald-700/50'
                                : d.status === 'failed'
                                  ? 'bg-red-900/20 text-red-300 border border-red-700/50'
                                  : 'bg-muted border-border text-muted-foreground'
                            }`}
                          >
                            {d.status}
                            {d.attempts > 1 && ` (×${d.attempts})`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Right sidebar: setup instructions */}
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground text-base">{t("setupInstructions")}</CardTitle>
                  <CardDescription className="text-muted-foreground">{t("setupInstructionsDesc")}</CardDescription>
                </CardHeader>
                <CardContent>
                  <ol className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
                    <li>{t("stepCreateApp")}</li>
                    <li>{t("stepInstallApp")}</li>
                    <li>{t("stepCopyWebhook")}</li>
                    <li>{t("stepMapChannels")}</li>
                    <li>{t("stepTest")}</li>
                  </ol>
                  <div className="mt-4 pt-4 border-t border-border">
                    <a
                      href="https://api.slack.com/authentication/quickstart"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 transition-colors"
                    >
                      <ExternalLink className="size-3.5" />
                      {t("slackDocs")}
                    </a>
                  </div>
                </CardContent>
              </Card>

              {connection && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-foreground text-base">{t("inboundWebhook")}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={typeof window !== 'undefined' ? `${window.location.origin}/api/slack/events` : ''}
                        className="flex-1 bg-muted border-border text-muted-foreground font-mono text-sm"
                      />
                      <Button variant="outline" size="icon" onClick={copyWebhookUrl}>
                        <Copy className="size-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">
                      {t("inboundWebhookDesc")}
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
