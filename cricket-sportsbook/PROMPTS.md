# Prompts Playbook — Cricket Exchange

Reusable prompts for future Claude Code sessions on this project. Each one is designed to:
1. Anchor the agent in this project's conventions (so you don't keep re-explaining).
2. Force honest status (so you don't ship broken things).
3. Cut off common failure modes before they start.

**How to use this file:** copy the block you need, replace `<<PLACEHOLDERS>>`, paste into Claude Code. The HANDOFF.md file gives the agent background context; these prompts shape what it *does* with that context.

---

## 1. Session openers

### Starting a fresh session

```
Read HANDOFF.md, PROMPTS.md, and CLAUDE.md. Confirm you understand:
  - the double-entry ledger model (BigInt minor units, idempotency, sum-to-zero)
  - the "never call audit() inside $transaction" rule
  - the back=cyan / lay=pink convention
  - that client components must not live in (main)/ route group

Then run `npm run test:break`. Do not start any task until you've confirmed
12/12 scenarios pass. If anything is red, the first and only task is to
diagnose it and tell me what broke.
```

### Resuming mid-task

```
Read HANDOFF.md. Check the "Pending — prioritised" list and pick up at
<<ITEM NAME>>. Before writing code, restate to me in 3 bullets:
  (a) what you're going to change
  (b) which invariants or tests you'll run to prove it
  (c) what you will NOT touch in this task

Wait for me to say "go" before starting.
```

### Just want to understand what's there

```
Read HANDOFF.md. Then walk me through <<FILE OR FEATURE>> in under 10
bullet points — what it does, its key functions, what it depends on, what
depends on it, and any known rough edges. Don't write any code.
```

---

## 2. Feature work

### Adding a new money-moving operation (bets, settlements, grants, etc.)

This is the **most dangerous category** — anything that moves coins must be
atomic, idempotent, ledger-balanced, and tested. Use this prompt:

```
I want to add: <<FEATURE DESCRIPTION>>.

Before you write any app code:
  1. Describe the ledger legs — which accounts move, in what direction.
  2. Show the invariant: confirm the legs sum to zero per currency.
  3. Write the scenario in tests/break.ts FIRST (pattern S1–S12).
     Include invariant checks (reconcile, no-orphan-bets, no-negative-balance).
  4. Show me the test. I'll approve it before you write the feature.

Then implement, wrapping the bet + transfer + any state updates in ONE
`db.$transaction(..., { maxWait: 30_000, timeout: 20_000 })`. Call audit()
AFTER the tx returns, never inside. Use an idempotencyKey derived from
a stable ID (bet id, grant id, etc.), never from timestamps.

Finally: run `npm run test:break`. It must stay 12/12 + your new scenario.
Do not mark the task complete until it's green.
```

### Adding a new API endpoint

```
Add endpoint <<METHOD>> <<PATH>> that <<DESCRIPTION>>.

Requirements:
  - Mirror the existing route patterns in src/app/api/
  - Use getSession() / requireAdmin() for auth as appropriate
  - Serialize BigInts via the jsonable() helper in src/lib/db.ts
  - Every error path returns JSON { error: "..." } with correct HTTP status
  - If it touches money, follow the money-moving prompt above

Write the route first. Then add a 3-line curl E2E to HANDOFF.md under
"What works end-to-end (verified)" — prove with real cookies that it works.
```

### Adding a new UI feature

```
Build <<FEATURE>> at <<PATH>>.

Constraints:
  - Follow globals.css design tokens only — no `slate-*`, `gray-*`, etc.
    Tailwind classes. Use `var(--accent)`, `var(--success)`, `var(--back-1)`
    style variables.
  - Icons from lucide-react only.
  - If it's a client component, place it in src/components/, NEVER inside
    src/app/(main)/ (Next.js 15 RSC bundler bug).
  - Tables follow the responsive rules in CLAUDE.md (card overflow-hidden
    w-full → w-full overflow-x-auto → minWidth: max-content).
  - Back=cyan, lay=pink. Never inverted.

Mobile is untested globally. If your feature needs to work on mobile, check
it and flag any breaks at <900px explicitly.
```

### Wiring real data from a provider

```
Implement a <<PROVIDER_NAME>> feed provider following the contract sketched
in HANDOFF.md's "Real data path" section. Specifically:

  - Interface in src/lib/feed/provider.ts
  - Implementation in src/lib/feed/<<PROVIDER_NAME>>.ts
  - Synthetic provider (wrapping cricketSim.ts) as fallback when no API key
  - oddsTicker.ts picks provider via env.<<API_KEY_VAR>>
  - Preserve oddsModel.ts as the single source of odds computation —
    provider returns match state only, odds are always derived locally.

Do NOT change the SSE event shapes. Clients depend on them.

Verify: with no API key env var, nothing changes (synthetic continues). With
the key set, live matches in the DB should show real teams + real scores.
```

---

## 3. Bug hunting

### "Something's broken, not sure what"

```
I'm seeing <<SYMPTOM>> on <<PAGE OR ENDPOINT>>. Before guessing:

  1. Read the server log at .next/... or via the dev task output.
  2. Check Chrome devtools console + network for errors.
  3. Look at the relevant file(s) but DO NOT edit them yet.
  4. Write me a 1-paragraph diagnosis: what the bug is, where it lives,
     and your confidence level. If confidence < 80%, ask me for more info
     rather than guessing.

Only after I approve the diagnosis, write a failing test that reproduces
it, then fix it, then confirm the test passes + `npm run test:break` stays
12/12.
```

### "Tests are failing"

```
Run `npm run test:break` and paste the output. Don't try to fix anything
yet. First, for each failing scenario:

  - Identify which invariant or assertion broke.
  - Trace which code change caused it (check `git log --oneline -10`).
  - Decide if the test is wrong or the code is wrong.

Then tell me which before you change anything. Tests and code both lie;
don't assume either.
```

### "Dev server won't start / won't stay up"

```
Before restarting blindly:

  1. Check what's on port 3200: `lsof -i :3200`
  2. Check .next for stale build cache
  3. Check if instrumentation.ts is throwing (grep log for "instrumentation")
  4. If SQLite errors, `rm prisma/dev.db* && npm run db:push && npm run db:seed`
  5. Only then `npm run dev`

If errors mention Client Manifest: a client component is inside (main)/.
Move it to src/components/ and update the import.
```

---

## 4. Refactoring

### Moving code without breaking it

```
I want to refactor <<WHAT>> from <<WHERE>> to <<WHERE>>.

Process:
  1. Run `npm run test:break` — baseline. Must be 12/12 green BEFORE you
     change anything.
  2. Make the move. Update imports.
  3. Run tests again — 12/12 green AFTER.
  4. `rm -rf .next` and restart dev — confirm pages still render.

If any step breaks the baseline, stop and tell me. Don't ship a refactor
that turns green-to-red even "temporarily."
```

### Simplifying a component / function

```
Look at <<FILE>>. Before touching it, tell me:
  - What is this component's ONE job?
  - What state does it own vs. receive via props?
  - What's actually used vs. dead / aspirational code?

Then propose a simpler version. Get my approval on the approach before
editing. Don't just silently delete things — I need to know what you're
cutting.
```

---

## 5. Architecture decisions

### "Should we do X or Y?"

```
We need to decide between <<OPTION A>> and <<OPTION B>> for <<CONTEXT>>.

Don't pick one yet. First:
  - What does the HANDOFF.md say (conventions, existing patterns)?
  - What does each option cost us now? What does it lock us into?
  - Is there a third option we're not considering?
  - Which decision is easier to reverse?

Write a 1-page note with trade-offs and your recommendation. I'll make the
call.
```

### "Can we scale this?"

```
Pick one operation: <<OPERATION>> (e.g. bet placement, settlement, SSE
fan-out).

Estimate:
  - Current ceiling on this machine (SQLite single-writer, Node single
    process). Back of envelope.
  - First bottleneck hit at 10x, 100x, 1000x load.
  - Minimum infrastructure to reach each ceiling (Postgres, Redis, shard,
    etc.).
  - What changes in this codebase vs. what stays the same.

No code. Output is a 1-page plan.
```

---

## 6. Review prompts

### Pre-commit review

```
I'm about to commit. Before I do:

  1. `git status` and `git diff` — summarize what's changing.
  2. Run `npm run test:break`. Must be 12/12.
  3. Skim the diff for: unintended files, debug console.logs, commented-out
     code, hard-coded secrets, TODOs that say "fix later".
  4. If the diff touches money flow, re-read src/lib/ledger.ts and confirm
     no invariant is weakened.

Write a 4-line punch list: what's clean / what's questionable / what's a
known deferral / what's unsafe-to-ship.
```

### Honest status check

```
Without softening, tell me:
  - What in my current work is actually tested?
  - What is claimed-working but untested?
  - What is known-broken?
  - What did you skip that I probably assumed was done?

Use bullet points. No hedging. No "overall it's looking good" preamble.
```

### "Look at this like a senior reviewer would"

```
Pretend you're a senior engineer reviewing this PR who has never seen the
code before. Look at <<FILE OR DIFF>>.

What are the 3 things you'd push back on hardest? Don't list nits
(formatting, naming). Push on:
  - Correctness under concurrency / edge cases
  - Hidden coupling / abstraction leaks
  - Tests that pass but don't actually exercise the failure modes

For each: concrete example, not vague concern.
```

---

## 7. Rescue prompts

### "You're going in circles"

```
Stop. Re-read your last 5 tool calls. You're repeating a loop that isn't
making progress.

Write me 3 lines:
  - What you were trying to do
  - What you've actually changed
  - What's still blocking

Then WAIT for me. Do not make another tool call until I reply.
```

### "You're adding breadth instead of depth"

```
Stop adding new features. I asked for <<ORIGINAL TASK>> and you've now
touched <<LIST OTHER FILES>>.

Revert every change that isn't directly part of <<ORIGINAL TASK>>. Then
show me exactly what you had to change to accomplish it — minimum
possible diff.
```

### "You're over-engineering"

```
The thing I asked for doesn't need a new abstraction, a new helper file,
or a config flag. Look at your proposed diff: can you inline it? Can you
delete anything you added?

Every bit of infrastructure has a cost. Prefer 10 lines in one file over
3 lines in three files.
```

### "Stop lecturing, start doing"

```
I already know <<TOPIC>>. Skip the explanation and just do the task. If
you actually disagree with the approach, say so in ONE sentence with ONE
alternative, then do what I asked unless I tell you otherwise.
```

### "Chrome extension is flaky"

```
Stop using the Claude-in-Chrome tools. Instead:
  - Verify endpoints with curl + cookies in /tmp/user_jar.txt
  - Verify DB state with `npx prisma studio` (user opens manually)
  - Take screenshots via preview_* tools if available
  - Never block waiting on browser automation for >30s
```

---

## 8. Anti-drift

### Setting scope for a task

**Paste this at the START of any feature task, before anything else:**

```
Scope for this task:
  - IN scope: <<EXPLICIT LIST>>
  - OUT of scope: <<THINGS I'M NOT ASKING FOR>>
  - Budget: <<N tool calls / N lines of code / N minutes>>

If the task exceeds budget, stop and ask before continuing. Do not expand
scope mid-flight "because it's easy while I'm in this file."
```

### Forcing a plan before code

```
Don't edit any file yet. Write a 5-step plan for <<TASK>>.

For each step: which file, what change, 1-line rationale, how we'd know
it worked. I'll approve or redirect the plan before you write code.
```

### Halting a doomed approach

```
The approach you're taking isn't working. List the 3 things you've tried
and why each failed. Then consider: is there a different *frame* (not a
different *tweak*) we should try?

If yes, propose it. If no, tell me it's time to ask a human / redesign.
```

---

## 9. End-of-session

### Wrapping up

```
Before we stop:
  1. Run `npm run test:break` — confirm 12/12.
  2. Summarize this session in 3 bullets: what we shipped, what's pending,
     what's fragile.
  3. If anything new was learned / changed architecturally, update
     HANDOFF.md.
  4. If we introduced a new convention or gotcha, update PROMPTS.md §6 or §7.

No code beyond these 4 steps.
```

### Committing

```
Create a commit for this session's work.

Message format:
  <scope>: <one-line summary>

  - bullet: what changed
  - bullet: why
  - bullet: tests: 12/12 🟢 / new: Sxx

Scope is one of: ledger, bet, cashout, ui, admin, seed, tests, docs, infra.
Don't include secrets. Don't `git add .` — stage specific files.
```

---

## 10. Meta — tuning this playbook

This is a living document. When a prompt works well and you'd use it again,
codify it here. When a prompt fails repeatedly and you need to paste it
differently each time, rewrite it.

Rules of thumb for writing a good prompt:

- **Bound the scope.** Vague asks drift. "Fix the bug" is worse than "fix
  the off-by-one in refreshMatchOdds — here's the failing test."
- **Front-load the constraints.** Conventions the agent would break — put
  them in the first 3 lines, not buried at the end.
- **Force a plan before code** when the task is multi-step. One extra
  round-trip is cheaper than an hour of unwinding a wrong approach.
- **Ask for honest status, not cheerleading.** The default LLM tone is to
  claim success. Explicit prompts to surface the uncertainty help.
- **Include a stop condition.** "Don't mark complete until tests are green"
  prevents premature 'done' claims.

---

## Cheat sheet — the 5 prompts I'd memorise first

1. **Fresh session:** "Read HANDOFF.md and PROMPTS.md. Run test:break. Confirm 12/12 before any work."
2. **Scope lock:** "Scope: IN = X. OUT = Y. Budget = Z. Stop if exceeded."
3. **Money-moving safety:** "Before app code: ledger legs → invariant → test in break.ts → wait for approval."
4. **Honest status:** "Without softening: what's tested / claimed-working / broken / skipped."
5. **Going in circles:** "Stop. Re-read your last 5 tool calls. 3 lines: trying / changed / blocked. Wait."
