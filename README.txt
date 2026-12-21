BARCA COMMAND CENTRE — SCORE PATCH V3

Replaces exactly these three files in your existing GitHub repository:
  netlify/functions/football.mjs
  public/app.js
  public/sw.js

WHY THIS PATCH:
The team schedule can return recent completed matches but omit the next fixture. The previous backend only queried competition scoreboards when the schedule was empty or a completed result had a missing score. As a result, it could show recent results while saying “No upcoming fixture found.”

WHAT CHANGED:
- Query competition scoreboards when the team schedule has no upcoming match.
- Query scoreboards around kick-off and during live-match windows for fresher scores.
- Merge scoreboard fixtures with recent team-schedule results.
- Check fixtures up to 60 days ahead.
- Show a clearer status with total, live, and upcoming fixture counts.
- Bump the service-worker cache to v3 so browsers fetch the new scripts.

HOW TO APPLY:
1. Extract this ZIP.
2. In your existing GitHub repo, choose Add file → Upload files.
3. Drag the `netlify` and `public` folders from this ZIP into the repository upload area, preserving folder paths at the repository root.
4. Commit directly to `main`.
5. Netlify should automatically redeploy from GitHub.
6. After deploy says Published, open the site and press Ctrl+Shift+R.

SECURITY:
Do not upload barca_tracker_config.json, API keys, or .env files. This site patch uses public ESPN feeds and does not need API.SH or Piloterr keys.
