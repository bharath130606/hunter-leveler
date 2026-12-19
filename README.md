# Hunter System v1.0.3

A browser-based practice tracker with exact XP, levels, ranks, and 200 titles. Progress continues past 10,000 hours.

Individual skills and Overall Hunter both earn 500 XP per hour. Each skill level takes 2,000 XP (4 hours), and each Overall Hunter level takes 10,000 XP (20 hours) across all skills.

Ranks and titles unlock based on practice time. Both progression tracks start with **Unawakened** at 0 minutes and unlock a new title every 50 hours through **Eternal Monarch**, the 200th title, at 9,950 hours. Title unlocks are independent of level and XP.

## Use the dashboard

- Add a skill or load the optional starter skills. The three quick-log buttons default to 15, 30, and 60 minutes. In **Settings → Quick-Log Presets**, choose three distinct durations from 1–120 minutes or reset the defaults. **Custom** still accepts any whole duration in that range. **Undo** reverses the last log for a skill once, even after reloading. **Manage** lets you rename, pin, reorder, or delete a skill. Use **Search skills** to filter by name, or press `/` to focus it.
- Each skill shows today's recorded duration and its last known practice date. **Compact Cards** reduces card spacing. Toggle **Ultra-Compact List** beside **Search skills** or in Settings. Each row shows the skill name, rank, level, progress to the next level, and one quick-log button. Logging practice shows the XP earned in that row. Set **Ultra-Compact button minutes** in Settings to any whole duration from 1–120. It defaults to 15 minutes, applies to every row, and stays on this device until changed. Switch the list off to access **Custom**, **Undo**, **Manage**, and the three regular presets. The control in **Status** collapses the Hunter profile to its name, level, rank, and XP.
- **Daily Quest** shows the last seven local calendar days and gives the full completion percentage and excess time once the goal is reached. The default target is 120 minutes. Optional **Haptic Feedback** runs on eligible logs independently of sound. It starts off and is unavailable in browsers without vibration support.
- Open **Hunter archives → Hunter Records** or use **Calendar** beside the seven-day strip. Hunter Calendar shows 365 days of recorded practice, with an Overall Hunter view and a filter for each active skill. Select a day for its Daily Battle Report. Tab into the calendar and use the arrow keys to move between days. **Mastery Breakdown** shows each active skill's share of lifetime practice alongside the existing radar chart.

## How historical activity is reported

v1.0 records retain their original daily totals and any skill minutes verified by dated Undo information. The rest appears as **Unattributed practice**. Skill filters mark days with missing attribution, and a skill with lifetime minutes but no dated activity shows **Unknown** for Last Practiced. Renames carry through to historical reports. Deleting a skill removes its lifetime minutes from Overall Hunter and leaves its dated contributions under **Deleted skill** in reports.

The report uses the target last recorded for the selected date when logging practice or setting that day's goal. Older dates with no recorded target show **Unknown**. The calendar uses a 120-minute intensity scale for those dates. Goal changes apply to the current day's display. The original once-per-day celebration rule still applies.

## Backups and privacy

| Transfer | Data carried |
| --- | --- |
| **Save Code** or **Export JSON** | v0.1-compatible progress, including skill IDs, names, exact minutes, last undoable logs, and sound on/off |
| **Export full backup** | Progress plus daily totals, recorded per-skill activity, historical targets, daily undo dates, celebration history, pins, order, and portable Settings preferences |

**Import JSON** accepts v0.1 progress JSON and both full backup format versions. Review and confirm the replacement before importing. Restoring a v0.1 Save Code or JSON replaces progress and clears daily history, pins, and ordering. It keeps this device's current preferences. Legacy Undo can still reverse the latest lifetime log. Back up before clearing browser data, moving devices, or editing the same save in the old app.

**Last backup** is device-local. It records a successful Save Code clipboard write or a browser download request for either JSON export. A requested download may still be discarded by the browser or user. The timestamp stays outside portable backups.

**Settings → Private media** accepts MP3/WAV files for XP Gain, Level Up, Rank Up, HUD Click, Daily Quest, New Title, and Monarch, plus a PNG/JPEG/WebP Hunter emblem. Preview, replace, or remove custom sound files from the same section. The files stay in this browser's IndexedDB and every backup excludes them. Practice and preferences live in local storage. The app has no accounts, backend, or analytics. It contacts GitHub only when you use optional Gist sync. Orbitron, Rajdhani, and Share Tech Mono ship with their SIL Open Font Licenses and have system fallbacks.

### Optional Private GitHub Gist Sync

1. In GitHub, create a fine-grained personal access token with **Account permissions → Gists → Read and write**.
2. Open **Backup → Cloud Sync (GitHub Gist)**, enter the token, and select **Create Private Gist & Connect**. GitHub calls this a *secret Gist*. Anyone with its URL can read it, so keep the ID and URL private.
3. On another device, enter a token with access to that Gist and paste its ID or URL. Select **Connect & Sync**. If both copies have data, export a full backup first and choose which copy to keep.

Sync carries the Full v2 backup, including skills, preferences, and calendar history. Private media, sync credentials, and device-only settings stay in the browser. **Auto-sync on changes** starts enabled. Turn it off to sync only with **Sync Now**. **Disconnect** clears the connection on this device and keeps both saves.

Sync retains all activity that fits in the single 1 MB Gist file. If the file exceeds the limit or GitHub returns truncated data, the app keeps the local save and reports the problem. Download periodic **full backups** for long-term storage and keep copies outside the browser. Avoid editing two devices at once. GitHub’s Gist API uses separate version checks and uploads, and Gist Revisions can help recover an overlapping write.

## Run and deploy

Serve the repository root with a static file server. For local development, run `python3 -m http.server 3000` and open `http://localhost:3000`.

In GitHub **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/ (root)**, and use the URL shown after deployment. All app assets use relative paths. No build step or dependencies are required.

Run the logic tests with Node.js 20 or newer.

```sh
node --test tests/logic.test.cjs
```
