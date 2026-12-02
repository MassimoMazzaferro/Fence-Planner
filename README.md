# Fence Planner

The agreed scope is in [PROJECT-BRIEF.md](PROJECT-BRIEF.md).

## Run locally

Run `npm ci`, then `npm start` with Node.js 24 or newer, then open http://127.0.0.1:5173.
Choose **Create an account** to register and open the planner. Usernames are case-insensitive.
Run `npm test` for the test suite.

Accounts and sessions are stored in `data/accounts.sqlite` by default. Set
`FENCE_DB_PATH` to use a different database file. For HTTPS behind a reverse
proxy, preserve the public Host header and set `FENCE_SECURE_COOKIE=1`.

## Drawing

- Each grid square represents 8 feet. Scroll to zoom around the cursor, or right-drag to pan.
- Left-drag from blank canvas to draw a run. The preview shows feet and inches near the cursor, snaps near horizontal or vertical, and stops at 250 feet. Release to add the run. Drags shorter than 1 foot are ignored.
- Start a new drag at an existing endpoint, or drag onto an existing post and release when the snap target is highlighted. The joined runs share one post. End it near the middle of a run to make a T. The crossing run splits at the junction, and all adjoining sections share one post.
- Press a run to select it, then drag to move it. Click its length to edit it, or choose **Delete run**.
- Editing length keeps the start fixed and moves the end along the run's direction. Post markers are generated from the drawing.

Select a run to change its chain-link height. The right sidebar shows its material quantities.
Click blank canvas to see whole-plan quantities again.

Click a free terminal post and choose **Add gate**, then pick a gate width. The gate
inherits the run’s height. Drag the gate to rotate it and its added terminal post
around the original post. The gate snaps straight outward or perpendicular to
the fence run on either side. Any runs joined to the added post follow it. Drag from
the added post to continue the fence.

## Saved plans

Choose **Save plan** to create a named snapshot of the current drawing, then use
**Open saved plan** to reopen it from your account. Opening a saved plan replaces
the current canvas. Save any changes before refreshing or signing out.
When an older plan's stored length differs from its drawing, the planner adjusts
that run's endpoint to match the saved measurement on the 8-foot grid.

Plan files are stored as `data/plans/<user-id>/<plan-id>.json` by default.
Set `FENCE_PLANS_PATH` to specify another directory. Each file has server-assigned
ownership and a versioned drawing with points, edges, and measured lengths in
inches. Plans also store each run’s height and fence type. New runs and older runs without a saved height default to 6 feet. Material quantities are calculated from the plan when viewed.

The server pairs an empty plans directory with the account database on first start.
It records the database's generated identifier in `.database-id` at the root of
the plans directory and refuses to start if the identifier differs from the one in
the database. Back up and restore the database and plans directory together,
including the marker. Use an empty plans directory when starting with a fresh database.

When upgrading a populated plans directory from a version without the marker,
first verify it belongs to the account database you are using. Then start once
with `FENCE_BIND_LEGACY_PLANS=1 npm start`. Remove that setting after the first
successful start. It cannot override an existing marker.

The signed-in API uses `POST /api/plans` with a JSON body of `{ "name": "...", "plan": {...} }`,
`GET /api/plans` for summaries, and `GET /api/plans/:id` for a full plan. Use `GET /api/plans/:id/pdf` to download
a saved plan you own. Plans that cannot fit readably on one drawing page return
HTTP 422 with a layout warning.

## Code layout

- `src/app.js` handles canvas interactions, renders the drawing, and saves and opens plans.
- `src/geometry.js` defines grid scale, snapping, measurement, and endpoint resizing.
- `index.html` and `styles.css` provide the canvas, controls, and dialogs.

## Email a saved plan

Use **Email PDF** in the planner to send a saved plan you own to the configured
supplier. The local server submits the same PDF used for downloads to
[Resend](https://resend.com/docs/api-reference/emails/send-email) over HTTPS.

Copy `.env.example` to `.env` and set these server-side variables.

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend API key with sending access |
| `FENCE_EMAIL_FROM` | Sender email address on a [verified Resend domain](https://resend.com/docs/dashboard/domains/introduction) |
| `FENCE_SUPPLIER_EMAIL` | The supplier's email address |

Start the app with `node --env-file=.env server.js`, or supply the variables in
the server process environment. Downloads work independently of email setup.

`POST /api/plans/:id/email` takes no request body. It returns HTTP 202 once Resend
accepts the message for delivery. Missing configuration returns 503, a drawing
that cannot fit readably returns 422, and an unconfirmed send returns 502.
