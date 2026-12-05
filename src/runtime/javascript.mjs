import { requireThat } from './contracts.mjs';

const maximumSourceLength = 24_000;
const maximumCases = 24;
const maximumJsonLength = 32_768;
const evaluationTimeout = 600;

// This factory also runs inside QuickJS. Keep it independent of host bindings.
function createJsonEncoder(maximumLength) {
  const stringify = JSON.stringify;
  const finite = Number.isFinite;
  const isArray = Array.isArray;
  const objectPrototype = Object.prototype;
  const arrayPrototype = Array.prototype;
  const getPrototype = Object.getPrototypeOf;
  const getDescriptor = Object.getOwnPropertyDescriptor;
  const hasOwn = Object.hasOwn;
  const ownKeys = Reflect.ownKeys;
  const sort = Array.prototype.sort;
  const apply = Reflect.apply;
  const JsonError = TypeError;
  const fail = () => { throw new JsonError('Value must be bounded plain JSON data.'); };

  return value => {
    let output = '';
    const append = text => {
      if (output.length + text.length > maximumLength) fail();
      output += text;
    };
    const readProperty = (item, key) => {
      const property = getDescriptor(item, key);
      if (!property || !property.enumerable || !hasOwn(property, 'value')) fail();
      return property.value;
    };
    const visit = (item, depth) => {
      if (depth > 32) fail();
      if (typeof item === 'string') {
        if (item.length > maximumLength) fail();
        append(stringify(item));
        return;
      }
      if (item === null || typeof item === 'boolean' || finite(item)) {
        append(stringify(item));
        return;
      }
      if (typeof item !== 'object') fail();
      const prototype = getPrototype(item);
      const keys = ownKeys(item);
      if (isArray(item)) {
        const length = getDescriptor(item, 'length').value;
        if (prototype !== arrayPrototype || keys.length !== length + 1) fail();
        append('[');
        for (let index = 0; index < length; index++) {
          if (index > 0) append(',');
          visit(readProperty(item, index), depth + 1);
        }
        append(']');
        return;
      }
      if (prototype !== objectPrototype && prototype !== null) fail();
      for (let index = 0; index < keys.length; index++) {
        if (typeof keys[index] !== 'string' || keys[index].length > maximumLength) fail();
      }
      apply(sort, keys, []);
      append('{');
      for (let index = 0; index < keys.length; index++) {
        const key = keys[index];
        if (index > 0) append(',');
        append(stringify(key));
        append(':');
        visit(readProperty(item, key), depth + 1);
      }
      append('}');
    };
    visit(value, 0);
    return output;
  };
}

export const encodeJson = createJsonEncoder(maximumJsonLength);

export function checkCases(_brief, cases, minimum) {
  requireThat(Array.isArray(cases) && cases.length >= minimum && cases.length <= maximumCases,
    `Provide between ${minimum} and ${maximumCases} cases.`);
  for (const test of cases) {
    encodeJson(test?.input);
    encodeJson(test?.expected);
  }
}

export function validateBrief(brief) {
  requireThat(typeof brief?.name === 'string' && brief.name.trim()
    && typeof brief.goal === 'string' && brief.goal.trim(), 'A project name and goal are required.');
  checkCases(brief, brief.acceptance, 1);
}

export function validateArtifact(_brief, candidate) {
  requireThat(typeof candidate?.source === 'string' && candidate.source.trim()
    && candidate.source.length <= maximumSourceLength,
  `JavaScript artifacts require a source string of at most ${maximumSourceLength} characters.`);
}

let engine;

const callSolver = String.raw`(() => {
  const compile = Function;
  const parse = JSON.parse;
  return (source, input) => {
    const solve = compile('"use strict";\n' + parse(source)
      + '\nreturn typeof solve === "function" ? solve : undefined;')();
    if (typeof solve !== 'function') throw 'Define a function named solve.';
    return solve(parse(input));
  };
})()`;

export async function evaluate(brief, candidate, input) {
  validateArtifact(brief, candidate);
  const encoded = encodeJson(input);
  const QuickJS = await (engine ??= import('quickjs-emscripten').then(module => module.getQuickJS()));
  const runtime = QuickJS.newRuntime();
  try {
    runtime.setMemoryLimit(12 * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);
    const deadline = performance.now() + evaluationTimeout;
    let interrupted = false;
    runtime.setInterruptHandler(() => (interrupted = performance.now() >= deadline || interrupted));
    const vm = runtime.newContext();
    const handles = [];
    const own = handle => { handles.push(handle); return handle; };
    const read = (result, message) => {
      if (result.error) {
        const error = own(result.error);
        if (interrupted) throw new Error('JavaScript evaluation exceeded its time limit.');
        if (vm.typeof(error) === 'string') throw new Error(vm.getString(error).slice(0, 300));
        throw new Error(message);
      }
      return own(result.value);
    };
    try {
      const serialize = read(vm.evalCode(`(${createJsonEncoder.toString()})(${maximumJsonLength})`),
        'Could not initialize the isolated JSON encoder.');
      const invoke = read(vm.evalCode(callSolver), 'Could not initialize the isolated JavaScript evaluator.');
      const source = own(vm.newString(JSON.stringify(candidate.source)));
      const argument = own(vm.newString(encoded));
      const output = read(vm.callFunction(invoke, vm.undefined, source, argument),
        'Could not execute solve. Check its syntax, runtime behavior, and resource usage.');
      const promise = vm.getPromiseState(output);
      if (promise.type === 'pending' || promise.type === 'rejected' || !promise.notAPromise) {
        if (promise.type === 'fulfilled') own(promise.value);
        if (promise.type === 'rejected') own(promise.error);
        throw new Error('solve must return plain JSON data synchronously.');
      }
      const result = read(vm.callFunction(serialize, vm.undefined, output), 'solve must return plain JSON data.');
      return JSON.parse(vm.getString(result));
    } finally {
      for (let index = handles.length - 1; index >= 0; index--) handles[index].dispose();
      vm.dispose();
    }
  } finally {
    runtime.dispose();
  }
}
