import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import type { DocumentMeta } from '@/types';
import { dirs, readJson, safeFileName, writeJson } from './paths';
import { deleteAnnotations } from './annotations';

const libraryFile = () => new File(dirs.data(), 'library.json');

export function loadLibrary(): DocumentMeta[] {
  const docs = readJson<DocumentMeta[]>(libraryFile(), []);
  return docs.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

function saveLibrary(docs: DocumentMeta[]) {
  writeJson(libraryFile(), docs);
}

export function documentFile(meta: DocumentMeta): File {
  return new File(dirs.pdfs(), meta.fileName);
}

export function getDocument(id: string): DocumentMeta | undefined {
  return loadLibrary().find((d) => d.id === id);
}

/**
 * Copies a PDF from any readable URI (file://, content://) into the app's
 * private storage and registers it in the library. `pageCount` is filled in
 * later by the viewer, once the native renderer has opened the file.
 */
export async function importPdf(sourceUri: string, displayName?: string): Promise<DocumentMeta> {
  const id = Crypto.randomUUID();
  const source = new File(sourceUri);
  const rawName = displayName ?? source.name ?? 'document';
  const baseName = safeFileName(rawName.replace(/\.pdf$/i, ''));
  const fileName = `${id}.pdf`;
  const target = new File(dirs.pdfs(), fileName);
  await source.copy(target);

  const meta: DocumentMeta = {
    id,
    name: baseName,
    fileName,
    pageCount: 0,
    sizeBytes: target.size ?? 0,
    addedAt: Date.now(),
    lastOpenedAt: Date.now(),
  };
  saveLibrary([meta, ...loadLibrary()]);
  return meta;
}

export function updateDocument(id: string, patch: Partial<DocumentMeta>): DocumentMeta | undefined {
  const docs = loadLibrary();
  const index = docs.findIndex((d) => d.id === id);
  if (index === -1) return undefined;
  docs[index] = { ...docs[index], ...patch };
  saveLibrary(docs);
  return docs[index];
}

export function deleteDocument(id: string): void {
  const docs = loadLibrary();
  const meta = docs.find((d) => d.id === id);
  if (meta) {
    try {
      const file = documentFile(meta);
      if (file.exists) file.delete();
    } catch (error) {
      console.warn('Failed to delete PDF file', error);
    }
    deleteAnnotations(id);
  }
  saveLibrary(docs.filter((d) => d.id !== id));
}
