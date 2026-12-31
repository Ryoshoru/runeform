import * as T from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { constrainOffset } from './basePosition.js';

// Only move the separate preview. The worker regenerates contacts and
// performs the print union once, after the draft has been accepted.
export function positionTool(
  { scene, camera, canvas, controls, render, invalidateShadow },
  { surface, group, body, multiple },
  on,
) {
  const $ = (id) => document.getElementById(id);
  const inputs = [$('baseX'), $('baseY')];
  const { limits, shift, lift } = surface;
  // Use the same handles as Pose Studio. Our plane drag below also handles
  // direct picks on the mesh, near-horizontal views and rim constraints.
  const pivot = new T.Mesh(
    new T.SphereGeometry(1, 16, 12),
    new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false }),
  );
  pivot.renderOrder = Infinity;
  // Keep the free-move handle legible at any camera distance.
  pivot.onBeforeRender = () => {
    const size = camera.getViewSize(camera.position.distanceTo(pivot.position), new T.Vector2());
    pivot.scale.setScalar((6 * size.y) / canvas.getBoundingClientRect().height);
    pivot.updateMatrixWorld();
  };
  const gizmo = new TransformControls(camera);
  gizmo.showZ = false;
  gizmo.setSize(0.78);
  const helper = gizmo.getHelper();
  scene.add(pivot, helper);
  let active = false;
  const position = camera.position.clone(),
    target = controls.target.clone();
  let offset = shift,
    orbit = false,
    drag,
    overhead = false;
  const hint = $('positionHint');
  function update(request, editing, from) {
    offset = constrainOffset(request, limits, from);
    pivot.position.set(surface.x + offset[0], surface.y + offset[1], lift + 1).add(group.position);
    invalidateShadow();
    body.position.set(offset[0] - shift[0], offset[1] - shift[1], lift);
    inputs.forEach((input, i) => {
      if (input !== editing) input.value = String(+offset[i].toFixed(2));
    });
    const limited = request.some((n, i) => Math.abs(offset[i] - n) > 0.0001);
    hint.textContent = limited
      ? 'Edge reached. Increase Rim for more room.'
      : orbit
        ? 'Drag to orbit. Tap Orbit to resume moving.'
        : multiple
          ? 'Drag all figures or the arrows. Height is locked.'
          : 'Drag the figure or the arrows. Height is locked.';
    $('baseCentre').disabled = !offset.some(Boolean);
    render();
  }
  function setOrbit(value) {
    orbit = value;
    $('baseOrbit').classList.toggle('on', value);
    $('baseOrbit').setAttribute('aria-pressed', String(value));
    canvas.style.cursor = value ? 'grab' : 'move';
    pivot.visible = !value;
    if (value) gizmo.detach();
    else gizmo.attach(pivot);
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
    position.copy(camera.position);
    target.copy(controls.target);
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
      update(request, input, offset);
    });
    on(input, 'blur', () => update(offset));
    on(input, 'keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  });
  const ray = new T.Raycaster();
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    const pointer = {
      x: (2 * (e.clientX - rect.left)) / rect.width - 1,
      y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
      button: 0,
    };
    ray.setFromCamera(pointer, camera);
    if (!drag) {
      const previous = gizmo.axis;
      // Both pick cylinders overlap at the origin. Reserve the centre
      // for free travel, especially for a thumb landing on the figure.
      const centre = pivot.position.clone().project(camera);
      const distance =
        Math.hypot((centre.x - pointer.x) * rect.width, (centre.y - pointer.y) * rect.height) / 2;
      if (distance < (e.pointerType === 'touch' ? 18 : 12)) gizmo.axis = 'XY';
      else gizmo.pointerHover(pointer);
      if (previous !== gizmo.axis) render();
    }
  }
  // A fast touch flick must end with the drag, so a subsequent tap on
  // Apply or Centre is not consumed by browser momentum scrolling.
  on(
    canvas,
    'touchmove',
    (e) => {
      if (drag && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  on(canvas, 'pointerdown', (e) => {
    if (!active) return;
    if (drag) return e.stopImmediatePropagation();
    if (orbit || e.button !== 0 || !e.isPrimary || e.altKey) return;
    point(e);
    const axis = gizmo.axis;
    const anchor = axis
      ? pivot.position
      : ray.intersectObjects(
          group.children.filter((o) => o.visible),
          false,
        )[0]?.point;
    if (!anchor) return; // Background gestures still orbit.
    e.stopImmediatePropagation();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    // Anchor the horizontal plane at the picked point to avoid a jump on
    // tall models. At a grazing angle only sideways travel is well defined.
    const side = Math.abs(ray.ray.direction.z) < 0.15;
    const normal = side ? camera.getWorldDirection(new T.Vector3()) : new T.Vector3(0, 0, 1);
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, anchor);
    const start = ray.ray.intersectPlane(plane, new T.Vector3());
    if (start) drag = { id: e.pointerId, start, plane, offset, axis };
  });
  on(canvas, 'pointermove', (e) => {
    if (!active || orbit) return;
    if (!drag && !e.buttons && e.pointerType === 'mouse') return point(e);
    if (e.pointerId !== drag?.id) return;
    e.stopImmediatePropagation();
    point(e);
    const hit = ray.ray.intersectPlane(drag.plane, new T.Vector3());
    if (!hit) return;
    hit.sub(drag.start);
    update(
      [
        drag.axis === 'Y' ? drag.offset[0] : +(drag.offset[0] + hit.x).toFixed(2),
        drag.axis === 'X' ? drag.offset[1] : +(drag.offset[1] + hit.y).toFixed(2),
      ],
      null,
      drag.offset,
    );
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(canvas, type, (e) => {
      if (e.pointerId !== drag?.id) return;
      e.stopImmediatePropagation();
      if (type === 'pointercancel') update(drag.offset);
      drag = null;
      gizmo.axis = null;
      render();
    });
  }
  return {
    get offset() {
      return offset;
    },
    setActive(value) {
      active = value;
      drag = null;
      if (active) {
        if (!overhead || camera.getWorldDirection(new T.Vector3()).z > -0.99999) {
          overhead = false;
          top.textContent = 'Top';
        }
        setOrbit(false);
      } else {
        pivot.visible = false;
        gizmo.detach();
        canvas.style.removeProperty('cursor');
      }
    },
    dispose() {
      canvas.style.removeProperty('cursor');
      gizmo.detach();
      scene.remove(pivot, helper);
      pivot.geometry.dispose();
      pivot.material.dispose();
      helper.dispose();
    },
  };
}
