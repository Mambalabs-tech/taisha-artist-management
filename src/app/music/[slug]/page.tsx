import Image from 'next/image';
import { notFound } from 'next/navigation';
import { FaSpotify, FaYoutube } from 'react-icons/fa';
import { SiApplemusic } from 'react-icons/si';
import { SiteNav } from '@/components/site/SiteNav';
import { RELEASES } from '@/lib/releases';

const PLATFORMS = [
  ['spotify', 'Spotify', FaSpotify, 'text-[#1db954]'],
  ['youtube', 'YouTube', FaYoutube, 'text-[#ff0000]'],
  ['apple', 'Apple Music', SiApplemusic, 'text-[#fa243c]'],
] as const;

export default async function MusicReleasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const release = RELEASES.find((r) => r.slug === slug);
  if (!release) notFound();

  return (
    <main className="relative min-h-svh overflow-hidden bg-neutral-900 px-4 pb-16 pt-32 md:pt-24">
      <Image
        src={release.art}
        alt=""
        fill
        sizes="100vw"
        className="scale-125 object-cover opacity-70 blur-3xl"
      />
      <SiteNav />
      <div className="relative mx-auto max-w-md text-center text-white">
        <div className="relative mx-auto aspect-square w-60 overflow-hidden rounded-lg shadow-2xl">
          <Image
            src={release.art}
            alt={`${release.title} artwork`}
            fill
            sizes="240px"
            className="object-cover"
            style={{ objectPosition: release.focus }}
          />
        </div>
        <h1 className="mt-5 text-xl font-bold">Taisha Adika - {release.title}</h1>
        <p className="opacity-80">Choose music service</p>
        <ul className="mt-6 divide-y divide-neutral-200 rounded-lg bg-white px-4 text-neutral-900">
          {PLATFORMS.map(([key, name, Icon, color]) => (
            <li key={key} className="flex items-center justify-between py-5">
              <span className="flex items-center gap-3 text-lg font-semibold">
                <Icon className={`size-8 ${color}`} />
                {name}
              </span>
              <a
                href={release.links[key]}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Play on ${name}`}
                className="rounded bg-slate-200 px-6 py-3 text-sm font-semibold hover:bg-slate-300"
              >
                Play
              </a>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
