<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" width="128" alt="Ape-PI logo: a Neanderthal face">
  </picture>
</p>

<h1 align="center">Ape-PI</h1>

<p align="center"><b>Another AI improves your prompt before Claude sees it.</b><br>A Claude Code plugin. You are the API.</p>

<p align="center">
  <img alt="Version 0.6.2" src="https://img.shields.io/badge/version-0.6.2-1d1d1f">
  <img alt="Proprietary license" src="https://img.shields.io/badge/license-proprietary-1d1d1f">
  <img alt="21 AIs" src="https://img.shields.io/badge/AIs-21-1d1d1f">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-1d1d1f">
</p>

People already paste a rough prompt into another AI, ask it for a better one, and copy the result into Claude. Ape-PI does that inside Claude Code in one step, and you approve the rewrite before Claude sees it.

| 1. Type | 2. Another AI rewrites it | 3. You approve |
| :-- | :-- | :-- |
| A rough prompt, in the chat box as usual. | ChatGPT, Gemini, Codex, Claude, an open model on your own computer, 15 other services, or one of your own. | **Send to Claude**, **Edit**, **Send my original** or **Discard**. |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install ape-pi --marketplace matveygreschner/ape-pi
```

Answer `y` to add the marketplace, then press Enter for the user scope. Or from a shell:

```
claude plugin install ape-pi --marketplace matveygreschner/ape-pi
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `matveygreschner/ape-pi`, then **Add plugin**. Installed at the user scope, it loads in every Claude Code session on that computer: terminal, desktop app and IDE.

It works straight away: a row appears above the prompt box, set to **Claude**. Type a prompt as usual. The rewrite shows above the prompt box next to what you wrote, and you choose **Send to Claude**, **Edit**, **Send my original** or **Discard**. All settings are optional.

## Connecting another AI

Pick one in the row's dropdown. If it is not connected, the row shows a **Connect** button and the steps; until it is connected, your prompts go to Claude as typed. A pasted key is tested with one real call. A key the service refuses is not saved, and the row says why so you can try again. Any other key is saved and the row says **connected**; if the test call failed for another reason (no credit, a model that moved), a notice says so.

| AI | What you need | What Connect does |
| --- | --- | --- |
| Claude | Nothing | Uses the Claude you are already signed in to. |
| OpenRouter | A free OpenRouter account | Opens a sign-in page in your browser. Press Authorize, paste the code it shows. One sign-in reaches GPT, Gemini, Grok and more. With no credit on the account, pick the model `openrouter/free`. |
| Kilo | Nothing | Shows what Kilo may do with your prompts, with a **Use Kilo** button: nothing goes to Kilo until you press it, and **Disconnect** takes that back. Free models with no key and no account, about 200 rewrites an hour. Whoever runs a free model may keep your prompts and train on them, so leave private details out. A rewrite from Kilo is never sent without asking. |
| Gemini | A Google account | Opens Google AI Studio's key page. Create a key and paste it. The free tier needs no billing; Google may use what you send on it to improve its models. |
| Codex | A ChatGPT plan and OpenAI's Codex tool | Uses your ChatGPT plan with no API key. If Codex is signed out, Connect opens the ChatGPT sign-in. On a Mac with the ChatGPT app, Codex is found by itself. |
| ChatGPT | An OpenAI API key with prepaid credit | Opens the key page. The API is billed apart from a ChatGPT subscription; to use the subscription, pick Codex. |
| Grok, Mistral, DeepSeek, Kimi, Cohere | An API key from that company | Opens its key page. Paste the key. Cohere's trial key is free for 1,000 calls a month. |
| Groq, SambaNova, Z.ai, Vaaya, Cerebras, Together, Fireworks, Hugging Face | An API key from that service | These run open models (GPT-OSS, Qwen, DeepSeek, GLM and more). Opens the key page. Free with no card as of December 2026: Groq (daily limits), SambaNova (20 calls a day), Vaaya (it asks for a GitHub account at least 90 days old) and Z.ai's GLM-4.7-Flash (its newer Flash models are paid). Cerebras gives a one-time trial credit and asks for a card, Together asks you to buy credit first, and Hugging Face gives free accounts no credit for this. |
| Ollama, LM Studio | The app on your computer, with a model downloaded | Open models on your own computer: no key, and the prompt stays on your computer unless the model you run is one of the app's cloud models. Uses the first installed model unless you pick another. |
| Custom | Any other service that speaks the OpenAI chat format | Set its address in the plugin's settings. It must start with `https`, unless it is on your own computer. |

