import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { analyticalTools, Scope, toolName } from './tools';
import { pool } from '../../config/db';

const linked = z.object({ text: z.string(), evidence: z.array(toolName).min(1) });
const recommendation = z.object({
  title: z.string(),
  description: z.string(),
  priority: z.enum(['low', 'medium', 'high']),
  confidence: z.enum(['low', 'moderate', 'high']),
  related: z.string(),
  nextSteps: z.array(z.string()).min(1),
  evidence: z.array(toolName).min(1),
});
const resultSchema = z.object({
  observations: z.array(linked),
  hypotheses: z.array(linked),
  limitations: z.array(z.string()),
  recommendations: z.array(recommendation),
  usage: z.object({
    planner: z.string(),
    model: z.string().nullable(),
    inputTokens: z.number().nullable(),
    outputTokens: z.number().nullable(),
    estimatedCost: z.number().nullable(),
    error: z.string().optional(),
  }),
});
export function scrub(text: string) {
  return text
    .replace(/Bearer\s+\S+|(?:sk-|eyJ)[a-zA-Z0-9_.-]{12,}/gi, '[redacted]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1');
}
const sanitize = (_key: string, value: unknown) =>
  typeof value === 'string' ? scrub(value) : value;
async function step(id: string, payload: unknown) {
  await pool.query(
    "UPDATE investigations SET steps=steps || $2::jsonb WHERE id=$1 AND status='running'",
    [id, JSON.stringify([payload], sanitize)],
  );
}
export async function runInvestigation(id: string, scope: Scope, question: string) {
  const started = Date.now(),
    tools = analyticalTools(scope),
    successful = new Set<string>(),
    attempted = new Set<string>();
  const env: NodeJS.ProcessEnv = { PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' };
  for (const key of [
    'PATH',
    'SystemRoot',
    'TEMP',
    'TMP',
    'HOME',
    'USERPROFILE',
    'INTELLIGENCE_OLLAMA_MODEL',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (process.env.INTELLIGENCE_PYTHONPATH) env.PYTHONPATH = process.env.INTELLIGENCE_PYTHONPATH;
  const child = spawn(
    process.env.INTELLIGENCE_PYTHON || 'python',
    [path.resolve(__dirname, '../../../../intelligence/worker.py')],
    { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const lines = createInterface({ input: child.stdout });
  let timedOut = false,
    missingDependency = false,
    launchFailed = false;
  child.on('error', () => {
    launchFailed = true;
  });
  child.stdin.on('error', () => {}); // Exit and timeout are reported below.
  child.stderr.on('data', (data) => {
    if (String(data).includes('ModuleNotFoundError')) missingDependency = true;
  });
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 90000);
  const inputs = { campaign: scope.campaign ?? null, from: scope.from, to: scope.to };
  try {
    child.stdin.write(JSON.stringify({ question, campaign: scope.campaign ?? '' }) + '\n');
    for await (const line of lines) {
      const msg = JSON.parse(line);
      if (msg.kind === 'tool') {
        const name = toolName.parse(msg.name);
        if (attempted.has(name)) throw new Error('Invalid repeated tool request');
        attempted.add(name);
        const begin = Date.now();
        let output: unknown;
        try {
          output = await tools(name);
        } catch {
          await step(id, {
            node: 'tool',
            name,
            inputs,
            attempt: 1,
            durationMs: Date.now() - begin,
            error: 'Evidence source unavailable',
          });
          child.stdin.write('{"ok":false}\n');
          continue;
        }
        if (timedOut) break;
        successful.add(name);
        await step(id, {
          node: 'tool',
          name,
          inputs,
          output,
          attempt: 1,
          durationMs: Date.now() - begin,
        });
        child.stdin.write(JSON.stringify({ ok: true, output }, sanitize) + '\n');
      } else if (msg.kind === 'step') {
        const node = z.enum(['interpret', 'supervisor', 'synthesize']).parse(msg.node);
        await step(id, { node, output: msg.output, durationMs: msg.durationMs, attempt: 1 });
      } else if (msg.kind === 'final') {
        const { recommendations, ...result } = resultSchema.parse(msg.result);
        for (const item of [...recommendations, ...result.observations, ...result.hypotheses])
          if (item.evidence.some((ref) => !successful.has(ref)))
            throw new Error('Invalid evidence reference');
        const status =
          attempted.size === successful.size ? 'completed' : successful.size ? 'partial' : 'failed';
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          for (const item of recommendations)
            await client.query(
              'INSERT INTO investigation_recommendations(workspace_id,investigation_id,content) VALUES($1,$2,$3)',
              [scope.workspace, id, item],
            );
          await client.query(
            'UPDATE investigations SET status=$2,result=$3,finished_at=now(),duration_ms=$4,error=$5 WHERE id=$1',
            [
              id,
              status,
              result,
              Date.now() - started,
              status === 'failed' ? 'No requested evidence source was available' : null,
            ],
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
        return;
      } else throw new Error('Invalid graph response');
    }
    throw new Error('Worker stopped');
  } catch {
    const error = timedOut
      ? 'Investigation timed out'
      : missingDependency
        ? 'Python dependency missing. Install intelligence/requirements.txt for INTELLIGENCE_PYTHON.'
        : launchFailed
          ? 'Python worker could not start'
          : 'Investigation interrupted before completion';
    await pool.query(
      "UPDATE investigations SET status='failed',finished_at=now(),duration_ms=$2,error=$3 WHERE id=$1 AND status='running'",
      [id, Date.now() - started, error],
    );
  } finally {
    clearTimeout(timeout);
    lines.close();
    child.stdin.end();
    child.kill();
  }
}
