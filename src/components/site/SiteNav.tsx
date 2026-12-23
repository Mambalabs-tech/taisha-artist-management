'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  ['Home', '/'],
  ['Shop', '/shop'],
  ['Booking & Contact', '/contact'],
];

export function SiteNav() {
  const path = usePathname();
  return (
    <header className="absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-3 px-6 py-5 text-white md:flex-row md:justify-between md:px-10">
      <Link href="/" className="flex items-center gap-3 font-serif text-sm tracking-[0.3em] text-amber-300">
        <Image src="/images/ta-logo.png" alt="" width={360} height={185} priority className="h-12 w-auto" />
        TAISHA ADIKA
      </Link>
      <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm md:gap-x-12">
        {ITEMS.map(([label, href]) => {
          const active = href === '/' ? path === '/' : path.startsWith(href);
          return (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined}
              className={`border-b-2 pb-1 transition-colors hover:text-amber-300 ${active ? 'border-amber-300 text-amber-300' : 'border-transparent'}`}>
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="hidden w-48 md:block" />
    </header>
  );
}
