# Hunter System v0.1

A 10,000-hour skill leveler that runs entirely in the browser. Add a custom skill or explicitly load the starter skills. Log 15, 30, 60 or 1–120 custom minutes. Undo reverses the most recent log for that skill once, even after reload.

## Run and deploy

Serve the repository root with any static file server. For local development, run `python3 -m http.server 3000` and visit `http://localhost:3000`.

On GitHub, open **Settings → Pages**, select **Deploy from a branch**, then select **main** and **/ (root)** once the application is on that branch. GitHub displays the site URL after deployment.

Run the logic tests with Node.js 20 or newer.

```sh
node --test tests/logic.test.cjs
```

## Transfer a save

Open **Sync / Backup**. Use **Copy Save Code** and **Paste Save Code**, or **Export JSON** and **Import JSON**. If clipboard access is unavailable, use the manual code field. Review the replacement prompt before confirming an import.

Progress, the last undoable log per skill, and the sound setting are stored locally for this browser and site. Back up before switching devices or clearing site data. The version 1 JSON schema stores each skill's minutes as a nonnegative safe integer. XP and overall totals use exact integer arithmetic, and the leveling formula continues past 10,000 hours.
