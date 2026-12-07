# Foundry Portfolio

Portfolio site built around Foundry, an eight-agent web app builder. Visitors type an idea for a small one-page app (or pick a recorded example), watch eight agents plan, build and test it, then use the finished app on the page or save it as one .html file. Live at https://alexmarushka.vercel.app (the old address, https://foundry-portfolio.vercel.app, still works).

## Guardrails

- Never merge a PR or push to main yourself. Open the PR, give Alex the link, and wait for Alex to merge.
- Do not commit `.env*` files (only `.env.example`) or `.vercel/`.
- Never serve agent-written html from any route other than the hosted-link routes, or without their security headers (see `docs/ARCHITECTURE.md`).

## Workflow

For any change bigger than a small fix: explore first, make a plan and wait for Alex's OK, implement test first, verify with `npm run typecheck` and `npm test`, then commit on a branch and open a PR.

After implementing, run the `qa` subagent on the changed files, then the `code-reviewer` subagent on the full diff including qa's new tests (`qa`, `code-reviewer` and `research` are user-level agents in `~/.claude/agents`, not in the repo). If `qa`, `code-reviewer` or `research` are not available, say so and skip that step; tell Alex. code-reviewer can't run git: commit the implementation and qa's tests first, run `git fetch origin`, then write the diff to a scratchpad file with `git diff --output=<scratchpad>/pr.diff origin/main...HEAD` (forward slashes in the path; `--output` keeps it plain UTF-8, which a PowerShell `>` does not; see `.claude/rules/windows-gotchas.md`). Fix what they find, then open the PR. For research-heavy questions (library docs, APIs), use the `research` subagent so the reading stays out of the main conversation.

The Superpowers plugin (brainstorm, plan, test first, verify before claiming done) can help with this workflow. Alex keeps it off by default on his own machine and turns it on with `/superpowers on`. It is a dev workflow only: the site never runs it, and the site copy does not claim it.

### Parallel sessions (git worktrees)

If another Claude session may be working in this folder, do not switch branches here: two sessions in one checkout overwrite each other's branch. Work in a worktree instead, a second folder next to this repo with its own branch:

1. `git fetch origin`
2. `git worktree add -b <branch> --no-track ../Foundry-Portfolio-<name> origin/main`, where `<name>` is the branch with every `/` replaced by `-` (branch `feat/new-logo` → folder `../Foundry-Portfolio-feat-new-logo`). Forward slashes work in PowerShell and in the Bash tool.
3. In the new folder run `npm ci` (not `npm install`, so `package-lock.json` stays unchanged), then copy what the task needs from the primary checkout (the folder you ran `git worktree add` in). These files are gitignored:
   - `CLAUDE.local.md` and `.claude/settings.local.json`: copy if the task needs them.
   - `.env.local`: only if the task needs live runs.
     - Plain file copy, for example in PowerShell `Copy-Item ../Foundry-Portfolio/.env.local .env.local` (the path assumes the primary checkout is `../Foundry-Portfolio`), or `cp`.
     - Never read or print it, not even to check the copy: check that it exists in the new folder with `Test-Path .env.local` (Bash: `test -e .env.local`). The Read deny rule stays in force.
     - If it may hold production values, ask Alex first. If a permission rule refuses the copy, ask Alex.
     - Tell Alex a copy was made and where.
   - `docs/private/`: private, not copied. If the task needs `HISTORY.md` or `CLAIMS.md`, ask Alex instead of copying or guessing.
   - Also not there: the gitignored `.claude/skills/*` design skills, `.vercel/`, `.agents/` and `.impeccable/`.
4. Start a new Claude session in the new folder, so its hooks and the Stop check run there. Only one folder at a time can run `npm run dev` or `npm run test:ui`: both use port 3000, and `test:ui` silently reuses any dev server already on that port, so it would test the other folder's code. Stop the other folder's dev server first.
5. Push with `git push -u origin <branch>` as usual. After the PR is merged, close that session and its dev server, then clean up from the primary checkout (in the bullets below, "this folder" means that one):
   - `git worktree remove ../Foundry-Portfolio-<name>`. If it refuses (leftover files, or a process still holds the folder), never add `--force`: run `git status` there, tell Alex, and say that the copied `.env.local` (if one was made) is still there and where (`git status` does not show it). After a successful remove, check the folder is gone: `Test-Path ../Foundry-Portfolio-<name>` in PowerShell (False is good) or `test ! -e ../Foundry-Portfolio-<name>` in Bash (exit code 0 is good). That means the copied `.env.local` is gone too. Tell Alex.
   - `git branch -d <branch>`. If git says the branch is not fully merged, never use `-D` (the hook blocks it). Update local main first (`git fetch origin` is not enough): run `git pull --ff-only origin main`, but only if this folder is on `main` and clean, and only if no other session is using this folder. Then try `-d` once more. If this folder is on another branch, do not switch branches here. Tell Alex either way. To tell how the PR was merged: run `git fetch origin`, then `gh pr view <n> --json mergeCommit --jq .mergeCommit.oid` gives the commit, and `git show -s --format=%P <oid>` lists its parents. Two parents: a merge commit. One parent: a squash or rebase merge. In that case skip the retry and tell Alex the branch name, because such a branch always needs Alex to delete it.

