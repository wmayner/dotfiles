import type { On } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'

import { summarize } from './register'

const MINUTE = 60 * 1000
const START = 100 * MINUTE
const HOME = '/home/someone'
const CACHE = `${HOME}/.cache/vast-cost/reading.json`
const LINE = 'vast.ai: 1 running · $0.50/h'

test('summary line', async () => {
  expect(summarize([])).toBe(undefined)
  expect(summarize([{ actual_status: 'running', dph_total: 0.5 }, { actual_status: 'running', dph_total: 0.74 }])).toBe(
    'vast.ai: 2 running · $1.24/h',
  )
  expect(summarize([{ actual_status: 'running', dph_total: 0.5 }, { actual_status: 'exited' }])).toBe(
    'vast.ai: 1 running · $0.50/h · 1 not running',
  )
  expect(summarize([{ actual_status: 'exited' }])).toBe('vast.ai: 0 running · 1 not running')
})

/**
 * The machine beneath the mod: a clock, HOME (unless `isHomeless`), files in
 * memory (the cache file holding `cache` at the start, when given) whose
 * conditional writes land only at the version they name, and a vastai that
 * exits `exitCode`; and what the mod asked, showed and wrote.
 */
const world = (on: On, { exitCode = 0, cache = undefined as string | undefined, isHomeless = false } = {}) => {
  const clock = mock.clock(on, { now: START })
  mock.env(on, isHomeless ? {} : { HOME })
  const files = new Map<string, { text: string; version: number }>()
  let versions = 0
  if (cache !== undefined) {
    files.set(CACHE, { text: cache, version: ++versions })
  }
  const seen = { asked: 0, shown: [] as (string | undefined)[], written: [] as { path: string; text: string }[] }
  on('fs.stat', (_, e) => {
    const file = files.get(e.path)

    return file === undefined
      ? { deny: `stat ${e.path} failed: ENOENT` }
      : { value: { kind: 'file' as const, size: file.text.length, mtimeMs: 0, isLink: false, version: file.version } }
  })
  on('fs.read', (_, e) => {
    const file = files.get(e.path)

    return file === undefined ? { deny: `read ${e.path} failed: ENOENT` } : { value: file.text }
  })
  on('fs.write', (_, e) => {
    const at = files.get(e.path)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== at) {
      return { value: { isSet: false, version: at } }
    }
    seen.written.push({ path: e.path, text: e.text })
    files.set(e.path, { text: e.text, version: ++versions })

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: versions } }
  })
  on('process.run', (_, e) => {
    seen.asked += e.argv.join(' ') === 'vastai show instances --raw' ? 1 : 0
    const stdout = JSON.stringify([{ actual_status: 'running', dph_total: 0.5, extra_env: [['KEY', 'secret']] }])

    return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.status', (_, e) => {
    seen.shown.push(e.text)

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))

  return { clock, seen }
}

const start = async ($: Engine) => {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
}

test('two sessions share one reading: vast.ai is asked once every 5 minutes', async ($, on) => {
  const { clock, seen } = world(on)

  await start($)
  await start($)
  await clock.settle()
  expect(seen.asked).toBe(1)
  expect(seen.shown.at(-1)).toBe(LINE)
  await clock.advance(4 * MINUTE)
  expect(seen.asked).toBe(1)
  expect(seen.shown.length).toBeGreaterThanOrEqual(10) // each session, each minute
  await clock.advance(MINUTE)
  expect(seen.asked).toBe(2)
  await clock.advance(5 * MINUTE)
  expect(seen.asked).toBe(3)
  expect(new Set(seen.shown.slice(2))).toEqual(new Set([LINE]))
})

test('the file in the home folder holds only the line and its time, never vast.ai\'s answer', async ($, on) => {
  const { clock, seen } = world(on)

  await start($)
  await clock.settle()
  expect(seen.written).toEqual([
    { path: CACHE, text: JSON.stringify({ at: START }) },
    { path: CACHE, text: JSON.stringify({ at: START, summary: LINE }) },
  ])
  expect(JSON.stringify(seen.written)).not.toContain('secret')
})

test('a reading another session left is shown until it is 5 minutes old', async ($, on) => {
  const other = 'vast.ai: 3 running · $3.00/h'
  const { clock, seen } = world(on, { cache: JSON.stringify({ at: START - 2 * MINUTE, summary: other }) })

  await start($)
  await clock.settle()
  expect(seen.asked).toBe(0)
  expect(seen.shown).toEqual([other])
  await clock.advance(2 * MINUTE)
  expect(seen.asked).toBe(0)
  await clock.advance(MINUTE)
  expect(seen.asked).toBe(1)
  expect(seen.shown.at(-1)).toBe(LINE)
})

test('when vastai fails, the last line stays and the next try is 5 minutes on', async ($, on) => {
  const old = 'vast.ai: 2 running · $1.00/h'
  const { clock, seen } = world(on, { exitCode: 1, cache: JSON.stringify({ at: START - 10 * MINUTE, summary: old }) })

  await start($)
  await clock.settle()
  expect(seen.asked).toBe(1)
  expect(seen.shown).toEqual([old])
  await clock.advance(4 * MINUTE)
  expect(seen.asked).toBe(1)
  await clock.advance(MINUTE)
  expect(seen.asked).toBe(2)
  expect(new Set(seen.shown)).toEqual(new Set([old]))
})

test('a reading dated far ahead counts as old', async ($, on) => {
  const { clock, seen } = world(on, { cache: JSON.stringify({ at: START + 10_000 * MINUTE, summary: 'vast.ai: 9 running' }) })

  await start($)
  await clock.settle()
  expect(seen.asked).toBe(1)
  expect(seen.shown).toEqual([LINE])
})

test('a part-written file counts as old', async ($, on) => {
  const { clock, seen } = world(on, { cache: '{"at": 6000' })

  await start($)
  await clock.settle()
  expect(seen.asked).toBe(1)
  expect(seen.shown).toEqual([LINE])
})

test('without HOME nothing is shown and vast.ai is not asked', async ($, on) => {
  const { clock, seen } = world(on, { isHomeless: true })

  await start($)
  await clock.advance(10 * MINUTE)
  expect(seen.asked).toBe(0)
  expect(seen.shown).toEqual([])
})

test('a vastai command asks again once the reading is a minute old', async ($, on) => {
  const { clock, seen } = world(on)

  await start($)
  await clock.settle()
  expect(seen.asked).toBe(1)
  await $.tool.call({ tool: 'Bash', command: 'vastai show instances' })
  await clock.settle()
  expect(seen.asked).toBe(1)
  await clock.advance(MINUTE)
  await $.tool.call({ tool: 'Bash', command: 'vastai destroy instance 1' })
  await clock.settle()
  expect(seen.asked).toBe(2)
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await clock.advance(4 * MINUTE)
  expect(seen.asked).toBe(2)
  await clock.advance(MINUTE)
  expect(seen.asked).toBe(3)
})
