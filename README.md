# Hunter System v1.1 Final Edition

A browser-based practice tracker with exact XP, levels, ranks, and 200 titles. Progress continues past 10,000 hours.

Individual skills and Overall Hunter both earn 500 XP per hour. Each skill level takes 2,000 XP (4 hours), and each Overall Hunter level takes 10,000 XP (20 hours) across eligible skills.

Ranks and titles unlock based on practice time. Both progression tracks start with **Unawakened** at 0 minutes and unlock a new title every 50 hours through **Eternal Monarch**, the 200th title, at 9,950 hours. Title unlocks are independent of level and XP.

## Use the dashboard

- Add a skill or load the optional starter skills. The three quick-log buttons default to 15, 30, and 60 minutes. In **Settings → Quick-Log Presets**, choose three distinct durations from 1–120 minutes or reset the defaults. **Custom** still accepts any whole duration in that range. **Undo** reverses the last log for a skill once, even after reloading. **Manage** lets you rename, pin, reorder, or delete a skill. Use **Search skills** to filter by name, or press `/` to focus it.
- Each skill shows today's recorded duration and its last known practice date. **Compact Cards** reduces card spacing. Toggle **Ultra-Compact List** beside **Search skills** or in Settings. Each row shows the skill name, rank, level, progress to the next level, and one quick-log button. Logging practice shows the XP earned in that row. Set **Ultra-Compact button minutes** in Settings to any whole duration from 1–120. It defaults to 15 minutes, applies to every row, and stays on this device until changed. Switch the list off to access **Custom**, **Undo**, **Manage**, and the three regular presets. The control in **Status** collapses the Hunter profile to its name, level, rank, and XP.
- **Daily Quest** shows the last seven local calendar days and gives the full completion percentage and excess time once the goal is reached. The default target is 120 minutes. Optional **Haptic Feedback** runs on eligible logs independently of sound. It starts off and is unavailable in browsers without vibration support.
- Open **Hunter archives → Hunter Records** or use **Calendar** beside the seven-day strip. Hunter Calendar shows 365 days of recorded practice, with an Overall Hunter view and a filter for each registered skill. Select a day for its Daily Battle Report. Tab into the calendar and use the arrow keys to move between days. **Mastery Breakdown** shows each eligible skill’s share of Overall Hunter practice alongside the existing radar chart.

## Offline use and installation

Open the app online at its normal `/hunter-leveler/` address and allow the first asset download to finish. The browser’s install or Add to Home Screen action is optional. The installed app and the regular page support offline reopening, logging, Undo and local saves in a browser that supports service workers. The first visit needs a connection. Private browsing and browser data eviction can limit offline availability.

The worker caches an explicit list of integrity-checked application files. GitHub responses, credentials, backups and private media stay outside that cache. Finish any open action, close all Hunter tabs and installed windows, then reopen to use a waiting update. A failed installation leaves the previous shell active. Automatic sync resumes on reconnect or foreground entry. Manual mode uses **Sync Now**.

## Skills and Hunter Archives

- **Archive Skill** hides the card and preserves the skill’s totals, pin, order, history and last Undo. Use **Hunter Archives → Archived Skills** to restore it. Eligible archived skills still count toward Overall Hunter.
- Ordinary skills start with **Include in Overall Hunter** enabled. Select **Special skill** during creation or change contribution in **Manage**. Review the resulting overall totals before confirming a change. All recorded minutes count toward the individual skill. Daily Quest uses each log’s eligibility when it was recorded, including for Undo. The calendar retains all practice.
- Set an optional whole-hour **Personal goal** in Manage. Clear the hours to remove it. Logging across the target can earn the skill’s first goal date. Setting a goal below progress already earned simply updates the displayed percentage.
- **+1 Breakthrough** and **Undo Breakthrough** count independently achieved outcomes. These controls are independent of XP and time logging.
- Skills and Overall Hunter earn one geometric **Mastery Seal** per 1,000 hours, up to ten. Manage and Mastery Breakdown show the seals. Overall Hunter uses eligible minutes.
- **Hunter Archives → Hunter Journey** lists first dated overall rank, title and seal unlocks, plus the first genuine goal completion for each registered skill. It starts recording with v1.1. Imports, goal edits and eligibility changes create no dates. Undo can remove a crossing attributable to the reversed log. A rename follows the skill ID. After permanent deletion, its dated goal and calendar entries use the label **Deleted skill**. Overall achievements retain their dates.

## How historical activity is reported

v1.0 records retain their original daily totals and any skill minutes verified by dated Undo information. The rest appears as **Unattributed practice**. Skill filters mark days with missing attribution, and a skill with lifetime minutes but no dated activity shows **Unknown** for Last Practiced. Renames carry through to historical reports. Deleting a skill removes its lifetime minutes from Overall Hunter and leaves its dated contributions under **Deleted skill** in reports.

The report uses the target last recorded for the selected date when logging practice or setting that day's goal. Older dates with no recorded target show **Unknown**. The calendar uses a 120-minute intensity scale for those dates. Goal changes apply to the current day's display. The original once-per-day celebration rule still applies.

## Backups and privacy

| Transfer | Data carried |
| --- | --- |
| **Save Code** or **Export JSON** | v0.1-compatible progress, including skill IDs, names, exact minutes, last undoable logs, and sound on/off |
| **Export full backup** | Progress plus daily totals, recorded per-skill activity, historical targets, daily undo dates, celebration history, pins, order, archive status, contribution eligibility, goals, breakthroughs, dated achievements and portable preferences |

