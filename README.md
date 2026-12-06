# Foundry Portfolio

A personal portfolio site built around **Foundry**, an eight-agent web app builder. Visitors type an idea for a small one-page app and watch eight agents plan, build and test it. Then they use the app on the page or save it as one .html file.

Live site: https://alexmarushka.vercel.app (the old address, https://foundry-portfolio.vercel.app, still works)

## The pipeline

1. **Researcher** reads the starter kit (`lib/starter.ts`) with read-only tools (`list_dir`, `read_file`, `grep`).
2. **Story Writer** turns the idea into a user story with acceptance criteria, or refuses it (`REFUSE: ...`) if it is harmful, collects logins or payment details, or needs the internet.
3. **Project Manager** writes the blueprint: function names, element ids and labels, tests.
4. **Logic** (`app.js` and unit tests) and **Interface** (`index.html`, `style.css`, `ui.js`) engineers work in parallel.
5. **Browser Tester** writes a Playwright test. In a live run a real headless Chromium runs it against the bundled app in a sandbox, after the app's unit tests. In the simulation it is an agent reasoning through the flow.
6. **Validator** checks the result against the story and for network use.
7. **Release** writes a short how-to note for the visitor.

If the Browser Tester or the Validator rejects the work, it goes back to the engineers for one more round. The simulated mode always shows a send-back.

## The stage

The page's centerpiece is a drawing of the pipeline. The active agent glows, finished agents turn green, and a failed check draws a send-back arc. Click any agent to read its full output. Finished runs can be paused, sped up and scrubbed.

## Three modes

| Mode | When | What visitors see |
| --- | --- | --- |
| Replay | One of the three example requests | Genuine Claude output from a real run, played back faster than it ran. Runs in the browser, free, scrubbable. |
| Live | A typed idea, when `ANTHROPIC_API_KEY` is set | Each agent calls a real Claude model. If both checks pass, the finished app appears on the page with a save button. |
| Simulated | A typed idea with no key, over the limits, or while live runs are paused | Scripted text, labelled as such. No app is built. |

The page labels the mode on every run.

## What is real and what is not

- The three recorded examples are real live runs, recorded with `scripts/record-live-runs.ts` and kept as they came out (`recordings-src/live/`, collected into `lib/liveRecordings.json` by `npm run recordings:live`). The site replays them faster than they ran, and each ends with its finished app.
- The agents work on an in-memory copy of the starter kit (`lib/pipeline/workspace.ts`), each allowed to write only its own files. In a live run the app's unit tests (`npm test`, `node --test`) run in a Vercel Sandbox (`lib/pipeline/sandbox.ts`) with the network off; a failing suite fails the gate.
- With `FOUNDRY_SANDBOX_SNAPSHOT` set, the files are bundled into one .html file (`lib/bundle.ts`) and a real headless Chromium runs a smoke test and the Browser Tester's test against it in the sandbox; pictures show in its panel and the real result decides the gate.
- The finished app runs on the page in a sandboxed iframe with no network (`public/preview/`) and an in-memory storage stand-in, so nothing is kept there. The saved file is the same bundle and uses the browser's own storage. Where downloads are blocked (some company laptops), "Open full screen" and "Copy the code" work without one, and "Get a link" (needs the Redis database) gives a link that opens the app in a browser tab (it lasts 30 days after it was last opened, 60 days at most; a real run gets one by itself). The link can be added to a home screen or installed as an app (it has a manifest and an icon). It runs sealed; its data is kept on the visitor's own device by the wrapper page, under a key that carries the link's id.
- No human reviews the apps. Runs no longer open pull requests; the old GitHub App code (`lib/pipeline/github.ts`) is only used by a daily cron that closes old drafts on taskly-sample.

## Getting started

