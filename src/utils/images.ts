import { MEDIA_URL, SITE_URL, STORAGE_URL } from "@/constants/config";

/**
 * Right-sized image delivery for story photography.
 *
 * Every hero is stored at full editorial resolution in Supabase Storage, and
 * the app was asking for that original everywhere — including the 88×66pt
 * thumbnail on a wire row. Measured across twelve live heroes the originals
 * average 140 KB and run to 607 KB, which is the single largest thing the app
 * puts on a phone's data connection.
 *
 * Images are resized by our own site's Next.js image optimizer
 * (`SITE_URL/_next/image`), which fetches the original from Storage once,
 * resizes it with sharp and caches the result on the droplet. Until 1.3.5 the
 * app used Supabase's render endpoint, but Supabase bills that per distinct
 * original per month (Pro includes 100; we passed 500 in November 2026). Ours
 * was also faster from Nepal (0.2–0.5 s against 0.8–1.6 s) at the same or
 * smaller sizes.
 *
 * Only our own files are rewritten: those on our media host
 * (`MEDIA_URL/<bucket>/…`, every address saved since the 2026-11 move) and,
 * for older ones, the Supabase project's public storage. Some stories carry a
 * hero from a wire service or an image host (`i.guim.co.uk`, `ibb.co`), and
 * those are returned untouched — the site resizes only hosts it allows
 * (`images.remotePatterns` in the site's `next.config.ts`), so rewriting them
 * would break the image.
 */

const STORAGE_OBJECT_PATH = "/storage/v1/object/public/";
const OPTIMIZER_PATH = "/_next/image";

/**
 * Widths requested from the optimizer. Each must be one the site allows
 * (`deviceSizes` or `imageSizes` in its `next.config.ts`; anything else is
 * refused with 400), and a few fixed values keep its cache small.
 */
export const IMAGE_WIDTHS = {
  /**
   * Low-quality image placeholder — ~1–2 KB at quality 30. Shown under the
   * full-resolution image while the larger file downloads, the same trick
   * Next.js uses for `placeholder="blur"`.
   */
  lqip: 32,
  /** 88×66pt wire-row thumbnail. */
  thumb: 384,
  /** Full-bleed card or related-story image. */
  card: 828,
  /** Full-bleed article hero and inline figures. */
  hero: 1080,
} as const;

/**
 * Sent with every story image. The optimizer picks its output format from
 * `Accept`: naming WebP gets WebP (20–30 % smaller than JPEG), and leaving
 * out AVIF avoids the format that is slowest to encode on the droplet and
 * heaviest to decode on older phones. Without it phones are sent JPEG.
 */
export const IMAGE_REQUEST_HEADERS = { Accept: "image/webp,image/*;q=0.8" } as const;

/** An `expo-image` source for `uri` that asks for WebP. */
export function imageSource(uri: string | undefined): {
  uri: string | undefined;
  headers: typeof IMAGE_REQUEST_HEADERS;
} {
  return { uri, headers: IMAGE_REQUEST_HEADERS };
}

export type ImageWidth = (typeof IMAGE_WIDTHS)[keyof typeof IMAGE_WIDTHS];

/**
 * Per-width quality the optimizer is asked for.
 *
 * The project used to ask for q70 everywhere. On a phone screen — viewed at
 * arm's length, usually in daylight or mixed indoor light, scrolled past in
 * under a second on the feed — q70 is more than the eye can resolve for
 * anything but the article hero that readers actually dwell on. Lowering
 * each width to the point where loss becomes visible produces 25–40 % of
 * bytes off every image request, which is bandwidth the reader does not pay
 * for and time the image spends not being on screen.
 *
 * The chosen levels, after inspecting a dozen heroes side-by-side:
 *   - lqip   q30 — pure placeholder, blurred further by `expo-image`'s own
 *                   transition; quality is irrelevant
 *   - thumb  q50 — 384 px wide and drawn at ~88 px; artefacts would need
 *                   a magnifier to see
 *   - card   q60 — feed and related-story blocks; scrolled past rapidly,
 *                   held by the LQIP while it downloads
 *   - hero   q68 — article detail and inline figures; the reader is
 *                   actually looking, so we keep most of the headroom here
 *
 * Call sites that want to override pass `quality` explicitly to
 * `sizedImageUrl` as before.
 */
