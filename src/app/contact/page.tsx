import { FaInstagram } from 'react-icons/fa';
import { SiteNav } from '@/components/site/SiteNav';
import { SOCIALS } from '@/lib/releases';

export const metadata = { title: 'Booking & Contact | Taisha Adika' };

export default function ContactPage() {
  return (
    <main className="min-h-svh bg-[#160302] text-white">
      <SiteNav />
      <section className="mx-auto flex min-h-svh max-w-3xl flex-col items-center justify-center px-6 pt-28 text-center">
        <p className="text-sm tracking-[0.4em] text-amber-300">BOOKING & CONTACT</p>
        <h1 className="mt-4 font-serif text-4xl md:text-6xl">Let&apos;s connect.</h1>
        <p className="mt-5 max-w-xl leading-relaxed text-white/75">
          For inquiries, connect with Taisha on Instagram.
        </p>
        <a
          href={SOCIALS.instagram}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-8 inline-flex items-center gap-3 rounded-full border border-white/50 px-7 py-3 transition-colors hover:border-amber-300 hover:text-amber-300"
        >
          <FaInstagram aria-hidden="true" />
          Instagram
        </a>
      </section>
    </main>
  );
}
