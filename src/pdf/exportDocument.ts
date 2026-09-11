import { Directory, File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Annotation, DocumentMeta, SavedSignature } from '@/types';
import { documentFile, importPdf } from '@/storage/documents';
import { dirs, safeFileName } from '@/storage/paths';
import { exportAnnotatedPdf } from './exporter';

export type ExportedFile = { file: File; name: string };

/** Flattens annotations into a new PDF in the cache directory. */
export async function buildExport(
  meta: DocumentMeta,
  annotations: Annotation[],
  signatures: Record<string, SavedSignature>,
): Promise<ExportedFile> {
  const pdfBytes = await documentFile(meta).bytes();
  const output = await exportAnnotatedPdf({ pdfBytes, annotations, signatures });
  const name = `${safeFileName(meta.name)}-signed.pdf`;
  const file = new File(dirs.exports(), name);
  if (file.exists) file.delete();
  file.write(output);
  return { file, name };
}

export async function shareExport({ file, name }: ExportedFile): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: name,
  });
}

/** Lets the user pick a folder (Files / Storage Access Framework) and writes the PDF there. */
export async function saveExportToFolder({ file, name }: ExportedFile): Promise<boolean> {
  let directory: Directory;
  try {
    directory = await Directory.pickDirectoryAsync();
  } catch (error) {
    // Both platforms reject with a "cancelled" error when the picker is dismissed.
    if (error instanceof Error && /cancel/i.test(error.message)) return false;
    throw error;
  }
  const target = directory.createFile(name, 'application/pdf');
  target.write(await file.bytes());
  return true;
}

/** Adds the flattened PDF to the in-app library as a separate document. */
export async function saveExportToLibrary({ file, name }: ExportedFile): Promise<DocumentMeta> {
  return importPdf(file.uri, name);
}
