# Surge Config web editor

This is a standalone Vite + React app. It does not import from or require the separate `web/` app.

```sh
# From the repository root
npm ci --prefix web-ui
npm run web-ui          # Build and serve the editor at http://127.0.0.1:4173
npm run test:web-ui     # Node API, generation, and form-model tests
```

For development, run `npm run web-ui:api` and `npm run web-ui:dev` in separate terminals. Open `http://127.0.0.1:5174` for Vite's hot reload. Close another instance of the editor first; the API process also starts the LAN Clash listener. `PORT`, `VITE_PORT`, `CLASH_PORT`, and `CLASH_HOST` can override the defaults.

## Layout

- `src/app/`: React Router routes and the application shell. Profile drafts live above the routed pages so navigating between them does not discard edits.
- `src/features/profiles/`: overview, settings, typed form controls and models, dialogs, and profile API state. `schema.mjs` is shared with the backend.
- `src/features/clash/`: read-only listener status and LAN URL copy control.
- `src/shared/`: localization and shared presentation components.
- `server.mjs`: loopback API for configuration, backups, rendering, and sync. `server/static.mjs` serves only the built React page routes and bundled assets.

Add IP info, DNS, or WebRTC checks as separate folders in `src/features/`, with their own UI and data/state. Register their paths in `src/app/routes.mjs` (also used by the production server for direct page loads) and mount their components with React Router in `src/app/App.jsx`. Keep any future network APIs separate from the configuration endpoints and browser-only checks in the browser.

The editor and its API stay on loopback. The separately bound Clash listener serves only the generated profile on trusted local networks. Neither the production frontend nor the Vite dev server should serve `conf-gen.json`, backups, or generated profiles as static files.
