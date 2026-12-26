import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  from: vi.fn(),
  storageFrom: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {}

  return {
    ForbiddenError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'auth error' },
        { status: error instanceof ForbiddenError ? 403 : 500 }
      )
    ),
  };
});

vi.mock('@/lib/artist-workspace/role-resource', () => ({
  getCurrentArtistWorkspaceRole: vi.fn(
    async (context: { role: string; artistWorkspaceRole?: string }) =>
      context.artistWorkspaceRole ??
      (context.role === 'owner' || context.role === 'admin'
        ? 'manager'
        : context.role === 'agent'
          ? 'assistant'
          : 'artist')
  ),
}));

vi.mock('@/lib/shop/product-resource', () => ({
  shopResourceFailure: vi.fn(() =>
    Response.json({ error: 'product request failed' }, { status: 500 })
  ),
  presentShopProduct: vi.fn((row: Record<string, unknown>) => ({
    ...row,
    price: Number(row.price),
    image_url: row.image_path
      ? `https://project.supabase.co/storage/v1/object/public/shop-products/${row.image_path}`
      : null,
  })),
}));

import { DELETE as deleteProduct, PATCH as updateProduct } from './[id]/route';
import { GET as listProducts, POST as createProduct } from './route';

const accountA = 'a0000000-0000-4000-8000-000000000001';
const userA = 'c0000000-0000-4000-8000-000000000003';
const productId = 'd0000000-0000-4000-8000-000000000004';
const imagePath = `account-${accountA}/${productId}/image.png`;

const context = {
  supabase: {
    from: mocks.from,
    storage: { from: mocks.storageFrom },
  },
  accountId: accountA,
  userId: userA,
  role: 'owner',
  account: { id: accountA, name: 'Account A' },
};

function routeContext(id = productId) {
  return { params: Promise.resolve({ id }) };
}

function productForm(
  overrides: Record<string, string> = {},
  file?: File
): Request {
  const form = new FormData();
  form.set('name', 'Signed poster');
  form.set('description', 'Limited edition print');
  form.set('price', '25.50');
  form.set('currency', 'USD');
  form.set('purchase_url', 'https://shop.example.com/poster');
  form.set('is_published', 'true');
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  if (file) form.set('image', file);
  return new Request('http://localhost/api/shop/products', {
    method: 'POST',
    body: form,
  });
}

function existingProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: productId,
    account_id: accountA,
    name: 'Signed poster',
    description: null,
    price: 25.5,
    currency: 'USD',
    image_path: imagePath,
    purchase_url: null,
    is_published: true,
    created_by_user_id: userA,
    created_at: '2026-12-26T00:00:00Z',
    updated_at: '2026-12-26T00:00:00Z',
    ...overrides,
  };
}

function selectExistingQuery(result: { data: unknown; error: unknown }) {
  return {
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue(result),
        }),
      }),
    }),
  };
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.from.mockReset();
  mocks.storageFrom.mockReset();
});

