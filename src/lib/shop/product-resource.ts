import { NextResponse } from 'next/server';

import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import { getT } from '@/lib/i18n/translate';
import { shopProductImageUrl } from './product-validation';

const t = getT('Products.api');

function errorCode(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : null;
}

export interface ShopProductRow {
  id: string;
  account_id: string;
  name: string;
  description: string | null;
  price: number | string;
  currency: string;
  image_path: string | null;
  purchase_url: string | null;
  is_published: boolean;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export function presentShopProduct(row: ShopProductRow) {
  return {
    ...row,
    price: Number(row.price),
    image_url: shopProductImageUrl(row.image_path),
  };
}

export function shopResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[shop products] ${context}:`, error);
  const unavailable =
    isPostgrestTableMissing(error) ||
    errorCode(error) === 'PGRST202' ||
    errorCode(error) === 'BucketNotFound';
  return NextResponse.json(
    { error: unavailable ? t('schemaUnavailable') : fallback },
    { status: unavailable ? 503 : 500 }
  );
}
