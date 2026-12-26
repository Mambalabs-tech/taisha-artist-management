'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  MessageSquarePlus,
  Plus,
  Settings as SettingsIcon,
  User,
  UserPlus,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ModeToggle } from '@/components/layout/mode-toggle';
import { WorkspaceSearch } from '@/components/layout/workspace-search';
import { buttonVariants } from '@/components/ui/button';

const pageTitles: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/tasks': 'tasks',
  '/inbox': 'inbox',
  '/notifications': 'notifications',
  '/contacts': 'contacts',
  '/projects': 'projects',
  '/calendar': 'calendar',
  '/outreach': 'outreach',
  '/recordings': 'recordings',
  '/files': 'files',
  '/pipelines': 'pipelines',
  '/broadcasts': 'broadcasts',
  '/automations': 'automations',
  '/flows': 'flows',
  '/agents': 'aiAgents',
  '/settings': 'settings',
};

function getPageTitleKey(pathname: string): string {
  if (pageTitles[pathname]) return pageTitles[pathname];
  const match = Object.entries(pageTitles).find(([path]) =>
    pathname.startsWith(path)
  );
  return match ? match[1] : 'dashboard';
}

interface HeaderProps {
  /** Wired to the shell's drawer state. Used only on mobile — the
   *  hamburger button is hidden on lg+. */
  onOpenSidebar?: () => void;
}

import { useTranslations } from 'next-intl';

export function Header({ onOpenSidebar }: HeaderProps) {
  const t = useTranslations('Header');
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const canSendMessages = useCan('send-messages');
  const titleKey = getPageTitleKey(pathname);

  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    'U';

  return (
    <header className="border-border bg-background flex min-h-14 shrink-0 items-center justify-between gap-3 border-b px-4 py-2 lg:px-6">
      <div className="flex min-w-0 items-center gap-2">
        {/* Hamburger — mobile only. 44×44 hit target per Apple HIG. */}
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label={t('openMenu')}
          className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-10 w-10 items-center justify-center rounded-md transition-colors lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex min-w-0 flex-col">
          {pathname !== '/dashboard' && (
            <nav
              aria-label={t('breadcrumbLabel')}
              className="text-muted-foreground flex items-center gap-1 text-[11px] leading-4"
            >
              <Link
                href="/dashboard"
                className="hover:text-foreground truncate"
              >
                {t('dashboard')}
              </Link>
              <ChevronRight aria-hidden className="size-3 shrink-0" />
              <span aria-current="page" className="truncate">
                {t(titleKey as string)}
              </span>
            </nav>
          )}
          <h1 className="text-foreground truncate text-base leading-5 font-semibold sm:text-lg">
            {t(titleKey as string)}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-2">
        <WorkspaceSearch />

        {canSendMessages && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className={buttonVariants({ size: 'sm' })}
              aria-label={t('create')}
            >
              <Plus aria-hidden className="size-4" />
              <span className="hidden sm:inline">{t('create')}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onClick={() => router.push('/contacts?create=1')}
              >
                <UserPlus aria-hidden />
                {t('createContact')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push('/inbox?new=1')}>
                <MessageSquarePlus aria-hidden />
                {t('createConversation')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Link
          href="/notifications"
          aria-label={t('notifications')}
          className="text-muted-foreground hover:bg-muted hover:text-foreground relative flex size-9 items-center justify-center rounded-md transition-colors"
        >
          <Bell aria-hidden className="size-4" />
        </Link>

        <ModeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger
            className="hover:bg-muted/70 focus:bg-muted/70 data-popup-open:bg-muted/70 flex items-center gap-2 rounded-md px-1 py-1 transition-colors focus:outline-none sm:gap-3 sm:pr-3 sm:pl-1"
            aria-label={t('openAccountMenu')}
          >
            <Avatar className="size-8">
              {profile?.avatar_url ? (
                <AvatarImage
                  src={profile.avatar_url}
                  alt={profile.full_name ?? t('defaultAvatar')}
                />
              ) : null}
              <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
                {initial}
              </AvatarFallback>
            </Avatar>
            <span className="text-foreground hidden text-sm font-medium sm:inline">
              {profile?.full_name ?? t('defaultUser')}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="bg-popover text-popover-foreground ring-border min-w-56"
          >
            <div className="px-2 py-1.5">
              <p className="text-foreground truncate text-sm font-medium">
                {profile?.full_name ?? t('defaultUser')}
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {profile?.email ?? ''}
              </p>
            </div>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              render={
                <Link
                  href="/settings?tab=profile"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <User className="size-4" />
              {t('menuProfile')}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <Link
                  href="/settings?tab=whatsapp"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <SettingsIcon className="size-4" />
              {t('menuSettings')}
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              onClick={signOut}
              className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <LogOut className="size-4" />
              {t('menuSignOut')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