## Compact instructions

When compacting, keep: the current branch and PR number, the files changed so far, the latest typecheck and test results (counts and any failures), open review findings, and what Alex has approved or asked to wait on.

## Commands

```bash
npm install
npm run dev          # http://localhost:3000
npm run typecheck
npm test             # vitest, no network or key needed
npm run build
npm run test:ui      # Playwright in Chrome (e2e/), starts the dev server; BASE_URL=<site> tests the live site; recorded examples only
npm run test:ui:browsers   # @lock and @kit tests in Firefox and WebKit; once: npx.cmd playwright install firefox webkit
npm run check:smoke  # the fixed browser checks every live run's app must pass, run for real on this machine; free. Run before any paid run
npm run shots        # screenshots of a page into .shots/ (1280 and 390 px, light and dark); needs the dev server running
npm run shots:kit    # pictures of the starter kit's design base into .shots/kit/ (hand-written sample apps, not agent output); no server needed
npm run recordings:live    # rebuild the generated recording files from recordings-src/live/
npx.cmd vite-node scripts/record-live-runs.ts -- --requests 3 --confirm   # records live runs, costs money
npx.cmd vite-node scripts/run-eval.ts -- --runs 8 --confirm   # real live runs, costs money
```

On Windows PowerShell, run `npx.cmd` instead of `npx` (the `npx.ps1` script is blocked by the execution policy).

After a UI change, look at the page with `npm run shots`: see `.claude/rules/ui-check.md`.

Run `npm run typecheck` and `npm test` before pushing. The Stop hook runs the typecheck and `tests/copy.test.ts` only when uncommitted files under `app`, `components`, `lib`, `scripts`, `tests`, `docs` or `public`, or `package.json`, `tsconfig.json`, `next.config.ts` or `vitest.config.ts`, have changed. It does not run the full suite, and it skips committed work, `vercel.json`, `e2e/` and `recordings-src/`.

CI (`.github/workflows/ci.yml`) runs `npm run typecheck`, `npm test` and `npm run format:check` on every pull request and on every push to `main`. Read its result before Alex merges. It does not block Vercel's deploy by itself, so a red check on `main` still goes live unless Alex has made the check required in the GitHub branch rules.

## Layout

File map, data flow and recipes: `docs/ARCHITECTURE.md`. To add a recorded example, use the `add-recorded-example` skill.

## Modes

1. **Replay:** the request matches one of the three recorded examples. The full event stream of a real live run (real Claude output, the app's real unit tests, a real headless-Chromium test and its screenshots, and the finished app's files), played back faster than it ran. No model is called at replay time.
2. **Live:** typed idea and `ANTHROPIC_API_KEY` is set (and `FOUNDRY_LIVE` is not `off`). Each agent calls a real model. Costs money (cap $0.60 a run): keep the Anthropic console spend limit in place. Live models need thinking switched off and effort low (see `modelParams` in `lib/pipeline/config.ts`), or thinking tokens eat the short output limit.
3. **Simulated:** typed idea with no key, or over the live limits. Scripted text, labelled as such on the page. No app is built.

## Honesty rules

- Wording: call what the visitor gets a "web app" (once per section, then "it"; Nov 21, 2026). Keep "sample app", "taskly-sample" and "no app built" (simulations). Never call it an App Store app; say it is a web page that can be added to a home screen. The diagram box and share picture say "Your web app" and "Describe a small web app" (Nov 23, 2026); the Figma frames and LinkedIn's cached preview must match.
- The page must always say which mode ran. Never present simulated text as model output.
- Never hand-edit `recordings-src/live/` events or the archive folders: replay is only honest if it is the real output. Keep each recording as it came out.
- In a live run the agents work on an in-memory copy of the starter kit; its unit tests and one Playwright browser test (written by the Browser Tester, run in real headless Chromium against the bundled file) run in a Vercel Sandbox from `FOUNDRY_SANDBOX_SNAPSHOT`, network off. The simulation runs no code and builds no app. No human reviews the apps; never say "reviewed", "success rate" or "reliable". Three examples are a demo, not a success rate.
- The app preview runs in a sealed frame and keeps nothing; the saved file uses the browser's own storage. A hosted link keeps the file 30 days after its last open, 60 days at most, then deletes it. The app on it is sealed (no cookies, no network) and keeps its data only on the visitor's own device (256 KB, that link only). It can be added to a home screen or installed (a web page that opens full screen, not an App Store app; it needs a connection). Say so. Don't promise the apps are bug-free, and never say a hosted app was reviewed, published by Alex, or hosted by him.
- Runs open no pull request any more. Don't describe the output as a pull request. (Only a daily cron, `app/api/cron/close-stale-prs`, still touches old drafts on taskly-sample; see `docs/ARCHITECTURE.md`.)
- `/admin-demo` shows made-up data. It must always say so, and never be described as real usage, visitors or spend.

## Deploying

Pushes to `main` redeploy automatically through the Vercel GitHub integration (project `foundry-portfolio`). Manual deploy: `npx.cmd vercel@latest deploy --prod --yes`.
