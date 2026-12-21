import { fileSystemModule } from "@/lib/files/module";

/**
 * The picture the tray and lock-screen player show for a recording (the
 * user, 2026-12-21): the room's banner when it had one, otherwise the ICN
 * tray artwork (`assets/tray-artwork.png`: rings round the red dot, drawn
 * for the wide crop Android shows behind the title).
 *
 * Both are handed to the system as files. Android's media player loads
 * artwork itself with a plain URL connection and shows nothing at all when
 * that fails, so a banner is downloaded to the cache first (and reused
 * offline); if that fails, the logo is used.
 */

const BANNER_TIMEOUT_MS = 6000;

let logo: Promise<string | null> | null = null;

/** The ICN artwork as a `file://` address (copied out of the app by expo-asset). */
export function logoArtwork(): Promise<string | null> {
  if (!logo) {
    logo = (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { Asset } = require("expo-asset") as typeof import("expo-asset");
        const asset = Asset.fromModule(require("../../../assets/tray-artwork.png"));
        await asset.downloadAsync();
        return asset.localUri ?? null;
      } catch {
        logo = null; // try again next time
        return null;
      }
    })();
  }
  return logo;
}

/** A short, stable file name for a banner address. */
export function bannerFileName(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0;
  return `banner-${h.toString(36)}-${url.length}.img`;
}

/** The banner as a cached file, or null (no banner, offline, not an image the phone got). */
async function cachedBanner(url: string): Promise<string | null> {
  const fs = fileSystemModule();
  if (!fs || !/^https:\/\//.test(url)) return null;
  try {
    const dir = new fs.Directory(fs.Paths.cache, "artwork");
    const file = new fs.File(dir, bannerFileName(url));
    if (file.exists && (file.size ?? 0) > 0) return file.uri;
    dir.create({ idempotent: true, intermediates: true });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BANNER_TIMEOUT_MS);
    try {
      const got = await fs.File.downloadFileAsync(url, file, { idempotent: true, signal: controller.signal });
      return got.uri;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** The banner if it can be had, else the logo. */
export async function recordingArtwork(bannerUrl: string | null | undefined): Promise<string | null> {
  if (bannerUrl) {
    const banner = await cachedBanner(bannerUrl);
    if (banner) return banner;
  }
  return logoArtwork();
}
