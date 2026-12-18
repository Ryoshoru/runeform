import * as T from 'three';
import { constrainOffset } from './basePosition.js';

// Only move the separate preview. The worker regenerates contacts and
// performs the print union once, after the draft has been accepted.
export function positionEditor(
  { scene, camera, canvas, controls, render, wireframe },
  { surface, figure, translation, mono },
  done,
) {
  const $ = (id) => document.getElementById(id);
  const panel = $('positionTools'),
    inputs = [$('baseX'), $('baseY')];
  const { limits, shift, lettering, lift } = surface;
  const group = new T.Group();
  group.position.set(translation[0], translation[1], 0);
  function add({ verts, faces, colors, color }) {
    let geo = new T.BufferGeometry();
    geo.setIndex(new T.BufferAttribute(faces, 1));
    geo.setAttribute('position', new T.BufferAttribute(verts, 3));
    const vertexColors = mono == null && !!colors;
    if (vertexColors) {
      geo = geo.toNonIndexed();
      const tint = new T.Color(),
        paint = new T.BufferAttribute(new Float32Array(faces.length * 3), 3);
      for (let i = 0; i < colors.length; i++) {
        tint.setHex(colors[i]);
        for (let j = 0; j < 3; j++) paint.setXYZ(i * 3 + j, tint.r, tint.g, tint.b);
      }
      geo.setAttribute('color', paint);
    }
    const mat = new T.MeshStandardMaterial({
      wireframe,
      flatShading: true,
      side: T.DoubleSide,
      vertexColors,
      color: mono ?? color ?? 0xffffff,
    });
    const object = new T.Mesh(geo, mat);
    object.castShadow = object.receiveShadow = true;
    group.add(object);
    return object;
  }
  add(surface);
  if (lettering) add(lettering);
  const body = add(figure);
  scene.add(group);

  const position = camera.position.clone(),
    target = controls.target.clone();
  const controller = new AbortController();
  const on = (el, type, fn) => el.addEventListener(type, fn, { capture: true, signal: controller.signal });
  let offset = shift,
    orbit = false,
    drag,
    overhead = false;
  const hint = $('positionHint');
  function update(request, editing) {
    offset = constrainOffset(request, limits);
    body.position.set(offset[0] - shift[0], offset[1] - shift[1], lift);
    inputs.forEach((input, i) => {
      if (input !== editing) input.value = String(+offset[i].toFixed(2));
    });
    const limited = request.some((n, i) => Math.abs(offset[i] - n) > 0.0001);
    hint.textContent = limited
      ? 'Edge reached. Increase Rim for more room.'
      : orbit
        ? 'Drag to orbit. Tap Orbit to resume moving.'
        : 'Drag to move. Height stays locked.';
    $('baseCentre').disabled = !offset.some(Boolean);
    render();
  }
  function setOrbit(value) {
    orbit = value;
    $('baseOrbit').classList.toggle('on', value);
    $('baseOrbit').setAttribute('aria-pressed', String(value));
    canvas.style.cursor = value ? 'grab' : 'move';
    update(offset);
  }
  on($('baseOrbit'), 'click', () => setOrbit(!orbit));
  on($('baseCentre'), 'click', () => update([0, 0]));
  const top = $('baseTop');
  top.textContent = 'Top';
  on(top, 'click', () => {
    overhead = !overhead;
    top.textContent = overhead ? 'Back' : 'Top';
    if (!overhead) {
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
      setOrbit(false);
      return;
    }
    body.geometry.computeBoundingBox();
    const distance = Math.max(surface.a / camera.aspect, surface.b) * 4.8 + body.geometry.boundingBox.max.z;
    controls.target.copy(group.position).add(new T.Vector3(surface.x, surface.y, lift));
    camera.position.copy(controls.target).add(new T.Vector3(0, -0.001, distance));
    controls.update();
    setOrbit(false);
  });
  inputs.forEach((input, i) => {
    on(input, 'input', () => {
      if (!Number.isFinite(input.valueAsNumber)) return;
      const request = offset.slice();
      request[i] = Math.min(3000, Math.max(-3000, input.valueAsNumber));
      update(request, input);
    });
    on(input, 'blur', () => update(offset));
    on(input, 'keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  });
  const ray = new T.Raycaster();
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - rect.left)) / rect.width - 1,
        y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
      },
      camera,
    );
  }
  // A fast touch flick must end with the drag, so a subsequent tap on
  // Apply or Centre is not consumed by browser momentum scrolling.
  canvas.addEventListener(
    'touchmove',
    (e) => {
      if (drag && e.cancelable) e.preventDefault();
    },
    { passive: false, signal: controller.signal },
  );
  on(canvas, 'pointerdown', (e) => {
    if (drag) return e.stopImmediatePropagation();
    if (orbit || e.button !== 0 || !e.isPrimary || e.altKey) return;
    point(e);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (!hit) return; // Background gestures still orbit.
    e.stopImmediatePropagation();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    // Anchor the horizontal plane at the picked point to avoid a jump on
    // tall models. At a grazing angle only sideways travel is well defined.
    const side = Math.abs(ray.ray.direction.z) < 0.15;
    const normal = side ? camera.getWorldDirection(new T.Vector3()) : new T.Vector3(0, 0, 1);
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    drag = { id: e.pointerId, start: hit.point, plane, offset };
  });
  on(canvas, 'pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    e.stopImmediatePropagation();
    point(e);
    const hit = ray.ray.intersectPlane(drag.plane, new T.Vector3());
    if (!hit) return;
    hit.sub(drag.start);
    update([drag.offset[0] + hit.x, drag.offset[1] + hit.y].map((n) => +n.toFixed(2)));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(canvas, type, (e) => {
      if (e.pointerId !== drag?.id) return;
      e.stopImmediatePropagation();
      if (type === 'pointercancel') update(drag.offset);
      drag = null;
    });
  }
  function close(apply) {
    controller.abort();
    panel.hidden = true;
    canvas.style.removeProperty('cursor');
    scene.remove(group);
    for (const object of group.children) {
      object.geometry.dispose();
      object.material.dispose();
    }
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
    done(apply ? { offset } : null);
  }
  on($('positionApply'), 'click', () => close(true));
  on($('positionCancel'), 'click', () => close(false));
  on(window, 'keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close(false);
  });
  panel.hidden = false;
  setOrbit(false);
  $('baseTop').focus({ preventScroll: true });
}
