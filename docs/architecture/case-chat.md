# Case chat

Open **Case chat** from the case sidebar, the case tabs or **More** on mobile. **Task an assistant** on the command center opens the default sample case. **Ask the case** on Overview opens the active case.

## Try a conversation

1. Pick “Why was invoice 8812 flagged?” and send. The response lists the finding, the invoice and the lead from the Northridge sample records.
2. Open the **DE-1183** citation to read the excerpt. **Open Evidence** takes you to the case page. **Use this source** adds just that record to the draft. The reply icon adds all sources from an answer.
3. With no records pinned, ask “Who owns that lead?” or “Show source 2” immediately after the invoice response. Numbered sources refer to the previous response. Finding numbers refer to the case overview.
4. Use **Edit as new branch** on a question. Change it and send. The version arrows take you between saved answers. The original thread keeps later messages and its unsent draft. **Thread history** searches titles, questions, answers and the underlying excerpts. Rename or delete the active thread there. Deletion requires confirmation.

| Control | Behavior |
| --- | --- |
| Ctrl or Command + K | Find a page or open a question as an unsent draft. The question stays out of the URL. |
| `@` | Filter case sources. Each selected record appears as a removable chip. Selected sources constrain the next turn. |
| `/` | Insert a prompt for findings, timeline, gaps or open leads. |
| Up, Down, Enter, Escape | Navigate, select or dismiss an open picker. |
| Enter, Shift + Enter | Send or add a line. Completing an input method composition does not submit. |
| Copy answer | Copy the answer and numbered record descriptions together. |
| Jump to latest | Return to the newest response after scrolling away. |

## Data and model boundaries

The route uses the console's existing typed sample data. **Case search** runs locally and returns excerpts. It uses case-specific record IDs, categories, keyword ranking and explicit follow-up references. Only findings, timeline events, unsealed evidence, people and leads are indexed. A selected record constrains both retrieval and model context. Standalone searches without a match report that result. Decision requests recognized by the review rule go to a human review message. The assistant cannot execute an approval, alter evidence or change the case.

**On-device AI** is opt-in. On compatible browsers the [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) can report an available English text model, a model requiring setup or no support. Only **Start setup** in a separate confirmation dialog can request a model download. This can use significant disk space and bandwidth. Setup receives no case data. The composer shows progress and the mode menu offers **Cancel setup**. The browser controls downloaded files. Case search stays selected until the user chooses AI. [Browser setup requirements](https://developer.chrome.com/docs/ai/get-started) vary by device.

Drafting uses an installed model and sends no prompts to a hosted provider. Each request uses a separate local session. Unscoped prompts can use the full allowed sample record set if keyword retrieval finds no matches. At most two recent related questions can accompany an unscoped prompt. A question with explicit sources excludes earlier questions. The browser receives records as data with numbered references. Output is plain text. Only references to supplied numbers are interactive. Always verify the draft against the underlying records.

Stop and the 45-second timeout release the composer even when the browser is still checking model availability. Late results cannot change another thread. Navigation cancels the request. After a failure, **Use case search** prepares a new branch with the same question and sources. It waits for the user to send. The composer allows 4,000 characters. A model draft is limited to 8,000 characters.

The console stores thread titles, drafts, questions, source IDs, answer types and generated text in session storage under a case-specific key. Excerpts are resolved from the current sample data. On reload, the console skips a damaged thread or one that references unavailable sources, warns the user and keeps the other threads and drafts. It starts fresh if none can be restored. If storage is unavailable, the open page stays usable. There is no server history, synchronization or persistent audit log for chat. Use sample data only. Any move to real case material requires server-side authorization and record filtering, an approved retention and audit policy and a separate model review. Client filtering and decision keywords provide no access-control guarantee.

## Design references

| Reference | Pattern used in Investigate |
| --- | --- |
| [ChatGPT conversation on Mobbin](https://mobbin.com/screens/f9fa472b-1f11-45f1-9132-019c2501f56d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [new chat](https://mobbin.com/screens/efb593c5-be61-47d5-a2bd-87aab6056cd2?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Quiet answer area, compact actions below messages and one persistent composer. |
| [Grok conversation on Mobbin](https://mobbin.com/screens/f8760136-ccfc-4d4c-868e-ca992d36fc4d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [editing flow](https://mobbin.com/screens/f5f415eb-08da-4177-a637-1ef54a2782ac?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Return to the latest answer and switch between saved question versions. |
| [T3 Code desktop](https://t3.codes/_astro/app-desktop.BHuzLVLF_Z6r9qf.webp) and [composer implementation guide](https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md) | Separate the thread controls from the composer. Make context and shortcuts available where the user types. |
| [Codex app](https://developers.openai.com/codex/app/) and [app demonstration](https://cdn.openai.com/devhub/videos-learn/data-analysis-fraud-spike-1080p-v1.mp4) | Show attached context before sending. Use one position for sending and stopping. |
| [assistant-ui](https://github.com/assistant-ui/assistant-ui), [LibreChat](https://github.com/LibreChat-AI/LibreChat) and [Open WebUI response component](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Messages/ResponseMessage.svelte) | Separate composer, thread and response actions. Keep prior answers recoverable through edits. Make citations inspectable. |

The implementation uses the existing TanStack route, console theme and UI primitives. The references informed interaction choices. No third-party chat application, transcript or screenshots are bundled.

## Verification

Run `pnpm test src/features/console/chat src/features/console/shell/case-shell.test.tsx` for retrieval, context, streaming lifecycle, history and component checks. Run `pnpm exec playwright test e2e/chat.spec.ts --project=chromium --project=mobile` with the project's local web server configuration for browser interactions. The streaming test supplies a deterministic browser API to exercise completion, stopping and failure without installing a model. `pnpm verify` includes the case chat accessibility check.
