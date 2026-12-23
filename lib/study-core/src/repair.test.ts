import { describe, expect, it } from "vitest";
import { repairEscapedNewlines } from "./repair";

describe("repairEscapedNewlines", () => {
  it("restores line breaks without breaking LaTeX that starts with \\n", () => {
    expect(repairEscapedNewlines(String.raw`Slope\n\n$\nabla f \neq 0$, $\nu$\nNext`)).toBe("Slope\n\n$\\nabla f \\neq 0$, $\\nu$\nNext");
  });

  it("puts back a LaTeX command that arrived as a line break", () => {
    expect(repairEscapedNewlines("Checks if $3 \neq 0$, then\nequal parts of $x$")).toBe("Checks if $3 \\neq 0$, then\nequal parts of $x$");
  });
});
