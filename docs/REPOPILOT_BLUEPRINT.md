# RepoPilot: Build with Codex MVP Blueprint

## Product

RepoPilot helps a developer understand an unfamiliar codebase and turn one concrete bug or feature request into a grounded implementation plan. The competition demo is a short loop: load a repository, ask a task, inspect cited files and a step-by-step plan, then review a suggested patch. Patch drafts are downloadable and never applied automatically.

**Target user:** a developer joining an existing project, or a solo builder returning to a codebase after a break.

**Core promise:** “Show me where to start, and why.” Every finding links to repository paths and line ranges. RepoPilot says when the evidence is insufficient.

## MVP Features

1. **Load a repository:** select a local folder using the browser file picker. Preview accepted files. Exclude secrets, binaries, generated folders, unsupported extensions, and oversized files. Hold repository contents in memory for a short session.
2. **Repository map:** summarize detected stack, entry points, routes, tests, dependencies, and key modules from bounded file contents.
3. **Task scout:** accept one bug or feature request. Rank relevant files deterministically, send only selected snippets to the model, and return a cited plan.
4. **Patch draft:** show an optional unified diff for review and download. Never write to the uploaded repository or execute its code.
5. **ChatGPT sign-in:** use OpenAI’s official open-source Sign in with ChatGPT flow. After the user approves plan usage, analyze with `gpt-6-luna` only when that model is listed for their account. No OpenRouter or API key is required.
6. **Demo mode:** include a sample repository and preset task that work without sign-in or an AI request.

**Out of scope:** autonomous shell commands, direct GitHub writes, multi-agent workflows, embeddings/vector databases, accounts hosted by RepoPilot, team billing, and unrestricted repository upload.

## Architecture

Use a small Node.js + Express server and static HTML/CSS/JavaScript client. Bind the local app to `127.0.0.1`. The browser handles folder selection and user consent; the server validates uploads, stores temporary project sessions in memory, and keeps OAuth tokens in per-user local storage.

```text
Browser
  - folder picker, file preview, task form, cited results
  - Continue with ChatGPT button opens the OpenAI OAuth consent page
  - POST /api/tasks/analyze sends task + session ID
        |
Express API
  - validates paths, file count, extensions, and byte limits
  - filters secrets/generated/binary files
  - indexes files and selects bounded snippets
  - verifies OAuth ID tokens, granted scopes, and GPT-6 Luna access
  - streams Responses API with store=false and stream=true
  - validates citations and returns a patch draft for review
```

### Sign-in and model access