The **model** dropdown in the row lists the models the connected service offers; your pick is remembered. A service that will not list its models gets a **Model** button and a box to type the ID instead.

Keys from Connect are saved on your computer in Ape-PI's own settings file, as plain text, and the box you paste into does not hide them. **Disconnect** in the row removes one. A key is sent only to the service it belongs to. The Custom key is set in the plugin's settings instead, where Claude Code keeps it with its other secrets.

## Sharing the screen with other plugins

Other plugins, such as Ponytail, draw their own rows above the prompt box. Ape-PI's row has two controls for that, and both are remembered between sessions:

- **Minimize** shrinks Ape-PI to one short line; **Maximize** restores it. Minimized is not off: a prompt waiting for your approval still opens the row in full.
- **Hide other plugins** leaves only Ape-PI's row above the prompt; **Show other plugins** brings the rest back. The other plugins keep running: only their rows are hidden.

## What the rewrite does

The other AI is told how Claude Code works and writes the prompt an expert user would send in your place. It first works out what kind of prompt yours is and what you are after. The row shows that reading in one line, such as **Read as an open idea: You want Ape-PI to look like a finished product**, so you see how your words were taken before anything is sent. That line is for you; Claude never gets it.

| Your prompt | What the rewrite does |
| --- | --- |
| A pick from the chat ("do number 4 from that list") | Stays small. The item is written out and nothing is added. |
| A task ("the dropdown is empty for Groq, fix it") | Gets the working method it lacks: the outcome, what to read or reproduce before changing anything, the order of work, a check Claude can run, and a report in plain words with the command it ran, what that showed, and how you can see the result for yourself. A bug is made to happen first and gets a test that fails before the fix and passes after it. A fault you only suspect ("looks off", "check the date logic") stays a suspicion: Claude finds out first and fixes only what turns out to be wrong. |
| Something new, built from nothing ("make me a website for my bakery") | Claude looks at what the folder already holds, builds on what belongs to the same thing, and starts in a folder of its own beside anything unrelated. Where there is nothing, it picks the simplest tools itself and says why in a line. It gets the smallest version running from end to end first, shows that it runs, and then builds the rest of the idea on it. When the job is to rename, move or delete your own files, it tries on a copy first and shows what would change. It ends with plain steps to start it, what you should see, and what it would add next. |
| An open idea or a single word ("onboarding", "make it feel more professional") | Is carried further than you spelled out: the aim in your words, what excellent would look like, two or three directions worth weighing (one you did not mention), and how far to go: Claude does what serves the aim most and lists the far bigger ideas in its report, for you to choose from. |
| A question | Stays a question, with what a good answer has to cover. |

It may not invent files, causes, numbers or limits. What it cannot see, it tells Claude to find out. When a rewrite names a command, file or link that is in nothing the rewriter was shown, drops one you typed, sets a limit you did not type ("the smallest change", "keep the fix to", "don't touch", "don't open", "wait for my yes"), or copies a count of tests from an earlier message, the AI that wrote it gets one chance to mend exactly that: it is told what was found, and the mended rewrite is used only if it passes the same check and differs from the first by at most one sentence for each thing found. This happens once at most, with a wait of at most 8 seconds, and a rewrite that passes the check costs no extra call. A mended rewrite says **Mended after a check** with what was found, so you can see what changed. Measured on 192 real rewrites, about one in seven needed it, and it took two to seven seconds, usually about three. Codex is not asked a second time, as it takes too long to start. When the mend does not clear it, the row says **Check before sending** and names what was found, and "Send without asking" holds that rewrite for you to read.

