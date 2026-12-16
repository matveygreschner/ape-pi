<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" width="128" alt="Ape-PI logo: a Neanderthal face">
  </picture>
</p>

<h1 align="center">Ape-PI</h1>

<p align="center"><b>Another AI improves your prompt before Claude sees it.</b><br>A Claude Code plugin. You are the API.</p>

<p align="center">
  <img alt="Version 0.5.2" src="https://img.shields.io/badge/version-0.5.2-1d1d1f">
  <img alt="Proprietary license" src="https://img.shields.io/badge/license-proprietary-1d1d1f">
  <img alt="17 AIs" src="https://img.shields.io/badge/AIs-17-1d1d1f">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-1d1d1f">
</p>

People already paste a rough prompt into another AI, ask it for a better one, and copy the result into Claude. Ape-PI does that inside Claude Code in one step, and you approve the rewrite before Claude sees it.

| 1. Type | 2. Another AI rewrites it | 3. You approve |
| :-- | :-- | :-- |
| A rough prompt, in the chat box as usual. | ChatGPT, Gemini, Codex, Claude, an open model on your own computer, or 12 other services. | **Send to Claude**, **Edit**, **Send my original** or **Discard**. |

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
| OpenRouter | A free OpenRouter account | Opens a sign-in page in your browser. Press Authorize, paste the code it shows. One sign-in reaches GPT, Gemini, Grok and more. |
| Gemini | A Google account | Opens Google AI Studio's key page. Create a key and paste it. The free tier needs no billing. |
| Codex | A ChatGPT plan and OpenAI's Codex tool | Uses your ChatGPT plan with no API key. If Codex is signed out, Connect opens the ChatGPT sign-in. On a Mac with the ChatGPT app, Codex is found by itself. |
| ChatGPT | An OpenAI API key with prepaid credit | Opens the key page. The API is billed apart from a ChatGPT subscription; to use the subscription, pick Codex. |
| Grok, Mistral, DeepSeek, Kimi, Cohere | An API key from that company | Opens its key page. Paste the key. Cohere's trial key is free for 1,000 calls a month. |
| Groq, Cerebras, Together, Fireworks, Hugging Face | An API key from that service | These run open models (Llama, Qwen, DeepSeek, GLM and more). Opens the key page. Groq has a free tier; Together asks you to buy credit first. |
| Ollama, LM Studio | The app on your computer, with a model downloaded | Open models on your own computer: no key, and the prompt stays on your computer unless the model you run is one of the app's cloud models. Uses the first installed model unless you pick another. |
| Custom | Any other service that speaks the OpenAI chat format | Set its address in the plugin's settings. It must start with `https`, unless it is on your own computer. |

The **model** dropdown in the row lists the models the connected service offers; your pick is remembered. A service that will not list its models gets a **Model** button and a box to type the ID instead.

Keys from Connect are saved on your computer in Ape-PI's own settings file, as plain text, and the box you paste into does not hide them. **Disconnect** in the row removes one. A key is sent only to the service it belongs to. The Custom key is set in the plugin's settings instead, where Claude Code keeps it with its other secrets.

## Sharing the screen with other plugins

Other plugins, such as Ponytail, draw their own rows above the prompt box. Ape-PI's row has two controls for that, and both are remembered between sessions:

- **Minimize** shrinks Ape-PI to one short line; **Maximize** restores it. Minimized is not off: a prompt waiting for your approval still opens the row in full.
- **Hide other plugins** leaves only Ape-PI's row above the prompt; **Show other plugins** brings the rest back. The other plugins keep running: only their rows are hidden.

## What the rewrite does

The other AI is told how Claude Code works and rewrites your prompt the way an expert user would: the outcome first, what to read or reproduce before changing anything, a plan or root cause before edits, a check Claude can run, your limits, and what to report back. A vague ask like "make it better" becomes an audit, a ranking and the top fixes. It may not invent files, causes or requirements; what it cannot see, it tells Claude to find out.

With **Claude** picked, the rewrite is made for the project it is going to. Claude reads that project's `CLAUDE.md` (or `AGENTS.md`), README and package file, its latest commits and its file names, so the rewrite can name your real files, tests and commands. It picks the project your prompt names, by name ("the shop app" finds `shop-app`) or by path, and then sends that one alone. With none named it takes the project this chat has been working in and the one the session runs in. A folder counts as a project only if it has a `.git`, a package file or a `CLAUDE.md` of its own, so a plain folder is never sent, and neither is your home folder, Desktop, Documents or Downloads. The row says what was used: **Claude used: this chat, my-app**.

The rewrite also fits this chat: Claude rereads the newest messages and any older part that matches your prompt, so "that bug", "number 4 from that list" or "do the same for the others" becomes the bug, the item or the others you actually discussed, and work already done is not asked for again. A message you send while Claude is still working is the one thing it cannot reread: Claude Code does not show those to a plugin. The other AIs see only your prompt, never the chat or the project. Once a chat is five prompts in, the row says so when another AI is picked, with a **Use Claude** button and a **Hide** button.

## What goes to Claude as typed, with no wait

Short prompts (under 5 words by default; in Chinese and Japanese, two characters count as one word), slash commands, `!` and `#` lines, prompts with attachments or `@file` mentions, and any prompt typed while another one is being held.

## What leaves your machine

Your prompt text goes to the AI you picked, and nowhere else: no files and no conversation history to any AI but Claude. Anything you type in a prompt, secrets included, is read by that service. With Claude picked, Claude also rereads the newest part of this chat and older parts that match your prompt, its words only (no tool output, about 30,000 characters at most), and the project files named above: no other file is opened, only listed by name. With "Send without asking" on, the project is left out, because a project's files can be a stranger's and nobody would read the rewrite first; the chat is still reread. A rewrite that waits for you then says so: **Claude used: this chat, no project, as Send without asking is on**. With Claude or Off selected, nothing goes to anyone new. Codex runs outside your project folder, in its read-only sandbox, with its shell and web search tools off.

What comes back is treated as untrusted text. Characters you cannot see, which could hide instructions from you, are taken out. A rewrite that starts like a command (`/`, `!`, `#`), or is far longer than a rewrite needs, is refused. You see the rewrite before it is sent, unless you turn on "Send without asking"; that setting never applies to Custom, Ollama or LM Studio, whose answers always wait for you.

## Settings

Rewrite style (sharpen, tidy, ask), the shortest prompt to improve, "Send without asking", the model each service uses, and the custom AI's address.
