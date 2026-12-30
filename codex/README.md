# Ape-PI for ChatGPT and Codex desktop

Codex desktop plugin 0.3.3. Requires Node 22+ on PATH. The installed desktop copy and this project can be on different versions.

Tried on a Mac. On Windows, starting the panel, finding Codex and saving a skill passed on test machines. Nobody has tried the panel inside the ChatGPT app there yet.

## Install

Use the [main repository instructions](../README.md#codex) or extract the [Codex ZIP](https://github.com/matveygreschner/ape-pi/releases/download/codex-v0.3.3/Ape-PI-Codex-0.3.3.zip) to a permanent folder. For the ZIP, open a terminal in the extracted folder containing `plugins` and the hidden `.agents` directory. Run these commands, then quit and reopen the ChatGPT app. If `codex` is not found, the main instructions have a line that fixes that.

```sh
codex plugin marketplace add "$PWD"
codex plugin add ape-pi@ape-pi-panel
```

Choose one installation method. The standalone ZIP uses the marketplace name `ape-pi-panel`. The GitHub installation uses `ape-pi`. Both include the same panel.

## Build from source

Run `npm ci` and `npm run build` in the `codex` directory. This generates the desktop marketplace in `release/`. All shared code is included.

## Try it

For a disposable browser demo, run `npm run dev` here, then open the printed loopback URL. Select Codex and type “add Stripe checkout”. The demo always returns a sample Stripe rewrite. Messages stay on the demo page, the skill catalog is simulated and This chat has no assistant. Stop with Ctrl+C.

1. Open the Ape-PI side panel. On the previously tested desktop build, opening a Codex or Work thread first started the server. In Chat mode, try a new conversation before the first message. Availability depends on the desktop build and workspace.
2. Set **wording for** to match your conversation. ChatGPT emphasizes audience, supplied materials and evidence. Codex emphasizes workspace permissions, reproduction and verification. The choice cannot switch conversations.
3. Choose **improve with**. Codex uses the local CLI and its current sign-in. This chat posts the rough text in the active conversation so it can resolve references. It can require host confirmation. Other choices send the text to the selected provider. See below.
4. Type in the panel. Improve or Cmd/Ctrl+Enter starts one rewrite. Sharpen expands the task, Tidy edits wording, Ask requests questions first. Push further deliberately makes a bolder version and uses your edits. It is hidden for follow-ups. Back to previous restores the earlier draft.
5. Read it. Edit changes the text. Send to this chat or Send my original hands that text to the active chat. The host can ask you to confirm before doing the work. Where supported, Put in message box appends a draft without sending. Discard drops the local draft. Cancel stops waiting. It cannot retract a request already received by a service or chat.

## Other rewriters

For a keyless trial, start Ollama on 127.0.0.1 port 11434 or the LM Studio server on port 1234. Load a model. Pick its service in the panel. Blank Model ID uses the first model returned by /v1/models. Pick an explicit ID in Settings for repeatable results. Choose a local model if data must stay on this computer. The panel cannot control a local server's own cloud routing.

For remote services use a secret manager to inject the corresponding variable into the desktop process environment before starting it. A shell export alone may not reach a desktop app launched from the Dock. Restart after changes. The bundled MCP manifest allows the names below through to the server. A configured name indicates availability only. No balance or account check is made. Do not paste a key into chat, Model ID, a prompt or plugin files. Provider calls may incur charges. The ChatGPT subscription does not supply API credit.

| Selector | Variable |
| --- | --- |
| Claude | APE_PI_CLAUDE_API_KEY |
| Gemini | APE_PI_GEMINI_API_KEY |
| OpenAI API | APE_PI_CHATGPT_API_KEY |
| OpenRouter | APE_PI_OPENROUTER_API_KEY |
| Grok | APE_PI_GROK_API_KEY |
| Mistral | APE_PI_MISTRAL_API_KEY |
| DeepSeek | APE_PI_DEEPSEEK_API_KEY |
| Groq | APE_PI_GROQ_API_KEY |
| Cerebras | APE_PI_CEREBRAS_API_KEY |
| Together | APE_PI_TOGETHER_API_KEY |
| Fireworks | APE_PI_FIREWORKS_API_KEY |
| Hugging Face | APE_PI_HUGGINGFACE_API_KEY |
| Kimi | APE_PI_KIMI_API_KEY |
| Cohere | APE_PI_COHERE_API_KEY |
| SambaNova | APE_PI_SAMBANOVA_API_KEY |
| Z.ai | APE_PI_ZAI_API_KEY |
| Kilo | APE_PI_ENABLE_KILO=1. Public prompts only. Operators may retain or train on prompts. |

The default model IDs in src/providers.ts are starting points. Check your provider's catalog and enter a supported ID if the default is unavailable. Switching providers clears the override. No automatic fallback to another provider. Errors retain the original for editing. The private build uses fixed endpoints and has no custom URL, provider login screen or automatic model upgrades.

## Privacy and skills

The desktop host transports tool calls. Codex uses an ephemeral CLI run. This chat adds a visible message to chat history. Other services receive the prompt and rewriting instructions, including edits when you push. Settings, model ID, dismissed skill names and counts live in ~/.ape-pi-panel/panel.json. This chat temporarily stores its reply and settings under replies/ for another server process. Pickup or cancellation clears it. Requests expire in five minutes. A reply nobody picked up is kept for up to an hour, and so is a finished rewrite, in memory only. If panel.json cannot be read, suggestions are off and the first save keeps the old file as panel.json.damaged. A sweep runs every 30 seconds and on server startup. A stopped server cannot clean up until restarted. Reloading drops the on-screen draft. Forget clears counts only. Token detection is partial. Keep secrets out. On a Mac the files can be read by your user account only. On Windows they get the access rules of your user folder.

### Find a skill without a prompt

Use the separate box at the bottom. Type “find me a skill that helps write better” and press Enter or Search. The main prompt can stay empty. The panel extracts “writing clearly” locally and searches the public catalog. Use Shift+Enter for another line. Try “@vercel-labs react” to restrict results to one publisher. Previous and Next show up to three screened matches. Read it first opens the public listing. Source opens the repository. Not this one dismisses that skill by name for future searches.

In a chat with the plugin enabled, ask “Find a skill for React performance” or invoke the find-skills skill. The read-only find_skills tool looks up options without installing them. ChatGPT can inspect links when the host exposes the tool. Local installation belongs to Codex.

### Automatic suggestions

Improve and Push further also search in the background for both targets when a public topic is recognized. Suggestions start on for new profiles. A saved Off stays off. Change Settings → Suggest skills automatically. The existing rewrite call can suggest a topic. The panel filters it through a public vocabulary, with a local fallback based on the prompt. No extra AI call is needed. Results appear below the draft, without changing it. If a manual search is active, use For this prompt to see the automatic results. Manual search remains available with suggestions off.

The finder sends extracted terms and any requested publisher to skills.sh and repository names to GitHub. Manual searches can retain unfamiliar words, so keep private details out of the finder. Local extraction is heuristic and English-first. Try explicit keywords if it guesses wrong. Searches may retry shorter terms and label those results partial. The checks require at least 1,000 installs, 100 stars and two audits with no failures and at most one warning. Read the skill and warning first. Those signals do not guarantee safety. Get skill shows a confirmation. Install for all projects saves text files to ~/.agents/skills. If a Codex draft is present, the panel adds a dollar-prefixed skill reference to it. A standalone installation leaves the main box alone. Reopen Codex if discovery lags. Text-only downloads may omit binary resources.

## Verification

Run `npm ci` if needed, then `npm test`. The build reads ./shared/hooks. It rebuilds dist and release. Chrome UI checks skip when Chrome is missing. Set CHROME to its executable on other systems. See research/sidebar.md for 0.3.0 checks. Run node dev/find-check.mjs --live for one real Codex lookup using your plan.
