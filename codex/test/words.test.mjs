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

test('removing an unwanted pause cannot expose a command or leave an empty rewrite', () => {
  for (const target of ['codex','chatgpt'])
    for (const reply of ['Ask me first. /run-tests','Ask me first.','Ask me first. !deploy'])
      assert.throws(() => read(reply,'fix the homepage',{ ...defaults, target },'codex'), /command|nothing/)
})

test('an approval step the person asked for stays in the rewrite', () => {
  for (const typed of ['deploy the release. get my approval first', 'draft the email but dont send it until i say so', 'clean up the table, not without my ok', 'Deploy only after I approve the plan.', 'Deploy only after I review and approve the plan.', 'send it once we have reviewed the draft'])
    assert.match(read('Kind: task\nGoal: x.\n\nDo the release, email and table work. Ask me for approval first.', typed, { ...defaults, target: 'codex' }, 'codex').answer, /Ask me for approval first/)
  for (const typed of ['deploy the release', 'deploy the release and retry until we get a 200', 'fix the release crash after I sign in and deploy', 'deploy the release and resend my confirmation email'])
    assert.doesNotMatch(read('Kind: task\nGoal: x.\n\nDeploy the release. Ask me for approval first.', typed, { ...defaults, target: 'codex' }, 'codex').answer, /Ask me/)
})

test('waiting for an approval the person asked for is not called an added limit', () => {
  const doubt = typed => read('Kind: task\nGoal: x.\n\nClean up the form. Wait for my approval before deploying.', typed, { ...defaults, target: 'codex' }, 'codex').doubt
  assert.equal(doubt('clean up the form and deploy it. get my approval first'), '')
  assert.match(doubt('clean up the form and deploy it'), /did not type/)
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
