import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = join(process.cwd(), 'supabase', 'migrations');

const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({
    name,
    sql: readFileSync(join(migrationsDir, name), 'utf8'),
  }));
const artistWorkspaceMigration = migrations.find(
  ({ name }) => name === '071_artist_workspace_bundle.sql'
);

const tablesWithoutDomainData = new Set([
  'profiles',
  'account_invitations',
  'member_presence',
  'pending_message_statuses',
  // Slack integration rows are cascade-deleted when their account is
  // deleted (ON DELETE CASCADE on account_id), so they need no explicit
  // cleanup in clear_artist_workspace_user_refs.
  'slack_connections',
  'slack_channel_mappings',
  'slack_event_deliveries',
  'slack_inbound_events',
  'slack_oauth_states',
  'slack_user_mappings',
]);

function accountScopedTables(): Set<string> {
  const tables = new Set<string>();
  const accountForeignKey =
    /\baccount_id\s+uuid\b[^,;]*references\s+(?:public\.)?accounts\s*\(\s*id\s*\)/i;
  const tableName =
    /(?:create\s+table(?:\s+if\s+not\s+exists)?|alter\s+table)\s+(?:public\.)?(\w+)/i;
  for (const { sql } of migrations) {
    for (const statement of sql.split(';')) {
      if (!accountForeignKey.test(statement)) continue;
      const match = statement.match(tableName);
      if (match) tables.add(match[1].toLowerCase());
    }
  }
  return tables;
}

function latestFunctionBody(functionName: string): string {
  const header = `create\\s+or\\s+replace\\s+function\\s+public\\.${functionName}\\s*\\(`;
  const latest = migrations
    .filter(({ sql }) => new RegExp(header, 'i').test(sql))
    .at(-1);
  if (!latest)
    throw new Error(`${functionName} is not defined in any migration`);
  const start = [...latest.sql.matchAll(new RegExp(header, 'gi'))].at(
    -1
  )?.index;
  if (start === undefined)
    throw new Error(`${functionName} is not defined in the latest migration`);
  const bodyStart = latest.sql.indexOf('$$', start);
  const bodyEnd = latest.sql.indexOf('$$', bodyStart + 2);
  return latest.sql.slice(bodyStart + 2, bodyEnd);
}

describe('redeem_invitation migration', () => {
  const body = latestFunctionBody('redeem_invitation');

  it('finds the account-scoped tables it is meant to guard', () => {
    const tables = accountScopedTables();
    expect(tables).toContain('contacts');
    expect(tables).toContain('api_keys');
    expect(tables).toContain('quick_replies');
  });

  it('checks every account-scoped table for data before deleting the old account', () => {
    const missing = [...accountScopedTables()]
      .filter(
        (table) =>
          table !== 'artist_documents' ||
          !latestFunctionBody(
            'prevent_account_delete_with_artist_documents'
          ).match(
            /from\s+public\.artist_documents\s+d\s+where\s+d\.account_id\s*=\s*old\.id/i
          )
      )
      .filter((table) => !tablesWithoutDomainData.has(table))
      .filter(
        (table) =>
          !new RegExp(
            `from\\s+${table}\\s+where\\s+account_id\\s*=\\s*v_old_account_id`,
            'i'
          ).test(body)
      );
    expect(missing).toEqual([]);
  });

  it('prevents account deletion while private artist documents remain', () => {
    expect(
      latestFunctionBody('prevent_account_delete_with_artist_documents')
    ).toMatch(
      /from\s+public\.artist_documents\s+d\s+where\s+d\.account_id\s*=\s*old\.id/i
    );
    expect(artistWorkspaceMigration?.sql).toMatch(
      /create\s+trigger\s+accounts_prevent_delete_with_artist_documents\s+before\s+delete\s+on\s+public\.accounts/i
    );
  });

  it('refuses when the old account has other members', () => {
    expect(body).toMatch(
      /from\s+profiles\s+where\s+account_id\s*=\s*v_old_account_id\s+and\s+user_id\s*<>\s*v_caller_id/i
    );
  });
});

describe('member RPC migrations', () => {
  it.each([
    'set_member_role',
    'remove_account_member',
    'transfer_account_ownership',
  ])(
    '%s locks the caller and target profiles in user_id order',
    (functionName) => {
      expect(latestFunctionBody(functionName)).toMatch(
        /from\s+profiles\s+where\s+user_id\s+in\s*\(\s*auth\.uid\(\),\s*p_\w+\s*\)\s+order\s+by\s+user_id\s+for\s+update/i
      );
    }
  );
});

describe('artist workspace profile cleanup migrations', () => {
  const body = latestFunctionBody('clear_artist_workspace_user_refs');

  it.each([
    ['artist_calendar_events', 'created_by_user_id'],
    ['artist_recording_songs', 'created_by_user_id'],
    ['artist_recording_sessions', 'created_by_user_id'],
    ['artist_recording_versions', 'created_by_user_id'],
    ['artist_recording_reviews', 'reviewed_by_user_id'],
  ])(
    'clears %s.%s references when a profile leaves an account',
    (table, field) => {
      expect(body).toMatch(
        new RegExp(
          `update\\s+public\\.${table}\\s+set\\s+${field}\\s*=\\s*null\\s+where\\s+account_id\\s*=\\s*old\\.account_id\\s+and\\s+${field}\\s*=\\s*old\\.user_id`,
          'i'
        )
      );
    }
  );
  it('clears document creator references when a profile leaves an account', () => {
    expect(latestFunctionBody('clear_artist_document_user_ref')).toMatch(
      /update\s+public\.artist_documents\s+set\s+created_by_user_id\s*=\s*null\s+where\s+account_id\s*=\s*old\.account_id\s+and\s+created_by_user_id\s*=\s*old\.user_id/i
    );
  });
});
