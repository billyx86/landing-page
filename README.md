# landing-page

A cat-themed landing page project (freeCodeCamp / The Odin Project style).
Static HTML + CSS, no JavaScript, no build step.

## Usage

Open `index.html` in a browser.

## Sections

- **Header** — logo placeholder + three nav links
- **Hero** — headline, subtext, sign-up button and hero image
- **Info** — four cat-fact boxes (three text-only, one with a self-hosted image)
- **Quote** — a pull quote ("Meow. — Cat")
- **Call to action** — closing sign-up prompt
- **Footer** — copyright credit for billyx86 (2026), built in the spirit of The Odin Project

## Fact boxes are text-only

Three of the four cat-fact boxes ("Cats love to play!", "And they love to sleep!", and "...And bite.") are intentionally text-only. Their original hot-linked third-party images were removed in #12 because those copyrighted images were not permitted to be self-hosted or re-fetched. Any future fact-box image must be self-hosted with an appropriate license before it appears in `index.html`. See [IMAGE_CREDITS.md](IMAGE_CREDITS.md) for the self-hosted images currently used and their licenses.

## Tests

A `node:test` suite validates the HTML (responsive viewport meta, alt text
on every image):

```sh
npm test
```
