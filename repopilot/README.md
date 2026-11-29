# RepoPilot

RepoPilot maps an unfamiliar codebase and finds a cited starting point for one bug or feature request. It creates optional patch drafts for review; it never executes repository code or writes changes into an uploaded project.

## Run locally

From the ShopLedger repository root, install its dependencies once with `npm.cmd ci`, then start RepoPilot:

```powershell
node repopilot/server.js
```

Open <http://localhost:4173>. The sample project works without signing in. For real analysis, select **Continue with ChatGPT** and approve the requested ChatGPT plan usage in the OpenAI sign-in page. RepoPilot uses the account's `gpt-6-luna` model when available. This uses eligible ChatGPT/Codex allowance, not an OpenRouter API key; access and usage limits depend on the signed-in account and the Build with Codex benefit.

OAuth access and refresh tokens are kept in the current Windows user's local app data directory (`%LOCALAPPDATA%\\RepoPilot`) and never sent to browser storage. On other platforms they are stored under the user's local data directory with owner-only file permissions. Use **Disconnect** in RepoPilot or ChatGPT settings to end plan access. Repository excerpts are sent to OpenAI only after you request analysis.

## Limits and privacy

- Up to 100 files, 100 KB per file, and 1 MB total text per session.
- Supported source, config, and documentation text only; generated, hidden, binary, and likely secret files are filtered.
- Repository sessions are held in server memory for up to 20 minutes and are cleared on browser exit when possible.
- Selected excerpts are sent to OpenAI only when you analyze a task. The demo makes no AI request.
- ChatGPT plan usage requires explicit sign-in consent and is subject to the account's available models and usage limits.
- A patch draft is text for review and download. It is never applied or executed.

## Tests

Run `node --test repopilot/test` from the repository root. Tests use in-memory fixtures and do not access ShopLedger data.
