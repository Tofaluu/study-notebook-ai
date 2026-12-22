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

  it.each([
    ["Never test floats with ==; use |a − b| ≤ tol.", "floats with !=; use |a − b| ≤ tol"],
    ["Never test floats with ==; use |a − b| ≤ tol.", "floats with ==; use |a + b| ≤ tol"],
    ["Never test floats with ==; use |a − b| ≤ tol.", "floats with ==; use |a − b| ≥ tol"],
    ["The root is x ≠ 5 here", "root is x = -5 here"],
    ["The root is x = 5 here", "root is x = -5 here"],
    ["About 15 percent of cases", "1.5 percent of cases"],
  ])("refuses a changed operator, sign or decimal point: %s", (text, quote) => {
    expect(locateQuote(text, quote)).toBeNull();
  });

  it.each([
    ["use |a − b| ≤ tol", "use |a-b| <= tol"],
    ["when x≠ 5 it holds", "when x != 5 it holds"],
    ["values from 5–7 − inclusive", "values from 5-7 - inclusive"],
    ["a well-\nknown result — proved", "a wellknown result - proved"],
    ["then y = (x + a/x) / 2 again", "y = (x+a/x)/2"],
    ["costs 1,000 dollars", "costs 1000 dollars"],
    ["**append** adds to `t`", "append adds to t"],
  ])("accepts the same thing written differently: %s", (text, quote) => {
    expect(locateQuote(text, quote)).not.toBeNull();
  });

  it.each([
    ["It is unable to represent 0.1 exactly", "able to represent 0.1 exactly"],
    ["It has 152 fraction bits", "52 fraction bits"],
    ["A drop of -5 volts at the node", "5 volts at the node"],
    ["The gap is 1.5 percent", "5 percent"],
    ["The gap is about 0.15", "The gap is about 0.1"],
    ["The result is reversible", "The result is reverse"],
  ])("refuses a quote cut through a word, number or sign: %s", (text, quote) => {
    expect(locateQuote(text, quote)).toBeNull();
  });

  it.each([
    ["A drop of −5 volts at the node", "-5 volts at the node"],
    ["Rounding is exact.3 The next", "Rounding is exact"],
    ["浮点数不能精确表示十进制小数", "不能精确表示十进制"],
    ["the digits 0.0001100110011 go on", "the digits 0.00011001…"],
  ])("accepts a quote that starts and ends cleanly: %s", (text, quote) => {
    expect(locateQuote(text, quote)).not.toBeNull();
  });

  it("finds the right one when an altered lookalike comes first", () => {
    expect(locateQuote("so a + b is small, but a − b is small", "a - b is small")).toEqual({ start: 23, end: 37 });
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
