import { requireOptionalNativeModule } from "expo";

/**
 * Guarded access to `expo-network` (is the phone on a network at all?).
 *
 * Native code: a binary built before it was added has no `ExpoNetwork`
 * module, and the package's own import would throw. In development Metro
 * reports that as fatal even inside a try/catch, so the native module is
 * checked first and the package is only required when it is there. Without
 * it nothing is reported and callers fall back to what LiveKit notices.
 */

type Network = typeof import("expo-network");

/** `undefined` = not tried yet, `null` = tried and unavailable. */
let cached: Network | null | undefined;

function network(): Network | null {
  if (cached !== undefined) return cached;
  try {
    cached = requireOptionalNativeModule("ExpoNetwork")
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require("expo-network") as Network)
      : null;
  } catch {
    cached = null;
  }
  return cached;
}

/*
 * Only `isConnected === false` counts as offline: "no network at all" (Wi-Fi
 * and mobile data both gone, airplane mode). `isInternetReachable` is not
 * used: on Android it waits for the system to validate a network and can lag
 * or flicker, and a false "you're offline" is worse than a late one. A
 * missing field means "don't know", which is treated as online.
 */
function isOffline(state: { isConnected?: boolean }): boolean {
  return state.isConnected === false;
}

/**
 * Calls `listener(online)` whenever the phone gains or loses its network.
 * Returns the unsubscribe function; a no-op when the module is missing.
 */
export function onNetworkChange(listener: (online: boolean) => void): () => void {
  const mod = network();
  if (!mod) return () => {};
  try {
    const subscription = mod.addNetworkStateListener((state) => listener(!isOffline(state)));
    return () => subscription.remove();
  } catch {
    return () => {};
  }
}
