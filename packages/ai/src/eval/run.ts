/**
 * Real-model eval. Runs ONLY with ANTHROPIC_API_KEY and stops when the spend
 * passes the cap (US$3 by default). Spends real money: do not run in CI for
 * pull requests from forks. Usage: `pnpm --filter @repo/ai eval:ai [--model=id] [--cap=3]`.
 */
import { writeFileSync } from 'node:fs'
import { AnthropicAiClient } from '../anthropic.js'
import { costMicroUsd, DEFAULT_MODEL, usdToMicro } from '../models.js'
import { runChat } from '../run-chat.js'
import { TOOL_INPUTS, type ToolName } from '../schemas.js'
import { EVAL_CASES } from './cases.js'
import { runFixtureTool, TODAY } from './fixture.js'

const arg = (name: string) =>
  process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]

const key = process.env.ANTHROPIC_API_KEY
if (!key) {
  console.error(
    'ANTHROPIC_API_KEY is not set. The real eval needs a key; nothing was run.',
  )
  process.exit(2)
}
const model = arg('model') ?? process.env.AI_MODEL_CHAT ?? DEFAULT_MODEL
const capMicro = usdToMicro(Number(arg('cap') ?? 3))

const client = new AnthropicAiClient(key)
let spent = 0
let passed = 0
const report: unknown[] = []

for (const c of EVAL_CASES) {
  if (spent >= capMicro) {
    console.error(
      `Stopped: spend reached the US$${capMicro / 1e6} cap before case ${c.id}.`,
    )
    break
  }
  const started = Date.now()
  const calls: string[] = []
  const history = (c.history ?? []).flatMap(h => [
    { role: 'user' as const, content: h.q },
    { role: 'assistant' as const, content: h.a },
  ])
  const run = await runChat({
    client,
    model,
    maxTokens: 2000,
    question: c.question,
    locale: 'en',
    today: TODAY,
    history,
    runTool: async (_id, name, input) => {
      calls.push(name)
      const schema = TOOL_INPUTS[name as ToolName]
      const parsed = schema?.safeParse(input)
      if (!parsed?.success) return { content: 'invalid input', isError: true }
      return {
        content: JSON.stringify(runFixtureTool(name as ToolName, parsed.data)),
        isError: false,
      }
    },
  })
  const cost = costMicroUsd(run.model, run.usage)
  spent += cost
  const text = run.ok ? run.answer.answer : ''
  const checks = run.ok
    ? [
        run.answer.status === c.status,
        c.anyTool.length === 0
          ? calls.length === 0
          : c.anyTool.some(t => calls.includes(t)),
        ...c.mustContain().map(v => text.includes(v)),
        ...(c.mustNotContain ?? []).map(v => !text.includes(v)),
      ]
    : [false]
  const ok = checks.every(Boolean)
  if (ok) passed++
  report.push({
    id: c.id,
    ok,
    critical: !!c.critical,
    status: run.ok ? run.answer.status : run.reason,
    tools: calls,
    costMicroUsd: cost,
    ms: Date.now() - started,
    usage: run.usage,
    model: run.model,
  })
  console.log(
    `#${c.id} ${ok ? 'PASS' : 'FAIL'} ${calls.join(',') || '-'} US$${(cost / 1e6).toFixed(4)}`,
  )
}

const out = `eval-report-${Date.now()}.json`
writeFileSync(
  out,
  JSON.stringify(
    { model, passed, total: EVAL_CASES.length, spentUsd: spent / 1e6, report },
    null,
    2,
  ),
)
console.log(
  `Passed ${passed}/${EVAL_CASES.length}. Spent about US$${(spent / 1e6).toFixed(4)} (estimate). Report: ${out}`,
)
