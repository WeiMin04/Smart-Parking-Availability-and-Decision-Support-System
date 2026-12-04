import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Runs axe-core in the page (optionally scoped to a selector) and returns compact violations. */
export async function axeScan(page, { include = null } = {}) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async ({ include, tags }) => {
    const context = include ? { include: [include] } : document;
    const out = await window.axe.run(context, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
    return {
      version: window.axe.version,
      violations: out.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
        summary: v.nodes[0]?.failureSummary?.split('\n').slice(0, 3).join(' ')
      })),
      incomplete: out.incomplete.map((v) => ({ id: v.id, nodes: v.nodes.length }))
    };
  }, { include, tags: AXE_TAGS });
  return result;
}

export function describeViolations(violations) {
  return violations.map((v) => `${v.id} (${v.impact}, ${v.nodes} node${v.nodes === 1 ? '' : 's'}: ${v.targets.join(' | ')})`).join('; ');
}
