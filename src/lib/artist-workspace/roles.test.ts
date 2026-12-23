import { describe, expect, it } from 'vitest';
import {
  canCreateArtistSongs,
  canEditArtistSongs,
  canManageArtistProjects,
  canManageArtistRecordings,
  canManageArtistTasks,
  canReviewArtistRecordings,
  canViewArtistDocuments,
  defaultArtistWorkspaceRole,
  isAssignableArtistWorkspaceRole,
} from './roles';

describe('defaultArtistWorkspaceRole', () => {
  it.each([
    ['owner', 'manager'],
    ['admin', 'manager'],
    ['agent', 'assistant'],
    ['viewer', 'artist'],
  ] as const)(
    'maps account role %s to workspace role %s',
    (accountRole, role) => {
      expect(defaultArtistWorkspaceRole(accountRole)).toBe(role);
    }
  );
});

describe('artist workspace capabilities', () => {
  it('limits project management to managers', () => {
    expect(canManageArtistProjects('manager')).toBe(true);
    expect(canManageArtistProjects('assistant')).toBe(false);
    expect(canManageArtistProjects('artist')).toBe(false);
  });

  it('allows managers and assistants to manage tasks', () => {
    expect(canManageArtistTasks('manager')).toBe(true);
    expect(canManageArtistTasks('assistant')).toBe(true);
    expect(canManageArtistTasks('artist')).toBe(false);
  });

  it('allows all mapped workspace roles to review recording versions', () => {
    expect(canReviewArtistRecordings('manager')).toBe(true);
    expect(canReviewArtistRecordings('assistant')).toBe(true);
    expect(canReviewArtistRecordings('artist')).toBe(true);
    expect(canReviewArtistRecordings('producer')).toBe(true);
    expect(canReviewArtistRecordings('recording_engineer')).toBe(true);
  });

  it('limits producer and engineer capabilities to recording work', () => {
    expect(canCreateArtistSongs('producer')).toBe(true);
    expect(canCreateArtistSongs('recording_engineer')).toBe(false);
    expect(canEditArtistSongs('producer')).toBe(true);
    expect(canEditArtistSongs('recording_engineer')).toBe(true);
    expect(canManageArtistRecordings('producer')).toBe(true);
    expect(canManageArtistRecordings('recording_engineer')).toBe(true);
    expect(canManageArtistTasks('producer')).toBe(false);
    expect(canManageArtistProjects('recording_engineer')).toBe(false);
    expect(canViewArtistDocuments('producer')).toBe(false);
    expect(canViewArtistDocuments('recording_engineer')).toBe(false);
  });

  it('allows only non-manager workspace roles to be explicitly assigned', () => {
    expect(isAssignableArtistWorkspaceRole('producer')).toBe(true);
    expect(isAssignableArtistWorkspaceRole('recording_engineer')).toBe(true);
    expect(isAssignableArtistWorkspaceRole('manager')).toBe(false);
    expect(isAssignableArtistWorkspaceRole('external_collaborator')).toBe(
      false
    );
  });

  it('allows all mapped workspace roles to view artist documents', () => {
    expect(canViewArtistDocuments('manager')).toBe(true);
    expect(canViewArtistDocuments('assistant')).toBe(true);
    expect(canViewArtistDocuments('artist')).toBe(true);
  });
});
