# News Card Studio — MVP

A Lovable-ready React + TypeScript + Supabase starter for a configurable Bangla news-card editor.

## Included
- Responsive dark editor shell
- Six editable starter templates based on the uploaded news-card reference
- Fabric.js canvas with selectable text and shapes
- Headline, subheadline, channel name, date/source and accent color controls
- Upload photo and logo, add text, rectangles and photo placeholders
- PNG export (2×)
- Undo/redo, layer list, local draft save
- Optional Supabase magic-link authentication and per-user cloud design storage
- Supabase RLS schema for multi-user isolation
- Uploaded `সত্যের প্রহর` logo and sample reference image in `public/assets`

## Run locally
1. Install Node.js 20+.
2. Copy `.env.example` to `.env` and add your Supabase URL and anon key.
3. Install and run:
   ```bash
   npm install
   npm run dev
   ```
4. Open the local Vite URL.

The app runs in demo mode without Supabase credentials. Local drafts are stored in the current browser.

## Supabase setup
1. Create a Supabase project.
2. Open SQL Editor and run `supabase/schema.sql`.
3. Enable Email OTP / magic-link sign-in in Authentication settings.
4. Add the project URL and anon key to `.env`.
5. Add your deployed app URL to Supabase Authentication → URL Configuration.

Never put a Supabase service-role key in the frontend. Only use the anon/publishable key.

## Open in Lovable
Create a new Lovable project, import this GitHub repository, and add the two `VITE_SUPABASE_*` environment variables. Connect the same Supabase project. The SQL in `supabase/schema.sql` sets up the user-owned designs table and storage bucket policies.

## MVP limitations / next build items
- The canvas editor currently uses a fixed 540×675 working surface; the format selector is a UI choice and needs true per-format canvas resizing.
- Image uploads are inserted into the canvas as embedded data URLs for the MVP. Move uploads to Supabase Storage for production and store asset paths in design JSON.
- Add template CRUD, reusable brand kits, autosave, keyboard shortcuts, image crop controls, font uploads, team workspaces, billing and audit logs before commercial SaaS launch.
- Add a server-side export/render service if consistent cross-browser production exports are required.
