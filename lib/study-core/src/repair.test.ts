import { describe, expect, it } from "vitest";
import { repairEscapedNewlines } from "./repair";

describe("repairEscapedNewlines", () => {
  it("restores line breaks without breaking LaTeX that starts with \\n", () => {
    expect(repairEscapedNewlines(String.raw`Slope\n\n$\nabla f \neq 0$, $\nu$\nNext`)).toBe("Slope\n\n$\\nabla f \\neq 0$, $\\nu$\nNext");
  });
});
