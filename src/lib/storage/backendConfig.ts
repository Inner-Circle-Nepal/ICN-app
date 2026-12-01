import AsyncStorage from "@react-native-async-storage/async-storage";

import { parseBackendConfig, type BackendConfig } from "@/lib/api/backendConfig";

/**
 * The Supabase project the site last named (src/lib/api/backendConfig.ts),
 * kept across launches so the app starts on it straight away, offline too.
 * Re-checked on the way out of storage, like anything from outside.
 * Not secret: it is a public address and a public key.
 */

const KEY = "icn-backend-config";

export async function getRememberedBackend(): Promise<BackendConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? parseBackendConfig(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export async function rememberBackend(config: BackendConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(config));
  } catch {
    // Next launch asks the site again.
  }
}
