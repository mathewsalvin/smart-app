# Smart Customer Support

A triage workspace for support teams. It ranks tickets by a transparent priority score, flags incident clusters, and has a chat that answers questions only from the live database.

- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Lucide icons
- **Backend:** Express, TypeScript (run with `tsx`), SQLite via `better-sqlite3`

## Run it

Requires Node 18 or later.

```bash
npm install
npm run dev
```

- App: http://localhost:5173 (Vite proxies `/api` to the API)
- API: http://localhost:3001

On first start the server creates `support.db` and seeds 6 customers, 4 employees and 24 tickets. Delete `support.db` to reset the demo data.

## AI chat (optional)

The chat works with no configuration, using a built-in deterministic query parser. To use a model instead:

```bash
cp .env.example .env
# set ANTHROPIC_API_KEY or OPENAI_API_KEY
```

The model can only call a validated `search_tickets` tool against SQLite. If both keys are set, Anthropic is used. If the model call fails, the server falls back to the parser. Optional overrides are `ANTHROPIC_MODEL` and `OPENAI_MODEL`.

## Sign in

The app opens on a login page. Click a demo card for one-click access, or type credentials. Every seeded employee has the password `demo123`:

| Role | Email |
| --- | --- |
| Support Agent | `priya.nair@thoughtline.example` (also Marcus Chen, Sofia Alvarez) |
| Team Lead | `jordan.blake@thoughtline.example` |

An existing `support.db` is upgraded automatically on start (new columns are added and existing users get an email and the demo password).

## What to try

- Sign out and back in as the Team Lead to see the whole-team view. Only a Team Lead can **Resolve All** on an incident or use **Smart Auto-Assign**.
- Click **Escalate All** or **Resolve All** on the red banner to act on every ticket in the incident with one note.
- As the Team Lead, click **Smart Auto-Assign** to spread unassigned tickets across agents by workload. Agents don't see it.
- Open **New Request** and type a title like "SSO login timing out": similar existing tickets appear before you submit. Open any ticket to see its own "Possible duplicates".
- Set a ticket to *Waiting on customer*: its SLA badge becomes **SLA Paused** and resumes when you reopen it.
- Click **Filter Cluster** on the red banner to isolate the SSO incident.
- Hover or click a score badge to see the exact scoring math.
- Open a ticket for a recommended next action and draft reply, and use the status, claim, escalate and note controls.
- **+ New Request** shows the score and SLA recalculating as you change the fields.
- **Ask AI**: try "Which requests are urgent right now?", then click any `[SUP-XXXX]` link in the answer.
- **System Design & Q&A** shows `DESIGN.md`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API and Vite dev server together |
| `npm run build` | Type-checks client and server, then builds the frontend to `dist/` |
| `npm run typecheck` | Type-checks only |
| `npm start` | Runs the API only |

## Layout

```
server/   index.ts (routes) · db.ts (schema) · seed.ts · priority.ts (scoring)
          queries.ts (all SQL) · chat.ts (parser) · llm.ts (tool-calling) · recommend.ts
shared/   types.ts, shared by client and server
src/      App.tsx and components/
DESIGN.md architecture and decisions
```
