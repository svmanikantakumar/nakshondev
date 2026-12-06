import { requireThat } from '../runtime/contracts.mjs';
import { normalizeTechnology } from './technology-capabilities.mjs';

const scaleTypes = new Set(['standalone', 'small', 'medium', 'enterprise', 'unlimited']);
const cloudProviders = new Set(['aws', 'google-cloud', 'azure-government', 'gcc', 'custom']);
const strings = ['frontend', 'backend', 'middleware', 'data', 'environment'];

export function validateIntake(value) {
  requireThat(value?.confirmed === true, 'Review and confirm the project intake before starting delivery.');
  const intake = {};
  for (const field of strings) {
    const answer = value[field];
    requireThat(typeof answer === 'string' && answer.trim() && answer.length <= 240,
      `Enter a choice for ${field} in project intake.`);
    intake[field] = answer.trim();
  }
  requireThat(['standalone', 'cloud'].includes(value.hosting), 'Choose standalone or cloud hosting.');
  requireThat(value.hosting === 'standalone' ? value.provider === 'local' : cloudProviders.has(value.provider),
    'Choose a deployment provider that matches the hosting model.');
  requireThat(scaleTypes.has(value.scale), 'Choose an expected user scale.');
  requireThat(Number.isSafeInteger(value.peakUsers) && value.peakUsers > 0,
    'Enter a positive expected peak concurrent user count for capacity planning.');
  const testing = value.testing ?? 'native';
  requireThat(['native', 'azure-test-plans', 'gateway'].includes(testing), 'Choose a testing platform.');
  return { ...intake, hosting: value.hosting, provider: value.provider, scale: value.scale,
    peakUsers: value.peakUsers, ...(value.testing !== undefined ? { testing } : {}), confirmed: true };
}

const answers = {
  frontend: /^(?:browser|html(?:[ /,+-]*(?:css|js|javascript))*|vanilla javascript|none)$/iu,
  backend: /^(?:node(?:\.js|js)?|javascript|none)$/iu,
  middleware: /^(?:none|built[- ]in|http)$/iu,
  data: /^(?:none|in[- ]memory|memory|json)$/iu
};
const delegated = /^(?:platform chooses|let (?:the platform|sprint foundry) choose)$/iu;

export function unsupportedLocalTechnology(intake, profile) {
  if (!intake) return undefined;
  for (const [field, supported] of Object.entries(answers)) {
    if (!supported.test(normalizeTechnology(intake[field])) && !delegated.test(intake[field])) {
      return `The local runtime cannot deliver the selected ${field} technology (${intake[field]}). Choose a repository target that supports it.`;
    }
  }
  if (!profile) return;
  const browser = /^(?:browser|html|vanilla javascript)/iu.test(intake.frontend);
  if (browser && profile !== 'local-web-app') return 'The project intake requires a browser interface.';
  if (/^none$/iu.test(intake.frontend) && profile === 'local-web-app') return 'The project intake specifies no frontend.';
  if (/^none$/iu.test(intake.backend) && profile === 'local-web-app') {
    return 'The local web app profile needs a Node.js backend. Confirm a different architecture or choose a repository target.';
  }
}
