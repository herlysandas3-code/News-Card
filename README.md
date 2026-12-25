# NewsForge Studio

An online broadcast news video editor for news channels. Import footage, add channel branding and overlays, then export finished bulletins as video files.

## Features

- **Multitenant workspaces** – every channel signs up into its own workspace. Projects, uploads, exports, invoices and team members are private to that workspace.
- **Team accounts** – owners add editors with a temporary password. Owners manage branding, billing and team; editors edit and export.
- **Subscriptions** – Starter, Creator and Network plans with limits on projects, exports per month, resolution, render length, team seats and watermark. Monthly and yearly billing, cancel and resume.
- **Super admin panel** – platform stats, workspace list with search, manage any workspace (plan, status, cycle, trial extension, suspend, delete) and edit plan pricing and limits.
- **Channel logo** – text monogram or uploaded image, position, size, show/hide name, and effects: cube, rounded, glow, pulse, orbit or none.
- **Video import** – MP4, WebM, MOV or M4V upload with trim in/out, fit mode and volume.
- **Scrolling ticker** – custom text, label, colors, text size, top/bottom position, left/right direction and scroll speed.
- **Intro and outro cards** – custom title, subtitle, colors, duration and enable/disable.
- **Lower third** – kicker from the channel name, title, subtitle, colors, left/right position, start time and duration.
- **Advertising GIF** – upload a GIF, position it, set width, opacity, start time and duration.
- **Automated clock** – time zone comes from the visitor's IP address (falls back to the device time zone), with 12/24-hour format, seconds, date and corner position.
- **Export** – MP4, MKV, AVI, MOV, WebM and animated GIF, with custom width and height, aspect presets, frame rate and quality. A live server-side render shows progress and keeps a download history.

## Run

Requirements: Node.js 22+ (uses the built-in `node:sqlite`) and `ffmpeg`/`ffprobe` on the PATH.

```bash
npm install
npm run build
npm start        # serves the app and API on http://localhost:3000
```

For development with hot reload, run the API and Vite in two terminals:

```bash
PORT=8787 npm run dev:server   # API on port 8787 (the default Vite proxy target)
npm run dev                    # Vite on port 3000, proxying /api and /uploads
```

Set `VITE_API_TARGET` to point the Vite proxy at a different API address.

Optional environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for the server |
| `DATA_DIR` | `./data` | SQLite database, uploads, exports and work files |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `ffmpeg` / `ffprobe` | Binary paths |
| `SESSION_SECRET` | generated in `data/.session_secret` | HMAC key for session tokens |

On first start the server creates `data/newsforge.sqlite`, seeds the plans and demo data, and generates a short demo clip and an animated ad GIF in `data/uploads/demo`.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Workspace owner (Metro News 24, Creator) | `demo@newsforge.app` | `Demo@12345` |
| Editor (Metro News 24) | `producer@newsforge.app` | `Demo@12345` |
| Super admin | `admin@newsforge.app` | `Admin@12345` |

Other seeded workspaces (`editor@coastaldaily.test`, `hello@citypulse.test`, `newsroom@globaldesk.test`, `harbor-report@news.test`, `summit-news-live@news.test`) use the password `Demo@12345`. The sign-in page has one-click buttons for the main demo accounts.

## Notes and limits

- **Billing is a demo.** Plans, limits, invoices and cancellation are real records in the database, but checkout uses a pre-filled demo card and never contacts a payment network. Connect a payment provider before taking real money.
- **Clock time zone** uses the public IP lookup from `ipapi.co`. On private networks, or if the lookup fails, it falls back to the device time zone and then the server time zone.
- **Uploads** are stored on local disk under `data/uploads`. This is a single-server setup; use object storage for multi-instance deployments.
- **Rendering** runs FFmpeg on the server. GIF exports use a two-pass palette build to keep memory use low.
- The built-in demo footage is generated at startup; replace it by importing your own video.
