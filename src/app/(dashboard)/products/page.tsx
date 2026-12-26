'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import {
  canManageShopProducts,
  canViewShopProducts,
} from '@/lib/artist-workspace/roles';
import { CURRENCIES, DEFAULT_CURRENCY } from '@/lib/currency';
import {
  SHOP_PRODUCT_IMAGE_ACCEPT,
  SHOP_PRODUCT_IMAGE_MAX_BYTES,
  SHOP_PRODUCT_NAME_MAX_LENGTH,
} from '@/lib/shop/product-validation';

interface ShopProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  image_path: string | null;
  image_url: string | null;
  purchase_url: string | null;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

interface ProductDraft {
  name: string;
  description: string;
  price: string;
  currency: string;
  purchase_url: string;
  is_published: boolean;
}

function emptyDraft(currency: string): ProductDraft {
  return {
    name: '',
    description: '',
    price: '',
    currency,
    purchase_url: '',
    is_published: true,
  };
}

async function readResponse<T>(
  response: Response,
  fallback: string
): Promise<T> {
  const result = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!response.ok || !result) {
    throw new Error(result?.error || fallback);
  }
  return result;
}

export default function ProductsPage() {
  const t = useTranslations('Products');
  const locale = useLocale();
  const { artistWorkspaceRole: workspaceRole, defaultCurrency } = useAuth();
  const canView = workspaceRole ? canViewShopProducts(workspaceRole) : false;
  const canManage = workspaceRole
    ? canManageShopProducts(workspaceRole)
    : false;
  const fallbackCurrency = defaultCurrency || DEFAULT_CURRENCY;

  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [draft, setDraft] = useState<ProductDraft>(() =>
    emptyDraft(fallbackCurrency)
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingImageUrl, setEditingImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await readResponse<{ products: ShopProduct[] }>(
        await fetch('/api/shop/products'),
        t('loadFailed')
      );
      setProducts(result.products);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (canView) void loadProducts();
  }, [canView, loadProducts]);

  const resetForm = () => {
    setDraft(emptyDraft(fallbackCurrency));
    setEditingId(null);
    setEditingImageUrl(null);
    setImageFile(null);
    setRemoveImage(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  const startEdit = (product: ShopProduct) => {
    setDraft({
      name: product.name,
      description: product.description ?? '',
      price: String(product.price),
      currency: product.currency,
      purchase_url: product.purchase_url ?? '',
      is_published: product.is_published,
    });
    setEditingId(product.id);
    setEditingImageUrl(product.image_url);
    setImageFile(null);
    setRemoveImage(false);
    if (fileInput.current) fileInput.current.value = '';
    setActionError(null);
    setMessage(null);
  };

  const saveProduct = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (imageFile && imageFile.size > SHOP_PRODUCT_IMAGE_MAX_BYTES) {
      setActionError(t('imageTooLarge'));
      return;
    }

    setSaving(true);
    setActionError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.set('name', draft.name);
      form.set('description', draft.description);
      form.set('price', draft.price);
      form.set('currency', draft.currency);
      form.set('purchase_url', draft.purchase_url);
      form.set('is_published', draft.is_published ? 'true' : 'false');
      if (imageFile) form.set('image', imageFile);
      if (editingId && removeImage) form.set('remove_image', 'true');

      const wasEditing = Boolean(editingId);
      await readResponse<{ product: ShopProduct }>(
        await fetch(
          wasEditing ? `/api/shop/products/${editingId}` : '/api/shop/products',
          {
            method: wasEditing ? 'PATCH' : 'POST',
            body: form,
          }
        ),
        wasEditing ? t('api.updateFailed') : t('api.saveFailed')
      );
      resetForm();
      setMessage(wasEditing ? t('updated') : t('created'));
      await loadProducts();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('api.saveFailed')
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteProduct = async (product: ShopProduct) => {
    if (!window.confirm(t('confirmDelete', { name: product.name }))) {
      return;
    }
    setDeletingId(product.id);
    setActionError(null);
    setMessage(null);
    try {
      await readResponse<{ success: boolean }>(
        await fetch(`/api/shop/products/${product.id}`, { method: 'DELETE' }),
        t('api.deleteFailed')
      );
      if (editingId === product.id) resetForm();
      setMessage(t('deleted'));
      await loadProducts();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('api.deleteFailed')
      );
    } finally {
      setDeletingId(null);
    }
  };

  const updateDraft = <K extends keyof ProductDraft>(
    key: K,
    value: ProductDraft[K]
  ) => setDraft((current) => ({ ...current, [key]: value }));

  const formatPrice = (price: number, currency: string) => {
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(price);
    } catch {
      return `${currency} ${price.toFixed(2)}`;
    }
  };

  const previewImage = imageFile ? null : removeImage ? null : editingImageUrl;

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
            {t('description')}
          </p>
          {canView && !canManage && (
            <p className="text-muted-foreground mt-2 text-sm">{t('readOnly')}</p>
          )}
        </div>
        <Link
          href="/shop"
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          <ExternalLink className="mr-2 size-4" aria-hidden />
          {t('viewShop')}
        </Link>
      </header>

      {actionError && (
        <p
          role="alert"
          className="border-destructive/40 text-destructive rounded-md border p-3 text-sm"
        >
          {actionError}
        </p>
      )}
      {message && (
        <p role="status" className="text-primary text-sm">
          {message}
        </p>
      )}

      {!canView ? (
        <p className="border-border text-muted-foreground rounded-xl border border-dashed px-6 py-12 text-center text-sm">
          {t('noAccess')}
        </p>
      ) : (
        <>
          {canManage && (
            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">
                  {editingId ? t('editProduct') : t('newProduct')}
                </h2>
                {editingId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={resetForm}
                    disabled={saving}
                  >
                    <X className="mr-2 size-4" aria-hidden />
                    {t('cancel')}
                  </Button>
                )}
              </div>

              <form
                className="grid gap-4 md:grid-cols-2"
                onSubmit={saveProduct}
              >
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-sm font-medium" htmlFor="product-name">
                    {t('name')}
                  </label>
                  <Input
                    id="product-name"
                    value={draft.name}
                    maxLength={SHOP_PRODUCT_NAME_MAX_LENGTH}
                    placeholder={t('namePlaceholder')}
                    required
                    onChange={(event) =>
                      updateDraft('name', event.currentTarget.value)
                    }
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="product-description"
                  >
                    {t('descriptionLabel')}
                  </label>
                  <Textarea
                    id="product-description"
                    value={draft.description}
                    rows={4}
                    placeholder={t('descriptionPlaceholder')}
                    onChange={(event) =>
                      updateDraft('description', event.currentTarget.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    className="text-sm font-medium"
                    htmlFor="product-price"
                  >
                    {t('price')}
                  </label>
                  <Input
                    id="product-price"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={draft.price}
                    placeholder={t('pricePlaceholder')}
                    required
                    onChange={(event) =>
                      updateDraft('price', event.currentTarget.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    className="text-sm font-medium"
                    htmlFor="product-currency"
                  >
                    {t('currency')}
                  </label>
                  <select
                    id="product-currency"
                    className="border-input bg-background h-8 w-full rounded-lg border px-2.5 text-sm"
                    value={draft.currency}
                    onChange={(event) =>
                      updateDraft('currency', event.currentTarget.value)
                    }
                  >
                    {CURRENCIES.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.code} — {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="product-purchase-url"
                  >
                    {t('purchaseUrl')}
                  </label>
                  <Input
                    id="product-purchase-url"
                    type="url"
                    value={draft.purchase_url}
                    placeholder={t('purchaseUrlPlaceholder')}
                    onChange={(event) =>
                      updateDraft('purchase_url', event.currentTarget.value)
                    }
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('purchaseUrlHint')}
                  </p>
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="product-image"
                  >
                    {t('image')}
                  </label>
                  <div className="flex flex-wrap items-center gap-4">
                    {previewImage && (
                      <Image
                        src={previewImage}
                        alt={t('imagePreviewAlt')}
                        width={80}
                        height={80}
                        unoptimized
                        className="border-border size-20 rounded-lg border object-cover"
                      />
                    )}
                    <div className="min-w-[14rem] flex-1 space-y-1.5">
                      <Input
                        ref={fileInput}
                        id="product-image"
                        type="file"
                        accept={SHOP_PRODUCT_IMAGE_ACCEPT}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0] ?? null;
                          setImageFile(file);
                          if (file) {
                            setActionError(null);
                            if (file.size > SHOP_PRODUCT_IMAGE_MAX_BYTES) {
                              setActionError(t('imageTooLarge'));
                            }
                          }
                        }}
                      />
                      <p className="text-muted-foreground text-xs">
                        {imageFile
                          ? `${imageFile.name} · ${t('imageHint')}`
                          : previewImage
                            ? t('replaceImage')
                            : t('imageHint')}
                      </p>
                      {previewImage && (
                        <label className="text-muted-foreground flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={removeImage}
                            onChange={(event) =>
                              setRemoveImage(event.currentTarget.checked)
                            }
                          />
                          {t('removeImage')}
                        </label>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-1 md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={draft.is_published}
                      onChange={(event) =>
                        updateDraft(
                          'is_published',
                          event.currentTarget.checked
                        )
                      }
                    />
                    {t('published')}
                  </label>
                  <p className="text-muted-foreground text-xs">
                    {t('publishedHint')}
                  </p>
                </div>

                <div className="flex items-center gap-2 md:col-span-2">
                  <Button type="submit" disabled={saving}>
                    {saving ? (
                      <Loader2
                        className="mr-2 size-4 animate-spin"
                        aria-hidden
                      />
                    ) : editingId ? (
                      <Pencil className="mr-2 size-4" aria-hidden />
                    ) : (
                      <Plus className="mr-2 size-4" aria-hidden />
                    )}
                    {saving
                      ? t('saving')
                      : editingId
                        ? t('saveChanges')
                        : t('createProduct')}
                  </Button>
                  {editingId && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={resetForm}
                      disabled={saving}
                    >
                      {t('cancel')}
                    </Button>
                  )}
                </div>
              </form>
            </section>
          )}

          <section className="space-y-4">
            <h2 className="font-semibold">{t('productsList')}</h2>
            {loading ? (
              <div className="flex justify-center py-16" role="status">
                <Loader2
                  className="text-muted-foreground size-5 animate-spin"
                  aria-label={t('loading')}
                />
              </div>
            ) : loadError ? (
              <div className="border-border rounded-xl border border-dashed px-6 py-12 text-center">
                <p role="alert" className="text-muted-foreground text-sm">
                  {loadError}
                </p>
                <Button
                  className="mt-4"
                  variant="outline"
                  onClick={() => void loadProducts()}
                >
                  {t('retry')}
                </Button>
              </div>
            ) : products.length === 0 ? (
              <div className="border-border bg-card rounded-xl border border-dashed px-6 py-12 text-center">
                <ShoppingBag
                  className="text-muted-foreground mx-auto size-8"
                  aria-hidden
                />
                <p className="text-muted-foreground mt-3 text-sm">
                  {t('empty')}
                </p>
              </div>
            ) : (
              <ul className="grid gap-4 lg:grid-cols-2">
                {products.map((product) => (
                  <li
                    key={product.id}
                    className="border-border bg-card flex gap-4 rounded-xl border p-4"
                  >
                    {product.image_url ? (
                      <Image
                        src={product.image_url}
                        alt={t('imagePreviewAlt')}
                        width={112}
                        height={112}
                        unoptimized
                        className="border-border size-28 shrink-0 rounded-lg border object-cover"
                      />
                    ) : (
                      <div className="border-border text-muted-foreground flex size-28 shrink-0 items-center justify-center rounded-lg border border-dashed text-center text-xs">
                        {t('noImage')}
                      </div>
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="truncate font-medium">{product.name}</p>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                            product.is_published
                              ? 'border-primary/40 bg-primary/10 text-primary'
                              : 'border-border text-muted-foreground'
                          }`}
                        >
                          {product.is_published
                            ? t('publishedBadge')
                            : t('draftBadge')}
                        </span>
                      </div>
                      <p className="text-sm font-medium">
                        {formatPrice(product.price, product.currency)}
                      </p>
                      {product.description && (
                        <p className="text-muted-foreground line-clamp-3 text-sm whitespace-pre-line">
                          {product.description}
                        </p>
                      )}
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                        {product.purchase_url && (
                          <a
                            href={product.purchase_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonVariants({
                              variant: 'outline',
                              size: 'sm',
                            })}
                          >
                            <ExternalLink
                              className="mr-2 size-3.5"
                              aria-hidden
                            />
                            {t('purchaseUrl')}
                          </a>
                        )}
                        {canManage && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => startEdit(product)}
                            >
                              <Pencil className="mr-2 size-3.5" aria-hidden />
                              {t('edit')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={t('deleteProduct', {
                                name: product.name,
                              })}
                              disabled={deletingId === product.id}
                              onClick={() => void deleteProduct(product)}
                            >
                              {deletingId === product.id ? (
                                <Loader2
                                  className="size-3.5 animate-spin"
                                  aria-hidden
                                />
                              ) : (
                                <Trash2 className="size-3.5" aria-hidden />
                              )}
                              {t('delete')}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}
