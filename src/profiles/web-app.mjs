import { requireThat } from '../runtime/contracts.mjs';
import { encodeJson } from '../runtime/javascript.mjs';
import { javascriptProfile } from './javascript.mjs';

const identifier = /^[a-z][a-z0-9_-]{0,31}$/u;
const nonempty = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;

function validateInterface(app) {
  const ui = app?.ui;
  requireThat(nonempty(ui?.title) && nonempty(ui.description), 'Web apps require a title and description.');
  requireThat(Array.isArray(ui.fields) && ui.fields.length <= 8 && ui.fields.every(field =>
    typeof field?.name === 'string' && identifier.test(field.name)
      && nonempty(field.label) && ['text', 'number'].includes(field.type)),
  'The form must have zero to eight named text or numeric fields.');
  requireThat(Array.isArray(ui.actions) && ui.actions.length >= 1 && ui.actions.length <= 8
    && ui.actions.every(action => typeof action?.id === 'string'
      && identifier.test(action.id) && nonempty(action.label)),
  'The form needs one to eight named actions.');
  requireThat(new Set(ui.fields.map(field => field.name)).size === ui.fields.length
    && new Set(ui.actions.map(action => action.id)).size === ui.actions.length,
  'Web app field and action identifiers must be unique.');
  encodeJson(app.initialState);
}

function validateCases(brief, cases, minimum) {
  javascriptProfile.checkCases(brief, cases, minimum);
  const { ui } = brief.app;
  for (const [index, { input, expected }] of cases.entries()) {
    const path = `Web app case ${index + 1}`;
    requireThat(input && Object.hasOwn(input, 'state'), `${path} is missing input.state.`);
    requireThat(ui.actions.some(action => action.id === input.action),
      `${path} must use one of these action IDs: ${ui.actions.map(action => action.id).join(', ')}.`);
    requireThat(input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields)
      && Object.keys(input.fields).length === ui.fields.length,
      `${path} must supply exactly these fields: ${ui.fields.map(field => field.name).join(', ') || '(none)'}.`);
    for (const field of ui.fields) {
      const value = input.fields[field.name];
      const valid = field.type === 'text' ? typeof value === 'string'
        : value === null || Number.isFinite(value);
      requireThat(Object.hasOwn(input.fields, field.name) && valid,
        `${path} field "${field.name}" must be ${field.type === 'text' ? 'a string (empty is allowed)' : 'a number or null for blank'}.`);
    }
    requireThat(expected && Object.hasOwn(expected, 'state') && typeof expected.message === 'string'
      && Array.isArray(expected.items) && expected.items.every(item => typeof item === 'string')
      && Object.keys(expected).length === 3, 'Web app outputs must have state, message, and a string items array.');
  }
}

export const webAppProfile = {
  ...javascriptProfile,
  id: 'local-web-app',
  validateBrief(brief) {
    javascriptProfile.validateBrief(brief);
    validateInterface(brief.app);
    validateCases(brief, brief.acceptance, 1);
    requireThat(javascriptProfile.matches(brief.acceptance[0].input.state, brief.app.initialState),
      'The first acceptance case must start from the app’s initial state.');
  },
  checkCases: validateCases,
  instructions: {
    developer: 'Return {"source":"function solve(input) { ... }"}. Build the action logic for brief.app.ui. Input is {state,action,fields}; return exactly {state,message,items} where items is an array of strings to display. Match every acceptance case. State changes only through the returned JSON. Host I/O is unavailable.',
    testDeveloper: 'Return {"cases":[{"input":{"state":null,"action":"declaredAction","fields":{}},"expected":{"state":null,"message":"Result","items":[]}}]}. Supply two or more new executable cases using brief.app.ui as the strict browser input contract. Every case must use a declared action ID and include every declared field with no extras. A number field must be a JSON number or null for blank, never a numeric string or "unknown". A text field must be a string, with "" for blank. Test invalid business values within that contract, for example a negative amount or null. Use the exact output structure in the brief.'
  }
};
