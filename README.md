# Jess & Dave House Hunt

A mobile-first static site for Jess & Dave’s Charlotte-area house search. It is meant to be hosted from the root of this repository on GitHub Pages:

https://table192.github.io/Jess-and-Dave-house-hunt/

No build step is required. Open `index.html` through any static server, or push to GitHub Pages.

## What’s included

- `index.html`, `styles.css`, `app.js` — the site
- `data/listings.json` — verified listing, school, and photo data (do not invent or alter prices, HOA, square footage, URLs, or school facts)
- `photos/` — local copies of every `photo_urls` image from `data/listings.json`. Galleries read those URLs from the JSON for counts and fallback, and display the local files because the listing photo CDN challenges browser hotlinking. Images are lazy-loaded and fall back on error.
- Favorites, Not Interested reasons/notes, and Weekly Search Notes sync to Supabase (`site_slug = jess-dave`) and cache in `localStorage`, keyed by each listing’s stable `id` (for example `mls-4433749`)

## Local preview

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080/

Use a local server so `./data/listings.json` can load. Opening the HTML file directly from disk may block that fetch.

## GitHub Pages

1. Merge this site to the default branch.
2. In the repository settings, enable GitHub Pages from the root of the default branch.
3. The published URL uses relative paths, so it works at `/Jess-and-Dave-house-hunt/`.

## Using the site

- **Matches / Near Misses / Favorites / Hidden** tabs show live counts.
- Tap a photo or **All X Photos** to open the fullscreen gallery.
- **Favorite**, **Not Interested**, and **Restore** save automatically to Supabase and sync across phones.
- **Notes for Your Weekly Search** saves a shared note for Monday weekly checks.
