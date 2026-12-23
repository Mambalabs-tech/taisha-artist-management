import { redirect } from 'next/navigation';

// Music is now the homepage (/). Keep /music working by sending
// visitors straight to the root.
export default function MusicPage() {
  redirect('/');
}
