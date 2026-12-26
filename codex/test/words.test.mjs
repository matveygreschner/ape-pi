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
