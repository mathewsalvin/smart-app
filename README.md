# Thoughtline: Smart Customer Support

A triage workspace for an enterprise support team. It answers the question every agent asks at the start of the day: **"What should I handle first, and what is still unresolved?"**

It ranks every request with a transparent priority score, tracks each one until it is closed, groups related requests into incidents, and includes a chat where employees ask questions in plain English and get answers taken only from the live request data.

- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Lucide icons
- **Backend:** Express and TypeScript (run with `tsx`)
- **Database:** SQLite through `better-sqlite3`
- **Chat:** a built-in rule-based parser, with an optional LLM (Claude or OpenAI) that can only query the database through one validated tool

---

## 1. The problem and how I understood it

The brief describes a large company with a daily flood of complaints. Some are urgent, some can wait, and employees struggle to (a) decide what to do first and (b) keep track of what is still unresolved.

I broke that into four needs and built around them:

| Need | What I built |
|---|---|
| Decide what to handle first | A priority score (0-100) that sorts the queue, so the top row is the answer |
| Make urgent requests impossible to miss | Red pulsing badges, live SLA countdowns, a KPI strip and an incident banner |
| Never lose an unresolved request | A status lifecycle, an "Unresolved only" default view, stale-ticket detection and an append-only audit trail |
| Ask questions in plain English | A chat grounded in the database, with clickable citations and the exact query shown |

My guiding idea: **tell the employee what to do next, and show the working.** A suggestion that cannot be checked will not be trusted, so every score, answer and recommendation exposes how it was produced.

---

## 2. Features

### Triage and prioritisation
- **Priority score (0-100)** for every ticket, with the exact arithmetic one hover or click away.
- **Queue sorted by score**, ties broken by the earliest SLA deadline.
- **Live SLA countdowns** (`OVERDUE by 2h`, `1h 30m left`), red or amber as time runs out. The browser refreshes the clock every 15 seconds and the data every 30.
- **KPI strip:** four cards: Urgent (score 75+), SLA Breached / At Risk (under 6h), Total Unresolved, Stale (>48h waiting). The unassigned count shows as a badge on the Team Lead's Smart Auto-Assign button.
- **Next best ticket** tag on the agent's first open ticket.
- **Recommended next action and draft reply** in each ticket drawer.
- **Duplicate detection:** the New Request form shows similar existing tickets as you type, and each ticket drawer lists its own possible duplicates, with the shared terms behind each match. Matching is deterministic text similarity (TF-IDF cosine over title and description, with a small boost for the same customer), with no model call. 55%+ is labelled *Likely duplicate* and 35-54% *Possibly related*. Closed tickets are included, and it never blocks anything: the button just reads **Create anyway**.

