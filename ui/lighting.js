import { HemisphereLight, DirectionalLight } from 'three';

// Hemisphere (sky, ground, intensity), then key, fill and rim.
// White sources in Studio avoid tinting the material and filament swatches.
const presets = {
  theme: [
    [0xfffaff, 0x697f9f, 1.3],
    [0xffead1, 2.15],
    [0xc8e5ff, 1.05],
    [0x9ffff6, 2.15],
  ],
  studio: [
    [0xffffff, 0xaaaaaa, 1.9],
    [0xffffff, 1.65],
    [0xffffff, 0.9],
    [0xffffff, 1.2],
  ],
  diffuse: [
    [0xffffff, 0xeeeeee, 2.45],
    [0xffffff, 0.64],
    [0xffffff, 0.42],
    [0xffffff, 0.45],
  ],
  sunset: [
    [0xffdabf, 0x967886, 1.1],
    [0xffba70, 2.9],
    [0xb5c6ff, 0.74],
    [0xff8553, 3.4],
  ],
};

export function sceneLights(scene, initial) {
  const sky = new HemisphereLight();
  const lights = [
    [-3, -4, 6],
    [4, -2, 2],
    [0, 5, 3],
  ].map((pos) => {
    const light = new DirectionalLight();
    light.position.set(...pos);
    return light;
  });
  scene.add(sky, ...lights);
  function set(name, theme = globalThis.document?.documentElement?.dataset.theme) {
    const [[upper, lower, power], ...sources] = Object.hasOwn(presets, name) ? presets[name] : presets.studio;
    const accent = { gielinor: 0xffce81, oldschool: 0xbadf7b, moonstone: 0xcabbff }[theme];
    sky.color.setHex(upper);
    sky.groundColor.setHex(lower);
    sky.intensity = power;
    sources.forEach(([color, strength], i) => {
      lights[i].color.setHex(name === 'theme' && i === 2 && accent ? accent : color);
      lights[i].intensity = strength;
    });
  }
  set(initial);
  return { key: lights[0], set };
}
