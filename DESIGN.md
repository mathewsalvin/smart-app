# System Design & Q&A

A support triage workspace built around one idea: **tell the employee what to handle first, and show the working.**

## 1. How does the application help employees make better decisions?

It replaces "scan the whole queue and guess" with four signals that sit next to every ticket:

- **Deterministic priority score (0–100).** One number combines severity, customer tier, category risk and SLA pressure. The queue is sorted by it, so the top row is the answer to "what first?". The same inputs always give the same score.
- **Customer tier and ARR.** Each row and the ticket drawer show the customer's tier (Enterprise, Growth, Standard) and annual recurring revenue. The drawer also shows how many other tickets that customer has open. An agent can see at a glance that a "medium" bug belongs to a $3.1M account that already has two other open issues.
- **Live SLA countdowns.** Each ticket shows `OVERDUE by 2h` or `1h 30m left`, coloured red or amber as it gets close. The clock updates in the browser every 15 seconds and the data refreshes every 30 seconds.
- **Incident Cluster banner.** When 3 or more unresolved tickets share a `clusterTag`, a banner appears at the top, for example "3 Enterprise clients reporting SSO Login Timeout", with a **Filter Cluster** button. Three separate emergencies become one incident with one owner, and agents avoid investigating the same root cause three times. The banner also acts on the whole incident: **Escalate All** and **Resolve All** take one root-cause note and apply it to every linked ticket in a single transaction, and each ticket's history records the shared note.

**Duplicate detection.** Before anyone files a new request, the New Request form checks for tickets already reporting the same problem and shows them, with the reason for each match. The ticket drawer shows the same list for an existing ticket. Matching is text similarity (TF-IDF cosine over title and description, titles weighted double, common phrasings such as "sign in" and "log in" treated as one term), with a small boost when it is the same customer. It is deterministic and uses no model. A match of 55% or more is labelled *Likely duplicate*, and 35–54% is *Possibly related*. Closed tickets are included, so a returning problem is recognised. The same issue from a different customer is also shown, which helps spot a wider incident early. It never blocks anything: the user decides, and the button simply reads **Create anyway**.

The ticket drawer then adds a **recommended next action and draft reply**. These come from plain rules over severity, tier, category, status and SLA state, so they are predictable and easy to review.

## 2. How are requests prioritised, and how do urgent ones stand out?

`server/priority.ts` computes the score as a sum, capped at 100:

- **Severity:** Critical +40, High +25, Medium +15, Low +5
- **Customer tier:** Enterprise +25, Growth +10, Standard +0
- **Category risk:** Security or Outage +15, Billing +10, Bug +5, Feature request +0
- **SLA urgency:** breached +20, under 2h left +15, under 6h left +8

Ties are broken by the earliest SLA deadline. Resolved and closed tickets earn no SLA points.

**SLA clock pause.** While a ticket is `WAITING_ON_CUSTOMER` the SLA clock is stopped, because the delay is not the team's. The ticket earns no breach or urgency points, its breakdown shows `SLA Paused (Waiting on Customer): +0`, and the UI shows a calm amber **SLA Paused** badge instead of a red overdue alert. The moment the clock stopped is stored in `slaPausedAt`. When the ticket moves back to `OPEN`, `IN_PROGRESS` or `ESCALATED`, the deadline is pushed out by the time spent paused and the activity log records the extension. Paused tickets are also left out of the *SLA Breached / At Risk* KPI and the "breached SLA" chat answers.

SLA points depend on the clock, so a stored score would go stale. The score is recomputed when a ticket is created or changed, and `refreshPriorities()` re-scores every unresolved ticket on read. A ticket that quietly passes its deadline therefore moves up the queue without anyone touching it.

Urgent tickets stand out in three ways:

- A score of **75 or more** is "urgent". These badges are red and have a pulsing ring (disabled for users who prefer reduced motion).
- The **KPI strip** counts urgent and SLA-at-risk tickets, and the SLA pill turns red when time is nearly out.
- **Hovering or clicking any score** opens a popover with the exact arithmetic, for example `Severity (Critical): +40`, then the other factors, then `Total 95 / 100`.

## 3. How are unresolved requests tracked until they are closed?

- **Status workflow.** Each ticket moves through `OPEN`, `IN_PROGRESS`, `WAITING_ON_CUSTOMER`, `ESCALATED`, `RESOLVED` and `CLOSED`. Agents change status from the queue row or the drawer. **Claim** assigns the ticket to the acting user and moves `OPEN` to `IN_PROGRESS`. **Escalate** sets `ESCALATED`.
- **"Unresolved Only" is on by default.** The queue shows only `OPEN`, `IN_PROGRESS`, `WAITING_ON_CUSTOMER` and `ESCALATED`, so finished work does not hide what is still open. The *Total Unresolved* KPI uses the same definition.
- **Stale waiting tickets.** A `WAITING_ON_CUSTOMER` ticket with no activity for more than 48 hours counts as stale. The *Stale (>48h Waiting)* KPI shows the count, and the chat can list them. A ticket cannot sit waiting and be forgotten, because a customer who has gone quiet shows up as a number on the dashboard, even though its SLA clock is paused.
- **Audit trail.** Every change (create, status change, claim, escalate, note) writes a row to `ticket_activities` in the same transaction as the change. The table is append-only. SQLite triggers abort any `UPDATE` or `DELETE` on it, so history cannot be rewritten even by a bug in the application code. The drawer shows it in time order.

## 4. Who uses the application, and what does each person need to see?

