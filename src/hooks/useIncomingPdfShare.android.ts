import { useEffect } from 'react';
import { useIncomingShare } from 'expo-sharing';
import type { IncomingPdfHandler } from './useIncomingPdfShare';

export type { IncomingPdfHandler };

/** Android: PDFs shared to the app via the share sheet (expo-sharing share target). */
export function useIncomingPdfShare(onPdf: IncomingPdfHandler): void {
  const { resolvedSharedPayloads, clearSharedPayloads } = useIncomingShare();
  useEffect(() => {
    const payload = resolvedSharedPayloads.find(
      (p) => p.contentUri && (p.contentMimeType === 'application/pdf' || p.contentUri.toLowerCase().endsWith('.pdf')),
    );
    if (payload?.contentUri) {
      clearSharedPayloads();
      void onPdf(payload.contentUri, payload.originalName ?? undefined);
    }
  }, [resolvedSharedPayloads, clearSharedPayloads, onPdf]);
}
