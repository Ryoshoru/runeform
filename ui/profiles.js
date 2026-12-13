// Nominal nozzle sizes and starting widths in mm. Users can match the
// wall target to the actual extrusion width in their slicer.
const widths = { 0.2: 0.22, 0.4: 0.45, 0.6: 0.65, 0.8: 0.85 };
export const profiles = {
  solid: {
    balanced: 'Balanced',
    detail: 'Fine detail',
    sturdy: 'Sturdy',
  },
  sla: {
    solid: 'Solid',
    reinforced: 'Reinforced',
    hollow: 'Hollow',
  },
};
export const recommended = { solid: 'balanced', sla: 'solid' };

export function defaults(mode, name, nozzle = 0.4) {
  const width = widths[nozzle];
  if (!profiles[mode]?.[name] || !width) throw Error('Unknown print preset or nozzle.');
  const settings = { wall: 0.5, target: 0.5, fix: false, reinforce: false, cutouts: false };
  if (mode === 'sla') {
    if (name === 'reinforced')
      Object.assign(settings, { wall: 0.7, target: 0.7, fix: true, reinforce: true });
    return { ...settings, hollow: name === 'hollow', shellWall: 2, drain: 3, axis: 'z', vent: 'bottom' };
  }
  const sturdy = name === 'sturdy';
  const repair = name !== 'detail';
  const sheet = sturdy ? Math.max(0.8, 1.5 * nozzle) : Math.max(width, nozzle === 0.2 ? 0.3 : 0.5);
  return {
    ...settings,
    wall: Number(sheet.toFixed(2)),
    target: sturdy ? Number(sheet.toFixed(2)) : width,
    fix: repair,
    reinforce: repair,
  };
}

// Keep explicit variations when switching nozzle. All other fields
// track the chosen preset. Changing preset starts from its defaults.
export function changeNozzle(name, settings, from, to) {
  const previous = defaults('solid', name, from);
  const next = defaults('solid', name, to);
  for (const key of Object.keys(next)) if (settings[key] !== previous[key]) next[key] = settings[key];
  return next;
}

export function summary(s) {
  const actions = [];
  if (s.cutouts) actions.push('texture cutouts');
  if (s.fix) actions.push('repair crossings');
  if (s.reinforce) actions.push('reinforce below ' + s.target + ' mm');
  if (s.hollow) actions.push(s.shellWall + ' mm shell with two ' + s.drain + ' mm holes');
  return s.wall + ' mm sheets · ' + (actions.length ? actions.join(' · ') : 'seal and join only');
}
