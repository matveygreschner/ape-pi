<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" width="128" alt="Ape-PI logo: a Neanderthal face">
  </picture>
</p>

<h1 align="center">Ape-PI</h1>

<p align="center"><b>See your prompt rewritten before Claude gets it.</b><br>A Claude Code plugin. Claude rewrites it, or an AI you pick. You are the API.</p>

<p align="center">
  <img alt="Version 0.7.1" src="https://img.shields.io/badge/version-0.7.1-1d1d1f">
  <img alt="Proprietary license" src="https://img.shields.io/badge/license-proprietary-1d1d1f">
  <img alt="20 AIs" src="https://img.shields.io/badge/AIs-20-1d1d1f">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-1d1d1f">
</p>

People already paste a rough prompt into another AI, ask it for a better one, and copy the result into Claude. Ape-PI does that inside Claude Code in one step, and you approve the rewrite before Claude sees it.

| 1. Type | 2. Claude rewrites it | 3. You approve |
| :-- | :-- | :-- |
| A rough prompt, in the chat box as usual. | Or pick another: ChatGPT, Gemini, Codex, an open model on your own computer, 14 other services, or one of your own. | **Send to Claude**, **Edit**, **Send my original** or **Discard**. |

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

<p align="center">
  <img width="760" alt="The Ape-PI row above the prompt box: the typed prompt, the rewrite under it, and the buttons Send to Claude, Edit, Push further, Send my original and Discard" src="assets/rewrite-card.png">
  <br><sub>A picture of the row, drawn from version 0.7.0. The prompt and rewrite are made-up sample text.</sub>
</p>

## In Codex

Ape-PI also works in OpenAI's Codex. On a Mac with the ChatGPT app it needs nothing else. Elsewhere it needs Node 22.18 or newer. It has not been tried on Windows.

```
codex plugin marketplace add matveygreschner/ape-pi
codex plugin add ape-pi@ape-pi
```

If the terminal does not know `codex`, the ChatGPT app on a Mac has it: put `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex` in its place. Restart the app afterwards.

Codex runs no plugin hook until you have looked at it: open `/hooks` in the terminal, or **Settings > Hooks** in the desktop app, and trust Ape-PI's. Then type a rough prompt as usual.

On a Mac, Ape-PI's row appears above Codex's chat box. Codex gives a plugin no place of its own there, so the row is a small window that sits over Codex, hides when you switch to another app, and closes with Codex (or once a prompt that waits in a terminal is answered). It appears once Codex has been sent a first prompt, and stays until Codex closes. A prompt typed in Codex's terminal app gets its row over that terminal. Your prompt is held while it is rewritten, and the row then shows the rewrite in a box you can type in, with **Send to Codex**, **Push further**, **Send my original** and **Discard**. The dropdown picks the AI, switches Ape-PI off, or hides the row until you press its tab. You have 55 minutes to answer; after that the rewrite is shown in the chat, with the changes you made in the row (a rewrite from the row's own box goes back in that box).

The row also has a box of its own for a rough prompt, with **Improve**. **Send to “name of the chat”** then sends the rewrite straight into that chat, the one Codex says is on your screen. Read the name before you press: with a second chat open in a side panel, Ape-PI cannot tell which of the two you are looking at, and you pick the other one under **Another chat…**. It is not rewritten a second time. The row looks up the chat again when you press the button: if you had switched by then, nothing is sent, and the row says so and names the new chat. Where it cannot be certain, the button is **Put in a new chat**: the text is put in the box of a new chat, and you press Enter there. That is so in a new chat or one with no name yet, in a page that is not a chat on this computer, and while Codex shows more than one window. After a second window was closed or minimized, it can also take a click on a chat in the sidebar until Ape-PI is certain again. **Another chat…** lists the chats you used last, so you can always say yourself where it goes; that chat is then opened. For this it reads, from Codex's own files on your Mac, which chat is open, and the names of your last chats. While a prompt is handed to Codex, other programs you run could read it in the list of running commands. Codex does not document that note, so an update of Codex may turn **Send** into **Put in a new chat**.

The row sits just above the chat box. Drag it by its background to move it, and it stays there. Codex's chat box grows upward as you type and other programs are not told how far, so while you type there the row shrinks to a thin blue tab on the right edge of the window, or to a button that says so when a rewrite is waiting. **Hide** does that to a rewrite, and **Hide row** in the dropdown to the row at rest, which then stays away until you press the tab. After typing, it comes back when you send the prompt, or when you press the tab; it cannot see that you cleared a draft. For this it asks macOS when a key was last pressed, never which one. Text that gets into the chat box with no key pressed, such as dictation or a draft from before, is not noticed: hide the row or drag it away. The row also goes away on Codex's settings and profile pages, when macOS lets it read the window's title (that takes the Screen Recording permission, which Ape-PI does not ask for); without it, hide the row there.

