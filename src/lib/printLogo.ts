import sheveilsLogoPrintInline from '@/assets/sheveils-logo-print.png?inline';

/**
 * Compact 6.4 KB (360×146) inlined base64 data URI of the official SheVeils wordmark logo.
 * 5× smaller than the full 822×334 asset so Android Print WebView IPC and browser print
 * dialogs open nearly instantaneously while staying sharp at 40–56px print height.
 */
export const PRINT_LOGO_DARK_DATA_URL: string = sheveilsLogoPrintInline;
