import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { getAppVersionInfo } from "@/lib/api/appVersion";

const HOUR_MS = 60 * 60 * 1000;

/**
 * What the site says at `GET /api/app/version`: the oldest supported version
 * (UpdateGate) and the database to read from (BackendSync). Both share this
 * one request. Asked at launch and again on returning to the app after an
 * hour. Not persisted, so every cold start asks afresh and an old answer never
 * blocks one.
 */
export function useAppVersionInfo() {
  const supported = Platform.OS === "android" || Platform.OS === "ios";
  const query = useQuery({
    queryKey: ["app-version"],
    queryFn: getAppVersionInfo,
    enabled: supported,
    staleTime: HOUR_MS,
    retry: false,
  });

  const { refetch, dataUpdatedAt } = query;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && Date.now() - dataUpdatedAt > HOUR_MS) void refetch();
    });
    return () => sub.remove();
  }, [refetch, dataUpdatedAt]);

  return query;
}
