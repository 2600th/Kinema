// Builds the runtime character and prop GLBs from source packs in assets-src/.
//
//   node scripts/build-models.mjs
//
// Character: merges the Universal Animation Library 1 + 2 packs (Quaternius, CC0) into one
// GLB that holds the mannequin mesh, its skeleton and a curated clip set, then resamples and
// meshopt-compresses it. Props: dedup/prune, WebP textures, meshopt.
import { mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const UAL1 = "assets-src/ual/UAL1_Standard.glb";
const UAL2 = "assets-src/ual/UAL2_Standard.glb";
const CHARACTER_OUT = "public/assets/models/characters/mannequin.glb";

/** Clips the runtime uses, plus a few platformer staples kept for framework users. */
export const CHARACTER_CLIPS = [
  // Used by PLAYER_PROFILE / NPC_PROFILE
  "Idle_Loop", "Walk_Loop", "Jog_Fwd_Loop", "Sprint_Loop", "Jump_Start", "Jump_Loop", "Jump_Land",
  "Crouch_Idle_Loop", "Crouch_Fwd_Loop", "Interact", "Push_Loop", "NinjaJump_Start", "NinjaJump_Idle_Loop",
  "NinjaJump_Land", "ClimbUp_1m_RM", "Walk_Carry_Loop", "Death01", "OverhandThrow", "Hit_Chest", "Hit_Head",
  // Extras for sandbox / reuse
  "Roll", "Dance_Loop", "Driving_Loop", "Sitting_Idle_Loop", "Swim_Idle_Loop", "Swim_Fwd_Loop",
  "Slide_Start", "Slide_Loop", "Slide_Exit", "Hit_Knockback", "Yes", "Idle_FoldArms_Loop", "Punch_Jab",
  "PickUp_Table",
];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

async function buildCharacter() {
  const doc = await io.read(UAL1);
  const extra = await io.read(UAL2);
  const root = doc.getRoot();
  const keep = new Set(CHARACTER_CLIPS);
  const nodesByName = new Map(root.listNodes().map((n) => [n.getName(), n]));

  // Copy wanted UAL2 clips onto the UAL1 skeleton (same rig, matched by bone name).
  for (const src of extra.getRoot().listAnimations()) {
    if (!keep.has(src.getName()) || root.listAnimations().some((a) => a.getName() === src.getName())) continue;
    const anim = doc.createAnimation(src.getName());
    for (const ch of src.listChannels()) {
      const target = nodesByName.get(ch.getTargetNode()?.getName() ?? "");
      const s = ch.getSampler();
      if (!target || !s) continue;
      const copy = (acc) =>
        doc.createAccessor().setArray(acc.getArray().slice()).setType(acc.getType());
      const sampler = doc
        .createAnimationSampler()
        .setInput(copy(s.getInput()))
        .setOutput(copy(s.getOutput()))
        .setInterpolation(s.getInterpolation());
      anim.addSampler(sampler).addChannel(
        doc.createAnimationChannel().setTargetNode(target).setTargetPath(ch.getTargetPath()).setSampler(sampler),
      );
    }
  }
  for (const a of root.listAnimations()) if (!keep.has(a.getName())) a.dispose();

  const missing = CHARACTER_CLIPS.filter((c) => !root.listAnimations().some((a) => a.getName() === c));
  if (missing.length) throw new Error(`Missing clips: ${missing.join(", ")}`);

  await doc.transform(dedup(), prune(), resample({ tolerance: 1e-4 }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await write(doc, CHARACTER_OUT);
}

async function buildProp(input, output) {
  const doc = await io.read(input);
  await doc.transform(
    dedup(),
    prune(),
    weld(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024] }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  await write(doc, output);
}

async function write(doc, out) {
  await mkdir(dirname(out), { recursive: true });
  await io.write(out, doc);
  const { size } = await stat(out);
  console.log(`${out}: ${(size / 1024).toFixed(0)} KB, ${doc.getRoot().listAnimations().length} clips`);
}

await buildCharacter();
await buildProp("assets-src/props/cloud_lightning.glb", "public/assets/models/props/cloud_lightning.glb");
