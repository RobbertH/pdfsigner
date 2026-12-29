import { Directory, File } from 'expo-file-system';
import { closeDocument, openDocument, renderPage } from '../../modules/pdf-renderer';
import type { PageInfo } from '@/types';
import { dirs, filePathFromUri } from '@/storage/paths';
import {
  MIN_RENDER_WIDTH,
  maxRenderWidth,
  type PageImage,
  type PageImageRequest,
  type PageImageSource,
} from './pageImages';
import { RenderQueue } from './renderQueue';

export type { PageImage } from './pageImages';

/**
 * A handle to a PDF opened by the native renderer. Rendered pages are cached
 * on disk per (page, pixel width) so scrolling back and forth is instant.
 */
export class PdfRenderSession implements PageImageSource {
  private readonly queue = new RenderQueue<PageImage>();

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

  /**
   * Asks for the bitmap of a page at (about) the given pixel width. The width
   * is capped so the bitmap stays within the pixel budget for that page.
   */
  requestPageImage(pageIndex: number, pixelWidth: number, priority = 0): PageImageRequest {
    const page = this.pages[pageIndex];
    const width = Math.max(MIN_RENDER_WIDTH, Math.min(maxRenderWidth(page), Math.round(pixelWidth)));
    const key = `p${pageIndex}-w${width}`;
    const file = new File(this.cacheDir, `${key}.png`);
    const image = (): PageImage => ({
      uri: file.uri,
      width,
      height: Math.round((page.height / page.width) * width),
    });

    // Already on disk and nobody is writing it: no need to wait in line.
    if (!this.queue.has(key) && file.exists && (file.size ?? 0) > 0) {
      return { promise: Promise.resolve(image()), cancel: () => undefined };
    }
    return this.queue.request(
      key,
      async () => {
        if (file.exists && (file.size ?? 0) > 0) return image();
        return renderPage(this.nativeId, pageIndex, width, filePathFromUri(file.uri));
      },
      priority,
    );
  }

  async close(): Promise<void> {
    this.queue.clear();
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
