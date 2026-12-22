import { describe, expect, it } from "vitest";
import { buildStudyPrompt } from "./prompts";

const filler = "General remarks about the course and its schedule. ".repeat(60);
const lecture = {
  id: "os",
  name: "os.pdf",
  type: "pdf" as const,
  text: "",
  pageCount: 120,
  pages: Array.from({ length: 120 }, (_, i) => ({
    pageNumber: i + 1,
    text: `${i < 60 ? "TCP opens a connection with a handshake and acknowledges segments." : i === 110 ? "A page table maps virtual addresses." : ""} ${filler}`,
  })),
};
const history = [
  { role: "user" as const, text: "How does TCP open a connection?" },
  { role: "ai" as const, text: "TCP opens a connection with a handshake, then acknowledges segments. ".repeat(20) },
];

describe("buildStudyPrompt", () => {
  it("sends the pages for the new question, not for the answer before it", () => {
    const prompt = buildStudyPrompt("What is a page table?", [lecture], history);
    expect(prompt).toContain("A page table maps virtual addresses.");
  });

  it("gives the model the earlier turns as well as the question", () => {
    const prompt = buildStudyPrompt("Why three steps?", [], history);
    expect(prompt).toContain("User: How does TCP open a connection?");
    expect(prompt).toContain("CURRENT QUESTION:\nWhy three steps?");
  });
});
