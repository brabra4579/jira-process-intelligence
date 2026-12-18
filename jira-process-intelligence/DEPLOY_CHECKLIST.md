# Netlify deployment checklist

- [ ] Push project folder to a Git repository.
- [ ] Import repository into Netlify.
- [ ] Build command: `npm run build`
- [ ] Publish directory: `dist`
- [ ] Confirm Functions are deployed: `/.netlify/functions/data` and `/.netlify/functions/dashboard`.
- [ ] Test `/api/data`. If the function times out or Zenodo is temporarily unavailable, use the CSV/ZIP upload control.
- [ ] Compare imported row counts and summary metrics with the source dashboard before presenting findings.

The source files were syntax-checked with Node.js. A production build and live Netlify deployment have not been run in this environment.
