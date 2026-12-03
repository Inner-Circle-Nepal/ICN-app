import { describe, expect, it, vi } from "vitest";

import {
  AT_TOP_SLACK,
  emitTabReselect,
  onTabReselect,
  reselectAction,
} from "@/lib/navigation/tabReselect";

describe("tab reselect", () => {
  it("tells only the listeners of the tab that was tapped again", () => {
    const home = vi.fn();
    const explore = vi.fn();
    const offHome = onTabReselect("/", home);
    const offExplore = onTabReselect("/explore", explore);

    emitTabReselect("/");
    expect(home).toHaveBeenCalledTimes(1);
    expect(explore).not.toHaveBeenCalled();

    offHome();
    offExplore();
  });

  it("stops calling a listener once unsubscribed", () => {
    const home = vi.fn();
    const off = onTabReselect("/", home);
    off();
    emitTabReselect("/");
    expect(home).not.toHaveBeenCalled();
  });

  it("does nothing for a tab nobody listens to", () => {
    expect(() => emitTabReselect("/settings")).not.toThrow();
  });
});

describe("what a repeat tap does", () => {
  it("scrolls back to the top from anywhere below it", () => {
    expect(reselectAction(400, true)).toBe("top");
    expect(reselectAction(400, false)).toBe("top");
  });

  it("refreshes when already at the top, if the screen can", () => {
    expect(reselectAction(0, true)).toBe("refresh");
    // A few points of bounce still count as the top.
    expect(reselectAction(AT_TOP_SLACK, true)).toBe("refresh");
  });

  it("does nothing at the top of a screen with nothing to refresh", () => {
    expect(reselectAction(0, false)).toBe("none");
  });
});
