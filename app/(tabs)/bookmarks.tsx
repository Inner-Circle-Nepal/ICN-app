import { Redirect } from "expo-router";

/**
 * Saved used to be a tab. Since the Following tab took its place in the bar
 * (2026-12-21), saved stories and recordings live in You, under Posts |
 * Recordings | Saved. Old links to `/bookmarks` land there.
 */
export default function BookmarksRedirect() {
  return <Redirect href={{ pathname: "/you", params: { section: "saved" } }} />;
}
