import { describe, expect, it } from 'vitest';

import {
  parseRecordingSessionInput,
  parseRecordingSessionStatus,
  parseRecordingSongInput,
  parseRecordingSongStatus,
  parseRecordingVersionAction,
  parseRecordingVersionInput,
} from './recording-validation';

const SONG_ID = 'a0000000-0000-4000-8000-000000000001';
const SESSION_ID = 'b0000000-0000-4000-8000-000000000002';

describe('parseRecordingSongInput', () => {
  it('trims song details and accepts an optional project', () => {
    expect(
      parseRecordingSongInput({
        title: '  Untitled demo  ',
        description: '  Notes  ',
        project_id: SESSION_ID,
      })
    ).toEqual({
      ok: true,
      value: {
        title: 'Untitled demo',
        description: 'Notes',
        project_id: SESSION_ID,
      },
    });
  });

  it('rejects missing titles, invalid project IDs, and unknown fields', () => {
    expect(parseRecordingSongInput({ title: ' ' })).toEqual({
      ok: false,
      error: 'title_required',
    });
    expect(
      parseRecordingSongInput({ title: 'Song', project_id: 'not-a-uuid' })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseRecordingSongInput({
        title: 'Song',
        file_url: 'https://example.test',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});

describe('parseRecordingSessionInput', () => {
  it('normalizes session timestamps and optional fields', () => {
    expect(
      parseRecordingSessionInput({
        song_id: SONG_ID,
        title: 'Studio session',
        session_type: 'recording',
        starts_at: '2026-12-22T13:00:00-05:00',
        ends_at: '2026-12-22T15:00:00-05:00',
        location: 'Studio A',
      })
    ).toEqual({
      ok: true,
      value: {
        song_id: SONG_ID,
        title: 'Studio session',
        session_type: 'recording',
        starts_at: '2026-12-22T18:00:00.000Z',
        ends_at: '2026-12-22T20:00:00.000Z',
        location: 'Studio A',
        notes: null,
      },
    });
  });

  it('rejects reversed dates and invalid session references', () => {
    expect(
      parseRecordingSessionInput({
        song_id: SONG_ID,
        title: 'Studio session',
        session_type: 'recording',
        starts_at: '2026-12-22T15:00:00Z',
        ends_at: '2026-12-22T13:00:00Z',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseRecordingSessionInput({
        song_id: 'bad',
        title: 'Studio session',
        session_type: 'recording',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});

describe('recording status and version parsers', () => {
  it('only accepts known song and session statuses', () => {
    expect(parseRecordingSongStatus({ status: 'mixing' })).toEqual({
      ok: true,
      value: { status: 'mixing' },
    });
    expect(parseRecordingSongStatus({ status: 'approved' })).toEqual({
      ok: false,
      error: 'invalid_input',
    });
    expect(
      parseRecordingSessionStatus({ status: 'completed', account_id: SONG_ID })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('requires an existing song ID and version label without accepting file URLs', () => {
    expect(
      parseRecordingVersionInput({
        song_id: SONG_ID,
        session_id: SESSION_ID,
        label: '  Mix 2  ',
      })
    ).toEqual({
      ok: true,
      value: {
        song_id: SONG_ID,
        session_id: SESSION_ID,
        label: 'Mix 2',
        notes: null,
      },
    });
    expect(
      parseRecordingVersionInput({
        song_id: SONG_ID,
        label: 'Mix 2',
        audio_url: 'https://example.test/audio.wav',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('validates submit and review actions and their optional notes', () => {
    expect(parseRecordingVersionAction({ action: 'submit' })).toEqual({
      ok: true,
      value: { action: 'submit', notes: null },
    });
    expect(
      parseRecordingVersionAction({
        action: 'approve',
        notes: '  Ready to proceed  ',
      })
    ).toEqual({
      ok: true,
      value: { action: 'approve', notes: 'Ready to proceed' },
    });
    expect(
      parseRecordingVersionAction({ action: 'submit', notes: 'not allowed' })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseRecordingVersionAction({ action: 'delete', notes: null })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});
