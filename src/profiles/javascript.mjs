import { checkCases, encodeJson, evaluate, validateArtifact, validateBrief } from '../runtime/javascript.mjs';

export const javascriptProfile = {
  id: 'javascript-module',
  validateBrief,
  validateArtifact,
  checkCases,
  evaluate,
  key: (_brief, test) => encodeJson(test.input),
  matches(actual, expected) {
    try {
      return encodeJson(actual) === encodeJson(expected);
    } catch {
      return false;
    }
  },
  instructions: {
    developer: 'Return {"source":"function solve(input) { return input; }"}. Define a synchronous solve function that receives the JSON input and returns plain JSON data. The isolated runtime provides standard JavaScript and no host I/O, dependencies, or module loader.',
    testDeveloper: 'Return {"cases":[{"input":{"example":1},"expected":{"example":2}}]}. Inputs and outputs may be any plain JSON values. Provide at least two distinct input values absent from brief.acceptance and retainedAcceptance. Derive each expected result from the product brief.'
  }
};
