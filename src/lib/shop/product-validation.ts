export const SHOP_PRODUCTS_BUCKET = 'shop-products';

export const SHOP_PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const SHOP_PRODUCT_NAME_MAX_LENGTH = 160;
export const SHOP_PRODUCT_DESCRIPTION_MAX_LENGTH = 5000;
export const SHOP_PRODUCT_MAX_PRICE = 9_999_999_999.99;
export const SHOP_PRODUCT_IMAGE_ACCEPT = '.jpeg,.jpg,.png,.webp,.gif';

const IMAGE_TYPES: Record<string, ReadonlySet<string>> = {
  '.gif': new Set(['image/gif']),
  '.jpeg': new Set(['image/jpeg']),
  '.jpg': new Set(['image/jpeg']),
  '.png': new Set(['image/png']),
  '.webp': new Set(['image/webp']),
};

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const PRICE_PATTERN = /^\d+(?:\.\d{1,2})?$/;

export interface ShopProductFields {
  name: string;
  description: string | null;
  price: number;
  currency: string;
  purchase_url: string | null;
  is_published: boolean;
}

export type ShopProductFieldError =
  | 'invalid_input'
  | 'name_required'
  | 'description_too_long'
  | 'invalid_price'
  | 'invalid_currency'
  | 'invalid_url';

export type ShopProductFieldParseResult =
  | { ok: true; value: ShopProductFields }
  | { ok: false; error: ShopProductFieldError };

function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parsePublished(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === 'on' || normalized === '1') {
      return true;
    }
    if (
      normalized === 'false' ||
      normalized === 'off' ||
      normalized === '0' ||
      normalized === ''
    ) {
      return false;
    }
  }
  return false;
}

function parsePrice(value: unknown): number | null {
  let amount: number;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-8) return null;
    amount = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!PRICE_PATTERN.test(trimmed)) return null;
    amount = Number(trimmed);
  } else {
    return null;
  }
  if (!Number.isFinite(amount) || amount < 0) return null;
  if (amount > SHOP_PRODUCT_MAX_PRICE) return null;
  return Math.round(amount * 100) / 100;
}

export function parseShopProductFields(input: {
  name: unknown;
  description: unknown;
  price: unknown;
  currency: unknown;
  purchase_url: unknown;
  is_published: unknown;
}): ShopProductFieldParseResult {
  if (typeof input.name !== 'string') {
    return { ok: false, error: 'name_required' };
  }
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'name_required' };
  if (name.length > SHOP_PRODUCT_NAME_MAX_LENGTH) {
    return { ok: false, error: 'invalid_input' };
  }

  const description = optionalText(input.description);
  if (description === undefined) {
    return { ok: false, error: 'invalid_input' };
  }
  if (
    description &&
    description.length > SHOP_PRODUCT_DESCRIPTION_MAX_LENGTH
  ) {
    return { ok: false, error: 'description_too_long' };
  }

  const price = parsePrice(input.price);
  if (price === null) return { ok: false, error: 'invalid_price' };

  const rawCurrency = input.currency;
  if (
    rawCurrency !== null &&
    rawCurrency !== undefined &&
    typeof rawCurrency !== 'string'
  ) {
    return { ok: false, error: 'invalid_currency' };
  }
  const currency = (rawCurrency ?? '').trim().toUpperCase() || 'USD';
  if (!CURRENCY_PATTERN.test(currency)) {
    return { ok: false, error: 'invalid_currency' };
  }

  const purchaseUrl = optionalText(input.purchase_url);
  if (purchaseUrl === undefined) {
    return { ok: false, error: 'invalid_url' };
  }
  if (purchaseUrl) {
    if (purchaseUrl.length > 2048 || /\s/.test(purchaseUrl)) {
      return { ok: false, error: 'invalid_url' };
    }
    try {
      const url = new URL(purchaseUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { ok: false, error: 'invalid_url' };
      }
    } catch {
      return { ok: false, error: 'invalid_url' };
    }
  }

  return {
    ok: true,
    value: {
      name,
      description,
      price,
      currency,
      purchase_url: purchaseUrl,
      is_published: parsePublished(input.is_published),
    },
  };
}

export interface ShopProductImageUpload {
  file: File;
  fileName: string;
  contentType: string;
  fileSize: number;
}

export type ShopProductImageParseResult =
  | { ok: true; value: ShopProductImageUpload | null }
  | {
      ok: false;
      error: 'invalid_image' | 'unsupported_image' | 'image_too_large';
    };

export function parseShopProductImageValue(
  value: FormDataEntryValue | null
): ShopProductImageParseResult {
  if (value === null || value === '') return { ok: true, value: null };
  if (!(value instanceof File)) return { ok: false, error: 'invalid_image' };
  if (value.name === '' && value.size === 0) {
    return { ok: true, value: null };
  }

  const fileName = value.name.trim();
  const contentType = value.type.trim().toLowerCase();
  if (
    !fileName ||
    fileName.length > 255 ||
    /[\\/\u0000-\u001f\u007f]/.test(fileName) ||
    !Number.isSafeInteger(value.size) ||
    value.size <= 0
  ) {
    return { ok: false, error: 'invalid_image' };
  }
  if (value.size > SHOP_PRODUCT_IMAGE_MAX_BYTES) {
    return { ok: false, error: 'image_too_large' };
  }

  const dot = fileName.lastIndexOf('.');
  const extension = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  if (!IMAGE_TYPES[extension]?.has(contentType)) {
    return { ok: false, error: 'unsupported_image' };
  }

  return {
    ok: true,
    value: {
      file: value,
      fileName,
      contentType,
      fileSize: value.size,
    },
  };
}

export function shopProductImagePath(
  accountId: string,
  productId: string,
  objectId: string,
  originalName: string
) {
  const safeName =
    originalName
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'image';
  return `account-${accountId}/${productId}/${objectId}-${safeName}`;
}

export function isAccountShopImagePath(
  accountId: string,
  imagePath: string | null | undefined
): imagePath is string {
  return (
    typeof imagePath === 'string' &&
    imagePath.startsWith(`account-${accountId}/`) &&
    imagePath.length <= 512 &&
    !imagePath.includes('..') &&
    !/[\\\u0000-\u001f\u007f]/.test(imagePath)
  );
}

export function shopProductImageUrl(
  imagePath: string | null | undefined,
  baseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL
): string | null {
  if (!imagePath) return null;
  const base = baseUrl?.trim().replace(/\/+$/, '');
  if (!base) return null;
  const encodedPath = imagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${base}/storage/v1/object/public/${SHOP_PRODUCTS_BUCKET}/${encodedPath}`;
}
