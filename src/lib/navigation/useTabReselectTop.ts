import { useCallback, useEffect, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { onTabReselect, reselectAction } from "./tabReselect";

/**
 * Tapping the tab you're already on: back to the top, or refresh when
 * already there. Returns the `onScroll` handler to put on the screen's list
 * (with a `scrollEventThrottle`), which is how the hook knows where it is.
 *
 * `scrollToTop` and `refresh` may change every render; the latest are used.
 * Leave `refresh` out for screens with nothing to fetch (bookmarks, settings).
 */
export function useTabReselectTop(
  href: string,
  scrollToTop: () => void,
  refresh?: () => void,
): (e: NativeSyntheticEvent<NativeScrollEvent>) => void {
  const offset = useRef(0);
  const latest = useRef({ scrollToTop, refresh });
  useEffect(() => {
    latest.current = { scrollToTop, refresh };
  });

  useEffect(
    () =>
      onTabReselect(href, () => {
        const { scrollToTop: toTop, refresh: reload } = latest.current;
        const action = reselectAction(offset.current, Boolean(reload));
        if (action === "top") toTop();
        else if (action === "refresh") reload?.();
      }),
    [href],
  );

  return useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  }, []);
}
