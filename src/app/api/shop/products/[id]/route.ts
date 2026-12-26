import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageShopProducts } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import {
  presentShopProduct,
  shopResourceFailure,
  type ShopProductRow,
} from '@/lib/shop/product-resource';
import {
  SHOP_PRODUCTS_BUCKET,
  isAccountShopImagePath,
  parseShopProductFields,
  parseShopProductImageValue,
  shopProductImagePath,
} from '@/lib/shop/product-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Products.api');
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageShopProducts(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const existingResult = await context.supabase
      .from('shop_products')
      .select('*')
      .eq('account_id', context.accountId)
      .eq('id', id)
      .maybeSingle();
    if (existingResult.error) {
      return shopResourceFailure(
        existingResult.error,
        'load product for update failed',
        t('updateFailed')
      );
    }
    const existing = existingResult.data as ShopProductRow | null;
    if (!existing) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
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
    const removeImage = form.get('remove_image') === 'true';

    let nextImagePath = existing.image_path;
    let uploadedPath: string | null = null;
    if (image.value) {
      const path = shopProductImagePath(
        context.accountId,
        id,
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
          'upload replacement product image failed',
          t('updateFailed')
        );
      }
      uploadedPath = path;
      nextImagePath = path;
    } else if (removeImage) {
      nextImagePath = null;
    }

    const { data, error } = await context.supabase
      .from('shop_products')
      .update({ ...parsed.value, image_path: nextImagePath })
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error || !data) {
      if (uploadedPath) {
        const { error: cleanupError } = await context.supabase.storage
          .from(SHOP_PRODUCTS_BUCKET)
          .remove([uploadedPath]);
        if (cleanupError) {
          console.error(
            '[shop products] failed to remove staged replacement image after update failure:',
            cleanupError
          );
        }
      }
      if (error) {
        return shopResourceFailure(
          error,
          'update product failed',
          t('updateFailed')
        );
      }
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    if (
      existing.image_path &&
      existing.image_path !== nextImagePath &&
      isAccountShopImagePath(context.accountId, existing.image_path)
    ) {
      const { error: cleanupError } = await context.supabase.storage
        .from(SHOP_PRODUCTS_BUCKET)
        .remove([existing.image_path]);
      if (cleanupError) {
        console.error(
          '[shop products] failed to remove replaced product image:',
          cleanupError
        );
      }
    }

    return NextResponse.json({
      product: presentShopProduct(data as ShopProductRow),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageShopProducts(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const existingResult = await context.supabase
      .from('shop_products')
      .select('id, image_path')
      .eq('account_id', context.accountId)
      .eq('id', id)
      .maybeSingle();
    if (existingResult.error) {
      return shopResourceFailure(
        existingResult.error,
        'load product for delete failed',
        t('deleteFailed')
      );
    }
    const existing = existingResult.data as {
      id: string;
      image_path: string | null;
    } | null;
    if (!existing) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('shop_products')
      .delete()
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) {
      return shopResourceFailure(error, 'delete product failed', t('deleteFailed'));
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    if (
      existing.image_path &&
      isAccountShopImagePath(context.accountId, existing.image_path)
    ) {
      const { error: cleanupError } = await context.supabase.storage
        .from(SHOP_PRODUCTS_BUCKET)
        .remove([existing.image_path]);
      if (cleanupError) {
        console.error(
          '[shop products] failed to remove deleted product image:',
          cleanupError
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
