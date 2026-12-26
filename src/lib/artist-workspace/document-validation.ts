import { UUID_PATTERN } from './work-item-validation';

export const ARTIST_DOCUMENT_MAX_BYTES = 16 * 1024 * 1024;

const DOCUMENT_TYPES: Record<string, ReadonlySet<string>> = {
  '.csv': new Set(['text/csv']),
  '.doc': new Set(['application/msword']),
  '.docx': new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]),
  '.jpeg': new Set(['image/jpeg']),
  '.jpg': new Set(['image/jpeg']),
  '.pdf': new Set(['application/pdf']),
  '.png': new Set(['image/png']),
  '.ppt': new Set(['application/vnd.ms-powerpoint']),
  '.pptx': new Set([
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ]),
  '.rtf': new Set(['application/rtf', 'text/rtf']),
  '.txt': new Set(['text/plain']),
  '.webp': new Set(['image/webp']),
  '.xls': new Set(['application/vnd.ms-excel']),
  '.xlsx': new Set([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]),
};

export const ARTIST_DOCUMENT_ACCEPT = Object.keys(DOCUMENT_TYPES).join(',');

export interface ArtistDocumentUploadInput {
  original_name: string;
  content_type: string;
  file_size: number;
  contact_id: string | null;
  project_id: string | null;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error:
        | 'invalid_input'
        | 'file_required'
        | 'unsupported_file'
        | 'file_too_large';
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalUuid(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' && UUID_PATTERN.test(value)
    ? value
    : undefined;
}

export function parseArtistDocumentUpload(
  input: unknown
): ParseResult<ArtistDocumentUploadInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (
    typeof input.fileName !== 'string' ||
    typeof input.contentType !== 'string' ||
    typeof input.fileSize !== 'number'
  ) {
    return { ok: false, error: 'file_required' };
  }

  const originalName = input.fileName.trim();
  const contentType = input.contentType.trim().toLowerCase();
  if (
    !originalName ||
    originalName.length > 255 ||
    /[\\/\u0000-\u001f\u007f]/.test(originalName)
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0) {
    return { ok: false, error: 'invalid_input' };
  }
  if (input.fileSize > ARTIST_DOCUMENT_MAX_BYTES) {
    return { ok: false, error: 'file_too_large' };
  }

  const extension = originalName
    .slice(originalName.lastIndexOf('.'))
    .toLowerCase();
  if (!DOCUMENT_TYPES[extension]?.has(contentType)) {
    return { ok: false, error: 'unsupported_file' };
  }

  const contactId = parseOptionalUuid(input.contactId);
  const projectId = parseOptionalUuid(input.projectId);
  if (contactId === undefined || projectId === undefined) {
    return { ok: false, error: 'invalid_input' };
  }

  return {
    ok: true,
    value: {
      original_name: originalName,
      content_type: contentType,
      file_size: input.fileSize,
      contact_id: contactId,
      project_id: projectId,
    },
  };
}

export function artistDocumentStoragePath(
  accountId: string,
  objectId: string,
  originalName: string
) {
  const safeName =
    originalName
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'document';
  return `account-${accountId}/${objectId}/${safeName}`;
}

export interface TaskAttachmentUploadInput {
  original_name: string;
  content_type: string;
  file_size: number;
}

export function parseTaskAttachmentUpload(
  input: unknown
): ParseResult<TaskAttachmentUploadInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (
    typeof input.fileName !== 'string' ||
    typeof input.contentType !== 'string' ||
    typeof input.fileSize !== 'number'
  ) {
    return { ok: false, error: 'file_required' };
  }

  const originalName = input.fileName.trim();
  const contentType = input.contentType.trim().toLowerCase();
  if (
    !originalName ||
    originalName.length > 255 ||
    /[\\/\u0000-\u001f\u007f]/.test(originalName)
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0) {
    return { ok: false, error: 'invalid_input' };
  }
  if (input.fileSize > ARTIST_DOCUMENT_MAX_BYTES) {
    return { ok: false, error: 'file_too_large' };
  }

  const extension = originalName
    .slice(originalName.lastIndexOf('.'))
    .toLowerCase();
  if (!DOCUMENT_TYPES[extension]?.has(contentType)) {
    return { ok: false, error: 'unsupported_file' };
  }

  return {
    ok: true,
    value: {
      original_name: originalName,
      content_type: contentType,
      file_size: input.fileSize,
    },
  };
}

export function artistTaskAttachmentStoragePath(
  accountId: string,
  objectId: string,
  originalName: string
) {
  return artistDocumentStoragePath(accountId, objectId, originalName);
}
