import { describe, expect, it } from "vitest";
import { groundCitations, locateQuote, type CitableSource } from "./citations";

const lecture: CitableSource = {
  id: "lec",
  name: "Lecture 3.pdf",
  type: "pdf",
  pages: [
    { pageNumber: 1, text: "A stack is last in, first out." },
    { pageNumber: 2, text: "Rounding.  Every real number x\nis rounded: |δ| ≤ u.  The “unit roundoff” bounds it." },
  ],
};
const cite = (over = {}) => ({ sourceId: "lec", sourceName: "Lecture 3.pdf", pageNumber: 2, excerpt: "Every real number x is rounded", ...over });

describe("locateQuote", () => {
  it("matches across line breaks, spacing and quote styles, and returns the original range", () => {
    const text = lecture.pages[1].text;
    const range = locateQuote(text, 'every real number x is rounded: |δ| ≤ u. The "unit roundoff"')!;
    expect(text.slice(range.start, range.end)).toBe("Every real number x\nis rounded: |δ| ≤ u.  The “unit roundoff");
  });

  it("matches ligatures from PDF text", () => {
    expect(locateQuote("a \uFB01nite number of bits", "finite number")).not.toBeNull();
  });

  it("matches a shortened quote only when its pieces are in order", () => {
    expect(locateQuote("alpha beta gamma delta", "alpha … delta")).toEqual({ start: 0, end: 22 });
    expect(locateQuote("alpha beta gamma delta", "delta … alpha")).toBeNull();
  });

  it("refuses quotes too short to prove anything", () => {
    expect(locateQuote("a b c", "a")).toBeNull();
  });
});

describe("groundCitations", () => {
  it("verifies a real quote on the cited page", () => {
    expect(groundCitations([cite()], [lecture])).toEqual([{ ...cite(), verified: true }]);
  });

  it("moves a real quote to the page it is on", () => {
    expect(groundCitations([cite({ pageNumber: 1 })], [lecture])[0]).toMatchObject({ pageNumber: 2, verified: true });
    expect(groundCitations([cite({ pageNumber: 99 })], [lecture])[0]).toMatchObject({ pageNumber: 2, verified: true });
  });

  it("marks an invented quote on a real page as unverified", () => {
    expect(groundCitations([cite({ excerpt: "Queues are first in, first out." })], [lecture])[0].verified).toBe(false);
  });

  it("drops sources and pages that don't exist", () => {
    expect(groundCitations([cite({ sourceId: "x", sourceName: "Made up.pdf" })], [lecture])).toEqual([]);
    expect(groundCitations([cite({ pageNumber: 99, excerpt: "Not in the lecture at all." })], [lecture])).toEqual([]);
  });

  it("finds a source by name when the id is wrong, and removes duplicates", () => {
    const result = groundCitations([cite({ sourceId: "lecture-3" }), cite()], [lecture]);
    expect(result).toHaveLength(1);
    expect(result[0].sourceId).toBe("lec");
  });

  it("leaves image citations unmarked, since there is no text to check", () => {
    const image = { id: "img", name: "board.png", type: "image", pages: [{ pageNumber: 1, text: "[Pasted Image]" }] };
    const [result] = groundCitations([cite({ sourceId: "img", sourceName: "board.png", pageNumber: 1 })], [image]);
    expect("verified" in result).toBe(false);
  });
});