With no row (not a Mac, or after `ape-pi typed`), the rewrite is shown in the chat and you answer by typing:

| You type | What Codex gets |
| --- | --- |
| `send` (or `yes`, `ok`) | The rewrite. |
| `send, but <your change>` | The rewrite and your change, which wins where the two disagree. |
| `original` | Your prompt as you typed it. |
| `discard` | Nothing. |
| Anything else | That, as a new prompt. The held one is dropped. |

`ape-pi` shows the settings. `ape-pi off` and `ape-pi on` switch it, `ape-pi tidy`, `ask` and `sharpen` set the style, `ape-pi claude` or `ape-pi codex` picks the AI that rewrites, and `ape-pi row` or `ape-pi typed` how you approve. Codex is the default: it runs on your own account, with no tools, and gets your prompt, this chat and the project's docs and file names. Claude needs the `claude` command and gets your prompt only.

The held prompt is kept in a file only you can read, until your next prompt in that chat. After a day it no longer counts, and the next prompt you type removes it. Of a prompt you copied from the row only a fingerprint is kept. `codex exec`, subagents and automations are never held, as nobody is there to answer. A failed rewrite sends your prompt as typed. Not in the Codex version: the other AIs, Send without asking, the mend and the learning record.

## Connecting another AI

Pick one in the row's dropdown. If it is not connected, the row shows a **Connect** button and the steps; until it is connected, your prompts go to Claude as typed. A paste that does not look like one key is refused before anything is sent: a key is one line of 8 to 400 characters with no spaces, made of letters, digits and the marks `. _ ~ + / = : -`. A pasted key is tested with one real call. A key the service refuses is not saved, and the row says why so you can try again. Any other key is saved and the row says **connected**; if the test call failed for another reason (no credit, a model that moved), a notice says so.

| AI | What you need | What Connect does |
| --- | --- | --- |
| Claude | Nothing | Uses the Claude you are already signed in to. |
| OpenRouter | A free OpenRouter account | Opens a sign-in page in your browser. Press Authorize, paste the code it shows. One sign-in reaches GPT, Gemini, Grok and more. With no credit on the account, pick the model `openrouter/free`. |
| Kilo | Nothing | Shows what Kilo may do with your prompts, with a **Use Kilo** button: nothing goes to Kilo until you press it, and **Disconnect** takes that back. Free models with no key and no account, about 200 rewrites an hour. Whoever runs a free model may keep your prompts and train on them, so leave private details out. A rewrite from Kilo is never sent without asking. |
| Gemini | A Google account | Opens Google AI Studio's key page. Create a key and paste it. The free tier needs no billing; Google may use what you send on it to improve its models. |
| Codex | A ChatGPT plan and OpenAI's Codex tool | Uses your ChatGPT plan with no API key. If Codex is signed out, Connect opens the ChatGPT sign-in. On a Mac with the ChatGPT app, Codex is found by itself. |
| ChatGPT | An OpenAI API key with prepaid credit | Opens the key page. The API is billed apart from a ChatGPT subscription; to use the subscription, pick Codex. |
| Grok, Mistral, DeepSeek, Kimi, Cohere | An API key from that company | Opens its key page. Paste the key. Cohere's trial key is free for 1,000 calls a month. |
| Groq, SambaNova, Z.ai, Cerebras, Together, Fireworks, Hugging Face | An API key from that service | These run open models (GPT-OSS, Qwen, DeepSeek, GLM and more). Opens the key page. Free with no card as of December 2026: Groq (daily limits), SambaNova (20 calls a day) and Z.ai's GLM-4.7-Flash (its newer Flash models are paid). Cerebras gives a one-time trial credit and asks for a card, Together asks you to buy credit first, and Hugging Face gives free accounts no credit for this. |
| Ollama, LM Studio | The app on your computer, with a model downloaded | Open models on your own computer: no key, and the prompt stays on your computer unless the model you run is one of the app's cloud models. Uses the first installed model unless you pick another. |
| Custom | Any other service that speaks the OpenAI chat format | Set its address in the plugin's settings. It must start with `https`, unless it is on your own computer. |

The **model** dropdown in the row lists the models the connected service offers; your pick is remembered. A service that will not list its models gets a button with the model's name and a box to type the ID instead.

