import test from "node:test";
import assert from "node:assert/strict";
import { parseReviewCountFromText } from "../src/reviewParser.js";

test("parses comma-grouped counts", () => {
  assert.equal(parseReviewCountFromText("1,234 reviews"), 1234);
});

test("parses period-grouped counts", () => {
  assert.equal(parseReviewCountFromText("1.234 reviews"), 1234);
});

test("parses space-grouped counts", () => {
  assert.equal(parseReviewCountFromText("1 234 reviews"), 1234);
});

test("parses plain integer counts", () => {
  assert.equal(parseReviewCountFromText("12 reviews"), 12);
});

test("does not parse rating decimal as review count", () => {
  assert.equal(parseReviewCountFromText("Rated 4.7 stars"), null);
});

test("returns null when no count exists", () => {
  assert.equal(parseReviewCountFromText("No reviews yet"), null);
});

test("picks the largest plausible review count from mixed text", () => {
  assert.equal(
    parseReviewCountFromText("4.7 stars • 1,245 reviews • 120 photos"),
    1245
  );
});
