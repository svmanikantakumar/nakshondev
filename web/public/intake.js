export function readIntake(form) {
  const controls = form.elements;
  const value = key => controls.namedItem(key)?.value.trim() ?? '';
  return {
    frontend: value('frontend'),
    backend: value('backend'),
    middleware: value('middleware'),
    data: value('data'),
    hosting: value('hosting'),
    provider: value('provider'),
    environment: value('environment'),
    scale: value('scale'),
    testing: value('testing'),
    peakUsers: Number(value('peakUsers')),
    confirmed: controls.namedItem('confirmed')?.checked === true
  };
}
