import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canViewArtistDocuments,
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  documentResourceFailure,
  validateDocumentReferences,
} from '@/lib/artist-workspace/document-resource';
import {
  artistDocumentStoragePath,
  parseArtistDocumentUpload,
} from '@/lib/artist-workspace/document-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Files.api');
const DOCUMENT_BUCKET = 'artist-documents';

function mappedDocument(document: Record<string, unknown>) {
  const publicDocument = { ...document };
  delete publicDocument.storage_path;
  return publicDocument;
}

export async function GET() {
  try {
    const context = await getCurrentAccount();
    if (!canViewArtistDocuments(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { supabase, accountId } = context;
    const [documents, contacts, projects] = await Promise.all([
      supabase
        .from('artist_documents')
        .select(
          'id, contact_id, project_id, original_name, content_type, file_size, created_by_user_id, created_at'
        )
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('contacts')
        .select('id, name, company')
        .eq('account_id', accountId)
        .order('name', { ascending: true }),
      supabase
        .from('artist_projects')
        .select('id, title')
        .eq('account_id', accountId)
        .is('archived_at', null)
        .order('title', { ascending: true }),
    ]);

    for (const [result, context] of [
      [documents, 'load document metadata failed'],
      [contacts, 'load contacts failed'],
      [projects, 'load projects failed'],
    ] as const) {
      if (result.error) {
        return documentResourceFailure(result.error, context, t('loadFailed'));
      }
    }

    return NextResponse.json({
      documents: (documents.data ?? []).map((document) =>
        mappedDocument(document as Record<string, unknown>)
      ),
      contacts: contacts.data ?? [],
      projects: projects.data ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const form = await request.formData().catch(() => null);
    const candidate = form?.get('file');
    if (!(candidate instanceof File)) {
      return NextResponse.json({ error: t('file_required') }, { status: 400 });
    }

    const parsed = parseArtistDocumentUpload({
      fileName: candidate.name,
      contentType: candidate.type,
      fileSize: candidate.size,
      contactId: form?.get('contact_id'),
      projectId: form?.get('project_id'),
    });
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const references = await validateDocumentReferences(
      context.supabase,
      context.accountId,
      {
        contactId: parsed.value.contact_id,
        projectId: parsed.value.project_id,
      }
    );
    if ('error' in references) {
      return documentResourceFailure(
        references.error,
        'validate document references failed',
        t('saveFailed')
      );
    }
    if (!references.valid) {
      return NextResponse.json(
        { error: t('invalidReference') },
        { status: 400 }
      );
    }

    const storagePath = artistDocumentStoragePath(
      context.accountId,
      crypto.randomUUID(),
      parsed.value.original_name
    );
    const { error: uploadError } = await context.supabase.storage
      .from(DOCUMENT_BUCKET)
      .upload(storagePath, Buffer.from(await candidate.arrayBuffer()), {
        cacheControl: '0',
        contentType: parsed.value.content_type,
        upsert: false,
      });
    if (uploadError) {
      return documentResourceFailure(
        uploadError,
        'upload document object failed',
        t('saveFailed')
      );
    }

    const { data, error } = await context.supabase
      .from('artist_documents')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        storage_path: storagePath,
        created_by_user_id: context.userId,
      })
      .select(
        'id, contact_id, project_id, original_name, content_type, file_size, created_by_user_id, created_at'
      )
      .single();

    if (error || !data) {
      const { error: cleanupError } = await context.supabase.storage
        .from(DOCUMENT_BUCKET)
        .remove([storagePath]);
      if (cleanupError) {
        console.error(
          '[artist documents] failed to remove staged object after metadata insert failure:',
          cleanupError
        );
      }
      return documentResourceFailure(
        error ?? new Error('Document metadata insert returned no row'),
        'create document metadata failed',
        t('saveFailed')
      );
    }

    return NextResponse.json({ document: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
