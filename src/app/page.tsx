import Image from 'next/image';
import Link from 'next/link';
import { Music, Play } from 'lucide-react';
import { FaInstagram, FaSpotify, FaTiktok, FaYoutube } from 'react-icons/fa';
import Lightfall from '@/components/music/Lightfall';
import { Collage } from '@/components/music/Collage';
import { SiteNav } from '@/components/site/SiteNav';
import { SOCIALS } from '@/lib/releases';

export const metadata = {
  title: 'Taisha Adika | Music • Art • Soul',
  description: 'Experience the sound, the journey and the vibe of Taisha Adika, a voice for the soul.',
};

const SOCIAL_ICONS = [
  ['Spotify', SOCIALS.spotify, FaSpotify],
  ['YouTube', SOCIALS.youtube, FaYoutube],
  ['Instagram', SOCIALS.instagram, FaInstagram],
  ['TikTok', SOCIALS.tiktok, FaTiktok],
] as const;

export default function HomePage() {
  return (
    <main className="relative min-h-svh bg-[#120302] text-white">
      <div className="fixed inset-0">
        <Lightfall
          colors={['#ffd27a', '#ff7a1a', '#c4161c']}
          backgroundColor="#8a2408"
          backgroundGlow={0.25}
          speed={0.3}
          streakCount={3}
          holdToWarp={false}
        />
      </div>
      <SiteNav />
      <div className="relative pt-28 md:pt-20">
        <div className="relative aspect-video w-full [mask-image:linear-gradient(transparent,black_15%,black_65%,transparent)]">
          <Image
            src="/images/taisha-hero.png"
            alt="Catch A Breath, Taisha Adika"
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
        </div>
        <h1 className="sr-only">Music by Taisha Adika</h1>
        <section className="mx-auto max-w-4xl px-6 pb-28 pt-6 text-center text-white lg:relative lg:z-10 lg:-translate-y-[8cm]">
          <p className="text-sm tracking-[0.4em] text-amber-300">Music • Art • Soul</p>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed md:text-base">
            Experience the sound, the journey and the vibe of Taisha Adika, a voice for the soul.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-4">
            <a
              href={SOCIALS.spotify}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-200 to-amber-500 px-7 py-3 font-medium text-black hover:brightness-110"
            >
              <Play className="size-4 fill-current" /> Listen Now
            </a>
            <Link
              href="/music#releases"
              className="flex items-center gap-2 rounded-full border border-white/70 px-6 py-3 hover:bg-white/10"
            >
              <Music className="size-4" /> Explore Music
            </Link>
          </div>
          <div className="mt-5 flex justify-center gap-3">
            {SOCIAL_ICONS.map(([label, href, Icon]) => (
              <a
                key={label}
                href={href}
                aria-label={label}
                target="_blank"
                rel="noopener noreferrer"
                className="grid size-10 place-items-center rounded-full border border-white/20 hover:border-amber-300 hover:text-amber-300"
              >
                <Icon />
              </a>
            ))}
          </div>
        </section>
        <div id="releases">
          <Collage />
        </div>
      </div>
    </main>
  );
}