**Import JSON** accepts v0.1 progress JSON and Full v1, v2 and v3 backups. Review and confirm the replacement before importing. Restoring a v0.1 Save Code or JSON replaces progress and clears daily history, pins, and ordering. It keeps this device's current preferences. Legacy Undo can still reverse the latest lifetime log. Back up before clearing browser data, moving devices, or editing the same save in the old app.

**Last backup** is device-local. It records a successful Save Code clipboard write or a browser download request for either JSON export. A requested download may still be discarded by the browser or user. The timestamp stays outside portable backups.

**Settings → Private media** accepts MP3/WAV files for XP Gain, Level Up, Rank Up, HUD Click, Daily Quest, New Title, and Monarch, plus a PNG/JPEG/WebP Hunter emblem. Preview, replace, or remove custom sound files from the same section. The files stay in this browser's IndexedDB and every backup excludes them. Practice and preferences live in local storage. The app has no accounts, backend, or analytics. It contacts GitHub only when you use optional Gist sync. Orbitron, Rajdhani, and Share Tech Mono ship with their SIL Open Font Licenses and have system fallbacks.

### Optional Private GitHub Gist Sync

1. In GitHub, create a fine-grained personal access token with **Account permissions → Gists → Read and write**.
2. Open **Backup → Cloud Sync (GitHub Gist)**, enter the token, and select **Create Private Gist & Connect**. GitHub calls this a *secret Gist*. Anyone with its URL can read it, so keep the ID and URL private.
3. On another device, enter a token with access to that Gist and paste its ID or URL. Select **Connect & Sync**. If both copies have data, export a full backup first and choose which copy to keep.

Sync reads Full v2 or v3 and uploads Full v3, including skills, preferences, and calendar history. Private media, sync credentials, and device-only settings stay in the browser. **Auto-sync on changes** starts enabled. Turn it off to sync only with **Sync Now**. **Disconnect** clears the connection on this device and keeps both saves.

The supported cloud file size is **4 MiB of UTF-8 JSON**. This application limit leaves room for the measured 20-year fixture while bounding download memory and local write costs. GitHub may return only an inline preview. The app reads the complete revision-specific raw file, checks its identity, size and format, then rechecks the cloud head before replacement. Oversized or unreadable files leave both copies available. Export the local full backup and download the remote file from the Gist to review them independently.

The indicator on Backup reports the sync state. Conflicts require a choice of one complete copy. Independent cumulative totals cannot be added safely. GitHub’s Gist API checks and uploads are separate operations. Simultaneous writes can create overlapping revisions. Review Gist Revisions before resolving an overlap. Secret Gists are readable by anyone with the URL. Keep the token on trusted devices.

### Existing devices

1. On each device, export a **full backup**. Finish any pending v1.0.3 sync and resolve differences while both devices still run the same version. Pause automatic sync during the transition.
2. Close old tabs and installed windows. Open v1.1 online on the device with the reviewed copy first. Check its skills, totals and calendar. Keep its existing Gist ID and token.
3. Open v1.1 on the other device before resuming edits or sync there. Verify both devices display **v1.1 Final Edition**, then sync and re-enable automatic sync as desired. A v1.0.3 client rejects Full v3 during ordinary cloud sync. Running the old application against newly written local storage is unsupported.
4. Legacy JSON and UTF-8 Save Codes still carry the v0.1 core. Only a full backup carries the new metadata and calendar history. Existing Full v1/v2 files and local envelopes load with their original Undo information. Missing dates stay unknown. Opening older data alone does not rewrite it.

### Storage and recovery

**Backup → Device storage** shows browser persistence status. Where supported, request persistent storage there. A browser can deny the request, and users can still manually clear persistent storage. Keep independent full backups outside the browser.

A destructive import, reset, skill deletion or cloud replacement of meaningful progress first protects a validated full progress snapshot in a separate IndexedDB database. **Restore Previous Save** shows the date, reason and totals for the one device-local checkpoint. Confirming restoration preserves the displaced save as the next checkpoint. Connected sync requires explicit resolution afterward. Normal logging and uploads leave the checkpoint alone. If checkpoint creation fails, keep the current data, export a full backup and free storage before retrying. An unreadable local snapshot cannot be checkpointed. Preserve its raw storage for recovery. Media and credentials are excluded.

The local activity envelope stores repeated skill IDs once and packs dates into month blocks. During a core change, both previous and proposed slots must fit alongside core progress and other origin data. Disk quotas, private mode, other projects sharing the origin and user history all affect capacity. A quota error preserves the last committed save. The 20-year fixture is a measurement of a specific workload, not a device lifetime guarantee.

## Run and deploy

Serve the repository root with a static file server. For local development, run `python3 -m http.server 3000` and open `http://localhost:3000`.

In GitHub **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/ (root)**, and use the URL shown after deployment. All app assets use relative paths. No build step or dependencies are required.

Run the logic tests with Node.js 20 or newer.

```sh
node --test tests/logic.test.cjs tests/final.test.cjs
node tests/longevity.cjs
```

After changing a cached asset, run `node tools/refresh-shell.cjs` and commit the refreshed integrity pins with the release. Add any new offline resources to the explicit allowlist in `sw.js` first. The published files run as checked in.
