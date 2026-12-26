#!/usr/bin/env node
// Stands in for the codex program in tests and in the dev page: no plan usage, fixed answers.
if (Object.keys(process.env).some(k => /^APE_PI_.*_API_KEY$/.test(k))) process.exit(9)
const args = process.argv.slice(2)
if (args[0] === '--version') process.exit(0)
if (args[0] === 'login') process.exit(process.env.FAKE === 'out' ? 1 : 0)
let text = ''
for await (const d of process.stdin) text += d
await new Promise(r => setTimeout(r, Number(process.env.FAKE_MS ?? 50)))
if (process.env.FAKE === 'fail') process.exit(3)
if (process.env.FAKE === 'refuse') console.log("I can't help with that.")
else if (text.startsWith('Someone is about to send')) console.log('1')
else if (text.startsWith('You choose what to search')) console.log('stripe billing')
else console.log(`Kind: task
Goal: You want people to be able to pay for a plan and see it take effect.

Add a Stripe checkout to the pricing page so a visitor can pay for a plan. Read how the page and the account model work today before changing anything, and follow the patterns you find there.

Get one plan working from end to end first, then add the others. Test a payment that goes through and one that is declined, and keep going until both behave. Report what you changed, what you ran and what it showed, and how I can try it myself.

Skill search: stripe`)
