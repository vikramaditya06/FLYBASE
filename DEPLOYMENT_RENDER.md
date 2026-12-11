# Deploy FieldOps to Render

This is the simplest public deployment path for this project. The repository includes a `render.yaml` Blueprint, so Render can configure the service, health check, environment variables, and SQLite disk.

## Before you start

- A GitHub account.
- A Render account.
- The project extracted so that `package.json` and `render.yaml` are at the repository root.
- A paid Render web-service plan for the persistent disk. This app stores its data in SQLite; a free service has ephemeral storage and can lose incident records after restart or redeploy.

## 1. Extract the project (Windows PowerShell)

If the ZIP is in Downloads:

```powershell
Expand-Archive -Path "$HOME\Downloads\FieldOps_FlytBase_Project.zip" -DestinationPath "$HOME\Downloads\FieldOps" -Force
cd "$HOME\Downloads\FieldOps\flytbase-live-incident"
```

Confirm that the root contains `package.json`, `render.yaml`, `server`, `client`, and `shared`:

```powershell
Get-ChildItem
```

## 2. Push the project to GitHub

Create an empty **private** repository on GitHub, for example `fieldops-live-incident`. Do not add a README or license in the GitHub creation form because the project already has its files. Then run (replace the URL with your repository URL):

```powershell
git init
git add .
git commit -m "Initial FieldOps incident response project"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/fieldops-live-incident.git
git push -u origin main
```

The `.gitignore` excludes `.env`, SQLite runtime data, build output, and `node_modules`. Never commit real invite/session tokens, secrets, or incident data.

## 3. Create the Render Blueprint

1. Sign in at <https://dashboard.render.com>.
2. Choose **New → Blueprint**.
3. Connect GitHub and select the private repository you just pushed.
4. Render detects `render.yaml`. It creates one Node web service in the Singapore region, builds the Vite frontend, serves it through Express, and attaches a disk at `/var/data`.
5. When asked for `CORS_ORIGINS`, enter the exact origin of the deployed service, e.g. `https://fieldops-live-incident-response.onrender.com` (no trailing slash). If Render gives the service a different hostname, use that actual hostname instead.
6. Confirm the paid compute/disk resources and create the Blueprint.

The Blueprint configures:

- Build: `npm install && npm run build`
- Start: `npm start`
- Health check: `/api/health`
- Database file: `/var/data/incident.db` on the persistent disk
- `NODE_ENV=production`
- A generated `SIMULATOR_API_KEY` for optional external simulator ingestion

Render's persistent disks are available on paid web services; without the disk, local filesystem data is ephemeral. The app uses Socket.IO, and Render web services support inbound WebSocket connections. Read: <https://render.com/docs/web-services>, <https://render.com/docs/websocket>, <https://render.com/docs/disks>, and <https://render.com/docs/blueprint-spec>.

## 4. Verify the deployment

After Render shows the service as Live:

1. Open the service URL.
2. Open `<your-service-url>/api/health`; the response should contain `ok: true`.
3. Create a test incident in one browser.
4. Copy the invitation link and join in another browser or private window.
5. Test shared participant presence, annotations, messages, drone telemetry and incident closure.
6. Confirm the participant can no longer use live access after closure and that reviewer access is read-only.

Check the Render service's **Events** and **Logs** pages if deployment fails.

## 5. Deploy future changes

Commit and push to the connected GitHub branch. Render will build and deploy the new commit. Because this service has a persistent disk, deployments may involve downtime; do not treat this as a high-availability production service.

## Important limitations

This is an assignment prototype, not a certified emergency-response product. It does not control real drones, authenticate official responder identity, or provide production-grade disaster recovery, high availability, or security review. Do not use it to direct real emergencies or store real sensitive incident information.
