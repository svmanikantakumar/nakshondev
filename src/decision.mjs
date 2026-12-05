export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

const comparisons = new Map([
  ['lt', (left, right) => left < right],
  ['lte', (left, right) => left <= right],
  ['eq', (left, right) => left === right],
  ['gte', (left, right) => left >= right],
  ['gt', (left, right) => left > right]
]);

export function validateInput(brief, input) {
  requireThat(input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).length === brief.inputs.length
    && brief.inputs.every(name => Object.hasOwn(input, name) && Number.isFinite(input[name])),
  'Input must supply exactly the numeric fields declared in the brief.');
}

export function checkCases(brief, cases, minimum) {
  requireThat(Array.isArray(cases) && cases.length >= minimum, 'Too few test cases.');
  for (const test of cases) {
    validateInput(brief, test.input);
    requireThat(brief.outcomes.includes(test.expected), 'Test expects an undeclared outcome.');
  }
}

export function validateBrief(brief) {
  requireThat(typeof brief?.name === 'string' && brief.name.trim()
    && typeof brief.goal === 'string' && brief.goal.trim(), 'A project name and goal are required.');
  for (const field of ['inputs', 'outcomes']) {
    const values = brief[field];
    requireThat(Array.isArray(values) && values.length > 0
      && values.every(value => typeof value === 'string' && value.trim())
      && new Set(values).size === values.length, `Invalid ${field} in brief.`);
  }
  checkCases(brief, brief.acceptance, 1);
}

export function validateArtifact(brief, artifact) {
  requireThat(Array.isArray(artifact?.rules) && brief.outcomes.includes(artifact.fallback),
    'Decision artifact requires rules and a declared fallback outcome.');
  for (const rule of artifact.rules) {
    requireThat(rule && brief.inputs.includes(rule.left) && comparisons.has(rule.op)
      && (Number.isFinite(rule.right) || brief.inputs.includes(rule.right?.input))
      && brief.outcomes.includes(rule.result), 'Invalid decision rule.');
  }
}

export function evaluate(brief, artifact, input) {
  validateInput(brief, input);
  const match = artifact.rules.find(rule => {
    const right = Number.isFinite(rule.right) ? rule.right : input[rule.right.input];
    return comparisons.get(rule.op)(input[rule.left], right);
  });
  return match?.result ?? artifact.fallback;
}
