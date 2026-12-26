-- Shop products managed from the CRM and published on the public /shop page.

CREATE TABLE IF NOT EXISTS public.shop_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  description TEXT CHECK (
    description IS NULL OR length(description) <= 5000
  ),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  image_path TEXT CHECK (
    image_path IS NULL OR (
      image_path LIKE ('account-' || account_id::text || '/%')
      AND length(image_path) <= 512
      AND image_path !~ '\.\.'
    )
  ),
  purchase_url TEXT CHECK (
    purchase_url IS NULL OR (
      length(purchase_url) <= 2048
      AND purchase_url ~* '^https?://[^[:space:]]+$'
    )
  ),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shop_products_account_created_idx
  ON public.shop_products(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS shop_products_published_idx
  ON public.shop_products(is_published, created_at DESC);

DROP TRIGGER IF EXISTS shop_products_set_updated_at ON public.shop_products;
CREATE TRIGGER shop_products_set_updated_at
  BEFORE UPDATE ON public.shop_products
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.shop_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_products_select ON public.shop_products;
CREATE POLICY shop_products_select ON public.shop_products
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id) IN (
      'manager',
      'assistant',
      'artist',
      'producer',
      'recording_engineer'
    )
  );

DROP POLICY IF EXISTS shop_products_insert ON public.shop_products;
CREATE POLICY shop_products_insert ON public.shop_products
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );

DROP POLICY IF EXISTS shop_products_update ON public.shop_products;
CREATE POLICY shop_products_update ON public.shop_products
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

DROP POLICY IF EXISTS shop_products_delete ON public.shop_products;
CREATE POLICY shop_products_delete ON public.shop_products
  FOR DELETE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

DROP POLICY IF EXISTS shop_products_public_select ON public.shop_products;
CREATE POLICY shop_products_public_select ON public.shop_products
  FOR SELECT TO anon
  USING (is_published);

REVOKE ALL ON public.shop_products FROM anon, authenticated;
GRANT SELECT ON public.shop_products TO authenticated;
GRANT INSERT (
  id,
  account_id,
  name,
  description,
  price,
  currency,
  image_path,
  purchase_url,
  is_published,
  created_by_user_id
) ON public.shop_products TO authenticated;
GRANT UPDATE (
  name,
  description,
  price,
  currency,
  image_path,
  purchase_url,
  is_published
) ON public.shop_products TO authenticated;
GRANT DELETE ON public.shop_products TO authenticated;
GRANT ALL ON public.shop_products TO service_role;
GRANT SELECT (
  id,
  name,
  description,
  price,
  currency,
  image_path,
  purchase_url,
  is_published,
  created_at
) ON public.shop_products TO anon;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'shop-products',
  'shop-products',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = TRUE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Shop product images are readable by workspace members"
  ON storage.objects;
CREATE POLICY "Shop product images are readable by workspace members"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'shop-products'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id) IN (
          'manager',
          'assistant',
          'artist',
          'producer',
          'recording_engineer'
        )
    )
  );

DROP POLICY IF EXISTS "Managers and assistants upload shop product images"
  ON storage.objects;
CREATE POLICY "Managers and assistants upload shop product images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'shop-products'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id) IN ('manager', 'assistant')
    )
  );

DROP POLICY IF EXISTS "Managers and assistants delete shop product images"
  ON storage.objects;
CREATE POLICY "Managers and assistants delete shop product images"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'shop-products'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id) IN ('manager', 'assistant')
    )
  );
