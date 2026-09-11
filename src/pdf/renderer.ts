import { Directory, File } from 'expo-file-system';
import { closeDocument, openDocument, renderPage } from '../../modules/pdf-renderer';
import type { PageInfo } from '@/types';
import { dirs, filePathFromUri } from '@/storage/paths';

/** Max bitmap width we ask the native side for; keeps memory in check on big zooms. */
export const MAX_RENDER_WIDTH = 4096;

export type PageImage = { uri: string; width: number; height: number };

/**
 * A handle to a PDF opened by the native renderer. Rendered pages are cached
 * on disk per (page, pixel width) so scrolling back and forth is instant.
 */
export class PdfRenderSession {
  private constructor(
    readonly documentId: string,
    private readonly nativeId: string,
    readonly pages: PageInfo[],
    private readonly cacheDir: Directory,
  ) {}

  static async open(documentId: string, fileUri: string): Promise<PdfRenderSession> {
    const result = await openDocument(fileUri);
    const cacheDir = new Directory(dirs.pageCache(), documentId);
    if (!cacheDir.exists) cacheDir.create({ intermediates: true, idempotent: true });
    return new PdfRenderSession(documentId, result.id, result.pages, cacheDir);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Renders (or returns the cached) bitmap for a page at the given pixel width. */
  async pageImage(pageIndex: number, pixelWidth: number): Promise<PageImage> {
    const width = Math.max(64, Math.min(MAX_RENDER_WIDTH, Math.round(pixelWidth)));
    const file = new File(this.cacheDir, `p${pageIndex}-w${width}.png`);
    const page = this.pages[pageIndex];
    if (file.exists && (file.size ?? 0) > 0) {
      return { uri: file.uri, width, height: Math.round((page.height / page.width) * width) };
    }
    return renderPage(this.nativeId, pageIndex, width, filePathFromUri(file.uri));
  }

  async close(): Promise<void> {
    try {
      await closeDocument(this.nativeId);
    } finally {
      try {
        if (this.cacheDir.exists) this.cacheDir.delete();
      } catch (error) {
        console.warn('Failed to clear page cache', error);
      }
    }
  }
}
