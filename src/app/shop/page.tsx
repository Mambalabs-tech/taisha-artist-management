import { SiteNav } from '@/components/site/SiteNav';
import ParticleRays from '@/components/effects/ParticleRays';

export const metadata = { title: 'Shop | Taisha Adika' };

export default function ShopPage() {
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
      <section className="relative z-10 mx-auto flex min-h-svh max-w-3xl flex-col items-center justify-center px-6 pt-28 text-center">
        <p className="text-sm tracking-[0.4em] text-amber-300">SHOP</p>
        <h1 className="mt-4 font-serif text-4xl md:text-6xl">Taisha Adika</h1>
        <p className="mt-5 max-w-xl leading-relaxed text-white/75">
          There are no items available right now. Check back for future releases.
        </p>
      </section>
    </main>
  );
}
