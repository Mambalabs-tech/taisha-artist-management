'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { RELEASES } from '@/lib/releases';

// Position, size, overlap and parallax speed for each card, repeated in order
const LAYOUT = [
  { box: 'md:w-[46%] md:mr-auto md:-mt-24', speed: 0.08 },
  { box: 'md:w-[34%] md:ml-auto md:-mt-20', speed: -0.06 },
  { box: 'md:w-[40%] md:ml-[8%] md:-mt-8', speed: 0.05 },
  { box: 'md:w-[30%] md:ml-auto md:mr-[6%] md:-mt-40', speed: -0.09 },
];

export function Collage() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wide = window.matchMedia('(min-width: 768px) and (prefers-reduced-motion: no-preference)');
    let raf = 0;
    const update = () => {
      raf = 0;
      root.current?.querySelectorAll<HTMLElement>('[data-speed]').forEach((el) => {
        const r = el.parentElement!.getBoundingClientRect();
        const offset = r.top + r.height / 2 - window.innerHeight / 2;
        el.style.transform = wide.matches ? `translateY(${offset * Number(el.dataset.speed)}px)` : '';
      });
    };
    const onScroll = () => { raf ||= requestAnimationFrame(update); };
    update();
    // capture also catches scrolling inside a nested container
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div ref={root} className="relative mx-auto flex max-w-6xl flex-col gap-20 px-6 pb-40 md:gap-40">
      {RELEASES.map((r, i) => {
        const { box, speed } = LAYOUT[i % LAYOUT.length];
        return (
          <article key={r.slug} className={box}>
            <div data-speed={speed}>
              <div className={`relative shadow-2xl shadow-black/70 ${i % 2 ? 'aspect-[4/5]' : 'aspect-square'}`}>
                <Image src={r.art} alt={`${r.title} artwork`} fill sizes="(min-width:768px) 46vw, 100vw" className="object-cover" style={{ objectPosition: r.focus }} />
              </div>
              <h2 className="mt-4 font-serif text-3xl md:text-4xl">{r.title}</h2>
              <div className="mt-4 flex gap-3">
                <Link href={`/music/${r.slug}`} className="rounded-full bg-amber-300 px-6 py-2 text-sm font-medium text-black hover:bg-amber-200">Stream</Link>
                <Link href={`/music/${r.slug}`} className="rounded-full border border-white/50 px-6 py-2 text-sm hover:bg-white/10">Download</Link>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
