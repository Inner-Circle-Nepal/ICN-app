import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { applyBackendFromSite } from "@/lib/api/supabase";
import { syncPushRegistration } from "@/lib/notifications/push";
import { useAppVersionInfo } from "./useAppVersionInfo";

/**
 * Follows the database the site names (src/lib/api/backendConfig.ts). When
 * it changes: the Supabase client is rebuilt (supabase.ts), every query
 * refetches from the new project, and this phone's push token is registered
 * there, since each project sends pushes only to the tokens it holds.
 *
 * The site saying nothing (or something that fails the checks) changes
 * nothing: the app keeps the project it remembered, else the built-in one.
 * Rolling back means the site naming the old project explicitly.
 * Mount once, in app/_layout.tsx.
 */
export function BackendSync() {
  const queryClient = useQueryClient();
  const { data } = useAppVersionInfo();
  const url = data?.supabase?.url;
  const key = data?.supabase?.key;

  useEffect(() => {
    if (!url || !key) return;
    void applyBackendFromSite({ url, key }).then((changed) => {
      if (!changed) return;
      void queryClient.invalidateQueries();
      void syncPushRegistration();
    });
  }, [url, key, queryClient]);

  return null;
}
