import Image from 'next/image';
import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';

import { SiteNav } from '@/components/site/SiteNav';
import ParticleRays from '@/components/effects/ParticleRays';
import { fetchPublishedShopProducts } from '@/lib/shop/public-products';

export const metadata = { title: 'Shop | Taisha Adika' };

// Products are managed from the CRM, so the shop must render on each
// request instead of being prerendered at build time.
export const dynamic = 'force-dynamic';

function formatShopPrice(price: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(price);
  } catch {
    return `${currency} ${price.toFixed(2)}`;
  }
}

export default async function ShopPage() {
  const products = await fetchPublishedShopProducts();

  return (
    <main className="relative isolate min-h-svh overflow-hidden bg-[#160302] text-white">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        <ParticleRays
          color="#d18a2f"
          particleColor="#ffd27a"
          intensity={0.8}
          spread={0.9}
          length={0.9}
          rayCount={10}
          particleCount={8500}
          particleSize={0.8}
          speed={0.35}
          sparkle={0.4}
          rippleStrength={0.35}
        />
        <div className="absolute inset-0 bg-[#160302]/45" />
      </div>
      <SiteNav />
      {products.length === 0 ? (
        <section className="relative z-10 mx-auto flex min-h-svh max-w-3xl flex-col items-center justify-center px-6 pt-28 text-center">
          <p className="text-sm tracking-[0.4em] text-amber-300">SHOP</p>
          <h1 className="mt-4 font-serif text-4xl md:text-6xl">
            Taisha Adika
          </h1>
          <p className="mt-5 max-w-xl leading-relaxed text-white/75">
            There are no items available right now. Check back for future
            releases.
          </p>
        </section>
      ) : (
        <section className="relative z-10 mx-auto max-w-6xl px-6 pt-32 pb-20 md:px-10">
          <div className="text-center">
            <p className="text-sm tracking-[0.4em] text-amber-300">SHOP</p>
            <h1 className="mt-4 font-serif text-4xl md:text-6xl">
              Taisha Adika
            </h1>
          </div>
          <ul className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <li
                key={product.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-amber-300/15 bg-black/30 backdrop-blur-sm"
              >
                {product.image_url ? (
                  <div className="relative aspect-square w-full bg-black/20">
                    <Image
                      src={product.image_url}
                      alt={product.name}
                      fill
                      unoptimized
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover"
                    />
                  </div>
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center bg-gradient-to-b from-[#3a1407] to-[#1a0504]">
                    <ShoppingBag
                      className="size-12 text-amber-300/40"
                      aria-hidden
                    />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-5">
                  <h2 className="font-serif text-xl text-white">
                    {product.name}
                  </h2>
                  <p className="mt-1 text-lg text-amber-300">
                    {formatShopPrice(product.price, product.currency)}
                  </p>
                  {product.description && (
                    <p className="mt-3 line-clamp-4 text-sm leading-relaxed whitespace-pre-line text-white/70">
                      {product.description}
                    </p>
                  )}
                  <div className="mt-5 flex-1" />
                  {product.purchase_url ? (
                    <a
                      href={product.purchase_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-full bg-amber-300 px-5 py-2.5 text-sm font-semibold text-[#2a0a06] transition-colors hover:bg-amber-200"
                    >
                      Buy now
                    </a>
                  ) : (
                    <Link
                      href="/contact"
                      className="inline-flex items-center justify-center rounded-full border border-amber-300/40 px-5 py-2.5 text-sm font-semibold text-amber-200 transition-colors hover:border-amber-300 hover:text-amber-100"
                    >
                      Contact to purchase
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
