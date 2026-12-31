import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.APE_PI_NO_SERVE = '1'
const { read, rulesFor, pointsBack } = await import('../dist/server.js')
const defaults = { style: 'sharpen', push: false, skills: true }

test('a ChatGPT question gets evidence and audience guidance without a repository workflow', () => {
  const rules = rulesFor({ ...defaults, target: 'chatgpt' })
  assert.match(rules, /audience, language, tone, format and length/)
  assert.match(rules, /Skill search:/)
  assert.doesNotMatch(rulesFor({...defaults,target:'chatgpt',skills:false}), /Skill search:/)
  assert.match(rules, /direct answer with relevant evidence/)
  assert.doesNotMatch(rules, /Claude|evidence from the code|split independent parts across subagents|project's tests/)
})

test('Codex keeps reproduction and verification while respecting workspace limitations', () => {
  const rules = rulesFor({ ...defaults, target: 'codex' })
  assert.match(rules, /exact error or wrong result/)
  assert.match(rules, /test that fails before the fix and passes after it/)
  assert.match(rules, /read-only checkout/)
  assert.match(rules, /Skill search:/)
  assert.doesNotMatch(rules, /Claude|split independent parts across subagents|search and read every file/)
})

for (const target of ['chatgpt', 'codex']) {
  test(`${target} keeps selected items narrow even if the rewriter calls them an open idea`, () => {
    const typed = 'From that list, do number 4 and 6. Leave the others alone.'
    const asked = { ...defaults, target, narrow: pointsBack(typed), push: true }
    assert.equal(asked.narrow, true)
    const rules = rulesFor(asked)
    assert.match(rules, /its kind is follow-up/)
    assert.doesNotMatch(rules, /asked for a bolder version/)
    const result = read('Kind: open\nGoal: You want two items.\n\n' + typed, typed, asked, 'chat')
    assert.equal(result.kind, 'follow-up')
    assert.equal(result.answer, typed)
  })

  test(`${target} retains Tidy, Ask and Push for a standalone task`, () => {
    const narrow = pointsBack('Fix issue #42. My number 1 priority is keeping checkout working.')
    assert.equal(narrow, false)
    const asked = { ...defaults, target, narrow }
    assert.match(rulesFor({ ...asked, style: 'tidy' }), /only fix wording/)
    assert.match(rulesFor({ ...asked, style: 'ask' }), /up to five questions/)
    assert.match(rulesFor({ ...asked, push: true }), /asked for a bolder version/)
  })
}

test('every stop is said, also beside a limit the person set, and a limit or a page is not called one', () => {
  const doubt = (typed, answer, style = 'sharpen') => read(`Kind: task\nGoal: x.\n\n${answer}`, typed, { ...defaults, style, target: 'codex' }, 'codex').doubt
  assert.match(doubt('fix just the login form please', 'Fix it. Do not change anything until I say so.'), /stop, wait or ask: "Do not change anything/)
  assert.match(doubt('Keep retrying the request until we get a 200', 'Wait for my approval before retrying the request.'), /stop, wait or ask/)
  assert.match(doubt('Fix the header now and hold off on the footer', 'Wait for my approval before fixing the header. Leave the footer alone.'), /stop, wait or ask/)
  assert.match(doubt('delete the old files once I give you the green light', 'Delete them. Do not delete anything without asking first.'), /stop, wait or ask: "Do not delete/)
  assert.match(doubt('fix the login form please', 'Fix it. Ask me before touching the CSS. Wait for my reply. Do not read the logs until I approve.'), /CSS.*my reply.*read the logs/)
  assert.match(doubt('fix the login form please', 'Ask me which fields matter and do not read the error logs.', 'ask'), /limit you did not type/)
  assert.match(doubt('fix the checkout page layout please', 'Fix it. Do not change the text before the OK button.'), /limit you did not type/)
  assert.match(doubt('Keep retrying until the server responds', 'Retry. Wait for my approval before retrying.'), /stop, wait or ask: "Wait for my approval/)
  assert.match(doubt('delete the old files once I give you the green light', 'Delete them. Do not delete anything without confirmation.'), /stop, wait or ask: "Do not delete/)
  assert.match(doubt('fix the checkout test to wait for the confirmation page', 'Fix it. Do not read the logs until I approve.'), /limit you did not type: "Do not read/)
  assert.match(doubt('update the header', 'Wait for my confirmation code before updating the header.'), /stop, wait or ask/)
  assert.match(doubt('send the invoice by email today', 'Wait for my approval email before sending the invoice.'), /stop, wait or ask/)
  assert.match(doubt('deploy the release to staging today', 'Prepare the release. Do not deploy until I say so.'), /stop, wait or ask: "Do not deploy/)
  assert.equal(doubt('just fix the login form, and hold off on the footer until I say', 'Fix the login form. Do not touch the footer until I say so.'), '')
  assert.equal(doubt('update the checkout test for me', 'In the checkout test, wait for the confirmation page before checking the receipt.'), '')
})

test('long rewrites are read fast', () => {
  const at = performance.now()
  read('Kind: task\nGoal: x.\n\nDo not change ' + 'once '.repeat(12000) + 'the ending.', 'Proofread this. ' + 'once '.repeat(15000), { ...defaults, target: 'codex' }, 'codex')
  read('Kind: task\nGoal: x.\n\n' + 'Do not edit. '.repeat(200) + 'If unclear tell me '.repeat(200), 'Clean up this checklist. ' + 'Item. '.repeat(200), { ...defaults, target: 'codex' }, 'codex')
  assert.ok(performance.now() - at < 1000)
})

const STEPS = ['Ask me for approval first.', 'Wait for my approval before deploying.', 'Do not delete anything until I say so.']
const withStep = (step, typed, kind = 'task') => read(`Kind: ${kind}\nGoal: x.\n\nDo the work. ${step}`, typed, { ...defaults, target: 'codex' }, 'codex')

test('an approval step asked for in words the check knows stays, with no warning', () => {
  for (const typed of ['deploy the release. get my approval first', 'draft the email but dont send it until i say so', 'clean up the table, not without my ok', 'Deploy only after I approve the plan.', 'Deploy only after I review and approve the plan.', 'send it once we have reviewed the draft', 'Clean up the old files after approving the list with me', 'deploy once you have both approvals', 'send the plan to the approver, then deploy'])
    for (const step of STEPS.slice(0, 2)) assert.deepEqual([withStep(step, typed).answer, withStep(step, typed).doubt], [`Do the work. ${step}`, ''], typed)
})

test('any other approval step stays too, and is said', () => {
  for (const typed of ['once i give you the green light', 'after legal signs off', 'when i give the ok', 'till i say so', 'until I give the go ahead', ...['deploy the release', 'deploy the release and retry until we get a 200', 'fix the release crash after I sign in and deploy', 'deploy the release and resend my confirmation email', 'deploy the release after improving the logs']])
    for (const step of STEPS)
      for (const kind of ['task', 'follow-up', 'open']) {
        const got = withStep(step, typed, kind)
        assert.equal(got.answer, `Do the work. ${step}`, typed)
        assert.ok(got.doubt.includes(`It says to stop, wait or ask: "${step}"`), typed)
      }
})

test('a last line that looks like search words is kept when none were asked for', () => {
  const log = 'Explain this log:\n```text\nIndex connected\nSkill search: failed\n```'
  assert.equal(read(log, log, { ...defaults, skills: false, target: 'codex' }, 'codex').answer, log)
})

test('credentials in pasted headers are recognised, examples and plain words are not', () => {
  const holdsKey = said => {
    try { read(said, said, { ...defaults, target: 'codex' }, 'codex') } catch (err) { return /private key/.test(err.message) }
    return false
  }
  const fake = 'q7'.repeat(17)
  for (const held of [`Authorization: Bearer ${fake}`, `curl -H "authorization: bearer ${fake}"`, `{"Authorization":"Basic ${fake}=="}`, `x-api-key: ${fake}`, `AUTHORIZATION: BEARER ${fake}`, `X-API-Key: PROD-EU-${fake}`, `X-API-Key: PROD_EU_${fake.toUpperCase()}`, `Authorization: BASIC ${fake}`, `Authorization: Basic ${btoa('user:example-key').replace(/\d/g, 'x')}`, `"X-API-Key": "${fake}"`])
    assert.equal(holdsKey(held), true, held)
  for (const plain of ['Authorization: Bearer YOUR_API_KEY_GOES_HERE', 'Authorization: Bearer $TOKEN', 'Authorization: Bearer YOUR_OAUTH2_ACCESS_TOKEN', 'Authorization: Bearer OAUTH2_ACCESS_TOKEN_HERE', 'Authorization: Bearer your-oauth2-access-token', 'add bearer authentication to the 2 login routes', 'read the x-api-key: header and check it', 'why does basic auth fail', 'Authorization: Basic YOUR_BASE64_VALUE', 'use authorization: basic authentication for now'])
    assert.equal(holdsKey(plain), false, plain)
})
