import type { AccountRole } from '@/lib/auth/roles';

export type ArtistWorkspaceRole =
  | 'artist'
  | 'manager'
  | 'assistant'
  | 'producer'
  | 'recording_engineer'
  | 'external_collaborator';

export type DefaultArtistWorkspaceRole = Extract<
  ArtistWorkspaceRole,
  'artist' | 'manager' | 'assistant'
>;

export type AssignableArtistWorkspaceRole = Exclude<
  ArtistWorkspaceRole,
  'manager' | 'external_collaborator'
>;

export function isArtistWorkspaceRole(
  value: unknown
): value is ArtistWorkspaceRole {
  return (
    value === 'artist' ||
    value === 'manager' ||
    value === 'assistant' ||
    value === 'producer' ||
    value === 'recording_engineer' ||
    value === 'external_collaborator'
  );
}

export function isAssignableArtistWorkspaceRole(
  value: unknown
): value is AssignableArtistWorkspaceRole {
  return (
    value === 'artist' ||
    value === 'assistant' ||
    value === 'producer' ||
    value === 'recording_engineer'
  );
}

export function defaultArtistWorkspaceRole(
  accountRole: AccountRole
): DefaultArtistWorkspaceRole {
  switch (accountRole) {
    case 'owner':
    case 'admin':
      return 'manager';
    case 'manager':
      return 'manager';
    case 'agent':
      return 'assistant';
    case 'viewer':
      return 'artist';
  }
  return 'artist';
}

export function canManageArtistProjects(role: ArtistWorkspaceRole) {
  return role === 'manager';
}

export function canManageArtistTasks(role: ArtistWorkspaceRole) {
  return role === 'manager' || role === 'assistant';
}

export function canCreateArtistSongs(role: ArtistWorkspaceRole) {
  return role === 'manager' || role === 'assistant' || role === 'producer';
}

export function canEditArtistSongs(role: ArtistWorkspaceRole) {
  return canManageArtistRecordings(role);
}

export function canManageArtistRecordings(role: ArtistWorkspaceRole) {
  return (
    role === 'manager' ||
    role === 'assistant' ||
    role === 'producer' ||
    role === 'recording_engineer'
  );
}

export function canReviewArtistRecordings(role: ArtistWorkspaceRole) {
  return (
    role === 'manager' ||
    role === 'assistant' ||
    role === 'artist' ||
    role === 'producer' ||
    role === 'recording_engineer'
  );
}

export function canViewArtistDocuments(role: ArtistWorkspaceRole) {
  return role === 'manager' || role === 'assistant' || role === 'artist';
}

export function canViewShopProducts(role: ArtistWorkspaceRole) {
  return (
    role === 'manager' ||
    role === 'assistant' ||
    role === 'artist' ||
    role === 'producer' ||
    role === 'recording_engineer'
  );
}

export function canManageShopProducts(role: ArtistWorkspaceRole) {
  return role === 'manager' || role === 'assistant';
}
