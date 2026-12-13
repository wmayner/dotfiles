import type { EngineInterface, Register } from 'claude-code'

// One piece of a reply: markdown text, or a $$...$$ display equation.
type Segment = { kind: 'text'; text: string } | { kind: 'math'; src: string }

// A rendered equation: the PNG and its size in terminal cells, or why it failed.
type Rendered =
  | { ok: true; png: string; columns: number; rows: number }
  | { ok: false; error: string }

type Config = { typst: string; color: string; cellW: number; cellH: number; scale: number }

// A code fence or an inline code span (both left as text), or a $$...$$ block (group 3).
// A code span closes on a backtick run of the same length and can't cross a blank line.
const TOKEN = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\2(?!`)|\$\$([\s\S]+?)\$\$/gm

// Splits markdown into text and display-math segments, leaving code alone.
export function split(text: string): Segment[] {
  const out: Segment[] = []
  let at = 0
  for (const m of text.matchAll(TOKEN)) {
    const src = m[3]?.trim()
    if (!src) continue
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) })
    out.push({ kind: 'math', src })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })
  return out
}

// FNV-1a, for cache file names.
function hash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0') + s.length.toString(16)
}

const fromBase64 = (s: string) =>
  (Uint8Array as unknown as { fromBase64(s: string): Uint8Array }).fromBase64(s)

// Width and height from a PNG's IHDR chunk.
function pngSize(base64: string): { width: number; height: number } {
  const b = fromBase64(base64.slice(0, 32))
  const u32 = (o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0
  return { width: u32(16), height: u32(20) }
}

// True if the base64 data is a complete PNG: signature at the start, IEND chunk at the end.
// Guards against a truncated file left behind by an interrupted render.
function isCompletePng(base64: string): boolean {
  let b: Uint8Array
  try { b = fromBase64(base64) } catch { return false }
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  const IEND = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82] // "IEND" + its CRC
  return b.length >= 33 + 12
    && SIG.every((x, i) => b[i] === x)
    && IEND.every((x, i) => b[b.length - 8 + i] === x)
}

const trimBlankLines = (t: string) => t.replace(/^\s*\n/, '').replace(/\n\s*$/, '')

// Module state: starts over on each reload, which is fine for a cache.
const cache = new Map<string, Promise<Rendered>>()

function render($: EngineInterface, src: string, cfg: Config): Promise<Rendered> {
  const key = JSON.stringify([src, cfg])
  let hit = cache.get(key)
  if (hit) return hit
  hit = (async (): Promise<Rendered> => {
    // A terminal row holds 10pt of Typst at scale 1. Rendering at this ppi makes
    // one cell exactly cellW x cellH pixels, so the terminal draws the PNG 1:1.
    const ch = 10 / cfg.scale
    const cw = (ch * cfg.cellW) / cfg.cellH
    const ppi = (cfg.cellH * 72) / ch
    const { CLAUDE_PLUGIN_DATA } = await $.process.hookEnv()
    const out = `${CLAUDE_PLUGIN_DATA}/${hash(key)}.png`
    // Reuse a PNG from an earlier session, unless it's missing or truncated.
    const cached = (await $.fs.exists(out))
      ? ((await $.fs.read(out, { as: 'bytes' })) as { base64: string }).base64
      : ''
    let base64 = cached
    if (!isCompletePng(cached)) {
      const ran = await $.process.run(
        [cfg.typst, 'compile', '--format', 'png', '--ppi', String(ppi),
          '--input', `eq=${src}`, '--input', `color=${cfg.color}`,
          '--input', `cw=${cw}`, '--input', `ch=${ch}`, '-', out],
        { stdin: await $.fs.read(`${$.plugin.root}/assets/eq.typ`), timeoutMs: 15_000 },
      )
      if (ran.exitCode !== 0) {
        const msg = ran.stderr.split('\n').find(l => l.startsWith('error')) ?? ran.stderr.trim()
        return { ok: false, error: msg || `typst exited ${ran.exitCode}` }
      }
      base64 = ((await $.fs.read(out, { as: 'bytes' })) as { base64: string }).base64
      if (!isCompletePng(base64)) return { ok: false, error: 'typst wrote an incomplete PNG' }
    }
    const { width, height } = pngSize(base64)
    return {
      ok: true,
      png: base64,
      columns: Math.max(1, Math.round(width / cfg.cellW)),
      rows: Math.max(1, Math.round(height / cfg.cellH)),
    }
  })().catch((err: unknown) => ({ ok: false as const, error: String((err as Error)?.message ?? err) }))
  cache.set(key, hit)
  // Don't keep failures: a fixed typst install should be picked up.
  hit.then(r => { if (!r.ok) cache.delete(key) })
  return hit
}

export const register: Register = (on, options) => {
  const cfg: Config = {
    typst: String(options.typstPath ?? 'typst'),
    color: String(options.color ?? '#3c3836'),
    cellW: Number(options.cellWidthPx ?? 14),
    cellH: Number(options.cellHeightPx ?? 34),
    scale: Number(options.scale ?? 1),
  }

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isSummary) return next(e)
    const segments = split(e.props.text)
    if (!segments.some(s => s.kind === 'math')) return next(e)

    const { Box, Markdown, Image, Text } = $.ui.resolve(e)
    const maxCols = Math.max(10, (e.viewport?.columns ?? 80) - 4)
    const rendered = await Promise.all(segments.map(s => (s.kind === 'math' ? render($, s.src, cfg) : null)))

    const children: unknown[] = []
    for (const [i, s] of segments.entries()) {
      if (s.kind === 'text') {
        const text = trimBlankLines(s.text)
        if (!text.trim()) continue
        // The first piece is drawn by the engine itself, keeping the reply's bullet.
        children.push(i === 0
          ? <Box key={`s${i}`} flexDirection="column">{await next({ ...e, props: { ...e.props, text } })}</Box>
          : <Box key={`s${i}`} paddingLeft={2}><Markdown text={text} /></Box>)
        continue
      }
      const r = rendered[i]!
      if (r.ok) {
        // Only an equation wider than the terminal is scaled (down).
        const shrink = Math.min(1, maxCols / r.columns)
        children.push(
          <Box key={`s${i}`} paddingLeft={4}>
            <Image source={{ png: r.png }} columns={Math.max(1, Math.floor(r.columns * shrink))}
              rows={Math.max(1, Math.round(r.rows * shrink))} alt={s.src} />
          </Box>,
        )
      } else {
        // Fence longer than any backtick run in the source, so the source can't close it.
        const longest = Math.max(0, ...(s.src.match(/`+/g) ?? []).map(run => run.length))
        const fence = '`'.repeat(Math.max(3, longest + 1))
        children.push(
          <Box key={`s${i}`} paddingLeft={2} flexDirection="column">
            <Markdown text={`${fence}\n$$ ${s.src} $$\n${fence}`} />
            <Text dimColor>typst-math: {r.error.slice(0, 200)}</Text>
          </Box>,
        )
      }
    }
    return <Box flexDirection="column">{children as never}</Box>
  })
}
