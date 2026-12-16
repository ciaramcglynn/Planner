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
2. Follow the six steps shown under **Sync with Dropbox**. They walk you through making a free "app" on dropbox.com/developers. It only takes a few clicks. The planner shows you the exact Redirect URI to paste, so copy it from there. Don't skip the step that sets **Allow public clients (Implicit Grant & PKCE)** to **Allow**, or Dropbox will refuse to connect.
3. Paste the **App key** into the box and click **Connect Dropbox**. Sign in on Dropbox's page and click **Allow**.
4. On your other computer, open the same link, go to the gear, paste the same App key and click **Connect Dropbox** again.

Your data is saved as one file, `planner-data.json`, in `Dropbox/Apps/<the app name you chose>/`.

## Connect Google Calendar (one time, about 10 minutes)

This shows your PSU and personal calendars on the week grid. It's view only: the planner never changes anything in Google Calendar.

1. Open the planner, click the **gear**, and open **One-time setup** under **Google Calendar**. It lists six steps with links. In short:
   - Make a free Google Cloud project named `Planner` (sign in with your **personal** Google account).
   - Turn on the **Google Calendar API**.
   - In **Google Auth Platform**, click **Get started**, choose **External**, and add **both** your personal Gmail and your PSU email as **Test users**.
   - Create a **Web application** client. Under **Authorized JavaScript origins**, add `https://ciaramcglynn.github.io` (no `/Planner`, no slash at the end).
   - Copy the **Client ID** and paste it into the planner, then click **Save**.
2. Click **+ Add Google account** and sign in with your PSU account. Google will warn that the app isn't verified. That's expected for a personal app, so click **Continue**.
3. Click **+ Add Google account** again for your personal account.
4. Tick the calendars you want to see.

Good to know:
- Google asks you to confirm about once an hour. When it does, a **Refresh** button appears above the calendar. One click and you're back. Your last-loaded events stay visible in the meantime.
- On your other computer, click **Refresh** once for each account.
- If PSU's Google settings block outside apps, signing in with your PSU account will say "access blocked" or that your admin needs to approve it. If that happens, tell Claude, and there's a workaround using the calendar's private address.

## Updating the app later

When I send you new files, go to your repository, click **Add file → Upload files**, drag in the new files and click **Commit changes**. Files with the same name get replaced. Your data isn't touched, because it lives in Dropbox and your browser, not in GitHub.

## Good to know

- **Light and dark mode** follow your computer's setting.
- **Backups:** the gear page has **Download backup**, which saves everything to one file. That's worth doing now and then.
- **Without Dropbox,** the planner still works, but data stays only in the browser you used.
