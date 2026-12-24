import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(rootDir, "index.html"), "utf8");
const css = readFileSync(path.join(rootDir, "style.css"), "utf8");

const NAMED_COLORS = {
  black: "#000000",
  white: "#ffffff",
  gray: "#808080",
  grey: "#808080",
};

function parseCssRules(source) {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = new Map();
  for (const match of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].replace(/\s+/g, " ").trim();
    const decls = rules.get(selector) ?? {};
    for (const part of match[2].split(";")) {
      const colon = part.indexOf(":");
      if (colon === -1) continue;
      const prop = part.slice(0, colon).trim().toLowerCase();
      const val = part.slice(colon + 1).trim();
      if (prop && val) decls[prop] = val;
    }
    rules.set(selector, decls);
  }
  return rules;
}

function parseColorToRgb(raw) {
  const token = raw.trim().toLowerCase();
  const hex = NAMED_COLORS[token] ?? token;
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    return [1, 2, 3].map((i) => parseInt(hex[i] + hex[i], 16));
  }
  if (/^#[0-9a-f]{6}$/.test(hex)) {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  }
  throw new Error(`Unsupported CSS color value: "${raw}"`);
}

function relativeLuminance(color) {
  const [r, g, b] = parseColorToRgb(color).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("has a responsive viewport meta tag", () => {
  const m = html.match(/<meta[^>]*name=["']viewport["'][^>]*>/i);
  assert.ok(m, "no viewport meta tag found");
  assert.match(m[0], /width=device-width/i, "viewport is not width=device-width");
});

test("every <img> has explicit width and height (no layout shift)", () => {
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  assert.ok(imgs.length > 0, "expected the page to contain images");
  for (const [i, tag] of imgs.entries()) {
    const alt = tag.match(/\balt=["']([^"']*)["']/i)?.[1] ?? `#${i + 1}`;
    const w = tag.match(/\bwidth=["'](\d+)["']/i);
    const h = tag.match(/\bheight=["'](\d+)["']/i);
    assert.ok(w, `img "${alt}" has no width attribute: ${tag.slice(0, 60)}...`);
    assert.ok(h, `img "${alt}" has no height attribute: ${tag.slice(0, 60)}...`);
    assert.ok(Number(w[1]) > 0 && Number(h[1]) > 0, `img "${alt}" has a zero width/height`);
  }
});

test("info-box images are lazy-loaded and the hero image is not (LCP)", () => {
  const lazy = [...html.matchAll(/<img\b[^>]*\bloading=["']lazy["'][^>]*>/gi)].map((m) => m[0]);
  assert.equal(lazy.length, 1, `expected the self-hosted info-box image to use loading="lazy", found ${lazy.length}`);
  assert.match(lazy[0], /\bsrc=["']images\/cat-eating\.jpg["']/i, "expected the lazy-loaded info-box image to be images/cat-eating.jpg");
  const hero = html.match(/<img\b[^>]*class=["']hero-img["'][^>]*>/i) ?? html.match(/<img\b[^>]*hero[^>]*>/i);
  assert.ok(hero, "hero image not found");
  assert.doesNotMatch(hero[0], /loading=["']lazy["']/i, "the hero is the LCP element — it must not be lazy-loaded");
});

test("no <img> hotlinks external third-party URLs", () => {
  const srcs = [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]);
  assert.ok(srcs.length > 0, "expected the page to contain images");
  for (const src of srcs) {
    assert.ok(
      !/^(?:https?:)?\/\//i.test(src),
      `index.html hotlinks external image "${src}"`
    );
  }
});

test("every local image referenced in the HTML exists in the repo", () => {
  const srcs = [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]);
  const local = srcs.filter((s) => !/^(?:https?:)?\/\//i.test(s) && !s.startsWith("data:"));
  assert.ok(local.length > 0, "expected at least one self-hosted (local) image");
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  for (const src of local) {
    assert.ok(
      existsSync(path.join(root, src)),
      `index.html references local image "${src}" but the file does not exist`
    );
  }
});

test("hero and About/CTA sections have honest source links instead of deceptive Sign up controls", () => {
  const deadButtons = [...html.matchAll(/<button\b[^>]*>\s*Sign up\s*<\/button>/gi)].length;
  assert.equal(deadButtons, 0, `expected no dead <button>Sign up</button> elements, found ${deadButtons}`);
  assert.doesNotMatch(
    html,
    /Sign up now to join the fight/i,
    "deceptive sign-up copy must be removed"
  );
  const leftoverSignups = [...html.matchAll(/<a\b[^>]*>\s*Sign up\s*<\/a>/gi)].length;
  assert.equal(leftoverSignups, 0, `expected no fake Sign up anchors, found ${leftoverSignups}`);

  const hero = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/i)?.[0] ?? "";
  const cta = html.match(/<div\b[^>]*\bid=["']cta["'][^>]*>[\s\S]*?(?=<footer\b)/i)?.[0] ?? "";
  assert.match(cta, /About this project/i, "CTA section should be titled 'About this project'");
  assert.match(
    cta,
    /A static showcase — HTML \+ CSS, zero JS, no build step\./,
    "CTA section should carry the honest one-line project description"
  );

  const heroAnchors = [...hero.matchAll(/<a\b[^>]*>\s*View the source\s*<\/a>/gi)].map((m) => m[0]);
  const ctaAnchors = [...cta.matchAll(/<a\b[^>]*>\s*View the source\s*<\/a>/gi)].map((m) => m[0]);
  assert.equal(heroAnchors.length, 1, `expected 1 'View the source' anchor in hero, found ${heroAnchors.length}`);
  assert.equal(ctaAnchors.length, 1, `expected 1 'View the source' anchor in CTA, found ${ctaAnchors.length}`);

  const expectedRepo = "https://github.com/billyx86/landing-page";
  for (const [label, tag] of [
    ["hero", heroAnchors[0]],
    ["CTA", ctaAnchors[0]],
  ]) {
    const href = tag.match(/\bhref=["']([^"']+)["']/i);
    assert.ok(href, `${label} anchor has no href`);
    assert.equal(href[1], expectedRepo, `${label} anchor must point to ${expectedRepo}`);
    assert.match(tag, /\btarget=["']_blank["']/i, `${label} anchor lacks target="_blank"`);
    assert.match(tag, /\brel=["'][^"']*\bnoopener\b[^"']*["']/i, `${label} anchor lacks rel="noopener"`);
  }
});

test("header nav links are not placeholders and resolve to real destinations", () => {
  const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i);
  assert.ok(header, "no <header> element found");
  const links = [...header[0].matchAll(/<a\b[^>]*>[^<]*<\/a>/gi)].map((m) => m[0]);
  assert.ok(links.length > 0, "expected nav links inside <header>");
  for (const [i, tag] of links.entries()) {
    const text = tag.replace(/<[^>]+>/g, "").trim();
    assert.ok(
      !/^header link/i.test(text),
      `nav link #${i + 1} still has placeholder text: "${text}"`
    );
    const href = tag.match(/\bhref=["']([^"']+)["']/i);
    assert.ok(href, `nav link #${i + 1} has no href: ${tag.slice(0, 60)}...`);
    if (href[1] === "#" || href[1] === "") {
      assert.fail(`nav link #${i + 1} ("${text}") is still a placeholder href="#"`);
    }
    if (href[1].startsWith("#")) {
      const id = href[1].slice(1);
      assert.ok(
        new RegExp(`\\bid=["']${id}["']`).test(html),
        `nav link #${i + 1} ("${text}") points at missing id "${id}"`
      );
    } else if (href[1].startsWith("http")) {
      assert.match(tag, /\btarget=["']_blank["']/i, `external nav link #${i + 1} lacks target="_blank"`);
      assert.match(tag, /\brel=["'][^"']*\bnoopener\b[^"']*["']/i, `external nav link #${i + 1} lacks rel="noopener"`);
    }
  }
});

test("exactly one <h1> on the page (heading order stays sane for screen readers)", () => {
  const h1s = html.match(/<h1\b/gi) ?? [];
  assert.equal(h1s.length, 1, `expected exactly one <h1>, found ${h1s.length} — everything after the hero is a sub-section and should be <h2>`);
});

test("no h2/h3/h4 heading appears before the first h1 in <body>", () => {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  assert.ok(body, "no <body> element found");
  const headings = [...body[1].matchAll(/<(h[1-6])\b[^>]*>/gi)].map((m) =>
    m[1].toLowerCase()
  );
  const firstH1 = headings.indexOf("h1");
  assert.ok(firstH1 !== -1, "no <h1> found inside <body>");
  const earlierSubheadings = headings
    .slice(0, firstH1)
    .filter((tag) => ["h2", "h3", "h4"].includes(tag));
  assert.deepEqual(
    earlierSubheadings,
    [],
    `found subheading(s) before the first <h1> in <body>: ${earlierSubheadings.join(", ")}`
  );
});

test("text foreground/background color pairs in style.css meet WCAG AA (>= 4.5:1)", () => {
  const rules = parseCssRules(css);
  const bodyBg = rules.get("body")?.["background-color"] ?? "#ffffff";
  const bodyColor = rules.get("body")?.color ?? "#000000";
  const darkBg = rules.get(".inner-section")?.["background-color"];
  const darkText = rules.get(".inner-section")?.color;
  const heroH1Color = rules.get(".hero-text h1")?.color ?? darkText;
  const heroSubtextColor = rules.get(".hero-text p")?.color ?? darkText;
  const heroBtnBg = rules.get(".hero-text .signup")?.["background-color"];
  const heroBtnColor = rules.get(".hero-text .signup")?.color;
  const infoSectionBg = rules.get(".info-section")?.["background-color"] ?? bodyBg;
  const infoTextColor = rules.get(".info-text")?.color ?? bodyColor;
  const quoteBg = rules.get(".quote-section")?.["background-color"];
  const quoteTextColor =
    rules.get(".quote-text")?.color ??
    rules.get(".quote-section")?.color ??
    bodyColor;
  const quoteAuthorColor =
    rules.get(".quote-author")?.color ??
    rules.get(".quote-section")?.color ??
    bodyColor;
  const ctaBg = rules.get(".inner-cta")?.["background-color"];
  const ctaTitleColor = rules.get(".cta-title")?.color;
  const ctaSubtextColor = rules.get(".cta-subtext")?.color;
  const ctaBtnBg = rules.get(".inner-cta .signup")?.["background-color"] ?? ctaBg;
  const ctaBtnColor = rules.get(".inner-cta .signup")?.color;
  const footerBg = rules.get("footer")?.["background-color"];
  const footerColor = rules.get("footer")?.color;

  // Measured WCAG 2.x ratios for the palette in style.css:
  // - .inner-section / hero h1 / footer: #f9faf8 on #1F2937 = 14.02:1
  // - .hero-text p:                      #E5E7EB on #1F2937 = 11.86:1
  // - .info-text (sits on white body, not #1F2937): #4B5563 on #ffffff = 7.56:1
  // - .quote-text / .quote-author:       #1F2937 on #E5E7EB = 11.86:1
  // - .hero-text .signup / .cta-title / .inner-cta .signup: #f9faf8 on #1D4ED8 = 6.40:1
  // - .cta-subtext:                      #E5E7EB on #1D4ED8 = 5.41:1
  const pairs = [
    ["dark section body text (.inner-section)", darkText, darkBg],
    ["hero heading (.hero-text h1 on .inner-section)", heroH1Color, darkBg],
    ["hero subtext (.hero-text p on .inner-section)", heroSubtextColor, darkBg],
    ["hero CTA link (.hero-text .signup)", heroBtnColor, heroBtnBg],
    ["info-section fact text (.info-text on body white)", infoTextColor, infoSectionBg],
    ["quote text (.quote-text on .quote-section)", quoteTextColor, quoteBg],
    ["quote author (.quote-author on .quote-section)", quoteAuthorColor, quoteBg],
    ["CTA heading (.cta-title on .inner-cta)", ctaTitleColor, ctaBg],
    ["CTA subtext (.cta-subtext on .inner-cta)", ctaSubtextColor, ctaBg],
    ["CTA button (.inner-cta .signup)", ctaBtnColor, ctaBtnBg],
    ["footer text (footer)", footerColor, footerBg],
  ];

  for (const [label, fg, bg] of pairs) {
    assert.ok(fg && bg, `missing color declaration for ${label}: fg=${fg}, bg=${bg}`);
    const ratio = contrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `${label} (${fg} on ${bg}) contrast ratio ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1`
    );
  }
});

test("every <img> has a non-empty alt attribute", () => {
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  assert.ok(imgs.length > 0, "expected the page to contain images");
  for (const [i, tag] of imgs.entries()) {
    const alt = tag.match(/\balt=["']([^"']*)["']/i);
    assert.ok(alt, `img #${i + 1} has no alt attribute: ${tag.slice(0, 60)}...`);
    assert.ok(
      alt[1].trim().length > 0,
      `img #${i + 1} has an empty alt: ${tag.slice(0, 60)}...`
    );
  }
});

test("has description meta, Open Graph tags, and a favicon link in <head>", () => {
  const head = html.match(/<head\b[^>]*>[\s\S]*?<\/head>/i);
  assert.ok(head, "no <head> element found");
  const headHtml = head[0];

  const desc = headHtml.match(/<meta[^>]*name=["']description["'][^>]*>/i);
  assert.ok(desc, "no description meta tag found");
  const descContent = desc[0].match(/\bcontent=["']([^"']*)["']/i);
  assert.ok(descContent && descContent[1].trim().length > 0, "description meta tag has empty content");

  const ogTitle = headHtml.match(/<meta[^>]*property=["']og:title["'][^>]*>/i);
  assert.ok(ogTitle, "no og:title meta tag found");
  const ogTitleContent = ogTitle[0].match(/\bcontent=["']([^"']*)["']/i);
  assert.ok(ogTitleContent && ogTitleContent[1].trim().length > 0, "og:title meta tag has empty content");

  const ogDesc = headHtml.match(/<meta[^>]*property=["']og:description["'][^>]*>/i);
  assert.ok(ogDesc, "no og:description meta tag found");
  const ogDescContent = ogDesc[0].match(/\bcontent=["']([^"']*)["']/i);
  assert.ok(ogDescContent && ogDescContent[1].trim().length > 0, "og:description meta tag has empty content");

  const icon = headHtml.match(/<link[^>]*rel=["']icon["'][^>]*>/i);
  assert.ok(icon, "no icon link tag found");
  const iconHref = icon[0].match(/\bhref=["']([^"']+)["']/i);
  assert.ok(iconHref && iconHref[1].trim().length > 0, "icon link tag has empty href");
});
