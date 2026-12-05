import { readFile } from 'node:fs/promises';

export const demoDescription = 'Make a title slug generator that trims whitespace, lowercases the title, and replaces groups of whitespace with hyphens. Preserve punctuation and existing hyphens.';

export async function planDemo(description) {
  if (description.trim() !== demoDescription) {
    return { artifact: { unsupported: 'The fixture runs the example task shown in the workspace. Start live mode to process a custom description.' } };
  }
  const brief = JSON.parse(await readFile(new URL('../../examples/brief-text.json', import.meta.url), 'utf8'));
  return { artifact: { projects: [{ profile: 'text-pipeline', brief }] } };
}

export function demoInvoker() {
  return async (role, { attempt, checks, packageChecks }) => {
    const fixtures = {
      architect: {
        story: 'Turn titles into consistent slugs.',
        design: 'Trim first, lowercase, then collapse whitespace to hyphens.',
        tasks: ['Implement ordered transforms.', 'Cover punctuation and whitespace.'],
        risks: ['Hyphenating before trimming creates unwanted edge characters.']
      },
      developer: { steps: attempt === 1 ? ['lowercase', 'hyphenate'] : ['trim', 'lowercase', 'hyphenate'] },
      testDeveloper: { cases: [
        { input: ' Title--Two ', expected: 'title--two' },
        { input: 'ONE\nTWO', expected: 'one-two' }
      ] }
    };
    if (Object.hasOwn(fixtures, role)) return { artifact: fixtures[role] };
    const approved = [...checks, ...(packageChecks ?? [])].every(check => check.passed);
    return { artifact: {
      approved,
      summary: approved ? 'The candidate satisfies the executable checks.' : 'Whitespace behavior needs correction.',
      findings: approved ? [] : ['Trim edge whitespace before creating hyphens.']
    } };
  };
}
