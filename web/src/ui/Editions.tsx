// The edition control: which frozen benchmark setup the page shows.
//
// It shares the tool-version fields' markup and class, so it sits in the same control row on every
// page and inherits that page's styling. Unlike those fields it changes the page: each edition is its
// own prerendered page with its own payload (shared/editions.ts), so nothing here re-derives anything.
// Switching fetches that page, takes the payload it embeds and renders it in place, with the address
// bar, title and head tags following, so the reader keeps their scroll position instead of reloading.
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';

import type { BuildManifest } from '../shared/contract';
import { editionSummary, pageHref, type PageName } from '../shared/editions';

/** Switches the page to another edition; provided by `useEditionPages`, absent under `vite dev`. */
const EditionSwitch = createContext<((editionId: string) => void) | null>(null);
export const EditionSwitchProvider = EditionSwitch.Provider;

/** Head tags that differ between editions' copies of a page, matched by the attribute that names them. */
const HEAD_TAGS: Array<[selector: string, key: string, value: string]> = [
  ['link[rel="canonical"]', 'rel', 'href'],
  ['meta[name]', 'name', 'content'],
  ['meta[property]', 'property', 'content'],
];

function adoptHead(next: Document) {
  document.title = next.title;
  for (const [selector, key, value] of HEAD_TAGS) {
    for (const el of Array.from(next.head.querySelectorAll(selector))) {
      const name = el.getAttribute(key);
      const mine = Array.from(document.head.querySelectorAll(selector)).find(
        (candidate) => candidate.getAttribute(key) === name,
      );
      const content = el.getAttribute(value);
      if (mine && content !== null) mine.setAttribute(value, content);
    }
  }
}

/** Fetched pages by URL: switching back and forth costs one request per edition. */
const pages = new Map<string, Promise<Document>>();

function fetchPage(href: string): Promise<Document> {
  let page = pages.get(href);
  if (!page) {
    page = fetch(href, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`${href}: HTTP ${response.status}`);
        return response.text();
      })
      .then((html) => new DOMParser().parseFromString(html, 'text/html'));
    page.catch(() => pages.delete(href));
    pages.set(href, page);
  }
  return page;
}

/**
 * The payload the page renders, which an edition switch replaces with the one embedded in that
 * edition's copy of the page (`<script id={embeddedId}>`). Back and forward restore the edition the
 * address bar names. Any failure falls back to loading the page normally, so the worst case is the old
 * behaviour.
 */
export function useEditionPages<T extends { manifest: BuildManifest }>(
  first: T,
  page: PageName,
  embeddedId: string,
): [T, ((editionId: string) => void) | null] {
  const [payload, setPayload] = useState(first);
  const current = useRef(payload);
  current.current = payload;
  const latest = useRef(0);

  const show = useCallback(
    (href: string, push: boolean) => {
      const ticket = ++latest.current;
      fetchPage(href)
        .then((doc) => {
          const text = doc.getElementById(embeddedId)?.textContent;
          if (!text) throw new Error(`${href}: no #${embeddedId}`);
          if (ticket !== latest.current) return;
          if (push) history.pushState({ acbEdition: true }, '', href);
          adoptHead(doc);
          setPayload(JSON.parse(text) as T);
        })
        .catch(() => window.location.assign(href));
    },
    [embeddedId],
  );

  useEffect(() => {
    if (import.meta.env.DEV) return;
    // The entry the reader arrived on has no state of its own; mark it so popstate can tell our
    // entries from a fragment jump within one edition.
    history.replaceState({ ...(history.state ?? {}), acbEdition: true }, '');
    const onPop = (event: PopStateEvent) => {
      if (!event.state?.acbEdition) return;
      const href = location.pathname;
      if (href === pageHref(current.current.manifest, page)) return;
      show(href, false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [page, show]);

  const switchTo = useCallback(
    (editionId: string) => {
      const manifest = current.current.manifest;
      if (editionId === manifest.edition.id) return;
      show(pageHref(manifest, page, editionId), true);
    },
    [page, show],
  );

  return [payload, import.meta.env.DEV ? null : switchTo];
}

/** Whether there is a second edition to offer - otherwise the control renders nothing. */
export function hasEditionChoice(manifest: BuildManifest): boolean {
  return manifest.editions.length > 1;
}

export function EditionField({ manifest, page }: { manifest: BuildManifest; page: PageName }) {
  const switchEdition = useContext(EditionSwitch);
  if (!hasEditionChoice(manifest)) return null;
  return (
    <label class="tool-version-field" title={editionSummary(manifest.edition)}>
      <span>Edition</span>
      <select
        value={manifest.edition.id}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === manifest.edition.id) return;
          if (switchEdition) switchEdition(next);
          else window.location.assign(pageHref(manifest, page, next));
        }}
      >
        {manifest.editions.map((edition) => (
          <option key={edition.id} value={edition.id} title={editionSummary(edition)}>
            {edition.ranked ? edition.label : `${edition.label} (unranked)`}
          </option>
        ))}
      </select>
    </label>
  );
}
