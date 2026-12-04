/**
 * "Show this section": every way into a section (a story's section label, a
 * shared icn.news/<section> link, the old /category/<slug> route) switches to
 * the Newsroom tab on that section, instead of opening a separate section
 * page (vault `Work plan and lanes.md`, Newsroom clean-up, 2026-12-04).
 *
 * The Newsroom tab mounts lazily, so a request may arrive before it exists:
 * it is then kept as `pending` and read once by the tab's first render.
 * Once mounted, the tab listens. No React here, so it can be tested alone.
 */

type Listener = (slug: string) => void;

const listeners = new Set<Listener>();
let pending: string | null = null;

/** Ask the Newsroom to show `slug`. The caller then navigates to `/explore`. */
export function requestSection(slug: string): void {
  if (!slug) return;
  if (listeners.size > 0) {
    pending = null;
    for (const listener of [...listeners]) listener(slug);
  } else {
    pending = slug;
  }
}

/** The section asked for before the Newsroom existed, once; then null. */
export function takePendingSection(): string | null {
  const slug = pending;
  pending = null;
  return slug;
}

/** The Newsroom listens while mounted. Returns the unsubscribe function. */
export function onSectionRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