describe('shop product APIs', () => {
  it('lists products scoped to the current account', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      then: (resolve: (result: unknown) => unknown) =>
        Promise.resolve({
          data: [existingProduct()],
          error: null,
        }).then(resolve),
    };
    mocks.from.mockReturnValue(query);

    const response = await listProducts();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(query.eq).toHaveBeenCalledWith('account_id', accountA);
    expect(body.products[0]).toMatchObject({
      id: productId,
      price: 25.5,
      image_url: `https://project.supabase.co/storage/v1/object/public/shop-products/${imagePath}`,
    });
  });

  it('allows read-only workspace roles to list products', async () => {
    mocks.getCurrentAccount.mockResolvedValue({
      ...context,
      artistWorkspaceRole: 'producer',
    });
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      then: (resolve: (result: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    });

    const response = await listProducts();

    expect(response.status).toBe(200);
  });

  it.each(['artist', 'producer', 'recording_engineer'])(
    'denies %s mutations before touching Storage',
    async (artistWorkspaceRole) => {
      mocks.getCurrentAccount.mockResolvedValue({
        ...context,
        artistWorkspaceRole,
      });

      const createResponse = await createProduct(productForm());
      const updateResponse = await updateProduct(
        productForm(),
        routeContext()
      );
      const deleteResponse = await deleteProduct(
        new Request('http://localhost/api/shop/products', { method: 'DELETE' }),
        routeContext()
      );

      expect(createResponse.status).toBe(403);
      expect(updateResponse.status).toBe(403);
      expect(deleteResponse.status).toBe(403);
      expect(mocks.storageFrom).not.toHaveBeenCalled();
      expect(mocks.from).not.toHaveBeenCalled();
    }
  );

  it('validates fields before uploading an image', async () => {
    const response = await createProduct(
      productForm({ price: 'abc' }, new File(['x'], 'poster.png', { type: 'image/png' }))
    );

    expect(response.status).toBe(400);
    expect(mocks.storageFrom).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('uploads an image and creates a product for the current account', async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({ upload, remove });
    const single = vi.fn().mockImplementation(async () => ({
      data: existingProduct({
        image_path: `account-${accountA}/generated/image.png`,
      }),
      error: null,
    }));
    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ single }),
    });
    mocks.from.mockReturnValue({ insert });

    const response = await createProduct(
      productForm(
        {},
        new File(['png'], 'poster.png', { type: 'image/png' })
      )
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(mocks.storageFrom).toHaveBeenCalledWith('shop-products');
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(`^account-${accountA}/[0-9a-f-]{36}/[0-9a-f-]{36}-poster\\.png$`)
      ),
      expect.any(Buffer),
      expect.objectContaining({
        contentType: 'image/png',
        upsert: false,
      })
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: accountA,
        name: 'Signed poster',
        price: 25.5,
        currency: 'USD',
        created_by_user_id: userA,
        is_published: true,
        image_path: expect.stringMatching(
          new RegExp(`^account-${accountA}/[0-9a-f-]{36}/`)
        ),
      })
    );
    expect(body.product.image_url).toContain('/shop-products/');
  });

  it('creates a product without an image', async () => {
    mocks.from.mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: existingProduct({ image_path: null }),
            error: null,
          }),
        }),
      }),
    });

    const response = await createProduct(
      productForm({ purchase_url: '', is_published: 'false' })
    );

    expect(response.status).toBe(201);
    expect(mocks.storageFrom).not.toHaveBeenCalled();
  });

  it('allows assistants to create products', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'agent' });
    mocks.from.mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: existingProduct({ image_path: null }),
            error: null,
          }),
        }),
      }),
    });

    const response = await createProduct(productForm());

    expect(response.status).toBe(201);
  });

  it('removes a staged image when the insert fails', async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({
      upload: vi.fn().mockResolvedValue({ error: null }),
      remove,
    });
    mocks.from.mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: null,
            error: { code: 'PGRST205', message: 'table missing' },
          }),
        }),
      }),
    });

    const response = await createProduct(
      productForm({}, new File(['png'], 'poster.png', { type: 'image/png' }))
    );

    expect(response.status).toBe(500);
    expect(remove).toHaveBeenCalledWith([
      expect.stringMatching(
        new RegExp(`^account-${accountA}/[0-9a-f-]{36}/[0-9a-f-]{36}-poster\\.png$`)
      ),
    ]);
  });

  it('updates a product, replaces its image, and removes the old object', async () => {
    const existingQuery = selectExistingQuery({
      data: existingProduct(),
      error: null,
    });
    const update = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: existingProduct({ name: 'Updated', price: 30 }),
              error: null,
            }),
          }),
        }),
      }),
    });
    mocks.from
      .mockReturnValueOnce(existingQuery)
      .mockReturnValueOnce({ update });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({ upload, remove });

    const response = await updateProduct(
      productForm(
        { name: 'Updated', price: '30' },
        new File(['jpg'], 'new.jpg', { type: 'image/jpeg' })
      ),
      routeContext()
    );

    expect(response.status).toBe(200);
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(`^account-${accountA}/${productId}/[0-9a-f-]{36}-new\\.jpg$`)
      ),
      expect.any(Buffer),
      expect.objectContaining({ contentType: 'image/jpeg' })
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Updated', price: 30 })
    );
    expect(remove).toHaveBeenCalledWith([imagePath]);
  });

  it('clears the stored image when requested and removes the old object', async () => {
    mocks.from
      .mockReturnValueOnce(
        selectExistingQuery({ data: existingProduct(), error: null })
      )
      .mockReturnValueOnce({
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: existingProduct({ image_path: null }),
                  error: null,
                }),
              }),
            }),
          }),
        }),
      });
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({ remove });

    const response = await updateProduct(
      productForm({ remove_image: 'true' }),
      routeContext()
    );

    expect(response.status).toBe(200);
    expect(remove).toHaveBeenCalledWith([imagePath]);
  });

  it('deletes an account-owned product and its image', async () => {
    mocks.from
      .mockReturnValueOnce(
        selectExistingQuery({
          data: { id: productId, image_path: imagePath },
          error: null,
        })
      )
      .mockReturnValueOnce({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi
                  .fn()
                  .mockResolvedValue({ data: { id: productId }, error: null }),
              }),
            }),
          }),
        }),
      });
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({ remove });

    const response = await deleteProduct(
      new Request('http://localhost/api/shop/products', { method: 'DELETE' }),
      routeContext()
    );

    expect(response.status).toBe(200);
    expect(remove).toHaveBeenCalledWith([imagePath]);
  });

  it('returns 404 for malformed or missing product ids', async () => {
    mocks.from.mockReturnValue(
      selectExistingQuery({ data: null, error: null })
    );

    const malformed = await deleteProduct(
      new Request('http://localhost/api/shop/products', { method: 'DELETE' }),
      routeContext('not-a-uuid')
    );
    const missing = await updateProduct(
      productForm(),
      routeContext()
    );

    expect(malformed.status).toBe(404);
    expect(missing.status).toBe(404);
  });
});
