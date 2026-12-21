# Deploying to Unraid

## How the pipeline works

```
 Dev (DevDock)                 GitHub                           Unraid
 ─────────────                 ──────                           ──────
 change code, test   ──push──▶ Actions: "Docker image"  ──────▶ Docker tab → Check for Updates
 on the dev tunnel   to main   builds the image and pushes      → apply update
                               ghcr.io/doubleampersand/          (container restarts on the new
                               budget-buddy:latest + :sha-xxxxxxx   image; your data stays in /data)
```

- **Every push to `main` publishes a new image** tagged `latest` and `sha-<commit>`.
  A build takes a few minutes; watch it under the repo's **Actions** tab.
- **Pull requests build without publishing**, so a broken build shows up before it
  reaches `main`.
- **Tagging a release** (`git tag v1.2.0 && git push --tags`) also publishes `:1.2.0`
  and `:1.2`, if you'd rather run Unraid on named versions than on `latest`.
- Markdown-only and `unraid/` changes don't trigger a build.

The image contains only the app. No household data is in the code or the image:
each install starts empty and is set up in the browser. The image follows the
repository's visibility. While it's private, the server needs a login to pull it
(step 1). Once it's public, skip step 1.

## What's in the image

One container serves both the API and the web app on port **3000**. On every start, the container:

1. backs up the database to `/data/backups/` (keeps the last 10, named with the commit),
2. updates the database schema to match the new code. If a change would **delete
   data**, it stops instead and leaves your database as it was,
3. starts the server as `nobody:users` (99:100), the Unraid default.

## One-time setup on Unraid

### 1. Let Unraid pull the image (private images only)

1. On GitHub: **Settings → Developer settings → Personal access tokens → Tokens (classic)
   → Generate new token**. Tick **only** `read:packages`. No expiry, or a long one.
2. In the Unraid terminal:

   ```sh
   echo 'ghp_YOUR_TOKEN' | docker login ghcr.io -u DoubleAmperSand --password-stdin
   ```

3. Unraid keeps `/root` in RAM, so that login is lost on reboot. To make it permanent,
   copy it to the flash drive and restore it at boot:

   ```sh
   cp /root/.docker/config.json /boot/config/ghcr-auth.json
   cat >> /boot/config/go <<'EOF'
   mkdir -p /root/.docker && cp /boot/config/ghcr-auth.json /root/.docker/config.json
   EOF
   ```

   The flash drive then holds a token that can only *read* your packages. That's an
   acceptable trade-off, but don't give this token any other scopes.

### 2. Add the template

Copy `unraid/budget-buddy.xml` from this repo to the server as
`/boot/config/plugins/dockerMan/templates-user/my-budget-buddy.xml`, then
**Docker → Add Container → Template → budget-buddy**.

Fill in:

| Field | What to put |
|---|---|
| **BETTER_AUTH_SECRET** | output of `openssl rand -hex 32`. Generate once and keep it. |
| **App URL** / **Frontend URL** | the exact address you'll open, e.g. `http://192.168.1.10:3000`. Sign-in is refused from any other address. |
| **Data** | leave as `/mnt/user/appdata/budget-buddy` and include it in your backups. |
| Passkey domain | leave blank for plain LAN use (see HTTPS below). |

### 3. First start: setup code and wizard

1. Start the container and open its **log** (Docker tab → click the icon → Logs).
   On an empty database it prints a box with a **setup code** such as `K7QM-3XRA`.
2. Open the app. It asks for the setup code, then your name, email and a password.
   That becomes the owner account. The code is what stops anyone else who can reach
   the URL from claiming the app first. A new code is printed on every restart until
   the first account exists.
3. The setup wizard then walks through the household name, your accounts, connecting
   your bank through Akahu (or importing statement files) and a starter budget.
4. To give someone else in the household a login, go to **Settings → Household → Add a person**.

**Moving an existing install instead:** before the first start, copy its database to
`/mnt/user/appdata/budget-buddy/budget.db`. Logins, the bank connection, accounts, rules
and history all come with it, and the wizard is skipped. If the old copy keeps running,
turn off its daily sync (Settings → Import → Akahu), or both will import from the bank.

## Installing on Mesa

`mesa-template.yaml` in the repo root is a Mesa app template with the same settings
as the Unraid template. Add it to Mesa, install **Budget Buddy**, fill in the Auth secret and
the App/Frontend URL, then follow "First start" above. It's a single container,
so there's no database to install first.

## HTTPS: passkeys and "Add to Home Screen"

Browsers only allow **passkeys** and **installing the app on your phone** over
HTTPS on a real domain. On plain `http://192.168.x.x:3000`, password sign-in works
and everything else works too, but those two features won't.

To get them, put the container behind your reverse proxy (SWAG / Nginx Proxy Manager /
Cloudflare Tunnel) and set:

- App URL and Frontend URL → `https://budget.yourdomain`
- Passkey domain (RP_ID) → `budget.yourdomain`

Passkeys are tied to their domain. A passkey made on one domain doesn't work
on another, so after moving domains, sign in with your password and add a new
passkey under Settings → Security.

## Day to day

1. Make changes on dev and check them on the dev tunnel.
2. Commit and push to `main`.
3. Wait for the green tick under **Actions**.
4. On Unraid: **Docker → Check for Updates → apply update** on *budget-buddy*.
   To skip this step, the *Auto Update Applications* plugin (Community Apps) can apply updates on a schedule.

The container log's first line shows which commit is running:
`Budget Manager 32ea76b starting`.

## Rolling back

- **Code:** edit the container and change the repository to a previous tag, such as
  `ghcr.io/doubleampersand/budget-buddy:sha-32ea76b`. Every published commit is listed
  under the repo's **Packages**.
- **Data:** stop the container, copy the backup you want from
  `/mnt/user/appdata/budget-buddy/backups/` over `budget.db`, then start it with the
  image version that matches that backup. The commit is in the backup's filename.
