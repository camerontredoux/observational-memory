import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'
import { COMPACT_WRAPPER } from '../hooks/prompts'
import { turn, CHUNK, world, ember, correctionsIn, nextStepIn, stampOf, userMessagesIn } from './harness'

// The messages the user sends while the assistant works: the transcript keeps each as a `queued_command` attachment
// row after the tool result it reached the model with, which the engine's rows leave out (a); the model reads it as a
// system reminder after that result, which a row's text may carry on the result's row (b) or a row of its own (c).

const PATH = '/t/session-1.jsonl'
// Session a44952ed's two messages that a compaction lost, the pasted webhook payload trimmed.
const BUTTON = 'And instead of me clicking test, can we add a button to the demo to trigger that test message? So if im not logged into chrome, my coworker can demo this to them?'
const INPUT =
  'And here is a test input:\n\n\n\n<pasted_content id="5a5a">\n{\n  "field": "messages",\n  "value": {\n    "contacts": [\n      {\n        "profile": {\n          "name": "test user name"\n        },\n        "wa_id": "16315551181"\n      }\n    ]\n  }\n}\n</pasted_content>'
const BUTTON_AT = '2026-11-19T14:42:46.900Z'
const INPUT_AT = '2026-11-19T14:43:09.458Z'
const reminder = (text: string) =>
  `<system-reminder>\nThe user sent a new message while you were working:\n${text}\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>`

type Form = 'a' | 'b' | 'c'
const PROMPT = 'merge the inbox PR and watch the deploy'
const ASK = 'did I ask you for anything else while you deployed?'

// The turn the two messages were sent in, as rows of each form: a merge, then a wait on the deploy, each result
// followed by one message.
function deployTurn(form: Form): SessionMessage[] {
  const result = (id: string, text: string, sent: string): SessionMessage[] => {
    const row: SessionMessage = { role: 'user', text: form === 'b' ? reminder(sent) : '', toolUses: [], toolResults: [{ tool_use_id: id, text, isError: false }] }
    return form === 'c' ? [row, { role: 'user', text: reminder(sent), toolUses: [] }] : [row]
  }
  return [
    { role: 'user', text: PROMPT, toolUses: [] },
    { role: 'assistant', text: 'Merging.', toolUses: [{ tool_use_id: 'merge', tool: 'Bash', input: { command: 'gh pr merge 160 --squash' } }] },
    ...result('merge', 'MERGED eaefa36', BUTTON),
    { role: 'assistant', text: 'Watching the deploy.', toolUses: [{ tool_use_id: 'deploy', tool: 'Bash', input: { command: 'wait-for.sh 600 deploy' } }] },
    ...result('deploy', `wait-for: ok after 3s\n${'x'.repeat(CHUNK)}`, INPUT),
    { role: 'assistant', text: 'Deployed.', toolUses: [] },
  ]
}

// The transcript of that turn as Claude Code writes it, the queued messages as attachment rows after their result row
// (written a little before it), then `after`'s rows as plain text rows.
const user = (content: unknown, timestamp: string, uuid: string) => ({ type: 'user', uuid, timestamp, message: { role: 'user', content } })
const assistant = (content: unknown, timestamp: string, uuid: string) => ({ type: 'assistant', uuid, timestamp, message: { role: 'assistant', content } })
const queued = (prompt: unknown, timestamp: string, uuid: string, command: Record<string, unknown> = { commandMode: 'prompt', origin: { kind: 'human' } }) => ({
  type: 'attachment',
  uuid,
  timestamp,
  attachment: { type: 'queued_command', prompt, ...command, timestamp, humanTurn: true },
})
function transcript(extra: Record<string, unknown>[] = []) {
  return [
    user(PROMPT, '2026-11-19T14:36:00.000Z', 'u1'),
    assistant([{ type: 'text', text: 'Merging.' }, { type: 'tool_use', id: 'merge', name: 'Bash', input: { command: 'gh pr merge 160 --squash' } }], '2026-11-19T14:42:43.551Z', 'a1'),
    { type: 'queue-operation', operation: 'enqueue', timestamp: BUTTON_AT },
    user([{ type: 'tool_result', tool_use_id: 'merge', content: 'MERGED eaefa36' }], '2026-11-19T14:42:47.947Z', 'u2'),
    queued(BUTTON, BUTTON_AT, 'q1'),
    { type: 'attachment', uuid: 'o1', timestamp: '2026-11-19T14:42:47.984Z', attachment: { type: 'output_style' } },
    { type: 'queue-operation', operation: 'remove', timestamp: '2026-11-19T14:42:47.985Z' },
    assistant([{ type: 'text', text: 'Watching the deploy.' }, { type: 'tool_use', id: 'deploy', name: 'Bash', input: { command: 'wait-for.sh 600 deploy' } }], '2026-11-19T14:42:55.287Z', 'a2'),
    user([{ type: 'tool_result', tool_use_id: 'deploy', content: 'wait-for: ok after 3s' }], '2026-11-19T14:43:40.354Z', 'u3'),
    queued(INPUT, INPUT_AT, 'q2'),
    ...extra,
    assistant([{ type: 'text', text: 'Deployed.' }], '2026-11-19T14:43:50.652Z', 'a3'),
    user(ASK, '2026-11-19T15:10:00.000Z', 'u4'),
  ]
    .map((r) => JSON.stringify(r))
    .join('\n')
}

