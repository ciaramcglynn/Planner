# Planner

Ciara's personal week planner and time tracker. It runs in any web browser. Your data stays in your browser and, once you connect it, in your own Dropbox. Nothing about your projects or time is stored in this GitHub repository.

## Put it online (one time, about 10 minutes)

1. **Make a repository.** On github.com, click the **+** at the top right, then **New repository**.
   - Name it `planner`.
   - Choose **Public**. (Free GitHub Pages needs a public repository. Only the app's code is public, never your data.)
   - Click **Create repository**.
2. **Upload the files.** On the new repository's page, click the **uploading an existing file** link (or **Add file → Upload files**).
   - Unzip the folder I sent you, then drag **all the files inside it** into the upload box: `index.html`, `app.js`, `sync.js`, `styles.css`, `dog-sit.png`, `dog-run.webp` and this `README.md`.
   - Drag the files themselves, not the folder that holds them.
   - Click **Commit changes**.
3. **Turn on GitHub Pages.** In the repository, go to **Settings → Pages**.
   - Under **Build and deployment**, set **Source** to **Deploy from a branch**.
   - Set **Branch** to `main` and the folder to `/ (root)`, then click **Save**.
   - Wait a minute or two, then refresh the page. A link appears at the top, like `https://YOUR-USERNAME.github.io/planner/`.
4. **Bookmark that link** on your work and home computers.

## Connect Dropbox (one time, about 5 minutes)

This keeps your work and home computers in sync.

1. Open your planner link and click the **gear** at the top right.
2. Follow the five steps shown under **Sync with Dropbox**. They walk you through making a free "app" on dropbox.com/developers. It only takes a few clicks. The planner shows you the exact Redirect URI to paste, so copy it from there.
3. Paste the **App key** into the box and click **Connect Dropbox**. Sign in on Dropbox's page and click **Allow**.
4. On your other computer, open the same link, go to the gear, paste the same App key and click **Connect Dropbox** again.

Your data is saved as one file, `planner-data.json`, in `Dropbox/Apps/<the app name you chose>/`.

## Updating the app later

When I send you new files, go to your repository, click **Add file → Upload files**, drag in the new files and click **Commit changes**. Files with the same name get replaced. Your data isn't touched, because it lives in Dropbox and your browser, not in GitHub.

## Good to know

- **Light and dark mode** follow your computer's setting.
- **Backups:** the gear page has **Download backup**, which saves everything to one file. That's worth doing now and then.
- **Without Dropbox,** the planner still works, but data stays only in the browser you used.
- **Google Calendar** will be added in the next version.