const QUALITY_FOR: Record<ImageWidth, number> = {
  [IMAGE_WIDTHS.lqip]: 30,
  [IMAGE_WIDTHS.thumb]: 50,
  [IMAGE_WIDTHS.card]: 60,
  [IMAGE_WIDTHS.hero]: 68,
};

/** Buckets served by our media host. */
const MEDIA_BUCKETS = ["media", "chautari-banners"];

function mediaHost(): string | null {
  try {
    return new URL(MEDIA_URL).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Our Supabase projects, past and present: Sydney (until the 2026-12 move)
 * and Mumbai. Their public files are all on the media host under the same
 * `<bucket>/<path>`, which forwards to wherever the files live now.
 */
const OUR_PROJECT_HOSTS = ["ahtorfmlyxpknjndeoqo.supabase.co", "upetbmqcgkqiwaivyjeb.supabase.co"];

/**
 * A storage address of one of our projects, as the same file on the media
 * host; `null` for anything else. Bookmarks saved by older versions keep the
 * Sydney address they were saved with, and Sydney is gone (deleted in
 * 2026-12): read through the media host, they keep their pictures.
 */
function onMediaHost(parsed: URL): URL | null {
  if (!OUR_PROJECT_HOSTS.includes(parsed.host.toLowerCase())) return null;
  if (!parsed.pathname.startsWith(STORAGE_OBJECT_PATH)) return null;
  const rest = parsed.pathname.slice(STORAGE_OBJECT_PATH.length);
  if (!MEDIA_BUCKETS.some((b) => rest.startsWith(`${b}/`))) return null;
  try {
    return new URL(`${MEDIA_URL.replace(/\/+$/, "")}/${rest}`);
  } catch {
    return null;
  }
}

/** Whether `parsed` is one of our public files, by either address. */
function isOurFile(parsed: URL): boolean {
  const host = parsed.host.toLowerCase();
  if (host === mediaHost()) {
    return MEDIA_BUCKETS.some((b) => parsed.pathname.startsWith(`/${b}/`));
  }
  return host === storageHost() && parsed.pathname.startsWith(STORAGE_OBJECT_PATH);
}

function storageHost(): string | null {
  try {
    return STORAGE_URL ? new URL(STORAGE_URL).host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Returns `url` resized to `width`, or `url` unchanged when it is not a
 * Supabase Storage object this project can transform.
 *
 * When `quality` is omitted it falls back to the size-appropriate default
 * in `QUALITY_FOR` above, which is almost always what callers want.
 */
export function sizedImageUrl(
  url: string | null | undefined,
  width: ImageWidth,
  quality?: number,
): string | undefined {
  if (!url) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  parsed = onMediaHost(parsed) ?? parsed;

  // Not ours (a wire photo, an image host), or already resized by Supabase
  // (an old stored render URL): leave it as it is.
  if (!isOurFile(parsed)) return url;

  const effectiveQuality = quality ?? QUALITY_FOR[width];
  const query = new URLSearchParams({
    url: parsed.toString(),
    w: String(width),
    q: String(effectiveQuality),
  });
  return `${SITE_URL}${OPTIMIZER_PATH}?${query.toString()}`;
}

/**
 * The low-quality placeholder URL for a given image — a 20-pixel-wide,
 * quality-30 version roughly 2 KB in size. Fetched instantly from the CDN
 * edge, held under the full-resolution image while the larger file loads.
 *
 * Returns `undefined` for images this project cannot transform (external
 * wire-service photos keep the stock "no placeholder" behaviour).
 */
export function placeholderImageUrl(
  url: string | null | undefined,
): string | undefined {
  return sizedImageUrl(url, IMAGE_WIDTHS.lqip);
}
