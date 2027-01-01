# Cookbook

Plain HTML, CSS and JS. No build step, no dependencies. `config.js` decides where dishes are kept.

## GitHub (`REPO = 'owner/name'`)

- App: `main` branch, served by GitHub Pages from the root.
- Dishes: `data/dishes.json` on the `data` branch. Each save is a commit, so old versions can be restored.
- Each device asks once for a fine-grained token: only this repo, Contents: Read and write. It is kept in that browser. Never commit it.
- Clearing the browser removes the token and any change not sent yet, not the dishes on GitHub.

## Local server (`REPO = ''`)

- Run `npm start`, then http://localhost:4747. Dishes are in `data/dishes.json` in this folder.
- You can edit the file by hand; the app rereads it when its tab gets focus.

Categories: `CATEGORIES` in `app.js`.