You need Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3000
```

With no configuration the site works. You should see:

- **An example:** pick one and it replays a recorded run.
- **A typed idea:** it runs the simulation and says "Scripted run".

Live runs are optional and cost money. Put `ANTHROPIC_API_KEY` in `.env.local` (copied from `.env.example`; see Configuration below). Set `FOUNDRY_LIVE=off` to be sure nothing is spent.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload. |
| `npm run build` / `npm start` | Production build and server. |
| `npm run typecheck` | TypeScript, no emit. |
| `npm test` | Unit tests (about 3 seconds, no network, no API key). |
| `npm run test:watch` | Tests in watch mode. |
| `npm run test:ui` | Browser tests in Chrome (Playwright), recorded examples only. |
| `npm run test:ui:browsers` | The same kind of browser tests in Firefox and WebKit. Run `npx playwright install firefox webkit` once first. |
| `npm run format:check` | Prettier check. |
| `npm run recordings:live` | Rebuild `lib/liveRecordings.json` and `lib/exampleRequests.ts` from `recordings-src/live/`. |

Tip: on Windows PowerShell, run `npx.cmd` instead of `npx`.

### Configuration

Copy `.env.example` to `.env.local`. Nothing is required.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | none | Turns on live runs for built requests. Never commit it. |
| `FOUNDRY_LIVE` | `on` | `off` turns live runs off even with a key. |
| `FOUNDRY_LIVE_PER_HOUR` | `2` | Live runs per browser per hour (a random id in an HttpOnly cookie, used only for this limit). |
| `FOUNDRY_LIVE_PER_NETWORK_HOUR` | `6` | Live runs per network (IP address) per hour, shared by every browser on it, so people on one Wi-Fi each get their own runs without cookie-clearing giving endless ones. |
| `FOUNDRY_LIVE_PER_DAY` | `12` | Live runs per day for the whole site. |
| `FOUNDRY_SHARE` | on | Set to `off` to stop making app links and stop opening existing ones (the off switch for abuse). |
| `FOUNDRY_SHARE_PER_HOUR` | `5` | App links per address per hour. |
| `FOUNDRY_SHARE_PER_DAY` | `40` | App links per day for the whole site (links last at most 60 days, so this bounds how many exist). |
| `FOUNDRY_SANDBOX_SNAPSHOT` | none | Id of the prepared sandbox snapshot (repo, dependencies, Chromium). Without it the real browser step is skipped and unit tests use a slower plain clone. Build one with `scripts/build-sandbox-snapshot.mjs`. |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY` | none | The GitHub App the daily cron uses to close old draft pull requests on taskly-sample (runs open none now). The key is the .pem text or its base64. |
| `CRON_SECRET` | none | Lets Vercel Cron call `/api/cron/close-stale-prs` to close pull requests older than a day. Without it that route returns 404. |
| `FOUNDRY_MODEL_SMART` / `_BUILD` / `_FAST` | Sonnet 5.5 / Sonnet 5.5 / Haiku 5.5 | Models for each tier. |
| `ADMIN_TOKEN` | none | Turns on the admin dashboard. Must be at least 24 characters, not counting spaces around it, or the dashboard stays off; use a random value of 32 characters or more. |

An empty or invalid number falls back to its default, so `FOUNDRY_LIVE_PER_HOUR=` does not mean "zero runs".

## Live runs and cost

Live runs use Haiku 5.5 for the researcher and release agent, and Sonnet 5.5 for the rest, with thinking switched off and short outputs. Prices come from the Claude API reference. A live run takes a couple of minutes. The page shows the estimated cost of each run. Safeguards:

- A run stops if it passes a $0.60 spending cap.
- A run stops, and stops spending, when the visitor closes the page.
- Limits per browser, per network and per day. They are shared across instances in Upstash Redis when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set, and kept per instance in memory otherwise, so without Redis they are a brake and not a hard cap. With Redis set, a run is not started live while Redis cannot be reached: the visitor gets the labelled simulation and is told the counter can't be reached.
- The hard cap is the spend limit set in the Anthropic console. Set one.
- Ideas are limited to 160 characters, and ideas asking for logins or payment details are turned down before any agent runs. `FOUNDRY_LIVE=off`, or **Pause live runs** in the admin dashboard, turns live runs off at any time. With Redis set, the pause is kept there, so it holds on every server instance and after a restart; without Redis it is held in memory on one instance, so use `FOUNDRY_LIVE=off` there. A visitor whose run is paused gets the labelled simulation and is told live runs are paused.
- What a pause does and does not do:
  - It stops **new** live runs. A run that already started is not stopped: it finishes, within the run route's 300-second limit (`maxDuration` in `app/api/run/route.ts`) and the $0.60 cap.
  - A pause is obeyed at once on every server instance. After a **resume**, other server instances may keep refusing live runs for up to a minute, because each one trusts a pause it has seen for that long without asking Redis again.
  - The form's hint ("Your idea runs live…" or "Live runs are off right now…") comes from `GET /api/run`, which follows a pause or a resume within about a minute, and says live runs are off whenever the pause state is not known (Redis can't be reached).
  - `scripts/record-live-runs.ts` and `scripts/run-eval.ts` call the pipeline directly from a developer's machine. The dashboard pause does not stop them.

## Security

