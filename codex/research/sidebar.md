# Desktop panel 0.3.0

The active desktop sidebar measured 319 by 805 CSS pixels on this Mac. That is the primary layout target. The navigation occupies one row, the two choices share a row, and the main task comes before discovery. A full result follows the prompt and its actions. Long drafts scroll vertically.

## Discovery

- Standalone search accepts a public request like “find me a skill that helps write better”. A local English keyword extractor produces “writing clearly”. It requires neither an open draft nor a rewrite provider. For less common tasks try concise terms. Optional @owner filters the catalog and is checked again locally.
- With suggestions enabled, both target modes request a topic alongside the rewrite. A local public vocabulary filters the suggestion or recognizes a topic from the prompt. Unknown topics are skipped. Suggestions use their own job. A manual query has priority on screen and the automatic matches remain under For this prompt. Search is independent of Send.
- Catalog terms and owner go to skills.sh. Names of candidate repositories go to GitHub. User-provided search terms are public. The finder is separate from the prompt box. It never forwards a draft as the manual search query. No model is called to rank the results.
- The read-only find_skills tool supports natural-language discovery in chat. It returns metadata and links without installation handles. Only a panel offer can start an installation. The user reviews the skill and confirms the all-projects Codex scope. No automatic installation, no prompt execution and no attempt to add local files to ChatGPT.

## Vercel comparison

Reviewed the upstream [find-skills instructions](https://github.com/vercel-labs/skills/blob/main/skills/find-skills/SKILL.md), [CLI command](https://github.com/vercel-labs/skills/blob/main/src/commands/find.ts), [search API](https://github.com/vercel-labs/skills/blob/main/src/api/search.ts) and [ranking implementation](https://github.com/vercel-labs/skills/blob/main/src/sources/search.ts). Tree inspected at cf40f6eb937e8ec9212250622e95d59b276f6802. The finder is shared across agents. The target matters for installation.

The panel implements its own query extraction and ranking. It keeps the full request's catalog results first. For fewer than ten hits it searches again with each unique term omitted in turn. Additional matches are deduplicated, ordered by repeat appearances, best position and installs, and marked partial. It considers up to 25 catalog entries and shows up to three passing skills, one at a time. The existing Ape-PI audits, reputation thresholds, installed-skill filtering and refusal list still apply. This intentionally shows fewer results than the CLI. No leaderboard fetch, CLI execution or third-party installation happens on search. GitHub rate limits, audit markup changes and missing metadata can reduce results.

## Checks

Run npm test for offline tests, including a real Chrome iframe against the test host. The layout checks exercise 240, 260, 280, 300, 319, 320, 360, 400, 480, 560 and 760 px. They verify overflow, bottom placement, selection, manual and automatic search, opt-out, privacy, cancellation and confirmation. Use node dev/find-check.mjs --live for an optional signed-in Codex query.

Live checks used public searches for Stripe, React and writing. A Codex CLI session returned three Vercel React matches from the read-only tool. The production HTML in a Chrome host ran real Codex rewrites with both target choices and automatically looked up React performance. The writing example returned three matches, led by writing-clearly-and-concisely. Catalog results and counts can change. The native desktop panel showed the finder and a connected Codex provider. The ChatGPT-target checks used Codex as rewriter. No live installation of a discovered skill.
