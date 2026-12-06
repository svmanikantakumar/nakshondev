const names = {
  'ux-design': 'UX design', 'ux-validator': 'UX validator', 'not-applicable': 'Not applicable',
  'requires-target': 'Needs repository target', 'not-run': 'Not run', required: 'Required'
};

function caption(value) {
  return names[value] ?? String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ')
    .replace(/^./u, letter => letter.toUpperCase());
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function badge(status) {
  const element = node('span', caption(status), 'status');
  element.dataset.state = status;
  return element;
}

function stageLink(stage, href) {
  const link = node('a', stage.title);
  link.href = href(stage.id);
  link.dataset.ground = stage.id;
  return link;
}

export function buildStageNav(stages, activeId, href, hasRun) {
  const fragment = document.createDocumentFragment();
  for (const stage of stages) {
    const row = node('li');
    const link = stageLink(stage, href);
    if (stage.id === activeId) link.setAttribute('aria-current', 'step');
    if (hasRun) link.append(badge(stage.status));
    row.append(link);
    fragment.append(row);
  }
  return fragment;
}

export function buildSummary(view) {
  const summary = node('div', '', 'ground-summary');
  if (!view.id) {
    summary.append(node('p', 'Select a stage to see the checks and approvals before you start a delivery.'));
    return summary;
  }
  const mode = ({ fixture: 'Fixture run', repository: 'Repository gateway', codex: 'Local Codex delivery' })[view.mode] ?? caption(view.mode);
  const heading = node('div', '', 'lifecycle-stage-heading');
  heading.append(node('p', view.title, 'ground-run-name'), badge(view.status));
  summary.append(heading, node('p', [mode, view.submittedBy].filter(Boolean).join(' · '), 'field-note'));
  if (view.error) summary.append(node('p', view.error, 'detail-error'));
  return summary;
}

function gates(label, entries) {
  const section = node('section', '', 'ground-gate-section');
  section.append(node('h3', label));
  if (!entries?.length) {
    section.append(node('p', 'No checks or approvals were recorded for this section.', 'field-note'));
    return section;
  }
  const list = node('ul', '', 'ground-gate-list');
  for (const entry of entries) {
    const row = node('li');
    const title = node('div', '', 'lifecycle-stage-heading');
    title.append(node('span', caption(entry.id ?? entry.role)), badge(entry.status));
    row.append(title);
    const evidence = [entry.reviewer, entry.evidence].filter(Boolean).join(' · ');
    if (evidence) row.append(node('small', evidence));
    list.append(row);
  }
  section.append(list);
  return section;
}

function fieldList(items) {
  const list = node('dl', '', 'check-list');
  for (const [label, value] of items) {
    if (value === undefined) continue;
    const row = node('div');
    row.append(node('dt', label), node('dd', String(value)));
    list.append(row);
  }
  return list;
}

function uxOutput(design) {
  const output = node('div');
  for (const [key, title] of [['journey', 'User journey'], ['states', 'Interface states'], ['accessibility', 'Accessibility']]) {
    if (!Array.isArray(design[key])) continue;
    const list = node('ul');
    for (const item of design[key]) if (typeof item === 'string') list.append(node('li', item));
    output.append(node('h4', title), list);
  }
  return output;
}

function activitySection(activities) {
  const section = node('section', '', 'ground-section');
  const list = node('ul', '', 'ground-gate-list');
  for (const activity of activities) {
    const row = node('li');
    const summary = node('div', '', 'lifecycle-stage-heading');
    summary.append(node('strong', activity.title), badge(activity.status));
    row.append(summary);
    const context = [activity.project, activity.model, activity.effort].filter(Boolean).join(' · ');
    if (context) row.append(node('small', context));
    if (activity.evidence) row.append(node('p', activity.evidence));
    if (activity.operationId) row.append(node('p', `Gateway operation ${activity.operationId}`, 'field-note'));
    if (activity.error) row.append(node('p', activity.error, 'stage-error'));
    if (activity.design) row.append(uxOutput(activity.design));
    if (activity.architecture) {
      const { design, tasks, risks } = activity.architecture;
      row.append(node('p', design));
      for (const [label, values] of [['Implementation tasks', tasks], ['Risks', risks]]) {
        if (!values?.length) continue;
        const items = node('ul');
        for (const value of values) items.append(node('li', value));
        row.append(node('h4', label), items);
      }
    }
    list.append(row);
  }
  section.append(node('h3', 'Execution evidence'), list);
  return section;
}

function qualitySection(quality, integration) {
  const section = node('section', '', 'ground-section');
  section.append(node('h3', integration ? 'Integration attempts' : 'Verification attempts'));
  for (const project of quality) {
    if (project.project) section.append(node('h4', project.project));
    for (const attempt of project.attempts) {
      const details = node('details');
      const counts = [!integration && attempt.executable && `${attempt.executable.passed}/${attempt.executable.total} executable`,
        attempt.packaged && `${attempt.packaged.passed}/${attempt.packaged.total} packaged`].filter(Boolean).join(' · ');
      details.append(node('summary', [`Attempt ${attempt.attempt}`, counts].filter(Boolean).join(' · ')));
      if (attempt.packageDigest) details.append(node('p', `Package manifest SHA-256 ${attempt.packageDigest}`));
      if (integration && attempt.integration?.error) details.append(node('p', attempt.integration.error, 'stage-error'));
      if (!integration && attempt.reviews.length) details.append(gates('Tester verdicts', attempt.reviews.map(review => ({
        role: review.tester, status: review.approved ? 'approved' : 'rejected', evidence: review.summary
      }))));
      section.append(details);
    }
  }
  return section;
}

export function buildStage(stage, view, previous, next, href) {
  const fragment = document.createDocumentFragment();
  const header = node('header', '', 'ground-detail-heading lifecycle-stage-heading');
  const title = node('h2', stage.title);
  title.id = 'ground-title';
  title.tabIndex = -1;
  header.append(title);
  if (view.id) header.append(badge(stage.status));
  fragment.append(header);
  if (stage.note) fragment.append(node('p', stage.note, 'ground-note'));
  const grid = node('div', '', 'ground-gates');
  grid.append(gates('Sub-stages', stage.checks), gates('Approvals', stage.approvals));
  fragment.append(grid);
  if (stage.id === 'technology-selection' && view.intake?.confirmed) {
    const { frontend, backend, middleware, data, hosting, environment, provider, peakUsers } = view.intake;
    const section = node('section', '', 'ground-section');
    section.append(node('h3', 'Confirmed intake'), fieldList([['Frontend', frontend], ['Backend', backend],
      ['Middleware', middleware], ['Data', data], ['Hosting', hosting], ['Environment', environment],
      ['Provider', provider], ['Expected peak users', peakUsers]]));
    fragment.append(section);
  }
  if (stage.verification) {
    const { testsPassed, testsFailed, plannedCases, peakUsers } = stage.verification;
    fragment.append(fieldList([['Passed', testsPassed], ['Failed', testsFailed], ['Planned cases verified', plannedCases], ['Peak users verified', peakUsers]]));
  }
  if (stage.activities?.length) fragment.append(activitySection(stage.activities));
  if (['integration', 'verification'].includes(stage.id) && view.quality.length) {
    fragment.append(qualitySection(view.quality, stage.id === 'integration'));
  }
  if (stage.id === 'production-readiness' && view.artifacts?.length) {
    const outputs = node('section', '', 'ground-section');
    const files = node('ul');
    for (const artifact of view.artifacts) {
      if (!artifact.url.startsWith(`/api/jobs/${view.id}/artifacts/`)) continue;
      const item = node('li');
      const link = node('a', artifact.name);
      link.href = artifact.url;
      link.download = '';
      item.append(link);
      files.append(item);
    }
    if (files.childElementCount) {
      outputs.append(node('h3', 'Release downloads'), files);
      fragment.append(outputs);
    }
  }
  if (['integration', 'production-readiness', 'deployment', 'post-deployment'].includes(stage.id)) {
    const { revision, artifact, environment, deploymentId } = view.delivery;
    const items = fieldList([['Revision', revision], ['Artifact digest', artifact], ['Environment', environment], ['Deployment ID', deploymentId]]);
    if (items.childElementCount) {
      const lineage = node('section', '', 'ground-section');
      lineage.append(node('h3', 'Release lineage'), items);
      fragment.append(lineage);
    }
  }
  const navigation = node('nav', '', 'ground-neighbors');
  navigation.setAttribute('aria-label', 'Adjacent lifecycle stages');
  if (previous) navigation.append(stageLink({ ...previous, title: `← ${previous.title}` }, href));
  if (next) navigation.append(stageLink({ ...next, title: `${next.title} →` }, href));
  fragment.append(navigation);
  return fragment;
}
