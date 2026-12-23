import { describe, expect, it } from 'vitest';

import {
  ARTIST_DOCUMENT_MAX_BYTES,
  artistDocumentStoragePath,
  parseArtistDocumentUpload,
} from './document-validation';

const CONTACT_ID = 'a0000000-0000-4000-8000-000000000001';
const PROJECT_ID = 'b0000000-0000-4000-8000-000000000002';

function documentInput(overrides: Record<string, unknown> = {}) {
  return {
    fileName: 'Artist agreement.pdf',
    contentType: 'application/pdf',
    fileSize: 1024,
    contactId: CONTACT_ID,
    projectId: PROJECT_ID,
    ...overrides,
  };
}

describe('artist document validation', () => {
  it('accepts supported document metadata and normalizes its MIME type', () => {
    expect(
      parseArtistDocumentUpload(
        documentInput({ contentType: ' Application/PDF ' })
      )
    ).toEqual({
      ok: true,
      value: {
        original_name: 'Artist agreement.pdf',
        content_type: 'application/pdf',
        file_size: 1024,
        contact_id: CONTACT_ID,
        project_id: PROJECT_ID,
      },
    });
  });

  it('rejects MIME/extension mismatches and unsupported file types', () => {
    expect(
      parseArtistDocumentUpload(
        documentInput({
          contentType: 'application/pdf',
          fileName: 'payload.exe',
        })
      )
    ).toEqual({ ok: false, error: 'unsupported_file' });
    expect(
      parseArtistDocumentUpload(
        documentInput({ contentType: 'image/png', fileName: 'scan.pdf' })
      )
    ).toEqual({ ok: false, error: 'unsupported_file' });
  });

  it('enforces the private document size ceiling', () => {
    expect(
      parseArtistDocumentUpload(
        documentInput({ fileSize: ARTIST_DOCUMENT_MAX_BYTES })
      ).ok
    ).toBe(true);
    expect(
      parseArtistDocumentUpload(
        documentInput({ fileSize: ARTIST_DOCUMENT_MAX_BYTES + 1 })
      )
    ).toEqual({ ok: false, error: 'file_too_large' });
  });

  it('rejects unsafe filenames and invalid contact/project references', () => {
    expect(
      parseArtistDocumentUpload(documentInput({ fileName: '../private.pdf' }))
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseArtistDocumentUpload(documentInput({ contactId: 'other-account' }))
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('builds a path scoped to the account and sanitizes the storage filename', () => {
    expect(
      artistDocumentStoragePath(CONTACT_ID, PROJECT_ID, 'Contrát / notes.pdf')
    ).toBe(`account-${CONTACT_ID}/${PROJECT_ID}/Contrat_notes.pdf`);
  });
});