Keys from Connect are saved on your computer in Ape-PI's own settings file, as plain text, and the box you paste into does not hide them. **Disconnect** in the row removes one. A key is sent only to the service it belongs to. The Custom key is set in the plugin's settings instead, where Claude Code keeps it with its other secrets.

## Sharing the screen with other plugins

Other plugins, such as Ponytail, draw their own rows above the prompt box. Ape-PI's row has two controls for that, and both are remembered between sessions:

- **Minimize** shrinks Ape-PI to one short line; **Maximize** restores it. Minimized is not off: a prompt waiting for your approval still opens the row in full.
- **Hide others** leaves only Ape-PI's row above the prompt; **Show others** brings the rest back. The other plugins keep running: only their rows are hidden.

## What the rewrite does

The other AI is told how Claude Code works and writes the prompt an expert user would send in your place. It first works out what kind of prompt yours is and what you are after. The row shows that reading in one line, such as **Read as an open idea: You want Ape-PI to look like a finished product**, so you see how your words were taken before anything is sent. That line is for you; Claude never gets it.

| Your prompt | What the rewrite does |
| --- | --- |
| A pick from the chat ("do number 4 from that list") | Stays small. The item is written out and nothing is added. |
| A task ("the dropdown is empty for Groq, fix it") | Gets the working method it lacks: the outcome, what to read or reproduce before changing anything, the order of work, a check Claude can run, and a report in plain words with the command it ran, what that showed, and how you can see the result for yourself. A bug is made to happen first and gets a test that fails before the fix and passes after it. A fault you only suspect ("looks off", "check the date logic") stays a suspicion: Claude finds out first and fixes only what turns out to be wrong. |
| Something new, built from nothing ("make me a website for my bakery") | Claude looks at what the folder already holds, builds on what belongs to the same thing, and starts in a folder of its own beside anything unrelated. Where there is nothing, it picks the simplest tools itself and says why in a line. It gets the smallest version running from end to end first, shows that it runs, and then builds the rest of the idea on it. When the job is to rename, move or delete your own files, it tries on a copy first and shows what would change. It ends with plain steps to start it, what you should see, and what it would add next. |
| An open idea or a single word ("onboarding", "make it feel more professional") | Is carried further than you spelled out: the aim in your words, what excellent would look like, two or three directions worth weighing (one you did not mention), and how far to go: Claude does what serves the aim most and lists the far bigger ideas in its report, for you to choose from. |
| A question | Stays a question, with what a good answer has to cover. |

It may not invent files, causes, numbers or limits. What it cannot see, it tells Claude to find out. When a rewrite names a command, file or link that is in nothing the rewriter was shown, drops one you typed, sets a limit you did not type ("the smallest change", "keep the fix to", "don't touch", "don't open", "wait for my yes"), or copies a count of tests from an earlier message, the AI that wrote it gets one chance to mend exactly that: it is told what was found, and the mended rewrite is used only if it passes the same check and differs from the first by at most one sentence for each thing found. This happens once at most, with a wait of at most 8 seconds, and a rewrite that passes the check costs no extra call. A mended rewrite says **Mended after a check** with what was found, so you can see what changed. Measured on 192 real rewrites, about one in seven needed it, and it took two to seven seconds, usually about three. Codex is not asked a second time, as it takes too long to start, and neither is a service with no model named in its settings. When there is no mend, or the mend does not clear it, the row says **Check before sending** and names what was found, and "Send without asking" holds that rewrite for you to read.

**Push further**, on a ready rewrite, asks for a bolder version of the same prompt: a higher bar and the directions a specialist would raise. With Claude picked it comes from a stronger model (Claude Opus 5.6, or Sonnet where Opus 5.6 is not offered) and takes a few seconds longer. A pushed rewrite always waits for you, whatever your settings, and if the push fails or you cancel it, your first rewrite comes back. A pick from the chat has no Push further: it is meant to stay small. A single word or a short idea, which the chat box would send as typed, goes in the row's own box with **Improve**.