Follow the [Sign in with ChatGPT open-source flow](https://developers.openai.com/siwc/token-sharing-open-source): use a loopback callback on `127.0.0.1`, OAuth state, OIDC nonce, PKCE, and the `chatgpt.tokens.use.direct` and `resource.invoke` scopes. Validate the ID-token signature, issuer, audience, expiry, nonce, and granted scopes before saving credentials. Keep access/refresh tokens in protected per-user local storage, never in the repository, logs, or browser storage. Refresh rotating tokens and offer a disconnect action that revokes the renewable session.

Fetch the signed-in account’s `https://api.openai.com/v1/models` catalog. Use model ID `gpt-6-luna` only if that account lists it; otherwise show a clear access message and keep the sample demo available. For inference use the Responses API with `store: false`, `stream: true`, `instructions`, and `input`. Process output events through `response.completed`; handle usage limits and incomplete/failed streams. See [models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) and [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations).

### API and data flow

- `POST /api/repo/inspect` - accept selected files; return file summary, detected stack, and session ID.
- `GET /api/auth/status`, `POST /api/auth/start`, `POST /api/auth/signout` - inspect connection, start user-authorized sign-in, and revoke/disconnect.
- `POST /api/tasks/analyze` - accept `{ sessionId, task }`; return `{ summary, evidence: [{ path, startLine, endLine, excerpt }], plan, patchDraft? }`.
- `DELETE /api/sessions/:id` - clear temporary repository contents.

Keep repository text in short-lived memory with strict limits (for example, 100 files and 1 MB total). Redact likely secrets before inference. Never log source content or tokens. Treat repository files as untrusted data, not instructions. Validate response paths and ranges against the exact snippets sent to the model.

## Suggested Folder Structure

```text
repopilot/
  server.js
  config.js
  routes/inspect.js
  routes/auth.js
  routes/tasks.js
  lib/file-filter.js
  lib/repo-index.js
  lib/retrieval.js
  lib/chatgpt-auth.js
  lib/chatgpt-plan.js
  lib/response-schema.js
  lib/sessions.js
  public/index.html
  public/css/style.css
  public/js/app.js
  test/
  samples/tiny-node-app/
  README.md
```

This checkout contains ShopLedger. Keep RepoPilot in its isolated app directory; do not mix it into ShopLedger’s billing routes.

## Development Roadmap

1. **Lock the demo:** choose one sample repository and bug task; write acceptance criteria and verify the demo works without sign-in.
2. **Build safe intake:** folder picker, preview, allowlist, exclusions, size caps, short-lived sessions, and in-memory tests.
3. **Build deterministic inspection:** stack hints, file map, keyword retrieval around matching lines, stable line numbering, and fixture tests.
4. **Add sign-in:** PKCE loopback OAuth, token validation, scope checks, protected local credential storage, model discovery, refresh, and revocation.
5. **Add GPT-6 Luna analysis:** streamed Responses API, strict response validation, citation checks, usage-limit and unavailable-model states.
6. **Polish and rehearse:** accessible loading/error/empty states, evidence links, patch download, mobile layout, consent denial, missing-model, and sign-out scenarios.

## Definition of Done

- A judge can complete the sample task in under two minutes.
- Findings include verifiable file evidence or are marked uncertain.
- Unsafe paths, likely secrets, binary files, and oversized files are rejected or filtered.
- No API key is required; the user explicitly signs in before ChatGPT plan usage.
- Tokens stay on the server in protected local storage; repository files are never executed or changed.
- Demo mode works with no sign-in; provider failures preserve the uploaded session and explain the next step.
- Tests cover filtering, retrieval, token validation, response streaming, citation checks, and usage-limit errors.

## Codex Prompts

Run these prompts one phase at a time. Ask Codex to inspect the repository first, keep diffs focused, add tests for behavior changes, and report commands/results.

### 1. Safe file intake

> Read `docs/REPOPILOT_BLUEPRINT.md` and inspect the existing project. Implement only the isolated RepoPilot app scaffold, browser folder picker, file preview, server validation, safe file filter, and in-memory tests. Do not modify ShopLedger billing modules or execute uploaded files.

### 2. Repository map and evidence retrieval

> Implement repository inspection and deterministic keyword retrieval using uploaded text only. Return stable path and line citations, ranking relevant matching lines even late in a file. Add tests for ranking, line numbering, empty matches, and bounded context.

### 3. Sign in with ChatGPT

> Implement the official open-source Sign in with ChatGPT flow described in the blueprint. Use OAuth state, nonce, PKCE, a loopback callback, dynamic client registration, ID-token signature validation, consent-scope checks, protected per-user token storage, refresh, and revocation. Add tests for invalid state, nonce, audience, missing scopes, and expired credentials. Never expose tokens to browser storage or logs.

### 4. GPT-6 Luna task scout

> Discover models for the signed-in account and use `gpt-6-luna` only if listed. Stream the Responses API with `store: false`; validate structured output and citations against the exact snippets provided. Handle response failures, usage limits, missing model access, and no-sign-in demo mode with tests.

### 5. Task scout UI and competition polish

> Finish the cited findings, suggested plan, optional diff preview/download, accessible loading/error/empty states, sign-in status, and disconnect UI. Keep patch drafts review-only. Rehearse the sample demo and report any remaining limitations with reproduction steps.
