/**
 * Guarded access to `expo-file-system` (saving recordings to the phone).
 *
 * It comes with `expo`, so every build has it, but on web the download and
 * file calls aren't there, and a failed require must not take down the
 * screens that offer saving. As with `src/lib/audio/module.ts`, the require
 * is deferred and caught: `null` means the phone can't save, and the screens
 * simply don't offer it.
 */

import { Platform } from "react-native";

export type FileSystemModule = typeof import("expo-file-system");

/** `undefined` = not tried yet, `null` = tried and unavailable. */
let cached: FileSystemModule | null | undefined;

export function fileSystemModule(): FileSystemModule | null {
  if (cached !== undefined) return cached;
  if (Platform.OS === "web") {
    cached = null;
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-file-system") as FileSystemModule;
  } catch {
    cached = null;
  }
  return cached;
}
