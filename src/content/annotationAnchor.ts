export interface AnnotationAnchor {
  quote: string;
  before: string;
  after: string;
  start: number;
}

const contextLength = 64;
const excluded = 'script, style, noscript, textarea, input, select, button, [contenteditable]:not([contenteditable="false"]), [hidden], [aria-hidden="true"]';

export function annotationPageKey(href: string): string {
  const url = new URL(href);
  if (!/^#(?:!\/|\/)/.test(url.hash)) url.hash = '';
  return url.href;
}

/** Map the original DOM text to offsets without inserting wrappers into the page. */
export function indexPageText(root: HTMLElement) {
  const nodes: { node: Text; start: number; end: number }[] = [];
  const parts: string[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;

  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.length || node.parentElement?.closest(excluded)) continue;
    parts.push(node.data);
    nodes.push({ node, start: offset, end: offset + node.length });
    offset += node.length;
  }

  const text = parts.join('');

  return {
    capture(range: Range): AnnotationAnchor | null {
      if (range.collapsed || !root.contains(range.commonAncestorContainer)) return null;
      const selected = nodes.filter(({ node }) => range.intersectsNode(node));
      const first = selected[0];
      const last = selected.at(-1);
      if (!first || !last) return null;

      const start = first.start + (range.startContainer === first.node ? range.startOffset : 0);
      const end = range.endContainer === last.node ? last.start + range.endOffset : last.end;
      const quote = text.slice(start, end);
      if (!quote.trim() || quote !== range.toString()) return null;

      return {
        quote,
        start,
        before: text.slice(Math.max(0, start - contextLength), start),
        after: text.slice(end, end + contextLength),
      };
    },

    resolve(anchor: AnnotationAnchor): Range | null {
      if (!anchor.quote) return null;
      let best = -1;
      let bestScore = -1;
      let tied = false;

      for (let start = text.indexOf(anchor.quote); start >= 0; start = text.indexOf(anchor.quote, start + 1)) {
        const end = start + anchor.quote.length;
        const before = anchor.before && start >= anchor.before.length
          && text.startsWith(anchor.before, start - anchor.before.length);
        const after = anchor.after && text.startsWith(anchor.after, end);
        const score = (before ? 2 : 0) + (after ? 2 : 0)
          + (start === anchor.start && (before || after) ? 1 : 0);

        if (score > bestScore) {
          best = start;
          bestScore = score;
          tied = false;
        } else if (score === bestScore) {
          tied = true;
        }
      }

      if (best < 0 || tied) return null;
      const end = best + anchor.quote.length;
      const first = nodes.find((entry) => entry.end > best);
      const last = nodes.find((entry) => entry.end >= end);
      if (!first || !last) return null;

      const range = root.ownerDocument.createRange();
      range.setStart(first.node, best - first.start);
      range.setEnd(last.node, end - last.start);
      return range.toString() === anchor.quote ? range : null;
    },
  };
}
