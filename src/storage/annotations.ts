import { File } from 'expo-file-system';
import type { Annotation } from '@/types';
import { dirs, readJson, writeJson } from './paths';

type AnnotationsFile = { version: 1; annotations: Annotation[] };

const fileFor = (documentId: string) => new File(dirs.annotations(), `${documentId}.json`);

export function loadAnnotations(documentId: string): Annotation[] {
  return readJson<AnnotationsFile>(fileFor(documentId), { version: 1, annotations: [] }).annotations;
}

export function saveAnnotations(documentId: string, annotations: Annotation[]): void {
  writeJson(fileFor(documentId), { version: 1, annotations } satisfies AnnotationsFile);
}

export function deleteAnnotations(documentId: string): void {
  try {
    const file = fileFor(documentId);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn('Failed to delete annotations', error);
  }
}
