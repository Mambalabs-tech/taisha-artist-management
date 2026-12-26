import { createClient } from '@supabase/supabase-js';

import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import { getSupabasePublicConfig } from '@/lib/supabase/public-config';
import { shopProductImageUrl } from './product-validation';

export interface PublicShopProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  image_path: string | null;
  image_url: string | null;
  purchase_url: string | null;
  created_at: string;
}

interface PublicShopProductRow {
  id: string;
  name: string;
  description: string | null;
  price: number | string;
  currency: string;
  image_path: string | null;
  purchase_url: string | null;
  created_at: string;
}

export async function fetchPublishedShopProducts(): Promise<
  PublicShopProduct[]
> {
  const config = getSupabasePublicConfig();
  if (!config) return [];

  const supabase = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase
    .from('shop_products')
    .select(
      'id, name, description, price, currency, image_path, purchase_url, created_at'
    )
    .eq('is_published', true)
    .order('created_at', { ascending: false });

  if (error) {
    if (!isPostgrestTableMissing(error)) {
      console.error('[shop] load published products failed:', error);
    }
    return [];
  }

  return ((data ?? []) as PublicShopProductRow[]).map((row) => ({
    ...row,
    price: Number(row.price),
    image_url: shopProductImageUrl(row.image_path, config.url),
  }));
}
