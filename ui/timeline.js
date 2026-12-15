import { motion } from '../src/motion.js';
import { createElement, Play, Pause } from 'lucide';

// Keep just the active sequence per loaded body. Both workspaces share
// its decoded tracks, but neither stores the mutable frame buffers.
export function clips(query) {
  const cache = new WeakMap();
  return function open(model, sequence, source) {
    const key = String(sequence);
    if (cache.get(model)?.key === key) return cache.get(model).task;
    const original = key.startsWith('rest-');
    const task = query('pose', {
      kind: model.kind,
      id: model.id,
      ...(model.rigKey ? { rig: model.rigKey } : {}),
      ...(source ? { source } : {}),
      sequence: original ? key.slice(5) : key,
      percent: 0,
      timeline: 1,
    })
      .then((packet) => motion(packet, original ? model.parts : null))
      .catch((e) => {
        if (cache.get(model)?.task === task) cache.delete(model);
        throw e;
      });
    cache.set(model, { key, task });
    return task;
  };
}

// Input drives the lightweight preview. Only a release or pause commits.
export function timeline({ play, input, output, preview, finish, error }) {
  let playing = false,
    active = false,
    ticket = 0,
    origin,
    start,
    clip;
  function icon() {
    const label = playing ? 'Pause animation' : 'Play animation';
    if (play.title === label) return;
    play.setAttribute('aria-label', label);
    play.title = label;
    play.replaceChildren(createElement(playing ? Pause : Play));
  }
  function reset() {
    cancelAnimationFrame(ticket);
    ticket = 0;
    playing = active = false;
    icon();
  }
  function seek(value) {
    input.value = value;
    output.textContent = input.value + '%';
  }
  function show(value) {
    active = true;
    try {
      preview(clip, value);
    } catch (e) {
      reset();
      error(e);
    }
  }
  function tick(now) {
    ticket = 0;
    if (!playing) return;
    const value = (start + (Math.max(0, now - origin) * 0.1) / clip.duration) % 100;
    seek(value);
    show(+input.value);
    if (playing) ticket = requestAnimationFrame(tick);
  }
  function commit() {
    if (!active) return;
    reset();
    finish(+input.value);
  }
  play.onclick = () => {
    if (playing) {
      commit();
      return;
    }
    if (!clip) return;
    playing = active = true;
    start = +input.value;
    origin = performance.now();
    icon();
    cancelAnimationFrame(ticket);
    show(start);
    if (playing) ticket = requestAnimationFrame(tick);
  };
  input.oninput = () => {
    if (!clip) return;
    if (playing) reset();
    active = true;
    output.textContent = input.value + '%';
    if (!ticket)
      ticket = requestAnimationFrame(() => {
        ticket = 0;
        show(+input.value);
      });
  };
  // Some browsers deliver change on blur after the next control is pressed.
  // Never treat that trailing slider event as a request to pause playback.
  const release = () => {
    if (!playing) commit();
  };
  input.onchange = input.onblur = release;
  input.onpointercancel = input.onpointerup = input.onlostpointercapture = release;
  icon();
  return {
    set(next, value) {
      reset();
      clip = next;
      seek(value);
    },
    cancel: reset,
    commit,
    get active() {
      return active;
    },
  };
}
