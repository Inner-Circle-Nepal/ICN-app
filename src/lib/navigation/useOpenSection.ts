import { useCallback } from "react";
import { useRouter } from "expo-router";
import { requestSection } from "./openSection";

/** Opens the Newsroom tab on a section (see `openSection.ts`). */
export function useOpenSection(): (slug: string, opts?: { replace?: boolean }) => void {
  const router = useRouter();
  return useCallback(
    (slug: string, opts?: { replace?: boolean }) => {
      requestSection(slug);
      if (opts?.replace) router.replace("/explore");
      else router.navigate("/explore");
    },
    [router],
  );
}
