import { describe, expect, it } from "vitest";
import { onSectionRequest, requestSection, takePendingSection } from "@/lib/navigation/openSection";

describe("openSection", () => {
  it("keeps a request made before the Newsroom exists, for its first render only", () => {
    requestSection("sports");
    expect(takePendingSection()).toBe("sports");
    expect(takePendingSection()).toBeNull();
  });

  it("hands a request straight to a mounted Newsroom and keeps nothing pending", () => {
    const got: string[] = [];
    const off = onSectionRequest((slug) => got.push(slug));
    requestSection("nepse");
    expect(got).toEqual(["nepse"]);
    expect(takePendingSection()).toBeNull();
    off();
    requestSection("diaspora");
    expect(got).toEqual(["nepse"]);
    expect(takePendingSection()).toBe("diaspora");
  });

  it("ignores an empty slug", () => {
    requestSection("");
    expect(takePendingSection()).toBeNull();
  });
});