**Push further**, on a ready rewrite, asks for a bolder version of the same prompt: a higher bar and the directions a specialist would raise. With Claude picked it comes from a stronger model and takes a few seconds longer. A pushed rewrite always waits for you, whatever your settings, and if the push fails or you cancel it, your first rewrite comes back. A pick from the chat has no Push further: it is meant to stay small. A single word or a short idea, which the chat box would send as typed, goes in the row's own box with **Improve**.

With **Claude** picked, the rewrite is made for the project it is going to. Claude reads that project's `CLAUDE.md` (or `AGENTS.md` where there is none), `README.md`, and whichever of `package.json`, `pyproject.toml`, `Cargo.toml` and `go.mod` it has, its latest commits and its file names, so the rewrite can name your real files, tests and commands. No other file is opened, and the usual names for a file that holds a key or a password (`.env`, `id_rsa`, `secrets.yml`, a `.pem` file and the like) are not even listed. That is a list of names, so an unusual one can still appear, as a name only. Reading a project takes a few hundredths of a second; if it ever takes more than a second and a half, the rewrite is made without the project and the row says so. It picks the project your prompt names, by name ("the shop app" finds `shop-app`) or by path, and then sends that one alone. With none named it takes the project this chat has been working in and the one the session runs in. A folder counts as a project only if it has a `.git`, a package file or a `CLAUDE.md` of its own, so a plain folder is never sent, and neither is your home folder, Desktop, Documents, Downloads, the top of a cloud drive (iCloud Drive, Dropbox, OneDrive, Google Drive), Claude Code's own folder, or a folder that is only a link to one of those. The row says what was used: **Claude used: this chat, my-app**.

The rewrite also fits this chat: Claude rereads the newest messages and any older part that matches your prompt, so "that bug", "number 4 from that list" or "do the same for the others" becomes the bug, the item or the others you actually discussed, and work already done is not asked for again. A message you send while Claude is still working is the one thing it cannot reread: Claude Code does not show those to a plugin. The other AIs see only your prompt, never the chat or the project. Once a chat is five prompts in, the row says so when another AI is picked, with a **Use Claude** button and a **Hide** button.

## What goes to Claude as typed, with no wait

Short prompts (under 5 words by default; in Chinese and Japanese, two characters count as one word), slash commands, `!` and `#` lines, prompts with attachments or `@file` mentions, and any prompt typed while another one is being held.

## What leaves your machine

Your prompt text goes to the AI you picked, and nowhere else: no files and no conversation history to any AI but Claude. Anything you type in a prompt, secrets included, is read by that service. With Claude picked, Claude also rereads the newest part of this chat and older parts that match your prompt, its words only (no tool output, about 30,000 characters at most), and the project files named above: no other file is opened, only listed by name. With "Send without asking" on, the project is left out, because a project's files can be a stranger's and nobody would read the rewrite first; the chat is still reread. A rewrite that waits for you then says so: **Claude used: this chat, no project, as Send without asking is on**. With Claude or Off selected, nothing goes to anyone new. Codex runs outside your project folder, in its read-only sandbox, with its shell and web search tools off.

What comes back is treated as untrusted text. Characters you cannot see, which could hide instructions from you, are taken out. A rewrite that starts like a command (`/`, `!`, `#`), or is far longer than a rewrite needs, is refused. You see the rewrite before it is sent, unless you turn on "Send without asking". Even then a rewrite waits for you when your prompt was read as an open idea, when it is much longer than what you typed, when it has a **Check before sending** or **Mended after a check** line, or when you asked for it with **Push further**. That setting never applies to Custom, Ollama, LM Studio or Kilo, whose answers always wait for you.

## Settings

Rewrite style (sharpen, tidy, ask), the shortest prompt to improve, "Send without asking", the model each service uses, and the custom AI's address.
