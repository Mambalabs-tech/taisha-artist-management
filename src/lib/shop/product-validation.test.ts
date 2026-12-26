import { describe, expect, it } from 'vitest';

import {
  SHOP_PRODUCTS_BUCKET,
  SHOP_PRODUCT_IMAGE_MAX_BYTES,
  isAccountShopImagePath,
  parseShopProductFields,
  parseShopProductImageValue,
  shopProductImagePath,
  shopProductImageUrl,
} from './product-validation';

const ACCOUNT = 'a0000000-0000-4000-8000-000000000001';
const PRODUCT = 'b0000000-0000-4000-8000-000000000002';
const OBJECT = 'c0000000-0000-4000-8000-000000000003';

function validFields(overrides: Record<string, unknown> = {}) {
  return {
    name: '  Signed tour poster  ',
    description: '  Limited edition  ',
    price: '25.50',
    currency: 'usd',
    purchase_url: 'https://shop.example.com/poster',
    is_published: 'true',
    ...overrides,
  };
}

describe('parseShopProductFields', () => {
  it('normalizes valid product fields', () => {
    const result = parseShopProductFields(validFields());

    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Signed tour poster',
        description: 'Limited edition',
        price: 25.5,
        currency: 'USD',
        purchase_url: 'https://shop.example.com/poster',
        is_published: true,
      },
    });
  });

  it('accepts integer prices, numeric values, and optional empty fields', () => {
    expect(parseShopProductFields(validFields({ price: '0' }))).toMatchObject({
      ok: true,
      value: { price: 0 },
    });
    expect(parseShopProductFields(validFields({ price: 42 }))).toMatchObject({
      ok: true,
      value: { price: 42 },
    });
    expect(
      parseShopProductFields(
        validFields({
          description: '   ',
          purchase_url: '',
          currency: '',
          is_published: 'false',
        })
      )
    ).toMatchObject({
      ok: true,
      value: {
        description: null,
        purchase_url: null,
        currency: 'USD',
        is_published: false,
      },
    });
  });

  it.each([
    [{ name: '   ' }, 'name_required'],
    [{ name: 'x'.repeat(161) }, 'invalid_input'],
    [{ description: 'x'.repeat(5001) }, 'description_too_long'],
    [{ price: '-1' }, 'invalid_price'],
    [{ price: '12.345' }, 'invalid_price'],
    [{ price: '12,50' }, 'invalid_price'],
    [{ price: '10000000000' }, 'invalid_price'],
    [{ price: '' }, 'invalid_price'],
    [{ currency: 'US' }, 'invalid_currency'],
    [{ currency: 'US1' }, 'invalid_currency'],
    [{ purchase_url: 'ftp://example.com/file' }, 'invalid_url'],
    [{ purchase_url: 'javascript:alert(1)' }, 'invalid_url'],
    [{ purchase_url: 'https://example.com/a b' }, 'invalid_url'],
    [{ purchase_url: 123 }, 'invalid_url'],
  ])('rejects %j with %s', (overrides, error) => {
    expect(parseShopProductFields(validFields(overrides))).toEqual({
      ok: false,
      error,
    });
  });
});

describe('parseShopProductImageValue', () => {
  it('treats missing or empty file inputs as no image', () => {
    expect(parseShopProductImageValue(null)).toEqual({
      ok: true,
      value: null,
    });
    expect(
      parseShopProductImageValue(new File([], '', { type: '' }))
    ).toEqual({ ok: true, value: null });
  });

  it('accepts supported image files', () => {
    const file = new File(['png-bytes'], 'poster.png', { type: 'image/png' });
    const result = parseShopProductImageValue(file);

    expect(result).toMatchObject({
      ok: true,
      value: {
        file,
        fileName: 'poster.png',
        contentType: 'image/png',
        fileSize: file.size,
      },
    });
  });

  it.each([
    ['poster.pdf', 'application/pdf', 'unsupported_image'],
    ['poster.png', 'image/jpeg', 'unsupported_image'],
    ['poster', 'image/png', 'unsupported_image'],
  ])('rejects %s (%s)', (name, type, error) => {
    expect(
      parseShopProductImageValue(new File(['x'], name, { type }))
    ).toEqual({ ok: false, error });
  });

  it('rejects oversized images', () => {
    const file = new File(['x'], 'large.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', {
      value: SHOP_PRODUCT_IMAGE_MAX_BYTES + 1,
    });

    expect(parseShopProductImageValue(file)).toEqual({
      ok: false,
      error: 'image_too_large',
    });
  });
});

describe('shop image paths and URLs', () => {
  it('builds a sanitized account-scoped path', () => {
    const path = shopProductImagePath(
      ACCOUNT,
      PRODUCT,
      OBJECT,
      'Café Poster (front).PNG'
    );

    expect(path).toBe(
      `account-${ACCOUNT}/${PRODUCT}/${OBJECT}-Cafe_Poster_front_.PNG`
    );
    expect(isAccountShopImagePath(ACCOUNT, path)).toBe(true);
    expect(isAccountShopImagePath('another-account', path)).toBe(false);
    expect(
      isAccountShopImagePath(ACCOUNT, `account-${ACCOUNT}/../escape.png`)
    ).toBe(false);
    expect(
      isAccountShopImagePath(ACCOUNT, `account-${ACCOUNT}/bad\\name.png`)
    ).toBe(false);
  });

  it('builds encoded public storage URLs', () => {
    expect(
      shopProductImageUrl(
        `account-${ACCOUNT}/${PRODUCT}/img.png`,
        'https://project.supabase.co/'
      )
    ).toBe(
      `https://project.supabase.co/storage/v1/object/public/${SHOP_PRODUCTS_BUCKET}/account-${ACCOUNT}/${PRODUCT}/img.png`
    );
    expect(shopProductImageUrl(null, 'https://project.supabase.co')).toBeNull();
    expect(shopProductImageUrl('path.png', '')).toBeNull();
  });
});
