#!/usr/bin/env node
/**
 * daywake-wrapped — 100% local, zero-dependency, zero-network AI coding year-in-review CLI.
 * Scans existing local logs from Claude Code (~/.claude/projects) & Codex (~/.codex/sessions),
 * computes token totals, cache hit rate, and honest net cache savings (deducting cache write premiums).
 * Never reads or uploads prompt text, code, or API keys.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const yearIdx = args.indexOf('--year')
const TARGET_YEAR = yearIdx >= 0 && args[yearIdx + 1] ? String(args[yearIdx + 1]) : '2026'
const AS_JSON = args.includes('--json')
const AS_SHARE = args.includes('--share')
const HELP = args.includes('--help') || args.includes('-h')

if (HELP) {
  console.log(`daywake-wrapped — 100% local AI coding usage & honest cache-savings scanner (zero network)

Usage:
  npx github:zhangcheng2004/daywake-wrapped [--year 2026] [--share] [--json]

Options:
  --year YYYY   Filter logs to a specific year (default: 2026; use "all" for everything)
  --share       Print a compact copy-pasteable text card for HN / Reddit / V2EX / Linux.do / X
  --json        Output raw JSON summary
`)
  process.exit(0)
}

// Public API reference rates ($ per 1M tokens: input, output, cacheRead, cacheWrite)
const PRICING = [
  { match: /opus-4|claude-opus/i, in: 15, out: 75, cr: 1.5, cw: 18.75 },
  { match: /sonnet-4|claude-3-7|claude-3-5-sonnet|sonnet/i, in: 3, out: 15, cr: 0.3, cw: 3.75 },
  { match: /haiku/i, in: 0.8, out: 4, cr: 0.08, cw: 1.0 },
  { match: /gpt-5|gpt-6|codex|o3|o4/i, in: 2.5, out: 10, cr: 0.25, cw: 2.5 },
  { match: /gpt-4o/i, in: 2.5, out: 10, cr: 1.25, cw: 2.5 },
  { match: /gemini-2\.5-pro|gemini-3/i, in: 1.25, out: 10, cr: 0.31, cw: 1.25 },
  { match: /gemini/i, in: 0.3, out: 2.5, cr: 0.075, cw: 0.3 },
]
const FALLBACK_PRICE = { in: 3, out: 15, cr: 0.3, cw: 3.75 }

function getPrice(model) {
  if (!model) return FALLBACK_PRICE
  return PRICING.find(p => p.match.test(model)) || FALLBACK_PRICE
}

function walkJsonl(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walkJsonl(full, out)
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(full)
  }
  return out
}

const stats = {
  year: TARGET_YEAR,
  tools: {},
  totalTokens: 0,
  freshInput: 0,
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  actualUsd: 0,
  uncachedUsd: 0,
  netSavedUsd: 0,
  activeDays: new Set(),
  filesScanned: 0,
  records: 0,
}

function recordUsage(tool, model, ts, freshIn, cr, cw, outTok) {
  const day = typeof ts === 'string' && ts.length >= 10 ? ts.slice(0, 10) : ''
  if (TARGET_YEAR !== 'all' && day && !day.startsWith(TARGET_YEAR)) return
  const total = freshIn + cr + cw + outTok
  if (total <= 0) return

  const pr = getPrice(model)
  const uncached = ((freshIn + cr + cw) * pr.in + outTok * pr.out) / 1e6
  const actual = (freshIn * pr.in + cr * pr.cr + cw * pr.cw + outTok * pr.out) / 1e6
  const netSaved = Math.max(0, uncached - actual)

  stats.totalTokens += total
  stats.freshInput += freshIn
  stats.cacheRead += cr
  stats.cacheWrite += cw
  stats.output += outTok
  stats.actualUsd += actual
  stats.uncachedUsd += uncached
  stats.netSavedUsd += netSaved
  stats.records += 1
  if (day) stats.activeDays.add(day)

  if (!stats.tools[tool]) {
    stats.tools[tool] = { tokens: 0, cacheRead: 0, inputAll: 0, actualUsd: 0, netSavedUsd: 0, records: 0 }
  }
  const t = stats.tools[tool]
  t.tokens += total
  t.cacheRead += cr
  t.inputAll += freshIn + cr + cw
  t.actualUsd += actual
  t.netSavedUsd += netSaved
  t.records += 1
}

function scanClaude() {
  const files = walkJsonl(path.join(os.homedir(), '.claude', 'projects'))
  const seenReq = new Set()
  for (const fp of files) {
    stats.filesScanned += 1
    let text
    try { text = fs.readFileSync(fp, 'utf8') } catch { continue }
    for (const line of text.split('\n')) {
      if (!line || !line.includes('"usage"')) continue
      let d
      try { d = JSON.parse(line) } catch { continue }
      const msg = d.message
      if (!msg || !msg.usage) continue
      const dedupKey = d.requestId || d.uuid
      if (dedupKey) {
        if (seenReq.has(dedupKey)) continue
        seenReq.add(dedupKey)
      }
      const u = msg.usage
      const freshIn = Number(u.input_tokens || 0)
      const cr = Number(u.cache_read_input_tokens || 0)
      const cw = Number(u.cache_creation_input_tokens || 0)
      const outTok = Number(u.output_tokens || 0)
      recordUsage('Claude Code', msg.model || 'claude-sonnet', d.timestamp || '', freshIn, cr, cw, outTok)
    }
  }
}

function scanCodex() {
  const files = walkJsonl(path.join(os.homedir(), '.codex', 'sessions'))
  for (const fp of files) {
    stats.filesScanned += 1
    let text
    try { text = fs.readFileSync(fp, 'utf8') } catch { continue }
    let currentModel = 'codex'
    let lastCumulativeTotal = -1
    for (const line of text.split('\n')) {
      if (!line) continue
      if (line.includes('"turn_context"') && line.includes('"model"')) {
        try {
          const d = JSON.parse(line)
          if (d?.payload?.model) currentModel = d.payload.model
        } catch {}
        continue
      }
      if (!line.includes('"token_count"')) continue
      let d
      try { d = JSON.parse(line) } catch { continue }
      const info = d?.payload?.info
      const last = info?.last_token_usage
      const cumTotal = Number(info?.total_token_usage?.total_tokens ?? -1)
      if (!last) continue
      if (cumTotal > 0 && cumTotal === lastCumulativeTotal) continue
      if (cumTotal > 0) lastCumulativeTotal = cumTotal
      const rawIn = Number(last.input_tokens || 0)
      const cr = Number(last.cached_input_tokens || 0)
      const cw = Number(last.cache_write_input_tokens || 0)
      const freshIn = Math.max(0, rawIn - cr)
      const outTok = Number(last.output_tokens || 0)
      recordUsage('Codex', currentModel, d.timestamp || '', freshIn, cr, cw, outTok)
    }
  }
}

scanClaude()
scanCodex()

const allInput = stats.freshInput + stats.cacheRead + stats.cacheWrite
const cacheHitPct = allInput > 0 ? (stats.cacheRead / allInput) * 100 : 0

const fmtNum = n => {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K'
  return String(Math.round(n))
}
const fmtUsd = n => '$' + n.toFixed(2)

const summary = {
  year: stats.year,
  filesScanned: stats.filesScanned,
  records: stats.records,
  activeDays: stats.activeDays.size,
  totalTokens: stats.totalTokens,
  cacheHitRatePct: Number(cacheHitPct.toFixed(1)),
  estimatedActualUsd: Number(stats.actualUsd.toFixed(2)),
  estimatedUncachedUsd: Number(stats.uncachedUsd.toFixed(2)),
  honestNetCacheSavedUsd: Number(stats.netSavedUsd.toFixed(2)),
  tools: Object.fromEntries(
    Object.entries(stats.tools).map(([k, v]) => [
      k,
      {
        tokens: v.tokens,
        cacheHitRatePct: v.inputAll > 0 ? Number(((v.cacheRead / v.inputAll) * 100).toFixed(1)) : 0,
        actualUsd: Number(v.actualUsd.toFixed(2)),
        netSavedUsd: Number(v.netSavedUsd.toFixed(2)),
        records: v.records,
      },
    ])
  ),
}

if (AS_JSON) {
  console.log(JSON.stringify(summary, null, 2))
  process.exit(0)
}

if (AS_SHARE) {
  const toolLines = Object.entries(stats.tools)
    .sort((a, b) => b[1].tokens - a[1].tokens)
    .map(([k, v]) => `  - ${k}: ${fmtNum(v.tokens)} tokens (cache ${v.inputAll > 0 ? ((v.cacheRead / v.inputAll) * 100).toFixed(1) : '0.0'}%)`)
    .join('\n')
  console.log(`My ${TARGET_YEAR} AI Coding Wrapped (100% local scan):
- Total Tokens: ${fmtNum(stats.totalTokens)} across ${stats.activeDays.size} active days
- Prompt Cache Hit Rate: ${cacheHitPct.toFixed(1)}%
- Honest Net Cache Saved: ${fmtUsd(stats.netSavedUsd)} (after deducting cache write costs)
${toolLines || '  - (No Claude Code or Codex logs found in default home paths)'}
Scanned locally via Daywake: https://daywake.website/?ref=cli`)
  process.exit(0)
}

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  teal: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
}

console.log('')
console.log(`${C.teal}${C.bold}  Daywake · ${TARGET_YEAR} AI Coding Wrapped (100% Local Scan)${C.reset}`)
console.log(`${C.dim}  Zero uploads · Zero network calls · Deducts prompt-cache write premiums${C.reset}`)
console.log(`${C.dim}  ────────────────────────────────────────────────────────────────────────${C.reset}`)
if (stats.records === 0) {
  console.log(`  No local Claude Code (~/.claude/projects) or Codex (~/.codex/sessions) logs found for ${TARGET_YEAR}.`)
  console.log(`  Tip: try --year all, or use Daywake Desktop for Cursor, Antigravity, OpenCode & Gemini CLI.`)
} else {
  console.log(`  Total Tokens      : ${C.bold}${fmtNum(stats.totalTokens)}${C.reset}  ${C.dim}(${stats.records.toLocaleString()} turns across ${stats.activeDays.size} active days)${C.reset}`)
  console.log(`  Cache Hit Rate    : ${C.green}${C.bold}${cacheHitPct.toFixed(1)}%${C.reset}`)
  console.log(`  Est. Net Spend    : ${C.bold}${fmtUsd(stats.actualUsd)}${C.reset}  ${C.dim}(vs ${fmtUsd(stats.uncachedUsd)} uncached)${C.reset}`)
  console.log(`  Net Cache Saved   : ${C.green}${C.bold}${fmtUsd(stats.netSavedUsd)}${C.reset}  ${C.dim}(write cost already deducted)${C.reset}`)
  console.log('')
  console.log(`  ${C.bold}By Tool:${C.reset}`)
  for (const [k, v] of Object.entries(stats.tools).sort((a, b) => b[1].tokens - a[1].tokens)) {
    const hit = v.inputAll > 0 ? ((v.cacheRead / v.inputAll) * 100).toFixed(1) : '0.0'
    console.log(`    ${k.padEnd(14)}  ${fmtNum(v.tokens).padStart(8)} tokens   cache ${hit.padStart(5)}%   saved ${fmtUsd(v.netSavedUsd)}`)
  }
}
console.log(`${C.dim}  ────────────────────────────────────────────────────────────────────────${C.reset}`)
console.log(`  Want 3D 2026 artifacts + live 5h/7d menu-bar quota alerts across 10 AI tools?`)
console.log(`  ${C.teal}Mac (Homebrew):${C.reset} brew tap zhangcheng2004/daywake https://github.com/zhangcheng2004/daywake && brew install --cask daywake`)
console.log(`  ${C.teal}Mac & Windows :${C.reset} https://daywake.website/?ref=cli`)
console.log(`  ${C.dim}Tip: run with --share for a clean copyable card (HN / Reddit / V2EX / Linux.do).${C.reset}`)
console.log('')
