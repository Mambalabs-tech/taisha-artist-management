'use client';

import { useEffect, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';

/**
 * Subscribe to postgres_changes on one or more public tables and invoke
 * `onChange` whenever any of them changes. The callback is kept in a ref so
 * callers can pass a fresh closure without re-subscribing on every render.
 */
export function useTableRealtime(
  channelName: string,
  tables: readonly string[],
  onChange: () => void,
  enabled = true
) {
  const callbackRef = useRef(onChange);
  useEffect(() => {
    callbackRef.current = onChange;
  });

  const tableKey = tables.join(',');

  useEffect(() => {
    if (!enabled) return;
    let supabase;
    try {
      supabase = createClient();
    } catch (error) {
      console.error('[realtime] unavailable:', error);
      return;
    }

    let channel = supabase.channel(channelName);
    for (const table of tableKey.split(',').filter(Boolean)) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => {
          callbackRef.current();
        }
      );
    }
    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [channelName, tableKey, enabled]);
}
