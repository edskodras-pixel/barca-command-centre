# Barça Command Centre — Website

A responsive, fan-made browser edition of the Barça Command Centre. It includes a command dashboard, live scores and fixtures, match centre, competition tables, squad browsing, player comparisons, a formation board, Culer Club trivia and predictions, penalty shootout, matchday notes, player watchlist, scouting notes, Barça news, season summaries and a trophy room.

## Data and privacy

- Live match data is requested from ESPN's public soccer feeds through a Netlify Function in `netlify/functions/football.mjs`.
- The website does **not** use or need the desktop app's API.SH or Piloterr keys. Never upload `barca_tracker_config.json` or any API key to this repository.
- Your XP, predictions, checklist, notes, watchlist and scouting notes are stored in the browser's `localStorage` on that device. They are not synced between devices and are not uploaded to a server.
- Public ESPN feeds are unofficial and may change or become unavailable. No live-feed uptime or accuracy guarantee is made.
- The site is a fan project and is not affiliated with or endorsed by FC Barcelona.

## Preview locally

The pages can be previewed as static files, but live data requires the Netlify Function. The most reliable full preview is a Netlify deploy preview.

## Publish with GitHub + Netlify (recommended)

1. Create a new GitHub repository, for example `barca-command-centre`.
2. Upload the **contents** of this folder to the repository root. Keep the structure exactly as provided: `netlify.toml`, `netlify/functions/football.mjs`, and the site assets inside `public/` (including `public/index.html`, `public/app.js`, and `public/styles.css`).
3. Sign in to Netlify and choose **Add new project → Import an existing project → GitHub**.
4. Select the repository. Netlify should read `netlify.toml`; the configured publish directory is `public` and the functions directory is `netlify/functions`.
5. Deploy. Netlify will provide a public `*.netlify.app` address. You can rename the site in Netlify's site settings.
6. Test the public site: scores should load, and opening a match should request its match summary. If you see “The live data service is not deployed yet”, the site was deployed as static-only or the Netlify Function did not deploy.

Netlify's repository deploy process is documented here: https://docs.netlify.com/start/quickstarts/deploy-from-repository/. The functions directory and route are configured in `netlify.toml`; see https://docs.netlify.com/build/functions/configuration/.

## Alternative: Publish as a Render web service

This project also includes `server.mjs`, `package.json`, and `render.yaml`. In Render, create a **Web Service** from the GitHub repository. The settings are `npm install` for the build command and `npm start` for the start command. Render's free web services sleep after 15 minutes without inbound traffic and can take around a minute to wake, so the first visit after idle time may be slower. See https://render.com/docs/free and https://render.com/docs/web-services.

## Security checklist before publishing

- Keep `barca_tracker_config.json`, `barca_tracker_usage.json`, personal notes and any API keys out of GitHub.
- This folder's `.gitignore` already excludes the desktop config and usage files.
- Do not put secret keys in `app.js`, `index.html`, or any other browser-delivered file.

## Browser support

The site is responsive and can be installed as a PWA in supported browsers. The service worker caches only the static shell; `/api` requests are never cached by the service worker so that scores are not deliberately frozen offline.
