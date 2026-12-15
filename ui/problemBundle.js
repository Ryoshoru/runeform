import { strToU8, zipSync } from 'fflate';

// Reports never contain the page URL (which can carry a whole project),
// search strings, imported slicer files, or a dump of browser storage.
export function scrubError(message, secrets = []) {
  let text = String(message ?? '');
  for (const secret of secrets) {
    if (secret) text = text.replaceAll(secret, '[private]');
  }
  return text
    .replace(
      /(?:https?|file|blob|data):\S+|(?:[A-Za-z]:\\|\/(?:home|Users|workspace)\/)\S+|[\w+/=-]{48,}/gi,
      '[omitted]',
    )
    .slice(0, 360);
}

export function projectForReport(project, includePrivate) {
  if (!project) return null;
  const player = project.models.some((m) => m.kind === 'player');
  if (player && !includePrivate) return null;
  return {
    ...project,
    name: player ? 'Player' : project.models.some((m) => m.displayName) ? 'Scene' : project.name,
    models: project.models.map(({ kind, id, variant, appearance, equipment }) =>
      kind === 'player' ? { kind, id: 'avatar', variant, appearance, equipment } : { kind, id, variant },
    ),
    fields: { ...project.fields, baseName: includePrivate ? project.fields.baseName : '' },
  };
}

export function makeIssue(snapshot, description, includePrivate, includeImage) {
  const { diagnostics, project, image } = snapshot;
  const recipe = projectForReport(project, includePrivate);
  const bytes = recipe && strToU8(JSON.stringify(recipe));
  const files = {};
  if (bytes && bytes.length <= 16000000) files['project.runeform'] = bytes;
  if (includeImage && image) files['viewport.png'] = image;
  if (snapshot.extra) files['screenshot.png'] = snapshot.extra;
  const info = {
    ...diagnostics,
    attachments: Object.keys(files),
    projectStatus:
      bytes?.length > 16000000
        ? 'Project exceeds the import limit'
        : !recipe
          ? project
            ? 'Player appearance withheld'
            : 'No valid project at capture'
          : 'Included',
    nameplateRedacted: !!project?.fields.baseName && !includePrivate,
  };
  files['diagnostics.json'] = strToU8(JSON.stringify(info, null, 2));
  files['description.txt'] = strToU8(description.trim() + '\n');
  return {
    captured: diagnostics.captured,
    summary: description.trim().replace(/\s+/g, ' ').slice(0, 85),
    files,
  };
}

export function bundle(issues) {
  const files = {};
  const notes = [
    'Runeform problem reports',
    '',
    'Each folder describes one snapshot. Read description.txt and diagnostics.json.',
    'To reproduce, extract the ZIP and open project.runeform via Projects → Open file.',
    'The original cache snapshot must be available. Camera and editor state are recorded in diagnostics.',
    'A player project is omitted unless its appearance was included.',
    '',
  ];
  issues.forEach((issue, i) => {
    const dir = 'issue-' + String(i + 1).padStart(2, '0');
    notes.push(dir + ' · ' + issue.captured + ' · ' + issue.summary);
    for (const [name, data] of Object.entries(issue.files)) {
      if (
        ![
          'description.txt',
          'diagnostics.json',
          'project.runeform',
          'viewport.png',
          'screenshot.png',
        ].includes(name)
      )
        continue;
      files[dir + '/' + name] = name.endsWith('.png') ? [data, { level: 0 }] : data;
    }
  });
  files['README.txt'] = strToU8(notes.join('\n') + '\n');
  return zipSync(files, { level: 1 });
}
