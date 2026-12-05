import { requireThat } from './contracts.mjs';
import { roles } from './roles.mjs';

export function modelConfiguration(profile) {
  return Object.fromEntries(Object.entries({ planner: { effort: 'high' }, ...roles }).map(([role, definition]) => {
    const model = profile[role]?.model ?? profile.model;
    const effort = profile[role]?.effort ?? definition.effort;
    requireThat(typeof model === 'string' && model.trim(), `Missing model for ${role}.`);
    requireThat(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(effort),
      `Unsupported effort for ${role}.`);
    return [role, { model, effort }];
  }));
}