With **Claude** picked, the rewrite is made for the project it is going to. Claude reads that project's `CLAUDE.md` (or `AGENTS.md` where there is none), `README.md`, and whichever of `package.json`, `pyproject.toml`, `Cargo.toml` and `go.mod` it has, its latest commits and its file names, so the rewrite can name your real files, tests and commands. No other file is opened, and the usual names for a file that holds a key or a password (`.env`, `id_rsa`, `secrets.yml`, a `.pem` file, `token.txt`, `passwords.csv`, `.aws/config`, `kubeconfig` and the like) are not even listed. The rule reads the file's name and every folder above it (`secrets/prod.yml`, `.secrets/ca.crt`). A file with one of the usual source or docs endings (`.ts`, `.py`, `.md`, `.html` and the like) is still listed when the only thing against it is the word secret, secrets, credentials, service account or kubeconfig, in its name or in a folder above it (`credentials.ts`, `secret-santa.md`, `src/credentials/LoginForm.tsx`): it is code or words, and only its name is sent. Nothing else in the rule is lifted for such a file: `.env.ts`, `id_rsa.md` and `.aws/notes.md` are not listed. A list of names is never complete, so an unusual one can still appear, as a name only. In a very large project, only the 5,000 file names nearest the top are looked at, and a file past them is still found when your prompt says its whole name. A `.git` that answers for some other repository is not asked: the folder's own files are listed instead, and no commit is read. Reading a project takes a few hundredths of a second; if it ever takes more than a second and a half, the rewrite is made without the project and the row says so. It picks the projects your prompt names, by name ("the shop app" finds `shop-app`) or by path, two at most, and sends only those. With none named it takes the project this chat has been working in and the one the session runs in. A folder counts as a project only if it has a `.git`, a package file or a `CLAUDE.md` of its own, so a plain folder is never sent, and neither is your home folder, Desktop, Documents, Downloads, the top of a cloud drive (iCloud Drive, Dropbox, OneDrive, Google Drive), Claude Code's own folder, or a folder that is itself a link leading somewhere else. A project kept under a parent folder that is a link, such as a `~/work` that lives on another disk, is read as usual. The row says what was used: **Claude used: this chat, my-app**.

The rewrite also fits this chat: Claude rereads the newest messages and any older part that matches your prompt, so "that bug", "number 4 from that list" or "do the same for the others" becomes the bug, the item or the others you actually discussed, and work already done is not asked for again. A message you send while Claude is still working is the one thing it cannot reread: Claude Code does not show those to a plugin. The other AIs see only your prompt, never the chat or the project. Once a chat is five prompts in, the row says so when another AI is picked, with a **Use Claude** button and a **Hide** button.

## What goes to Claude as typed, with no wait

Short prompts (under 5 words by default; in Chinese and Japanese, two characters count as one word), slash commands, `!` and `#` lines, prompts with attachments or `@file` mentions, and any prompt typed while another one is being held.

## When a rewrite fails

A failure never holds your prompt back. If the other AI is down, answers with an error, takes too long (Ape-PI gives up by its own clock after 55 seconds, 100 for Codex), or sends back something that is not a rewrite (nothing, a command, a refusal, an introduction with nothing after it, an answer that was cut off, or far too much), your prompt goes to Claude exactly as you typed it, and a notice says why. A setup that stays broken, such as a wrong address or a refused key, says so at every prompt until it is fixed or Ape-PI is set to Off, so you always know the rewrite is not happening. Only what you start from the row itself stays there when it fails, with **Try again**: the row's own box, and **Push further**, which gives your first rewrite back.

**Cancel** puts your prompt back into the chat box and sends nothing. If the box will not take it, it is kept in the row, and if the row is busy with a newer prompt, it is set aside and comes back in the row as soon as that one is sent or discarded. Only if the chat box will not take it and it cannot be kept either, in the row or set aside, does it go to Claude as typed: sent rather than lost.

## What leaves your machine

Your prompt text goes to the AI you picked and, for the skill line described below, to Claude's small model, which is the Claude your session already runs on. It goes nowhere else: no files and no conversation history to any AI but Claude. Anything you type in a prompt, secrets included, is read by that service. One exception: a prompt that holds what looks like a key or token (the common shapes, such as `sk-`, `ghp_`, `AIza` or a private key block) is sent to no AI but Claude and is not searched for a skill, and Claude gets it as you typed it. In the Codex version the same prompt is never shown to Claude. The list of shapes is not complete, and a password in plain words is not recognised. With Claude picked, Claude also rereads the newest part of this chat and older parts that match your prompt, its words only (no tool output, about 30,000 characters at most), and the project files named above: no other file is opened, only listed by name. With "Send without asking" on, the project is left out, because a project's files can be a stranger's and nobody would read the rewrite first; the chat is still reread, by the Claude this session already runs on and by no other AI. A rewrite that waits for you then says so: **Claude used: this chat, no project, as Send without asking is on**. With Claude or Off selected, nothing goes to anyone new. Codex runs outside your project folder, in its read-only sandbox, with its shell and web search tools off.

The record of what you did with each rewrite (see "Learning from what you send") stays on this computer and is sent to no one. Its only trace is whether one fixed sentence is in the instructions, and that sentence is added only with Claude picked as the rewriter: the Claude this session already runs on, which already has this chat. The sentence names a kind of prompt and says that you have mostly changed or replaced such rewrites. Another AI never gets it, or any other trace of the record: with any other AI picked, the instructions are the same whatever the record holds.

