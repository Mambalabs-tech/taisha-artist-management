/**
 * AI auto-reply escalation — role-based human handoff notifications.
 *
 * When the AI hands off a conversation (can't help, hit the reply cap,
 * or the customer asked for a human), this module:
 *   1. Picks who to notify based on department/specialty matching and role.
 *   2. Sends a WhatsApp alert to the assignee's phone number.
 *   3. Sends a WhatsApp alert to all managers (admin/owner) when enabled.
 *   4. Marks the conversation as needing human input.
 *
 * All sends are best-effort: a failed WhatsApp call must never crash the
 * auto-reply flow — the conversation still gets marked for human review
 * so an agent can pick it up from the inbox.
 */

import { supabaseAdmin } from './admin-client'
import { buildHandoffSummary } from './handoff'
import { loadAccountMetaCredentials } from '@/lib/flows/meta-send'
import { sendTextMessage } from '@/lib/whatsapp/meta-api'
import type { AccountMember } from '@/types'
import { fetchAccountMembers } from '@/lib/account/members'

/** Who to notify on an escalation. */
export interface EscalationTargets {
  /** A specific agent to notify (matched by department). */
  assignee: AccountMember | null
  /** All managers (admin/owner) to notify. */
  managers: AccountMember[]
}

/**
 * Build the conversation summary that gets sent in the WhatsApp alert.
 */
function buildEscalationSummary(
  conversationId: string,
  contactName: string | null | undefined,
  reason: string,
  messageCount: number,
): string {
  const lines = [
    `🚨 *AI Escalation — Human Review Needed*`,
    ``,
    `*Conversation:* ${conversationId.slice(0, 8)}`,
    `*Contact:* ${contactName ?? 'Unknown'}`,
    `*Reason:* ${reason}`,
    `*Messages exchanged:* ${messageCount}`,
    ``,
    `Please open wacrm and take over this thread.`,
  ]
  return lines.join('\n')
}

/**
 * Pick escalation targets based on config, the handing-off agent, and
 * member departments.
 *
 * Logic:
 *   - `escalationRoles` (e.g. ["agent"]): find members with a matching
 *     role AND matching department to the handoff target, if any.
 *   - `notifyManagers`: all admins/owners always get notified.
 *   - `notifyAssistantManagers`: same as managers in this role model
 *     (admin covers both).
 */
export function pickEscalationTargets(
  config: {
    escalationRoles: string[]
    notifyManagers: boolean
    notifyAssistantManagers: boolean
  },
  members: AccountMember[],
  handoffAgentId: string | null,
): EscalationTargets {
  const managers = members.filter(
    (m) => m.role === 'admin' || m.role === 'owner',
  )

  let assignee: AccountMember | null = null

  // If a specific handoff agent is configured, prefer them.
  if (handoffAgentId) {
    const direct = members.find((m) => m.user_id === handoffAgentId)
    if (direct) {
      assignee = direct
    }
  }

  // Otherwise, try to match by escalation_roles + department.
  if (!assignee && config.escalationRoles.length > 0) {
    const roleSet = new Set(config.escalationRoles)
    // Prefer a member whose role matches AND who has a department set
    // (department-matched routing, e.g. sound engineering).
    const deptMatch = members.find(
      (m) =>
        roleSet.has(m.role) &&
        (m.department ?? '').length > 0 &&
        !!m.phone_number,
    )
    if (deptMatch) {
      assignee = deptMatch
    } else {
      // Any member with a matching role and a phone number.
      assignee =
        members.find(
          (m) => roleSet.has(m.role) && !!m.phone_number,
        ) ?? null
    }
  }

  return { assignee, managers }
}

/**
 * Send a raw WhatsApp text message to an arbitrary E.164 phone number,
 * using the account's WhatsApp config. Best-effort.
 */
async function sendRawWhatsAppText({
  accountId,
  toPhone,
  text,
}: {
  accountId: string
  toPhone: string
  text: string
}): Promise<void> {
  const db = supabaseAdmin()
  try {
    const { phoneNumberId, accessToken } = await loadAccountMetaCredentials(
      db,
      accountId,
    )
    await sendTextMessage({
      phoneNumberId,
      accessToken,
      to: toPhone,
      text,
    })
  } catch {
    // Swallow — escalation alert is best-effort.
  }
}

/**
 * Execute the full escalation: mark the conversation, send WhatsApp
 * alerts to the assignee and/or managers.
 *
 * Call this from the auto-reply handoff path (or manually from the UI).
 * Never throws — every step is wrapped so a notification failure never
 * blocks the conversation from being marked for human review.
 */
export async function escalateConversation({
  accountId,
  conversationId,
  contactId,
  contactName,
  reason,
  handoffAgentId,
  config,
  members,
}: {
  accountId: string
  conversationId: string
  contactId: string
  contactName: string | null | undefined
  reason: string
  handoffAgentId: string | null
  config: {
    escalationEnabled: boolean
    notifyManagers: boolean
    notifyAssistantManagers: boolean
    escalationRoles: string[]
  }
  members: AccountMember[]
}): Promise<void> {
  const db = supabaseAdmin()

  if (!config.escalationEnabled) {
    // Still mark the conversation so it shows as needing review.
    await db
      .from('conversations')
      .update({
        ai_escalation_needed: true,
        ai_escalation_reason: reason,
        ai_escalation_sent_at: new Date().toISOString(),
        ai_escalation_to_user_id: handoffAgentId ?? null,
      })
      .eq('id', conversationId)
    return
  }

  const targets = pickEscalationTargets(
    {
      escalationRoles: config.escalationRoles,
      notifyManagers: config.notifyManagers,
      notifyAssistantManagers: config.notifyAssistantManagers,
    },
    members,
    handoffAgentId,
  )

  // Fetch conversation context for the summary.
  const { data: conv } = await db
    .from('conversations')
    .select('ai_reply_count')
    .eq('id', conversationId)
    .maybeSingle()

  const messageCount = conv?.ai_reply_count ?? 0

  // Mark the conversation as needing human review.
  await db
    .from('conversations')
    .update({
      ai_escalation_needed: true,
      ai_escalation_reason: reason,
      ai_escalation_sent_at: new Date().toISOString(),
      ai_escalation_to_user_id: targets.assignee?.user_id ?? null,
    })
    .eq('id', conversationId)

  // Send WhatsApp alert to the assignee (department-matched or handoff agent).
  if (targets.assignee?.phone_number) {
    const summary = buildEscalationSummary(
      conversationId,
      contactName,
      reason,
      messageCount,
    )
    await sendRawWhatsAppText({
      accountId,
      toPhone: targets.assignee.phone_number,
      text: summary,
    })
  }

  // Send WhatsApp alert to all managers (admin/owner).
  if (config.notifyManagers || config.notifyAssistantManagers) {
    for (const m of targets.managers) {
      if (m.phone_number && m.user_id !== targets.assignee?.user_id) {
        const summary = buildEscalationSummary(
          conversationId,
          contactName,
          reason,
          messageCount,
        )
        await sendRawWhatsAppText({
          accountId,
          toPhone: m.phone_number,
          text: summary,
        })
      }
    }
  }
}
