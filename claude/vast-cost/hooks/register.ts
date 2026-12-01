// Shows running vast.ai instances and their hourly cost on the status line
// under the prompt. Nothing is shown when there are no instances.
//
// Every session of the user on a machine shows one shared reading, kept in a
// file in the home folder: when it is 5 minutes old, one session asks vast.ai
// again, so a machine makes one call per 5 minutes however many sessions and
// Claude accounts it runs. When every session asked on its own, 15 sessions on
// one machine were the likely cause of vast.ai answering "too many requests"
// to every tool on the account.

import type { EngineInterface, Register } from 'claude-code'

const LOOK_MS = 60 * 1000 // how often each session shows the shared reading
const REFRESH_MS = 5 * 60 * 1000 // how old the reading may get before a session asks vast.ai again
const AFTER_COMMAND_MS = 60 * 1000 // the same, right after a vastai command
const CACHE = '.cache/vast-cost/reading.json' // under the home folder

type Instance = { actual_status?: string; dph_total?: number }

/** The summary line (absent with no instances) and when vast.ai was asked for it. */
type Reading = { at: number; summary?: string }

/** "vast.ai: 2 running · $1.24/h · 1 stopped", or undefined with no instances. */
export const summarize = (instances: Instance[]) => {
  const running = instances.filter(i => i.actual_status === 'running')
  const idle = instances.length - running.length
  if (instances.length === 0) {
    return undefined
  }
  const rate = running.reduce((sum, i) => sum + (i.dph_total ?? 0), 0)
  const parts = [`${running.length} running`]
  if (running.length > 0) {
    parts.push(`$${rate.toFixed(2)}/h`)
  }
  if (idle > 0) {
    // A stopped instance still bills for its disk
    parts.push(`${idle} not running`)
  }

  return `vast.ai: ${parts.join(' · ')}`
}

/** The summary line now: undefined with no instances, null when vastai is missing, offline or refused. */
async function ask($: EngineInterface) {
  const run = await $.process.run(['vastai', 'show', 'instances', '--raw'], { timeoutMs: 20000 }).catch(() => null)
  if (run === null || run.exitCode !== 0) {
    return null
  }
  try {
    return summarize(JSON.parse(run.stdout) as Instance[])
  } catch {
    return null // not JSON (a login prompt, say)
  }
}

/**
 * The reading in the cache file, undefined when it is missing or part written,
 * and the version the file stands at: 0 when missing, undefined when unknown.
 */
async function load($: EngineInterface, path: string) {
  const stat = await $.fs.stat(path).catch(() => undefined)
  if (stat === undefined) {
    return { reading: undefined, version: 0 }
  }
  const text = await $.fs.read(path).catch(() => '')
  try {
    const reading = JSON.parse(text) as Reading

    return { reading: typeof reading?.at === 'number' ? reading : undefined, version: stat.version }
  } catch {
    return { reading: undefined, version: stat.version }
  }
}

/**
 * Shows the shared reading, first asking vast.ai for a new one when it is
 * maxAgeMs old or older. Of the sessions that find it so, the one whose claim
 * on the file lands asks; the claim dates the reading now, so the others show
 * it as it is. Only the summary line is kept, never vast.ai's answer, which can
 * hold an instance's environment.
 */
export async function look($: EngineInterface, maxAgeMs: number) {
  const home = await $.env.get('HOME')
  if (home === undefined) {
    return // nowhere to share a reading
  }
  const path = `${home}/${CACHE}`
  const now = await $.clock.now()
  const { reading, version } = await load($, path)
  // A time far ahead (another machine's clock, a bad value) counts as old, so it can't hold the reading for good
  const isFresh = reading !== undefined && Math.abs(now - reading.at) < maxAgeMs
  if (isFresh || version === undefined) {
    $.ui.status(reading?.summary)
    return
  }
  const claim = await $.fs.write(path, JSON.stringify({ at: now, summary: reading?.summary }), { ifVersion: version })
  if (!claim.isSet) {
    $.ui.status(reading?.summary)
    return
  }
  const summary = await ask($)
  if (summary === null) {
    $.ui.status(reading?.summary) // keep the last reading until the next try
    return
  }
  await $.fs.write(path, JSON.stringify({ at: await $.clock.now(), summary }))
  $.ui.status(summary)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    $.clock.every(LOOK_MS, () => {
      void look($, REFRESH_MS).catch(() => undefined) // the file busy: try again next minute
    })
    void look($, REFRESH_MS).catch(() => undefined)

    return result
  })

  // A vastai command probably changed what is running
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (/\bvastai\b/.test(e.command)) {
      void look($, AFTER_COMMAND_MS).catch(() => undefined)
    }

    return ran
  })
}
