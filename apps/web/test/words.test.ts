import { describe, expect, it } from "vitest";

import { OTHER } from "../src/ui/refusals.js";
import { durationAdjective, durationWords, referenceProblem, wholeNumberInWords } from "../src/ui/words.js";

describe("wording helpers", () => {
  it("writes amounts in words, so a typed number can be checked by reading it", () => {
    expect(wholeNumberInWords(120_000n)).toBe("one hundred twenty thousand");
    expect(wholeNumberInWords(1_000_000n)).toBe("one million");
    expect(wholeNumberInWords(10_001n)).toBe("ten thousand one");
    expect(wholeNumberInWords(300_000_000_000_000n)).toBe("three hundred trillion");
    expect(wholeNumberInWords(42n)).toBe("forty-two");
  });

  it("says waits in plain units", () => {
    expect(durationWords(300n)).toBe("5 minutes");
    expect(durationWords(86_400n)).toBe("1 day");
    expect(durationAdjective(300n)).toBe("5-minute");
  });

  it("checks a reference the way the contract does, with the contract's own refusal texts", () => {
    const msgs = { RefTooLong: OTHER.RefTooLong, RefNotPlain: OTHER.RefNotPlain };
    expect(referenceProblem("reserve report #12", msgs)).toBeUndefined();
    expect(referenceProblem("x".repeat(65), msgs)).toBe("The reference can be at most 64 bytes.");
    expect(referenceProblem("line\nbreak", msgs)).toBe("The reference can use only plain letters, digits, spaces and punctuation.");
    expect(referenceProblem("rtl‏", msgs)).toBe(OTHER.RefNotPlain);
  });
});
