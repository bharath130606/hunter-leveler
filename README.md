# Hunter System v1.0

A browser-based practice tracker with exact XP, levels, ranks, and 200 titles. Progress continues past 10,000 hours.

## Use the dashboard

- Add a skill or load the optional starter skills. Log 15, 30, 60, or 1–120 custom minutes. **Undo** reverses the last log for that skill once, even after reloading. **Manage** lets you rename, pin, reorder, or delete a skill.
- Edit your Hunter name in **Status**. Open **Settings** to change the theme, sound, volume, or daily target. The default target is 120 minutes, and normal logs count automatically using the local date at the time of practice.
- Open **Hunter archives** for the Title Codex, Rank Roadmap, Hunter Records, and Mastery Breakdown. Daily records start with activity logged in v1. Deleting a skill removes its lifetime total from Overall Hunter and keeps the practice in your daily records.

## Backups and privacy

| Transfer | Data carried |
| --- | --- |
| **Save Code** or **Export JSON** | v0.1-compatible progress, including skill IDs, names, exact minutes, last undoable logs, and sound on/off |
| **Export full backup** | Progress plus daily activity, daily undo dates, celebration history, pinning, order, theme, volume, daily target, and Hunter name |

**Import JSON** accepts either format. Review and confirm the replacement before importing. Restoring v0.1 progress clears current daily activity and skill ordering while keeping Hunter preferences. Legacy undo still works without adding daily history. Back up before clearing browser data, moving devices, or editing the same save in the old app.

Practice and preferences live in this browser's local storage. Optional MP3/WAV effects and PNG/JPEG/WebP emblems stay in IndexedDB on this device and are excluded from every backup. The app has no accounts, backend, analytics, or third-party requests. Orbitron, Rajdhani, and Share Tech Mono ship with their SIL Open Font Licenses and have system fallbacks.

## Run and deploy

Serve the repository root with a static file server. For local development, run `python3 -m http.server 3000` and open `http://localhost:3000`.

In GitHub **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/ (root)**, and use the URL shown after deployment. All app assets use relative paths. No build step or dependencies are required.

Run the logic tests with Node.js 20 or newer.

```sh
node --test tests/logic.test.cjs
```