There are two roles, with the same data and different defaults:

- **Support Agent** needs to know what to do next. The default view is **My Assigned & Unclaimed Urgent**: their own tickets plus any unassigned ticket scoring 75 or more. The first open ticket is tagged **Next best ticket**. Urgent work that nobody owns is never hidden, and the agent can claim it in one click.
- **Team Lead** needs to know where the bottlenecks are. The default view is **All Team Tickets & SLA Breaches**: every team ticket by priority, with an **SLA Breaches Only** tab. The lead also sees the incident cluster banner, who owns what, and which tickets are unassigned or stale.

**Login and sessions.** The app opens on a login page. Seeded employees sign in with their email and the password `demo123`, or with one click on a demo card (a Support Agent or the Team Lead). Passwords are stored as salted scrypt hashes. A successful login creates a session: the server returns a random token, stores only its SHA-256 hash with a 7-day expiry, and the browser keeps the token in `localStorage`. Every `/api` route except login requires it, and **Sign Out** deletes the session on the server.

**Who did it.** The acting user is always taken from the session, never from the request body. Claims, escalations, notes, status changes, bulk actions and chat queries are attributed to the signed-in person in the audit trail, and nobody can record an action as someone else.

**Role checks.** Resolving a whole incident cluster is Team Lead only (the server returns 403 to agents, and the button is hidden). Smart Auto-Assign is also Team Lead only, on both of its endpoints. Escalating a cluster and claiming a ticket are open to both roles.

**Load-balanced Smart Auto-Assign.** The queue toolbar has a **Smart Auto-Assign** button, available to Team Leads only (the server returns 403 to agents, and the buttons are hidden). For each unassigned, unresolved ticket, highest priority first, it picks the Support Agent with the lowest active workload. Workload is the sum of the priority scores of the agent's active tickets (`OPEN`, `IN_PROGRESS`, `ESCALATED`) plus 10 per ticket. Waiting-on-customer and closed tickets do not count. Each placement updates the agent's load, so a batch spreads out instead of landing on one person. Every assignment logs `Auto-assigned to <agent> (lowest active workload)`.

## 5. Trust: how do users know the application's suggestions are right?

- **Inspectable scores.** Nothing is a black box. The score is a plain sum, and its breakdown is stored on the ticket and shown in the queue popover, the drawer and the New Request preview.
- **Tool-grounded chat.** With `ANTHROPIC_API_KEY` set, Claude can only answer through one tool, `search_tickets`. The system prompt requires it for every question, and the server rejects any answer produced without at least one query. The server whitelists the filter keys, validates every value and runs parameterised SQL. If the model skips the database or the API call fails, the server uses the built-in parser, which builds the same kind of filter. The chat header badge shows which mode is active: **Claude AI (Live)** or **Local Fallback Mode**.
- **Clickable citations.** Answers cite tickets as `[SUP-XXXX]`. Each one opens the real ticket in the drawer. If the model cites an ID that no query returned, the server rewrites it as `SUP-XXXX (not in query results)` and does not link it.
- **Query filter transparency.** Each answer shows "Verified from live database • N tickets checked", where N is the number of distinct tickets returned. A collapsible **Query Filter Used** pill shows the exact filter and a readable description, so anyone can check that the question was understood correctly.
- **No invented records.** Ticket IDs, counts, customers and statuses in an answer come from query results. What a model can still get wrong is wording and emphasis, which is why the evidence sits directly under every answer.

## 6. Scale: what changes when the company handles thousands of requests a day?

The current design favours zero setup. At thousands of tickets a day I would change these things, in this order:

1. **PostgreSQL instead of SQLite.** SQLite allows one writer at a time. All SQL lives in `server/queries.ts`, so the swap is contained. The queue query needs a composite index on `(status, priorityScore DESC, slaDeadline)` so "unresolved, highest score first" does not scan the table. Add `(customerId, status)` for the per-customer counts.
2. **Background SLA re-scoring.** Re-scoring every unresolved ticket on read is fine for dozens of tickets and wasteful for thousands. A scheduled worker on a Redis-backed queue (BullMQ) would re-score only tickets whose SLA crosses a threshold (6h, 2h, breach) and write the result. Reads would then be a plain indexed query, with Redis caching the KPI counts and cluster list for a few seconds.
3. **Cursor-based pagination.** Return the queue in pages keyed on `(priorityScore, slaDeadline, id)` instead of returning every row. Pages stay stable while scores change, and the UI loads more as the agent scrolls.
4. **Read replicas for chat.** AI chat queries can be broad and bursty. Running them against a read replica with a read-only database role and a statement timeout keeps them from slowing the agents who are updating tickets.
5. **Embeddings for duplicates and incident clustering.** Duplicate detection currently scores every ticket on each check, which is fine for thousands of rows but not millions. At scale it would use Postgres full-text search or trigram indexes to pick candidates, then rank only those. The same embeddings below would also catch duplicates that share meaning but not words.

   **Embeddings for incident clustering.** Today `clusterTag` is set by hand or by seed. At scale I would embed each new ticket (title plus description), store the vector in pgvector, and flag a cluster when several recent tickets from different customers are nearest neighbours. A human confirms before the banner appears, to avoid false alarms.
6. **Other changes.** Single sign-on and login rate limiting on top of the existing session login, a wider set of server-side role permissions, live updates over SSE or WebSockets instead of 30-second polling, automated tests for the priority engine and the chat parser, and SLA rules based on business hours and customer contracts.
