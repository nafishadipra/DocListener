import { enableAnnotations } from './annotations';
import { extractDocument } from './extractor';
import type { ExtractionResult } from '../shared/types';

declare global {
  interface Window {
    __DOCLISTENER_EXTRACT__?: () => ExtractionResult;
  }
}

/**
 * Expose a single idempotent extraction entry point on the active tab.
 * Invoked on demand by the background service worker via chrome.scripting.executeScript.
 */
if (!window.__DOCLISTENER_EXTRACT__) {
  window.__DOCLISTENER_EXTRACT__ = () => extractDocument(document, window.location.href);
  if ('highlights' in CSS && typeof Highlight !== 'undefined') {
    try {
      enableAnnotations();
    } catch (error) {
      console.warn('DocListener could not enable in-page notes.', error);
    }
  }
}
