#!/usr/bin/env node

import { parseReviewCountFromText } from "../src/reviewParser.js";
import { FALLBACK_PLACE_URL, PLACE_URL } from "../src/placeUrl.js";

const EXIT_USAGE = 1;
const EXIT_EXTRACTION = 2;
const EXIT_BLOCKED = 3;

class BlockedError extends Error { }
class ExtractionError extends Error { }

async function loadChromium() {
  try {
    const { chromium } = await import("playwright");
    return chromium;
  } catch {
    throw new Error(
      "Missing dependency: install Playwright with `npm install` before running this script."
    );
  }
}

function parseArgs(argv) {
  const args = [...argv];
  const options = {
    timeoutMs: 20_000,
    retries: 2,
    headful: false
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--timeout-ms") {
      const value = Number.parseInt(args[i + 1], 10);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error("Invalid --timeout-ms value.");
      }
      options.timeoutMs = value;
      i += 1;
      continue;
    }

    if (arg === "--retries") {
      const value = Number.parseInt(args[i + 1], 10);
      if (!Number.isInteger(value) || value < 0) {
        throw new Error("Invalid --retries value.");
      }
      options.retries = value;
      i += 1;
      continue;
    }

    if (arg === "--headful") {
      options.headful = true;
      continue;
    }

    if (arg.startsWith("--")) {
      throw new Error(`Unknown flag: ${arg}`);
    }

    throw new Error(
      "Positional URL argument is disabled for this pass; run without a URL."
    );
  }

  return { options };
}

function isSupportedMapsPlaceUrl(input) {
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") {
    return false;
  }

  if (!/(^|\.)google\./.test(parsed.hostname)) {
    return false;
  }

  return /^\/maps\/place\//.test(parsed.pathname);
}

async function dismissConsentIfPresent(page) {
  const selectors = [
    'button:has-text("Accept all")',
    'button:has-text("I agree")',
    'button:has-text("Accept")',
    'button[aria-label*="Accept" i]'
  ];

  for (const selector of selectors) {
    const button = page.locator(selector).first();
    try {
      if (await button.isVisible({ timeout: 1500 })) {
        await button.click({ timeout: 1500 });
        await page.waitForTimeout(500);
        return;
      }
    } catch {
      // Best effort; continue trying other consent selectors.
    }
  }
}

async function extractCandidateStrings(page) {
  return page.evaluate(() => {
    const blockedSignals = [
      "unusual traffic",
      "captcha",
      "sorry, but your computer or network may be sending automated queries"
    ];
    const bodyText = document.body?.innerText ?? "";
    const lowerBody = bodyText.toLowerCase();
    const blocked = blockedSignals.some((signal) => lowerBody.includes(signal));
    const limitedView = lowerBody.includes("you're seeing a limited view of google maps");
    const html = document.documentElement?.innerHTML ?? "";

    const selectors = [
      'button[jsaction*="pane.rating.moreReviews"]',
      'a[data-item-id*="review"]',
      'button[aria-label*="review" i]',
      'a[aria-label*="review" i]',
      'div[aria-label*="review" i]',
      'span[aria-label*="review" i]'
    ];

    const candidates = [];
    const exactCandidates = [];
    const histogramCounts = [];
    for (const selector of selectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of elements) {
        const ariaLabel = el.getAttribute("aria-label");
        const title = el.getAttribute("title");
        const text = el.textContent;
        if (ariaLabel) {
          candidates.push(ariaLabel);
          const m = ariaLabel.match(/^\s*[1-5]\s+stars?,\s*([\d,.\s]+)\s+reviews?\s*$/i);
          if (m) histogramCounts.push(m[1]);
        }
        if (title) {
          candidates.push(title);
          const m = title.match(/^\s*[1-5]\s+stars?,\s*([\d,.\s]+)\s+reviews?\s*$/i);
          if (m) histogramCounts.push(m[1]);
        }
        if (text) {
          candidates.push(text);
          const m = text.match(/^\s*[1-5]\s+stars?,\s*([\d,.\s]+)\s+reviews?\s*$/i);
          if (m) histogramCounts.push(m[1]);
        }
      }
    }

    const exactReviewCountPattern = /^\s*[\d][\d\s.,]*\s+reviews?\s*$/i;
    for (const el of document.querySelectorAll("div, span, button, a")) {
      const text = el.textContent?.trim() ?? "";
      if (text.length === 0 || text.length > 48) {
        continue;
      }
      if (exactReviewCountPattern.test(text)) {
        exactCandidates.push(text);
      }
    }

    if (document.title && /\breviews?\b/i.test(document.title)) {
      candidates.push(document.title);
    }

    let directCount = null;
    const directPatterns = [
      /"reviewCount"\s*:\s*(\d+)/i,
      /"user_ratings_total"\s*:\s*(\d+)/i
    ];
    for (const pattern of directPatterns) {
      const match = html.match(pattern);
      if (match) {
        const value = Number.parseInt(match[1], 10);
        if (Number.isInteger(value) && value > 0) {
          directCount = value;
          break;
        }
      }
    }

    return {
      blocked,
      candidates,
      exactCandidates,
      directCount,
      limitedView,
      histogramCounts
    };
  });
}

