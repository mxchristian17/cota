# Agent eval runner

Runs the agent evaluation set (`src/agent/eval/`) in the real app, in the browser, with free-tier models, and records
one video per case. **Local only (Linux)**: it refuses to run live when `CI=true`. CI runs the same cases in replay
with vitest (`src/agent/eval/eval.replay.test.ts`), without keys or video.

## What it does

- Builds the app (`vite build`), serves it with `vite preview` and opens it in Chromium inside its own Xvfb display
  (your desktop is not touched): kiosk mode, no automation bar, device pixel ratio 1, agent panel open.
- The "user" moves the system pointer with `xdotool` (smooth moves), types the prompt at human speed, presses
  *Send* and, in *Ask* mode, shows each batch and presses *Run*. At the end it fits the drawing and, for solids,
  orbits slowly.
- Every model call goes through the runner (Playwright `route.fetch`): it waits for its free-tier quota, records the
  provider's answer as a cassette (no headers, no keys) and stops the turn at the case budget.
- The verdict replays the recorded cassette through the same harness and checks as CI (`live.eval.ts`); if the
  browser and the harness disagree, the case is `diverged`.
- Video: lossless capture in real time (`x11grab`, cursor drawn), then H.264 MP4 (`-crf 18 -preset slow
  -pix_fmt yuv420p -movflags +faststart`, 30 fps), 1920×1080 by default.
- Screen guards: a key or an email on screen deletes the video and stops the run; a private brand or a name from the
  hashed competitor list (`src/agent/eval/denylist.ts`) marks the case as not usable as a showcase video.

## Setup

```bash
sudo apt install xvfb ffmpeg xdotool
npm ci && npx playwright install chromium
```

`--provider zai` drives the app's GLM preset (`https://api.z.ai/api/paas/v4`); with another `--base-url` (for
example the Coding Plan one) it uses the OpenAI-compatible provider. Smoke with the free GLM model:
`npm run agent:eval:live -- --provider zai --model glm-4.7-flash --cases <ten case ids>`.

Keys come **only** from environment variables in your terminal: `COTA_EVAL_KEY_GEMINI`, `COTA_EVAL_KEY_ZAI`,
`COTA_EVAL_KEY_OPENROUTER`. Keep them in a file outside the repository (mode `600`) and `source` it; never commit
them. The runner never writes them to cassettes, manifests or logs.

## Commands

```bash
npm run agent:eval:live -- --provider gemini --model <free model id> --reps 2 --dry-run   # estimate vs today's quota
npm run agent:eval:live -- --provider gemini --model <free model id> --reps 2
npm run agent:eval:live -- --provider gemini --model <free model id> --resume              # next day, same run
npm run agent:eval:live -- --promote <run-id>          # copy passing cassettes to src/agent/eval/cassettes/
npm run agent:eval:replay -- --record [--cases a,b]    # cassettes in the browser, recorded, no quota
npm run agent:eval:index -- <run-dir> --index-dir DIR  # copy the light index (no videos) somewhere else
npm run agent:eval:live -- --help
```

Quota defaults per provider and model are in `quotas.ts` (pass your account's limits with `--rpm/--rpd/--tpm/--tpd`).
When the daily quota runs out, or the provider asks to wait more than 10 minutes, the run stops cleanly: the current
case is `interrupted` and the runner prints when and how to resume. Finished cases are never run again.

## Sub-agent cases

Cases of the `subagents` category declare model profiles (`profiles`), so the agent gets `delegate`; in the harness
every profile uses the cassette's (or the run's) model. Sub-agents call the model in parallel and their calls do not
interleave in a fixed order, so each interaction of a sub-agent carries `thread` (its task, as the main agent wrote
it) and the replay plays each thread in its own order; the main agent's interactions have no `thread`. Live runs
record the thread on their own. The `used` check counts how many times a tool was called, sub-agents included.

Parallel calls multiply the requests per minute: without `--cases`, a live run leaves the `subagents` category out,
so those cases run on a separate day (`--cases sub-parallel-parts`). Within a case, requests that arrive together
take the quota one at a time.

## Output

In `--out`, `$COTA_REC_DIR` or `<repo>/.recordings/` (git-ignored), one folder per run:
`videos/<case>-r<n>.mp4`, `thumbs/<case>-r<n>.jpg`, `cassettes/<case>-r<n>.json`, `manifest.json` and
`manifest.md` (one record per case and repetition, with an automatic `showcase` flag and an empty manual `rating`),
`report.md` and `state.json`. With `--index-dir` or `$COTA_EVAL_INDEX_DIR`, the light index (manifest, report and
thumbnails up to 50 KB) is also copied there after every case; manual ratings in that copy are kept.

## Tests

`npx vitest run tools/agent-eval` (no browser). `COTA_EVAL_BROWSER_TESTS=1 npx vitest run
tools/agent-eval/run.browser.test.ts` runs the runner end to end (replay with and without video, and a "live" run
against a simulated OpenAI-compatible provider on 127.0.0.1 that hits the quota and resumes); it needs Xvfb, ffmpeg,
xdotool and Chromium and never runs in CI.
