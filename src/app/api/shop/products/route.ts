import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageShopProducts,
  canViewShopProducts,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  presentShopProduct,
  shopResourceFailure,
  type ShopProductRow,
} from '@/lib/shop/product-resource';
import {
  SHOP_PRODUCTS_BUCKET,
  parseShopProductFields,
  parseShopProductImageValue,
  shopProductImagePath,
} from '@/lib/shop/product-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Products.api');

export async function GET() {
  try {
    const context = await getCurrentAccount();
    if (!canViewShopProducts(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const { data, error } = await context.supabase
      .from('shop_products')
      .select('*')
      .eq('account_id', context.accountId)
      .order('created_at', { ascending: false });

    if (error) {
      return shopResourceFailure(error, 'load products failed', t('loadFailed'));
    }

    return NextResponse.json({
      products: ((data ?? []) as ShopProductRow[]).map(presentShopProduct),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageShopProducts(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const parsed = parseShopProductFields({
      name: form.get('name'),
      description: form.get('description'),
      price: form.get('price'),
      currency: form.get('currency'),
      purchase_url: form.get('purchase_url'),
      is_published: form.get('is_published'),
    });
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const image = parseShopProductImageValue(form.get('image'));
    if (!image.ok) {
      return NextResponse.json({ error: t(image.error) }, { status: 400 });
    }

    const productId = crypto.randomUUID();
    let imagePath: string | null = null;
    if (image.value) {
      const path = shopProductImagePath(
        context.accountId,
        productId,
        crypto.randomUUID(),
        image.value.fileName
      );
      const { error: uploadError } = await context.supabase.storage
        .from(SHOP_PRODUCTS_BUCKET)
        .upload(path, Buffer.from(await image.value.file.arrayBuffer()), {
          cacheControl: '31536000',
          contentType: image.value.contentType,
          upsert: false,
        });
      if (uploadError) {
        return shopResourceFailure(
          uploadError,
          'upload product image failed',
          t('saveFailed')
        );
      }
      imagePath = path;
    }

    const { data, error } = await context.supabase
      .from('shop_products')
      .insert({
        id: productId,
        ...parsed.value,
        account_id: context.accountId,
        image_path: imagePath,
        created_by_user_id: context.userId,
      })
      .select('*')
      .single();

    if (error || !data) {
      if (imagePath) {
        const { error: cleanupError } = await context.supabase.storage
          .from(SHOP_PRODUCTS_BUCKET)
          .remove([imagePath]);
        if (cleanupError) {
          console.error(
            '[shop products] failed to remove staged image after insert failure:',
            cleanupError
          );
        }
      }
      return shopResourceFailure(
        error ?? new Error('Shop product insert returned no row'),
        'create product failed',
        t('saveFailed')
      );
    }

    return NextResponse.json(
      { product: presentShopProduct(data as ShopProductRow) },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
