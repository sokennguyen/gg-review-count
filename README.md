# gg-review

A Google Review's count fetching script, for people who are obessed with their Google Reviews.

## Requirements

- Node.js 18+
- npm

## Install

```bash
npm install
```

## Usage

Run the review count script:

```bash
npm run review-count
```

## Configure Target Place URL

The Google Maps place URL lives in:

- `src/placeUrl.js`

You can edit `PLACE_URL` in that file to point to any Google Maps place URL (`https://.../maps/place/...`).
If you want a reliability backup, you can also edit `FALLBACK_PLACE_URL`.

## Test

```bash
npm test
```