### Tracking until closed
- **Status workflow:** Open, In Progress, Waiting on Customer, Escalated, Resolved, Closed.
- **"Unresolved only" is the default view**, so finished work never hides what is still open.
- **SLA clock pause:** while a ticket is Waiting on Customer the clock stops (the delay is not the team's fault) and resumes when work restarts, with the deadline pushed out by the paused time.
- **Stale detection:** a waiting ticket with no activity for 48 hours is counted and listed, so a quiet customer cannot make a ticket disappear.
- **Audit trail:** every create, status change, claim, escalation and note is logged with who and when. Database triggers block any update or delete on the history table.
- **Reopen:** a resolved or closed ticket can go back to Open.

### Incidents and team features
- **Incident cluster banner:** when 3 or more unresolved tickets share a root cause (for example "3 Enterprise clients reporting SSO Login Timeout"), a banner appears with **Filter Cluster**, **Escalate All** and **Resolve All**. One root-cause note is applied to every linked ticket in a single transaction.
- **Smart Auto-Assign (Team Lead only):** spreads unassigned tickets across agents by current workload.
- **Claim:** one click assigns the ticket to you and starts work.

### Chat ("Ask AI")
- Ask in plain English: *"Which requests are urgent right now?"*, *"What is still unresolved for Acme Global Corp?"*, *"What is stuck waiting on a customer?"*.
- Answers cite tickets as `[SUP-XXXX]`, and each citation opens the real ticket.
- Every answer shows **"Verified from live database • N tickets checked"** and a collapsible **Query Filter Used** panel.
- A header badge shows the mode: **Claude AI (Live)** or **Local Fallback Mode**.

### Access
- Login page with salted password hashes and server-side sessions.
- Two roles, **Support Agent** and **Team Lead**, each with its own default view.
- The acting user always comes from the session, never from the request body.

---

## 3. How it works

### Architecture

```
React UI (Vite)  ──/api──>  Express API  ──>  queries.ts  ──>  SQLite
                               │                  ▲
                               ├── priority.ts    │  one place where every
                               ├── recommend.ts   │  filter becomes SQL
                               ├── chat.ts  ──────┘
                               └── llm.ts (optional LLM, one tool: search_tickets)
```

All SQL lives in `server/queries.ts`. The queue API, the rule-based chat parser and the LLM tool all go through the same `queryTickets(filter)` function, so the chat can never disagree with the dashboard.

### Priority scoring (`server/priority.ts`)
The score is a plain sum, capped at 100:

| Factor | Points |
|---|---|
| Severity | Critical +40, High +25, Medium +15, Low +5 |
| Customer tier | Enterprise +25, Growth +10, Standard +0 |
| Category risk | Security or Outage +15, Billing +10, Bug +5, Feature request +0 |
| SLA urgency | Breached +20, under 2h left +15, under 6h left +8 |

A score of **75 or more** counts as urgent.

**Why a rule-based sum instead of machine learning?** It is explainable: an agent can see why a ticket scored 88 and argue with it. The same inputs always give the same score, and a manager can change a weight in one line.

**SLA deadlines** depend on severity and tier. The base targets are Critical 4h, High 8h, Medium 24h, Low 72h, multiplied by 0.5 for Enterprise, 0.75 for Growth and 1.0 for Standard.

**Keeping scores fresh:** SLA points change with time, so a stored score goes stale. Scores are recomputed when a ticket changes, and all unresolved tickets are re-scored on read, so a ticket that quietly passes its deadline climbs the queue without anyone touching it.

### Status lifecycle and SLA pause
```
OPEN ─> IN_PROGRESS ─> WAITING_ON_CUSTOMER ─> ESCALATED ─> RESOLVED ─> CLOSED
                              (SLA paused)                     └─ can be reopened
```
Entering *Waiting on Customer* stores `slaPausedAt`. Leaving it extends the deadline by the time spent paused and logs the extension. Paused tickets earn no breach points and are excluded from the breach counts and the chat's "breached" answers.

### The chat and why it can be trusted
There are two modes, and both build the same structured filter:

1. **Rule-based parser (`chat.ts`):** turns the question into a filter (customer, status, severity, category, urgency, breached, stale, assignee, ticket number) with plain pattern matching. No model is involved, so it is fully predictable and needs no setup.
2. **LLM mode (`llm.ts`, optional):** with an API key set, the model gets exactly one tool, `search_tickets`. It cannot touch the database any other way.

Safeguards in LLM mode:
- The server whitelists the filter keys, validates every value and runs parameterised SQL.
- An answer produced without at least one database query is rejected.
- If the model cites a ticket ID that no query returned, the server rewrites it as `SUP-XXXX (not in query results)` and does not link it.
- If the model call fails, the server falls back to the rule-based parser.

The "N tickets checked" count and the Query Filter panel put the evidence directly under every answer, so a user can verify the question was understood correctly.

### Recommendations (`server/recommend.ts`)
Plain rules over severity, tier, category, status, cluster membership and SLA state produce a next action and a draft reply. For example, a breached Enterprise ticket gets "notify the Team Lead and account manager" and an apology in the draft. These are intentionally simple rules so they are predictable and easy to review.

---

## 4. Who uses it and what they see

| Role | Needs to know | Default view |
|---|---|---|
| **Support Agent** | What do I do next? | **My Assigned & Unclaimed Urgent**: their own tickets plus any unassigned ticket scoring 75+. Urgent work nobody owns is never hidden. |
| **Team Lead** | Where are the bottlenecks? | **All Team Tickets & SLA Breaches**: every ticket by priority, an SLA Breaches Only tab, the incident banner, and who owns what. |

Role rules enforced on the server:
- Only a Team Lead can **Resolve All** on an incident or use **Smart Auto-Assign** (agents don't see the button).
- Claiming and escalating are open to both roles.

---

## 5. Trust: how users know the suggestions are right

- **Inspectable scores:** the breakdown is shown in the queue popover, the drawer and the New Request preview.
- **Grounded chat:** answers come from query results, cite real tickets, and show the filter used.
- **No invented records:** IDs, counts, customers and statuses come from the database. Hallucinated citations are neutralised.
- **Accountability:** the audit trail records who did what, and attribution cannot be faked.
- **Fallback transparency:** the chat badge always states which mode is answering.

---

## 6. Scale: what changes at thousands of requests a day

This version favours zero setup. At scale I would change these, in order:

1. **PostgreSQL instead of SQLite**, with a composite index on `(status, priorityScore DESC, slaDeadline)` and another on `(customerId, status)`. SQLite allows one writer at a time. The swap is contained because all SQL is in one file.
2. **Background SLA re-scoring** on a queue (for example BullMQ on Redis), re-scoring only tickets that cross a threshold, with the KPI counts cached for a few seconds. Reads become plain indexed queries.
3. **Cursor-based pagination** keyed on `(priorityScore, slaDeadline, id)`, so pages stay stable while scores change.
4. **Read replica for chat,** with a read-only role and a statement timeout, so broad chat queries cannot slow agents.
5. **Embeddings for incident clustering,** so related tickets are grouped automatically and a human confirms before the banner shows.
6. **Other:** single sign-on and login rate limiting, live updates over SSE or WebSockets instead of polling, business-hours SLA rules, and automated tests.

---

## 7. Running it

Requires Node 18 or later.

```bash
npm install
npm run dev
```

- App: http://localhost:5173 (Vite proxies `/api`)
- API: http://localhost:3001

On first start the server creates `support.db` and seeds 6 customers, 4 employees and 24 tickets. Delete `support.db` to reset the demo data.

### Demo accounts
Every seeded employee has the password `demo123`, or use the one-click demo cards on the login page.

| Role | Email |
|---|---|
| Support Agent | `priya.nair@thoughtline.example` (also Marcus Chen, Sofia Alvarez) |
| Team Lead | `jordan.blake@thoughtline.example` |

### Optional AI chat
```bash
cp .env.example .env
# set ANTHROPIC_API_KEY (or OPENAI_API_KEY)
```
Never commit `.env`. It is already in `.gitignore`, but make sure it is not included when you zip or share the project.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API and Vite dev server together |
| `npm run build` | Type-checks client and server, then builds the frontend |
| `npm run typecheck` | Type-checks only |
| `npm start` | Runs the API only |

### Project layout
```
server/   index.ts (routes) · db.ts (schema) · seed.ts · priority.ts (scoring)
          queries.ts (all SQL) · chat.ts (parser) · llm.ts (tool-calling)
          recommend.ts · duplicates.ts · auth.ts · password.ts · format.ts
shared/   types.ts (shared by client and server)
src/      App.tsx, Workspace.tsx and components/
DESIGN.md architecture and decisions in more depth
```

---

## 8. Walkthrough: what to try

1. Sign in as **Priya (Agent)**. The first row carries **Next best ticket**.
2. Hover a score badge to see the arithmetic (for example `Severity (Critical): +40 ... Total 95 / 100`).
3. Open a ticket to see the recommended action, draft reply, history and the customer's other open tickets.
4. Set a ticket to **Waiting on customer** and watch the badge change to **SLA Paused**. Reopen it and see the deadline extended.
5. Sign out, then sign in as **Jordan (Team Lead)**. Use the red **SSO Login Timeout** banner: **Filter Cluster**, then **Resolve All** with a root-cause note.
6. Still as the Team Lead, click **Smart Auto-Assign** and see tickets spread across agents.
7. Click **+ New Request** and change severity, category or customer to watch the score and SLA recalculate live.
8. Open **Ask AI** and try:
   - "Which requests are urgent right now?"
   - "What is still unresolved for Acme Global Corp?"
   - "Which tickets have breached SLA?"
   - "What is stuck waiting on a customer?"

   Then click a `[SUP-XXXX]` link and expand **Query Filter Used**.

---

## 9. Testing

**There is no automated test suite yet.** I verified behaviour by hand, and none of those checks are saved in the repo:

- **API checks with curl:** login and sessions, queue filters and sorting, exact priority scores, ticket creation and validation, the lifecycle (claim, SLA pause and resume, escalate, resolve, audit log), incident cluster actions and role checks (including the 403 for agents), auto-assign, duplicate detection, and chat questions in both modes.
- **Bad input:** SQL-injection attempts, malformed tokens and malformed JSON.
- **Browser checks:** a headless Chrome run through the login page, both role views, the New Request form with duplicate warnings, the ticket drawer, and the incident banner.
- **Database upgrade:** an old-schema `support.db` opens and upgrades in place.

`npm run build` type-checks the client and the server.

**Next step:** turn these into automated tests, starting with the priority engine, the chat parser, the duplicate matcher and the API role checks.

---

## 10. Known limitations and next steps

I would rather state these than hide them:

- **Resolving or closing a single ticket does not require a resolution note** (incident actions do). Next step: require one.
- **Chat with an unknown customer name** can return unfiltered results instead of saying the customer was not found, and it has no fuzzy matching ("Acme Globl").
- **Chat phrasing is limited in rule-based mode.** "Low priority" can be read as Low severity, and synonyms like "fires" are not recognised. LLM mode handles wording better.
- **Duplicate detection matches wording, not meaning.** "Can't log in" and "authentication broken" can be missed, it re-scores every ticket on each check, and there is no "close as duplicate" or merge action yet. Embeddings would fix the first two.
- **Backend hardening gaps found in my own review:** no login throttling, no rate limit on the chat endpoint (which calls the LLM), and malformed or oversized JSON returns a 500 instead of a 400. Also, the demo accounts and the public demo-account endpoint should be switched off before any real deployment.
- **No pagination:** the queue returns all tickets. Fine for the demo, and the design above describes the fix.
- **Concurrent edits:** if two people claim the same ticket at once, the last one wins silently.
- **Score at creation can differ briefly:** a new Critical Enterprise ticket can be created at 88 and read as 95 moments later, because its deadline falls exactly on the 2-hour boundary.
- **Escalation has no target:** a ticket is marked Escalated but not escalated *to* anyone in particular.
- **No manual priority override** with a logged reason, and no checks on which status changes are allowed.
- **Reads write to the database** (re-scoring), which is fine at demo scale and should move to a background job at scale.
