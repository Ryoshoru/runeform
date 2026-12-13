import { editRig } from './joints.js';
import { AnimationMixer, BufferGeometry, LoopOnce, Object3D, SkinnedMesh, Vector3 } from 'three';
import { mergeBoneids, mergeModelDatas } from 'alt1cache/src/3d/modeltothree';
import { mountBakedSkeleton, parseAnimationSequence4 } from 'alt1cache/src/3d/anims/animationframes';
import { mountSkeletalSkeleton, parseSkeletalAnimation } from 'alt1cache/src/3d/anims/animationskeletal';

export async function listPoses(source, npc) {
  const def = typeof npc === 'object' ? npc : await source.definition('npc', npc);
  if (!def.animation_group || !def.models?.length) return [];
  const group = await source.getObject('animgroupconfigs', def.animation_group);
  const choices = [];
  function add(label, id) {
    if (
      Number.isSafeInteger(id) &&
      id >= 0 &&
      id !== 32767 &&
      id !== 65535 &&
      !choices.some((p) => p.id === id)
    )
      choices.push({ label, id });
  }
  add('Idle', group.baseAnims?.idle);
  add('Walk', group.baseAnims?.walk);
  add('Run', group.run);
  add('Walk back', group.walk_back);
  add('Walk left', group.walk_left);
  add('Walk right', group.walk_right);
  add('Turn left', group.turnonspot1);
  add('Turn right', group.turnonspot2);
  for (const [i, v] of (group.idleVariations ?? []).entries()) add('Idle variant ' + (i + 1), v.animid);
  return choices;
}

// Mount the rig once for every part of the NPC. Relative joint pivots depend
// on all meshes in the body, even if some parts are hidden for printing.
async function rig(source, npc, seqId) {
  if (!(await listPoses(source, npc)).some((p) => p.id === seqId))
    throw Error('Unknown pose for this body.');
  const def = typeof npc === 'object' ? npc : await source.definition('npc', npc);
  const seq = await source.getObject('sequences', seqId);
  const modern = seq.skeletal_animation != null;
  const ids = def.models.filter((x) => x >= 0);
  const parts = await Promise.all(ids.map((id) => source.mesh(id)));
  const model = mergeModelDatas(parts);
  mergeBoneids(model);
  const root = new Object3D(),
    posed = new Map();
  const type = modern ? 'skin' : 'bone';
  for (const mesh of model.meshes) {
    const attrs = mesh.attributes;
    if (!attrs[type + 'ids'] || !attrs[type + 'weights']) continue;
    const g = new BufferGeometry();
    g.setAttribute('position', attrs.pos);
    g.setAttribute('RA_skinIndex_' + type, attrs[type + 'ids']);
    g.setAttribute('RA_skinWeight_' + type, attrs[type + 'weights']);
    const node = new SkinnedMesh(g);
    root.add(node);
    posed.set(mesh, node);
  }
  if (!posed.size) throw Error('No matching skin weights.');
  const cache = {
    engine: {
      rawsource: source,
      getObject: source.getObject.bind(source),
      getArchiveById: source.getArchiveById.bind(source),
    },
  };
  let clip;
  if (modern) {
    const anim = await parseSkeletalAnimation(cache, seq.skeletal_animation);
    await mountSkeletalSkeleton(root, cache, anim.framebaseid);
    clip = anim.clip;
  } else if (seq.frames?.length) {
    if (seq.frames.some((f) => f.framefile !== seq.frames[0].framefile))
      throw Error('Multi-archive poses are unsupported.');
    const bake = await parseAnimationSequence4(cache, seq.frames);
    mountBakedSkeleton(root, model);
    clip = bake(model);
  }
  if (!clip?.tracks.length || !(clip.duration > 0)) throw Error('Missing pose tracks.');
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  const point = new Vector3();
  const scaleXZ = (def.scaleXZ ?? 128) / 128,
    scaleY = (def.scaleY ?? 128) / 128;
  const bones = posed.values().next().value.skeleton.bones;
  const used = new Set();
  for (const node of posed.values()) {
    const { skinIndex, skinWeight } = node.geometry.attributes;
    for (let i = 0; i < skinIndex.count; i++)
      for (let k = 0; k < skinIndex.itemSize; k++)
        if (skinWeight.getComponent(i, k) > 0) used.add(skinIndex.getComponent(i, k));
  }
  if (modern)
    for (const id of used) {
      const parent = bones.indexOf(bones[id]?.parent);
      if (parent >= 0) used.add(parent);
    }
  let previous;
  return (percent, edits) => {
    if (previous) bones.forEach((b, i) => b.quaternion.copy(previous[i]));
    action.reset().play();
    mixer.setTime((clip.duration * percent) / 100);
    previous = bones.map((b) => b.quaternion.clone());
    const joints = editRig(bones, edits, modern, scaleXZ, scaleY).filter((j) => used.has(j.id));
    root.updateMatrixWorld(true);
    const result = [];
    for (const [partIndex, data] of parts.entries()) {
      const xyz = [];
      for (const mesh of data.meshes) {
        const node = posed.get(mesh);
        const { indices, attributes } = mesh;
        for (let i = 0; i < indices.count; i += 3)
          for (const j of [i, i + 2, i + 1]) {
            const v = indices.getX(j);
            point.fromBufferAttribute(attributes.pos, v);
            if (node) node.applyBoneTransform(v, point);
            xyz.push(point.x * scaleXZ, point.z * scaleXZ, point.y * scaleY);
          }
      }
      if (!xyz.every(Number.isFinite)) throw Error('Invalid pose coordinates.');
      if (xyz.length) result.push({ id: ids[partIndex], xyz });
    }
    return { parts: result, joints, rig: type, duration: clip.duration };
  };
}
export async function pose(source, npc, seqId, percent, edits) {
  const key = (typeof npc === 'object' ? npc.models.join(',') : npc) + '/' + seqId;
  if (source.lastRig?.key !== key) source.lastRig = { key, build: rig(source, npc, seqId) };
  const current = source.lastRig;
  try {
    return (await current.build)(percent, edits);
  } catch (err) {
    if (current === source.lastRig) source.lastRig = null;
    throw err;
  }
}
