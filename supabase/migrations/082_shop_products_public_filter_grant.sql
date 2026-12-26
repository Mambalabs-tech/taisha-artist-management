-- The public /shop query filters on is_published, so anon needs SELECT on
-- that column in addition to the public product fields granted in 080.
GRANT SELECT (is_published) ON public.shop_products TO anon;
