import { Directory, File, Paths } from 'expo-file-system';

/** App-private folders. Everything the user imports lives under Paths.document. */
export const dirs = {
  pdfs: () => ensureDir(new Directory(Paths.document, 'pdfs')),
  annotations: () => ensureDir(new Directory(Paths.document, 'annotations')),
  data: () => ensureDir(new Directory(Paths.document, 'data')),
  pageCache: () => ensureDir(new Directory(Paths.cache, 'page-cache')),
  exports: () => ensureDir(new Directory(Paths.cache, 'exports')),
};

export function ensureDir(dir: Directory): Directory {
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function readJson<T>(file: File, fallback: T): T {
  try {
    if (!file.exists) return fallback;
    const text = file.textSync();
    if (!text) return fallback;
    return JSON.parse(text) as T;
  } catch (error) {
    console.warn(`Failed to read ${file.uri}`, error);
    return fallback;
  }
}

export function writeJson(file: File, value: unknown): void {
  file.write(JSON.stringify(value));
}

/** Strips anything that is not safe in a file name. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\s]+/g, '_').trim();
  return cleaned.length > 0 ? cleaned : 'document';
}

/** Turns a file:// URI into an absolute path, which the native renderer wants. */
export function filePathFromUri(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}
