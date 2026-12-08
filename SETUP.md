# Ink Updates: setup from your phone (no PC)

Your phone gets a "Latest updates" app, and a free GitHub robot checks MangaDex for new chapters every few minutes, even when your phone is off. You get a notification for the titles you ring the bell on.

You need: a free GitHub account, the free **ntfy** app, and about 15 minutes. Use Chrome and, if a page looks cramped, the menu → "Desktop site".

## 1. Make the repository
1. Sign up at github.com (free) and sign in.
2. Tap **+** → **New repository**. Name it `ink-updates`, choose **Public** (needed for the free website), tick "Add a README", then **Create repository**.
   Note: because it is public, the list of titles in `library.json` can be seen by anyone who finds the repo.

## 2. Upload the files
1. In the repo tap **Add file** → **Upload files**.
2. Select these 7 files from your phone: `index.html`, `check.mjs`, `library.json`, `manifest.webmanifest`, `sw.js`, `icon-192.png`, `icon-512.png`. Tap **Commit changes**.
3. Tap **Add file** → **Create new file**. In the name box type `.github/workflows/check.yml` (typing the slashes makes the folders). Open `check.yml` from the download, copy everything, paste it into the big box, then **Commit changes**.

## 3. Turn on the website
Repo **Settings** → **Pages** → Source: **Deploy from a branch** → Branch **main**, folder **/ (root)** → **Save**. After a minute the page shows your address: `https://YOURNAME.github.io/ink-updates/`.

## 4. Pick your secret notification topic
1. Make up a long random name, like `inkupdates-k8x2m9q4w7zr` (letters and numbers only). Anyone who knows it could read your alerts, so keep it private.
2. Repo **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Name: `NTFY_TOPIC`. Value: your topic. Save.
3. Repo **Settings** → **Actions** → **General** → **Workflow permissions** → choose **Read and write permissions** → Save.
4. Install **ntfy** on your phone, tap **+**, enter the same topic, and subscribe.

## 5. Make a token for the app
Profile picture → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
- Repository access: **Only select repositories** → `ink-updates`.
- Permissions → Repository permissions → **Contents: Read and write**.
- Generate, then copy the token (starts with `github_pat_`). You see it only once.

## 6. Start the checker
Repo **Actions** tab → if asked, enable workflows → **Check chapters** → **Run workflow**. It matches about 120 titles per run on MangaDex, so a library of ~1,250 titles takes about 10 runs (a few hours). Titles show up in the app as they match.

## 7. Open the app
Open your Pages address in Chrome, enter `YOURNAME/ink-updates` and your token, tap **Connect**. Then Chrome menu → **Install app** (or Add to Home screen).

Tap the bell on any title you want alerts for. Alerts only come for chapters newer than the last one the robot already knows.

## Good to know
- GitHub's timer is best-effort: checks usually run every 10 to 30 minutes, sometimes later.
- Titles that aren't found automatically show "Not found on MangaDex". Paste the MangaDex link of the right series on the card and Save.
- English chapters only.
- If the robot sees no activity for 60 days GitHub may pause it. The robot's own saves normally count as activity; if it stops, open Actions and re-enable it.
- Lost or expired token: create a new one and use Alerts → Sign out / change token.
