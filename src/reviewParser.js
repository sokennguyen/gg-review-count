const REVIEW_PATTERNS = [
  /([\d][\d\s.,]*)\s+reviews?\b/gi,
  /\breviews?\s*[:\-]?\s*([\d][\d\s.,]*)\b/gi
];

function parseGroupedNumber(token) {
  const compact = token.replace(/[\u00a0\s]/g, "");

  if (/^\d+$/.test(compact)) {
    return Number.parseInt(compact, 10);
  }

  if (/^\d+[.,]\d$/.test(compact)) {
    return null;
  }

  if (/^\d{1,3}([.,]\d{3})+$/.test(compact)) {
    return Number.parseInt(compact.replace(/[.,]/g, ""), 10);
  }

  return null;
}

function collectMatches(text, regex) {
  const matches = [];
  let match = regex.exec(text);

  while (match) {
    const value = parseGroupedNumber(match[1]);
    if (Number.isInteger(value) && value > 0) {
      matches.push(value);
    }
    match = regex.exec(text);
  }

  return matches;
}

export function parseReviewCountFromText(text) {
  if (!text || typeof text !== "string") {
    return null;
  }

  const candidates = REVIEW_PATTERNS.flatMap((pattern) =>
    collectMatches(text, new RegExp(pattern))
  );

  if (candidates.length === 0) {
    return null;
  }

  return Math.max(...candidates);
}
