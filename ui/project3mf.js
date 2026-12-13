import { strToU8, strFromU8, unzipSync } from 'fflate';

export const hex = (c) => '#' + c.toString(16).padStart(6, '0').toUpperCase();
export function readTemplate(file) {
  const settings = 'Metadata/project_settings.config',
    model = '3D/3dmodel.model';
  const files = unzipSync(file, {
    filter: (f) => (f.name === settings || f.name === model) && f.originalSize < 5000000,
  });
  if (!files[settings] || !files[model])
    throw Error('Choose a small saved slicer project with printer settings.');
  const config = JSON.parse(strFromU8(files[settings]));
  const app = strFromU8(files[model]).match(
    /<metadata name="Application">((?:BambuStudio|OrcaSlicer)-[0-9.]+)<\/metadata>/,
  )?.[1];
  if (
    !app ||
    !config.print_settings_id ||
    !config.printer_settings_id ||
    !config.filament_colour?.length ||
    !config.filament_settings_id?.length
  )
    throw Error('Use a Bambu Studio or OrcaSlicer project with a printer and filaments selected.');
  const colors = config.filament_colour.slice(0, 9).map((s) => {
    if (!/^#[a-f0-9]{6}$/i.test(s)) throw Error('Choose a project with solid filament colours.');
    return parseInt(s.slice(1), 16);
  });
  return { colors, app, settings: config };
}
// Bambu / Orca flat triangle paint codes, least significant nibble last.
// A leaf uses 00 for the subdivision bits and 11 for extended slot numbers.
export function paintCode(slot) {
  if (slot < 1 || slot > 9 || !Number.isInteger(slot)) throw Error('Use 1–9 filament colours.');
  return slot === 1 ? '4' : slot === 2 ? '8' : slot - 3 + 'C';
}
export function projectMetadata(project, count) {
  return {
    'Metadata/project_settings.config': strToU8(JSON.stringify(project.settings)),
    'Metadata/model_settings.config': strToU8(`<?xml version="1.0" encoding="UTF-8"?><config>
    <object id="1"><metadata key="name" value="Runeform"/><metadata key="extruder" value="1"/><metadata face_count="${count}"/>
    <part id="1" subtype="normal_part"><metadata key="name" value="Runeform"/><mesh_stat face_count="${count}"/></part></object>
    <plate><metadata key="plater_id" value="1"/><model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/><metadata key="identify_id" value="1"/></model_instance></plate></config>`),
  };
}