- **Headers:** every response carries a Content-Security-Policy limited to the site itself (no framing, no plugins, no other origins), `X-Content-Type-Options`, `X-Frame-Options`, a referrer policy, a permissions policy and a cross-origin opener policy (`lib/securityHeaders.ts`, wired in `next.config.ts`). The policy is left out in development. Admin pages and `/api/admin/*` are never cached.
- **Admin session:** the cookie is HttpOnly, Secure and SameSite=Strict, and holds a signed expiry the server checks, so a copied cookie stops working after 8 hours. State-changing admin requests that a browser says came from another site are refused (`blockCrossSite`). The token must be at least 24 characters, or the dashboard stays off. Sign-in is limited to five tries per address per 15 minutes, counted in Redis when it is set (so a lockout holds on every server instance and after a cold start) and in memory otherwise or while Redis is not answering. The sign-in route asks Redis at most 30 times a minute per instance and answers from memory past that, which slows down how fast sign-in tries can spend the Redis quota that live runs depend on; it does not make the quota safe. Each question is two commands, so one instance at that rate spends 60 commands a minute, about 86,000 a day, and would use a month's 500,000 in about six days. Ten more questions a minute are kept back for an address the memory count has no room for, so a flood of tries from many addresses that fills it does not by itself lock the owner out while Redis answers. The token comparison is constant-time.
- **Inputs:** request bodies are capped at 4 KB (`readJsonBody`). The visitor's idea is cleaned and checked (`validateIdea`), and the agents are told it is data, not instructions. The agents' file writes are allowlisted, the sandbox runs their code with the network off, and the finished app runs in a sandboxed frame whose CSP allows no network (`previewHeaders`).
- **The pause switch is shared and fails closed:** with Redis set, **Pause live runs** is stored in Redis and read together with the live-run counts, so every server instance obeys it and a cold start does not forget it. If it cannot be read, the run is refused like any other failed check, and if a pause or resume cannot be confirmed, the dashboard says so instead of reporting it as done (when the pause state can't be read, it offers both **Pause** and **Resume**). Each instance remembers the pause state for up to a minute, only to refuse paused runs without a Redis request and to keep the public form from promising a live run; that memory can never allow a run. Resetting the visitor limits does not remove a pause, and a stored pause is still there after live runs are switched off and on again.
- **Live-run limits fail closed:** when Redis is set and the count cannot be read or written (an outage, or its request quota ran out), the run is refused and shown as a labelled simulation with the reason, instead of being counted on one server instance. So an outage cannot hand every instance a fresh day's total (`FailClosedLiveBrake` in `lib/server/liveBrake.ts`). A refused run can still stay counted, on purpose: when taking its count back fails, or when the count was applied but its reply was lost or unusable. Taking a count back without knowing it was applied could undercount and let extra paid runs through, while a stray count only uses the budget up sooner.
- **Hosted links are throttled:** opening a hosted link's app costs one Redis request of two commands, and reading its manifest one request of one command, so one address gets 60 of those requests per 10 minutes (about 30 visits) and then a 429 with `Retry-After`, sent before Redis is asked (`lib/server/openBrake.ts`). The count is in each server instance's memory on purpose: counting it in Redis would spend the quota it protects. Without Redis (local development) nothing is counted.
- **Run and link requests are counted in memory first:** a typed idea sent to `POST /api/run` costs about 10 to 12 Redis commands and a request to `POST /api/share` two, so each address is first counted in the server instance's memory (`lib/server/requestBrake.ts`): 30 run requests and 10 link requests per 10 minutes. Past that, a run is the labelled simulation with the reason "Too many runs from your network just now, so this one is a simulation.", and a link request gets a 429, both without any Redis command. Such a run is not written to the run log either, so the admin's run counts leave it out. Recorded examples are not counted.
- **An IPv6 address is counted by its /64 block:** every limit that counts by address (live runs per network, links made, sign-in tries, hosted-link opens) treats all addresses in one IPv6 /64 as one, because one customer usually holds a whole /64 (`addressKey` in `lib/server/runApi.ts`). The run log's visitor hash uses the same key, so one IPv6 network is one visitor on the dashboard.
- **In-memory limiters are bounded:** each holds at most 10,000 addresses and cleans up at most once every 10 seconds, so a flood of different addresses cannot grow memory or slow every request. A full limiter refuses addresses it does not know and keeps the lockouts it has; the hosted-link limiter instead counts them together in one shared bucket of 600 opens per 10 minutes. In a flood from more addresses than that, the flood uses the shared bucket up too, so new visitors may get a 429 while it lasts; addresses already held keep their own budget. Stale addresses leave only in the clean-up, so a limiter full of them can go on treating a new address as having no room for up to 10 seconds after their window.
- **Secrets:** only `.env.example` is committed. The GitHub App key, the API key and the admin token live in Vercel. The cron route does not exist without `CRON_SECRET`.
- **Known, not fixed:** `npm audit` reports 6 advisories in build-time and CLI dependencies (`zod` inside `@vercel/sandbox`, `postcss` inside `next`). Neither handles visitor input, and the only fixes are major version changes. Without Redis, live-run limits are per server instance, so the spend limit set in the Anthropic console is the real cap.
- **Still open after the December 2026 security pass:**
  - The live brake counts a run and takes the count back in two separate Redis steps, not one atomic step. A refused run can stay counted (see above), and a few runs arriving together can be refused when only some of them were over a limit.
  - The address limits trust the first `x-forwarded-for` entry. Vercel overwrites that header with the address it saw, so this holds there. On another host a trusted-proxy setting would be needed first, or a visitor could pick a new address for every request.
  - The stored address hashes (run log, limit keys) have no salt, so someone who had the data and a guess at an address could check the guess.
  - The admin overview reads its parts from Redis one after another, not in parallel, so it is slow when Redis is slow.
  - The hosted-link throttle, the run and link request limits and the sign-in budget are per server instance, so they are brakes, not exact caps: with several instances running, an address gets each limit on each of them. While the sign-in budget is used up, sign-in tries are counted per instance.
  - The free Redis quota (500,000 commands a month) can still be used up: by a client that spreads over many addresses, or by one that stays at a limit for days (one address held at the run limit costs about 360 commands every 10 minutes, the whole month in under ten days). Replays of the recorded examples are not limited and each writes one run-log entry. What happens then is the safe side: paid runs become labelled simulations, hosted links answer 503, and sign-in tries are counted per instance, until the quota resets.
  - One-time effect of the deploy that started counting IPv6 by /64: IPv6 visitors' counters, lockouts and visitor hashes started again once, so the admin page's "visitors" number can jump once.
- Reviewed against the VibeSec checklist on Oct 26 and 27, 2026.

## Admin dashboard

Set `ADMIN_TOKEN` (at least 24 characters, not counting spaces around it) and open `/admin`. Without a token, or with a shorter one, the page and its API return 404.

- **Overview cards:** runs, live runs, approval rate, average time, estimated cost, errors.
- **Charts:** runs over time by mode, results, average time per agent.
- **Table:** sortable, paged, with per-run details (rounds, tokens, time per agent, error).
- **Filters:** time range, mode, result, and a search over idea text and visitor id.
- **Actions:** pause or resume live runs (on every server instance when Redis is set), reset visitor limits, clear the log, export the filtered runs as CSV.

The run log is in Upstash Redis when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set. Otherwise it is in memory on one server instance (the last 500 runs) and resets on a restart or cold start. It only sees runs that reach the API; recorded examples replay in the visitor's browser and are not counted. It stores a short hash of each visitor's address (for IPv6, of its /64 block, so one IPv6 network counts as one visitor), never the address. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how to back it with a database.

### Public sample-data demo

`/admin-demo` is a public, read-only copy of the dashboard for visitors and recruiters. It needs no token, makes no requests to the server, and runs on **made-up** data generated in the browser (`lib/admin/sampleData.ts`). A banner at the top says so, every visitor id starts with `sample-`, and the buttons only change what is on that visitor's screen. The only real data on it is the table of the three recorded examples.

## Project structure

```
app/            Routes: the page, /admin, /admin-demo, /api/run, /api/admin/*
components/     Stage (and stage/), PipelineSvg, Logo, admin/
lib/            pipeline/ (the agents), server/ (limits, log, auth), admin/ (dashboard maths), run.ts, liveRun.ts, ...
tests/          Vitest suites
recordings-src/ The three real recorded live runs (live/), old text-only ones archived
scripts/        record-live-runs.ts, build-live-recordings.mjs, shots.ts
docs/           ARCHITECTURE.md
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the layers, follows a run end to end, and has recipes for common changes.

## Deploys

Pushes to `main` redeploy the live site automatically through Vercel's GitHub integration. To use the admin dashboard in production, add `ADMIN_TOKEN` to the Vercel environment variables.

## Stack

Next.js, React, TypeScript, streaming NDJSON from a route handler, the Anthropic SDK, Vitest and Testing Library, deployed on Vercel.
