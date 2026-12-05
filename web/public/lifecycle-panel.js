const caption = value => String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ')
  .replace(/^./u, letter => letter.toUpperCase());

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

function gates(label, records) {
  const section = node('section');
  const list = node('ul');
  for (const record of records) {
    const row = node('li');
    row.append(node('span', caption(record.id ?? record.role)), badge(record.status));
    const evidence = [record.reviewer, record.evidence].filter(Boolean).join(' · ');
    if (evidence) row.append(node('small', evidence));
    list.append(row);
  }
  section.append(node('h4', label), list);
  return section;
}

function stageCard(stage) {
  const item = node('li', '', 'lifecycle-stage card');
  const heading = node('div', '', 'lifecycle-stage-heading');
  heading.append(node('h3', stage.title), badge(stage.status));
  item.append(heading);
  const context = [stage.project, stage.model, stage.effort].filter(Boolean).join(' · ');
  if (context) item.append(node('p', context, 'field-note'));
  if (stage.error) item.append(node('p', stage.error, 'stage-error'));
  if (stage.evidence) item.append(node('p', `Evidence ${stage.evidence}`));
  if (stage.operationId) item.append(node('p', `Gateway operation ${stage.operationId}`, 'field-note'));
  if (stage.verification) {
    const { testsPassed, testsFailed, plannedCases, peakUsers } = stage.verification;
    const workload = peakUsers === undefined ? '' : ` · ${peakUsers} peak users verified`;
    item.append(node('p', `${testsPassed} tests passed · ${testsFailed} failed · ${plannedCases} planned cases verified${workload}`));
  }
  if (!['not-run', 'not-applicable'].includes(stage.status) && (stage.checks?.length || stage.approvals?.length)) {
    const details = node('details');
    details.open = ['running', 'failed', 'awaiting-approval'].includes(stage.status);
    const grid = node('div', '', 'lifecycle-gates');
    if (stage.checks?.length) grid.append(gates('Required checks', stage.checks));
    if (stage.approvals?.length) grid.append(gates('Required approvals', stage.approvals));
    details.append(node('summary', 'Checks and approvals'), grid);
    item.append(details);
  }
  return item;
}

function qualityCard(quality) {
  const section = node('section', '', 'lifecycle-stage card');
  section.append(node('h3', quality.project ?? 'Verification attempts'));
  for (const attempt of quality.attempts) {
    const details = node('details');
    const counts = [attempt.executable && `${attempt.executable.passed}/${attempt.executable.total} executable`,
      attempt.packaged && `${attempt.packaged.passed}/${attempt.packaged.total} packaged`].filter(Boolean).join(' · ');
    details.append(node('summary', [`Attempt ${attempt.attempt}`, counts].filter(Boolean).join(' · ')));
    if (attempt.packageDigest) details.append(node('p', `Package manifest SHA-256 ${attempt.packageDigest}`));
    if (attempt.reviews.length) details.append(gates('Tester verdicts', attempt.reviews.map(review => ({
      role: review.tester, status: review.approved ? 'approved' : 'rejected', evidence: review.summary
    }))));
    section.append(details);
  }
  return section;
}

export function renderLifecycle(view) {
  const fragment = document.createDocumentFragment();
  const overview = node('header', '', 'lifecycle-stage-heading lifecycle-overview');
  const title = node('div');
  const mode = ({ fixture: 'Fixture run', repository: 'Repository gateway', codex: 'Local Codex delivery' })[view.mode] ?? caption(view.mode);
  title.append(node('h2', view.title), node('p', [mode, view.submittedBy].filter(Boolean).join(' · '), 'field-note'));
  overview.append(title, badge(view.status));
  fragment.append(overview);
  if (view.error) fragment.append(node('p', view.error, 'detail-error'));
  if (view.stages.length) {
    const list = node('ol', '', 'lifecycle-catalog');
    list.append(...view.stages.map(stageCard));
    fragment.append(list);
  } else fragment.append(node('p', 'Waiting for the first recorded stage.'));
  const lineage = [['Revision', view.delivery.revision], ['Artifact digest', view.delivery.artifact],
    ['Environment', view.delivery.environment], ['Deployment ID', view.delivery.deploymentId]].filter(([, value]) => value);
  if (lineage.length) {
    const section = node('section', '', 'lifecycle-stage card');
    const details = node('dl', '', 'check-list');
    for (const [label, value] of lineage) {
      const row = node('div');
      row.append(node('dt', label), node('dd', value));
      details.append(row);
    }
    section.append(node('h3', 'Release lineage'), details);
    fragment.append(section);
  }
  fragment.append(...view.quality.map(qualityCard));
  return fragment;
}
