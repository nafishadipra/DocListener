import { describe, expect, it } from 'vitest';
import { annotationPageKey, indexPageText } from './annotationAnchor';

function createPage(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('annotation anchors', () => {
  it('restores a quote spanning inline elements after the page text shifts', () => {
    const page = createPage('<p>Before you <em>run the</em> command, check the directory.</p>');
    const paragraph = page.querySelector('p')!;
    const selection = page.createRange();
    selection.setStart(paragraph.querySelector('em')!.firstChild!, 0);
    selection.setEnd(paragraph.lastChild!, ' command'.length);
    const anchor = indexPageText(page.body).capture(selection)!;

    const intro = page.createElement('p');
    intro.textContent = 'New introduction';
    page.body.prepend(intro);

    expect(anchor.quote).toBe('run the command');
    expect(indexPageText(page.body).resolve(anchor)?.toString()).toBe(anchor.quote);
  });

  it('uses the surrounding text to choose between repeated passages', () => {
    const page = createPage('<p>Install locally. Run setup. Verify the logs.</p><p>Install remotely. Run setup. Check connectivity.</p>');
    const local = page.querySelector('p')!;
    const remote = page.querySelector('p:last-child')!;
    const selection = page.createRange();
    selection.setStart(remote.firstChild!, 'Install remotely. '.length);
    selection.setEnd(remote.firstChild!, 'Install remotely. Run setup.'.length);
    const anchor = indexPageText(page.body).capture(selection)!;

    page.body.insertBefore(remote, local);

    expect(indexPageText(page.body).resolve(anchor)?.startContainer).toBe(remote.firstChild);
  });

  it('leaves an ambiguous quote unattached when the original context is gone', () => {
    const page = createPage('<p>Run setup before continuing.</p><p>Run setup after updating.</p>');
    const anchor = { quote: 'Run setup', before: 'Before installation. ', after: ' with verbose logging.', start: 21 };

    expect(indexPageText(page.body).resolve(anchor)).toBeNull();
  });

  it('does not capture text inside an editable field', () => {
    const page = createPage('<p contenteditable>Private draft</p>');
    const selection = page.createRange();
    selection.selectNodeContents(page.querySelector('p')!);

    expect(indexPageText(page.body).capture(selection)).toBeNull();
  });

  it('shares notes across heading links and separates hash-routed pages', () => {
    expect(annotationPageKey('https://example.com/docs#install')).toBe('https://example.com/docs');
    expect(annotationPageKey('https://example.com/#/docs/install')).toBe('https://example.com/#/docs/install');
  });
});