What comes back is treated as untrusted text. Characters you cannot see, which could hide instructions from you, are taken out. A reply that is not a rewrite is refused, and your prompt goes as typed. You see the rewrite before it is sent, unless you turn on "Send without asking". Even then a rewrite waits for you when one of the checks below holds it, when it has a **Check before sending** or **Mended after a check** line, or when you asked for it with **Push further**. That setting never applies to Custom, Ollama, LM Studio or Kilo, whose answers always wait for you.

## A skill that may help

In Claude Code, when a prompt asks for work in a tool, service, framework, file format or craft, one line may appear above the rewrite a few seconds later with a skill from [skills.sh](https://skills.sh), the registry behind Vercel's `npx skills`. Questions, chat and small fixes get none. **Find a skill** in the top bar looks again when you press it, and says so when nothing fits.

- **Get skill** downloads it to your own skills folder, so it works in every project, and adds a line to the rewrite that tells Claude to use it. You see that line before you send. It needs Node.js.
- **Read it first** opens the skill's page.
- **Not this one** hides it and never offers that name again.

Claude's small model reads your prompt (for a follow-up, its rewrite) and picks up to four plain search words. Those words go to skills.sh, sometimes shorter sets in up to two more searches. When a skill is offered, the row shows the words that found it. The prompt itself does not. The names of the skills found go to skills.sh for their audits, and the picked repository's name goes to GitHub. The first download also gets the installer from npm.

A skill is offered only if it has 1,000 installs, a public GitHub repository with 100 stars, and at least two security audits. One of them may have given a warning. The row then says which auditor it was, and **Read the warning** opens its reasons. A skill with two warnings, or one that failed an audit, is never offered. The audits are read again when you press the button, and a new warning stops the download. The download is the repository's newest version, which can be newer than the one that was audited. A skill you already have is never replaced. These checks lower the risk, but a skill is still a stranger's instructions and can run commands as you. Nothing is offered with "Send without asking" on. Turn it off with the **Suggest skills** setting.

## The checks on a rewrite

Every rewrite goes through one fixed list of checks, in this order, before you see it. The list is plain code in `hooks/criteria.ts`, not a second AI call, so it adds no wait.

| Check | What it looks for | What happens |
| --- | --- | --- |
| `empty` | The reply has no prompt in it. | The reply is not used. Your prompt goes to Claude as typed, and a notice says why. |
| `command` | The reply starts like a command (`/`, `!` or `#`). | The same. |
| `essay` | The reply is longer than four times your prompt plus 4,000 characters. | The same. |
| `answer` | The reply plainly refuses or apologises ("I can't help with that", "Sorry, …", "I must decline"), whatever marks it opens with, or is one line that ends in a colon: an answer to you, not a prompt for Claude. An apology or a decline is taken for yours only when your own prompt opens with the very same words ("Sorry" for "Sorry", not for "I apologize"), and "I can't help" only when your prompt says somewhere that you can't or cannot do something. Your own "Sorry" followed by a decline or by "I can't help" that you did not type is still a refusal. | The same. |
| `added` | It names a command, a file path or a link that is not in your prompt or anything the AI was shown. | One mend is asked for, except from Codex or a service with no model named. If there is none, or it does not clear it, the row says **Check before sending**. |
| `lost` | It dropped a command, a file path or a link that you typed. | The same. |
| `limit` | It sets a limit on what Claude may do that you did not type. | The same. |
| `ask` | It tells Claude to stop, wait or ask you something, and you did not ask for that. Not looked at in the "ask" style. | The same, and if the mend leaves one in, plain code cuts it out. |
| `renamed` | Your own word for a command, a page or a place ("show it in list") is gone, or the rewrite doubts it. | As for `added`. |
| `count` | It gives a number of tests that you did not type. | The same. |
| `size` | It is longer than four times your prompt plus 600 characters. | With "Send without asking" on, it waits for you. |
| `open` | The AI read your prompt as an open idea and carried it further. | The same. |
| `fenced` | It has a code block that is not, word for word, in your prompt or anything the AI was shown. The block's first line counts too, unless it is a bare language name. | The same. |
| `backticks` | It has text in backticks, one or three, of any length, that is not in your prompt or anything the AI was shown. | The same. |
| `link` | It has an address written with `://`, whatever its scheme or case (https, HTTPS, ftp), that is not in your prompt or anything the AI was shown. An address with no `://` (`mailto:`, `javascript:`) is not seen by this check. | The same. |
| `mention` | It has an `@mention` or an email address that is not in your prompt or anything the AI was shown. | The same. |
| `path` | It names a path with a slash or a backslash in it, with or without a file ending, that is not in your prompt or anything the AI was shown. A date, a fraction, one of a short fixed list of word pairs (and/or, pass/fail, before/after and the like) and an escape such as `\n` are not paths. Any other pair of words with a slash is taken for one. | The same. |
| `unchecked` | It has more text in backticks, links, mentions or paths than could be looked up in your prompt and what the AI was shown in the time one rewrite gets: dozens of long spans with no a-to-z word in them after a very long chat, or one span of tens of thousands of marks. The row says that it could not all be checked. It does not say you did not type it. | The same. |
| `question-label` | The AI called it a question, and your prompt does not read as one. | The same. |
| `risky` | It names an action your prompt does not, one that is hard to take back or reaches outside the project: delete, remove, wipe, purge, prune, truncate, erase, overwrite or `rm -rf`; git push, a forced push ("force push", "forced push", "push it with force", `push -f`), `--force` on any command, git clean, `git checkout --`, git restore, a reset or `git reset --hard`; a drop, of a table or database above all; curl or wget, sudo, chmod, chown, kill, rsync, scp or ssh; an install, an installer, adding a package (`npm i`, `yarn add`, `cargo add`, `go get`) or `npx`; send, email, upload, publish, deploy, anything on production, a post to a channel, a tweet, a payment or a transfer of money; credentials, a password, a token, a secret, an API key or `.env`. A word you typed allows that word and no more: a typed "reset" does not allow `git reset --hard`, and a typed "force push" does not allow `--force` on a build. | The same. |
| `reply` | It opens like a reply to you, not a prompt for Claude: "I can't" with any verb, "Unfortunately", "As an AI", a question back ("Could you clarify"), a request for more ("Please provide"), "Sure!", or a note that nothing needs changing. It may be an honest prompt in your own voice, so it is shown to you and not thrown away. Not when your own prompt opens with the very same words, or, for "I can't", says anywhere that you can't or cannot do something. | The same. |
| `off-topic` | It shares no word of four letters or more with your prompt, as a refusal or a note to you would. A word of yours counts as shared when a word of the rewrite is it or starts with it ("test" in "tests", not "form" in "information"). | The same. |

The last twelve run on every rewrite, as they cost no wait, but they decide something only with "Send without asking" on. They are strict on purpose: with nobody reading, a good rewrite that waits costs one click. `risky` and `reply` know English words only: the same action or the same reply in another language is not seen by them. When one of them holds a rewrite, the row says **Not sent without asking** and why. Plain prose cannot be fully checked by patterns: a rewrite can still add an instruction in ordinary words that no check here catches, and with "Send without asking" on, nobody reads it first.

## Learning from what you send

Ape-PI keeps a record, on this computer only, of what you did with each rewrite: sent it as written, edited it and then sent it, sent your original, discarded it, pushed it further or cancelled it, and whether a rewrite failed or went out without being read. **Learning** in the row shows the counts. **Forget**, next to them, erases the record and nothing else. With the setting "Learn from what you send" off, nothing is recorded and nothing is adjusted.

The counts say what you did. They do not say a rewrite helped: Send is also the easy choice, and Ape-PI cannot see what Claude made of the prompt.

An entry holds one word each from fixed lists (the AI that rewrote, as one of the built-in ones or "other"; how the prompt was read; the style; what you did), three yes-or-no marks (a check line, a mend, the sentence below was on), three lengths in characters (typed, rewrite, sent) and the seconds the rewrite took. It never holds text: no prompt, no rewrite, no goal, no error message, no file, folder, project or model name, and no fingerprint of one. The record has one date, the day it began, and nothing finer than a day. It keeps the newest 300 entries, in the plugin's own store, outside every project. Two sessions that end a rewrite at the same moment may lose one of the two entries: there is no lock.

One thing is adjusted from the record, and only with Claude picked as the rewriter. When you mostly edit or replace Claude's rewrites of one kind of prompt (a follow-up, a task, an open idea or a question), Claude's instructions gain one fixed sentence for that kind:

> When the prompt is a task, stay closer than usual to what the person typed, because this person has mostly changed or replaced such rewrites before sending them: keep their own words and the order they gave them in, add only what Claude could not do the job without, and make the rewrite shorter than you otherwise would.

The rule that switches it on and off is plain counting. Its four numbers are named in `hooks/register.tsx`, and they are choices, not measurements.

- Only a rewrite by Claude that you read and then sent something for counts: sent as written, edited and then sent, or your original sent. "Changed" is the last two. Discarded, cancelled, failed, pushed and unread rewrites count for nothing. What you do with another AI's rewrites is recorded and shown in the counts, and counts for nothing here.
- After 12 such outcomes of one kind (`MIN`), the sentence is switched on for that kind if changed is ahead of sent as written by at least 4 (`LEAD`), which is 8 of the 12 or more. If not, the count starts again.
- The sentence is then on trial for the next 12 outcomes of that kind. It stays only if changed is lower by at least 3 (`DROP`) than in the 12 that switched it on. If not, it is switched off and not tried again for that kind until 48 more outcomes have come in (`REST`).
- Until the first 12 are in, nothing is adjusted, and the instructions are the ones every user gets.

Twelve is a small block, so chance plays a part. By arithmetic on these four numbers, not by measurement: for someone who changes between half and three quarters of their rewrites, and on whom the sentence has no effect at all, a first block of 12 would still end with the sentence switched on and then kept about one time in ten.

That sentence is all learning does. It never relaxes a check, never changes "Send without asking" or what waits under it, and never switches the rewriter, the style or which prompts get rewritten. With "Send without asking" on, or a style other than sharpen, the sentence is not added and nothing is counted toward it. **Push further** never gets it. Another AI never gets it either: nothing of the record is looked at when its instructions are put together, so they are the same whatever the record holds. The sentence is fixed text in the code, with the kind's name from a fixed list: nothing you typed and nothing from the record is put into the instructions.

What was measured, on 17 Dec 2026: twelve prompts that are kept out of this repo and were never used for tuning, three rewrites of each by this machine's Claude (Haiku) without the sentence and three with it on for the prompt's kind. Taking the middle one of each three, the rewrite was shorter against what was typed on 9 of the 12 prompts with the sentence on, and longer on 3. The checks `added`, `lost` and `limit` fired on 8 of the 36 rewrites without it and on 1 of the 36 with it. None of the 72 failed. That is one run, and rewrites differ from run to run. It shows that the sentence makes Claude's rewrites stay closer to what was typed. No other AI was measured, which is one more reason none gets the sentence. It does not show that you will send more rewrites as written: that was not measured, and the trial above is how it is found out on your own machine.

With learning on, Ape-PI also keeps a start date and two numbers: how many prompts it checked, and how many already looked clear enough to leave as typed. It skips none of them. No prompt text is kept and nothing is sent. **Forget** does not erase these two numbers.

## Checking a change

Three commands, in this order, from the plugin's folder:

```
claude plugin test .
claude plugin validate .
python3 check/live.py
```

The Codex version has its own two: `node codex/check.ts` runs its tests, with the same recorded rewrites the Claude tests use, and `node codex/live.ts 3` asks this machine's Codex for fresh ones.

1. The tests cover every bad input found so far. They also run the twelve example prompts in `check/examples.ts` through the whole path, with rewrites recorded from real runs: the typed prompt is never lost, a failure sends it on as typed, and what the checks say about each recorded rewrite is pinned.
2. Validate reads the plugin the way Claude Code will.
3. The live check asks this machine's Claude for a fresh rewrite of each example, which takes under a minute (`python3 check/live.py 3` makes three of each). It puts every rewrite through the checks, saves the result in `check/runs/`, which git ignores, and prints the counts next to the run before. Rewrites differ from run to run, so read a count that moved a lot and ignore one that moved by one or two. With `--learned` (`python3 check/live.py 3 --learned`) it makes a second pass with the learned sentence on for each example's kind, and prints both passes and on how many examples the rewrite came out shorter against what was typed. It never reads your own record. `--set file.json` runs another list of prompts in place of the examples.
4. The goal-and-score loop (`python3 check/loop.py run 3`) scores each fresh rewrite against the written goal of its example, in plain code with no model: 50 points for carrying what the goal needs, 30 for adding nothing it rules out, 10 for reading the prompt as the right kind, 5 for quiet checks and 5 for size. `--variant change.json` tries a change to the instructions on a temporary copy, and `compare` says whether it beat the run before. Judge a change on a set of prompts it was not tuned on, kept outside this repository (`--set`, `--out`). `judge` adds a second judge for when the score is already near 100: this machine's Claude Sonnet reads two runs' rewrites as pairs, in both orders, and `--sheet` writes the same pairs for you to pick from, so `agree` can say how often the judge and you agree. `python3 check/loop.py` prints the rest.

The examples are for checking only. The instructions are never tuned on them and never quote them, and a prompt that is used for tuning has to leave the file. Nothing in `check/` is loaded by the installed plugin.

## Settings

Rewrite style (sharpen, tidy, ask), the shortest prompt to improve, "Send without asking", "Learn from what you send", the model each service uses, and the custom AI's address.

## License and name

Ape-PI is not open source. You may install it, use it and read its code; you may not copy, change, share or sell it without written permission. [LICENSE](LICENSE) has the terms. Releases up to 0.7.0 went out under the MIT license, and those copies stay under it. Earlier builds published later (0.3.0, 0.5.0 to 0.5.2, 0.6.0 to 0.6.4) are under the proprietary license. The name Ape-PI™ and the logo are not for reuse ([TRADEMARK.md](TRADEMARK.md)).

## Version history

Three days of building, one line per version. 0.4.0 was the first public release. Git tags mark each version; the ones that were only built and tried on the author's machine were added later as they were.

| Version | Date | What changed |
| --- | --- | --- |
| 0.3.0 | 15 Dec 2026 | First working version: another AI rewrites your rough prompt in a row above the prompt box, and you choose Send to Claude, Edit, Send my original or Discard. |
| 0.4.0 | 15 Dec 2026 | First public release. Install and connect steps, plus a safety pass: a key goes only to its own service, and a rewrite that is a command or far too long is refused. |
| 0.5.0 | 15 Dec 2026 | With Claude as the rewriter, the rewrite uses your recent chat and the project you are working in, and the row says what it used. |
| 0.5.1 | 15 Dec 2026 | Claude also rereads older parts of the chat that match your prompt. The short-prompt limit counts Chinese and Japanese text fairly. |
| 0.5.2 | 16 Dec 2026 | The right project is used: one you name is read, your home folder and plain folders never are, and "number 4 from that list" finds the right item. |
| 0.6.0 | 16 Dec 2026 | The row shows how your prompt was read, Push further arrives, a rewrite that adds or drops something is mended once, and four more AIs can be connected. |
| 0.6.1 | 16 Dec 2026 | The check for limits you did not set also catches a rewrite that says to keep the fix inside one named file. |
| 0.6.2 | 16 Dec 2026 | Files whose names look like keys or passwords are no longer listed to the rewriter, and reading a project gives up after 1.5 seconds. |
| 0.6.3 | 16 Dec 2026 | A rewording of the rewriter's instructions for questions and follow-ups. One AI service is removed, leaving 20. |
| 0.6.4 | 16 Dec 2026 | The 0.6.3 rewording is taken back and the instructions read as in 0.6.2. "Skip", "ignore" and "except" count as your own limit only when said of an item. |
| 0.6.5 | 16 Dec 2026 | The same limit check stops reading "a skip button" or "try/except" as a limit you set. |
| 0.6.6 | 16 Dec 2026 | A failed rewrite no longer holds your prompt: it goes to Claude as typed, with a notice. A named list of checks decides which rewrites wait for you, and the bad inputs found in a security pass are handled and tested. |
| 0.6.7(haha) | 17 Dec 2026 | A record, kept on your computer only, of what you did with each rewrite, with its counts and Forget in the row. When you mostly change Claude's rewrites of one kind of prompt, one fixed sentence asks Claude to stay closer to your words. Another AI never gets it. |
| 0.6.8 | 18 Dec 2026 | A limit you type without the apostrophe ("dont touch the tests yet") is now read as yours. Before, the check took it for one the rewrite had added and the mend removed it. `check/loop.py` is new: every example prompt has a written goal in `check/goals.json`, and each rewrite gets a score from 0 to 100 against it. |
| 0.6.9 | 19 Dec 2026 | A rewrite no longer tells Claude to stop, wait or ask you when you did not. It keeps your own word for a thing even where the README names it otherwise, and treats what a README says as a guess to check in the code. A format agreed in the chat is no longer taken for something made up. |
| 0.7.0 | 19 Dec 2026 | Ape-PI for Codex: a rough prompt is held, the rewrite is shown, and you answer `send`, `send, but <your change>`, `original` or `discard`. The instructions and the checks are shared with the Claude Code version, which works as before. |
| 0.7.1 | 23 Dec 2026 | On a Mac, Codex gets a row above its chat box like the one in Claude Code: read the rewrite, change it, and press **Send to Codex**, **Push further**, **Send my original** or **Discard**. It also has a box of its own with **Improve**. It steps aside while you type in Codex, and goes away on the settings and profile pages. `ape-pi typed` brings back the typed answers. In Claude Code, **Push further** with Claude picked now uses Claude Opus 5.6. A skill from skills.sh is offered when one fits the prompt. A tidier row, more key shapes recognised, and a new license: versions up to 0.7.0 were MIT, this one is proprietary. |