async function extractReviewCount(page) {
  await dismissConsentIfPresent(page);

  try {
    await page.waitForSelector("main, [role='main'], #pane", { timeout: 6_000 });
  } catch {
    // Main content can vary; continue with best effort extraction.
  }

  await page.waitForTimeout(1200);

  const {
    blocked,
    candidates,
    exactCandidates,
    directCount,
    limitedView,
    histogramCounts
  } =
    await extractCandidateStrings(page);
  if (blocked || page.url().includes("/sorry/")) {
    throw new BlockedError("Blocked by anti-bot/captcha page.");
  }

  for (const candidate of exactCandidates) {
    const count = parseReviewCountFromText(candidate);
    if (Number.isInteger(count) && count > 0) {
      return { count, limitedView };
    }
  }

  if (Number.isInteger(directCount) && directCount > 0) {
    return { count: directCount, limitedView };
  }

  for (const candidate of candidates) {
    const count = parseReviewCountFromText(candidate);
    if (Number.isInteger(count) && count > 0) {
      return { count, limitedView };
    }
  }

  const parsedHistogram = histogramCounts
    .map((token) => parseReviewCountFromText(`${token} reviews`))
    .filter((value) => Number.isInteger(value) && value >= 0);
  if (parsedHistogram.length > 0) {
    const sum = parsedHistogram.reduce((acc, value) => acc + value, 0);
    if (sum > 0) {
      return { count: sum, limitedView };
    }
  }

  throw new ExtractionError("Unable to extract review count from page.");
}

async function launchChromium(chromium, headful) {
  const launchOptions = { headless: !headful };
  try {
    return await chromium.launch({
      ...launchOptions,
      executablePath: "/usr/bin/chromium",
      args: ["--disable-blink-features=AutomationControlled"]
    });
  } catch {
    return chromium.launch({
      ...launchOptions,
      executablePath: "/usr/bin/chromium",
      args: [
        "--disable-setuid-sandbox",
        "--no-sandbox",
        "--disable-blink-features=AutomationControlled"
      ]
    });
  }
}

async function run() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    return EXIT_USAGE;
  }

  const { options } = parsed;
  const placeUrls = [PLACE_URL, FALLBACK_PLACE_URL]
    .filter((url) => typeof url === "string" && url.trim().length > 0);

  if (placeUrls.length === 0 || !placeUrls.every(isSupportedMapsPlaceUrl)) {
    console.error("Configured URL must be an https Google Maps place URL.");
    return EXIT_USAGE;
  }

  let chromium;
  try {
    chromium = await loadChromium();
  } catch (error) {
    console.error(error.message);
    return EXIT_EXTRACTION;
  }

  let browser;
  try {
    browser = await launchChromium(chromium, options.headful);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36"
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
      Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
      Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
    });
    const page = await context.newPage();
    let finalError = new ExtractionError("Unable to extract review count from page.");

    for (const configuredUrl of placeUrls) {
      const targetUrl = new URL(configuredUrl);
      targetUrl.searchParams.set("hl", "en");

      for (let attempt = 0; attempt <= options.retries; attempt += 1) {
        try {
          await page.goto(targetUrl.toString(), {
            waitUntil: "domcontentloaded",
            timeout: options.timeoutMs
          });

          const result = await extractReviewCount(page);
          const count = Number.isInteger(result.count) && result.count > 0
            ? result.count
            : null;
          if (!Number.isInteger(count) || count <= 0) {
            throw new ExtractionError("Unable to extract review count from page.");
          }
          console.log(count);
          return 0;
        } catch (error) {
          if (error instanceof BlockedError) {
            console.error(error.message);
            return EXIT_BLOCKED;
          }

          const isLastAttemptForUrl = attempt === options.retries;
          if (!isLastAttemptForUrl) {
            await page.waitForTimeout(1000 * (attempt + 1));
            continue;
          }

          finalError = error;
        }
      }
    }

    if (finalError.name === "TimeoutError") {
      console.error("Navigation timed out.");
      return EXIT_BLOCKED;
    }

    if (finalError instanceof ExtractionError) {
      console.error(finalError.message);
      return EXIT_EXTRACTION;
    }

    console.error(`Unhandled failure: ${finalError.message}`);
    return EXIT_EXTRACTION;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

run()
  .then((code) => {
    process.exit(code);
  })
  .catch((error) => {
    console.error(`Fatal error: ${error.message}`);
    process.exit(EXIT_EXTRACTION);
  });