async function session($: Engine, on: On, jsonl = transcript(), reply?: (prompt: string) => string | undefined) {
  mock.clock(on)
  const { files } = world(on)
  const seen = ember(on, { reply })
  on('classic.Stop', () => ({}))
  files[PATH] = jsonl
  await $.classic.Stop({ session_id: 'session-1', transcript_path: PATH, stop_hook_active: false })
  return seen
}
const search = async ($: Engine, query: string) => String((await $.tool.call({ tool: 'mcp__observational-memory__om_recall', query })).result)

describe('register: mid-turn', () => {
  for (const form of ['a', 'b', 'c'] as const)
    test(`(${form}) the two messages session a44952ed lost are user messages after a compaction, in time order, once each, and om_recall finds them as user blocks`, async ($, on) => {
      const seen = await session($, on)
      const messages = [...deployTurn(form), ...turn('b', 'b', CHUNK), ...turn(ASK, 'c', 8_000)]

      const result = await $.session.compact({ trigger: 'manual', messages })
      const text = result.messages?.[0]?.text ?? ''

      expect(userMessagesIn(text)).toEqual([PROMPT, BUTTON, INPUT, 'b'])
      // The transcript gives each its time; a row's text, the row's.
      if (form === 'a') expect(text).toContain(`* User @ ${stampOf(BUTTON_AT).slice(11)} (${BUTTON.length} chars):\n${BUTTON}\n* User @ ${stampOf(INPUT_AT).slice(11)} (${INPUT.length} chars):`)
      // The Observer reads them as the user's words, after the result each came with, and no reminder around them.
      const observed = seen.prompts.join('\n')
      expect(observed).toContain(`MERGED eaefa36\n\n[User${form === 'a' ? ` @ ${stampOf(BUTTON_AT)}` : ''}]: ${BUTTON}`)
      expect(observed).toContain(`]: ${INPUT}`)
      expect(observed).not.toContain('while you were working')

      for (const query of ['test user name', 'button to the demo']) {
        const found = await search($, query)
        expect(found).toMatch(new RegExp(`^1 match\\(es\\) for "${query}"`))
        expect(found).toMatch(/\[session-1:\d+ · [\d-]+ [\d:]+ · user\]/)
      }
    })

  test("(a) a message sent in the turn the raw tail keeps goes back in the kept row it came with, as the model read it; the next compaction quotes it once, in its place", async ($, on) => {
    await session($, on)
    const short = (m: SessionMessage) => (m.toolResults ? { ...m, toolResults: m.toolResults.map((r) => ({ ...r, text: r.text.slice(0, 100) })) } : m)
    const messages = [...turn('a', 'a', CHUNK), ...deployTurn('a').map(short)]

    const first = await $.session.compact({ trigger: 'manual', messages })
    const kept = first.messages?.slice(1) ?? []

    expect(userMessagesIn(first.messages?.[0]?.text)).toEqual(['a'])
    expect(nextStepIn(first.messages?.[0]?.text)).toBeUndefined()
    expect(kept.map((m) => m.text)).toEqual(['a done', ...deployTurn('b').map((m) => m.text)])
    expect(kept.find((m) => m.text.includes(BUTTON))?.toolResults?.[0]?.text).toBe('MERGED eaefa36')

    const second = await $.session.compact({ trigger: 'manual', messages: [...first.messages!, ...turn('d', 'd', CHUNK), ...turn('e', 'e', 8_000)] })

    expect(userMessagesIn(second.messages?.[0]?.text)).toEqual(['a', PROMPT, BUTTON, INPUT, 'd'])
  })

  test("om_recall reads a message once when a compaction's kept copy of its row carries it too, and the copies after it stay copies", async ($, on) => {
    const copy = (content: unknown[], uuid: string) => ({ type: 'user', uuid, message: { role: 'user', content } })
    await session(
      $,
      on,
      transcript([
        { type: 'system', subtype: 'compact_boundary' },
        user(`${COMPACT_WRAPPER}\n\nSummary:\nold`, '2026-11-19T14:43:45.000Z', 's1'),
        copy([{ type: 'tool_result', tool_use_id: 'merge__omx', content: 'MERGED eaefa36' }, { type: 'text', text: reminder(BUTTON) }], 'c1'),
        { type: 'assistant', uuid: 'c2', message: { role: 'assistant', content: [{ type: 'text', text: 'Watching the deploy.' }, { type: 'tool_use', id: 'deploy__omx', name: 'Bash', input: { command: 'wait-for.sh 600 deploy' } }] } },
        copy([{ type: 'tool_result', tool_use_id: 'deploy__omx', content: 'wait-for: ok after 3s' }, { type: 'text', text: reminder(INPUT) }], 'c3'),
      ]),
    )

    expect(await search($, 'button to the demo')).toMatch(/^1 match\(es\)/)
    expect(await search($, 'MERGED')).toMatch(/^1 match\(es\)/)
    expect(await search($, 'wait-for: ok')).toMatch(/^1 match\(es\)/)
  })

  test('(b) a message the kept rows carry in their text is not quoted again', async ($, on) => {
    await session($, on)
    const messages = [...turn('a', 'a', CHUNK), ...deployTurn('b').map((m) => (m.toolResults ? { ...m, toolResults: m.toolResults.map((r) => ({ ...r, text: r.text.slice(0, 100) })) } : m))]

    const result = await $.session.compact({ trigger: 'manual', messages })

    expect(userMessagesIn(result.messages?.[0]?.text)).toEqual(['a'])
    expect(result.messages?.some((m) => m.text.includes(BUTTON))).toBe(true)
  })

  test('a constraint quoting a message sent mid-turn is grounded in it', async ($, on) => {
    await session($, on, transcript(), () => '<corrections>\n* 🔴 User: "can we add a button to the demo to trigger that test message"\n</corrections>\n<observations>\n* 🟡 Saw\n</observations>')
    const messages = [...deployTurn('a'), ...turn('b', 'b', CHUNK), ...turn(ASK, 'c', 8_000)]

    const result = await $.session.compact({ trigger: 'manual', messages })

    expect(correctionsIn(result.messages?.[0]?.text)).toBe('* 🔴 User: "can we add a button to the demo to trigger that test message"')
  })

  test('a queued task notification, a peer session\'s message and a queued slash command are not the user\'s words', async ($, on) => {
    const notification = '<task-notification>\n<task-id>b7</task-id>\n<summary>KESTREL build finished</summary>\n</task-notification>'
    await session(
      $,
      on,
      transcript([
        queued(notification, '2026-11-19T14:43:20.000Z', 'q3', { commandMode: 'task-notification', origin: { kind: 'task-notification', producer: 'session-task' } }),
        queued('KESTREL: setup done in the worktree', '2026-11-19T14:43:21.000Z', 'q4', { commandMode: 'prompt', origin: { kind: 'peer' } }),
        queued('/KESTREL-review', '2026-11-19T14:43:22.000Z', 'q5', { commandMode: 'bash', origin: { kind: 'human' } }),
      ]),
    )
    const messages = [...deployTurn('a'), ...turn('b', 'b', CHUNK), ...turn(ASK, 'c', 8_000)]

    const result = await $.session.compact({ trigger: 'manual', messages })

    expect(userMessagesIn(result.messages?.[0]?.text)).toEqual([PROMPT, BUTTON, INPUT, 'b'])
    expect(await search($, 'KESTREL')).toMatch(/^0 match/)
  })

  test("with no transcript, om_recall's live history shows a message a row's text carries as a user block of its own", async ($, on) => {
    mock.clock(on)
    const { history } = world(on)
    ember(on)
    history.push(...deployTurn('b'), ...deployTurn('c'), { role: 'user', text: ASK, toolUses: [] })

    const found = await search($, 'test user name')
    const outline = String((await $.tool.call({ tool: 'mcp__observational-memory__om_recall', mode: 'outline' })).result)

    expect(found).toMatch(/^2 match\(es\) for "test user name"/)
    expect(found).not.toContain('while you were working')
    expect(outline).toContain(` USER: ${BUTTON}`)
    expect(outline).not.toContain('while you were working')
  })
})
