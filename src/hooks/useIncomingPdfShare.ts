/**
 * Receives PDFs shared to the app from the system share sheet.
 *
 * Share-sheet intake is only configured for Android (see the `expo-sharing`
 * plugin options in app.config.ts). On iOS no App Group / share extension is
 * set up, and `useIncomingShare` from expo-sharing throws synchronously when it
 * is called without one, which crashed the app on launch. This default
 * implementation is therefore a no-op; Metro picks
 * `useIncomingPdfShare.android.ts` on Android.
 */
export type IncomingPdfHandler = (uri: string, name?: string) => void | Promise<void>;

export function useIncomingPdfShare(_onPdf: IncomingPdfHandler): void {}
