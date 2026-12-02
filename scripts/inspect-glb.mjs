// Prints meshes, skins, textures and animation clips (name, duration, channels) of a GLB.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

const file = process.argv[2];
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(file);
const root = doc.getRoot();
const tris = root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
console.log(`meshes=${root.listMeshes().length} tris=${tris} skins=${root.listSkins().length} textures=${root.listTextures().length} materials=${root.listMaterials().map((m) => m.getName()).join(",")}`);
for (const a of root.listAnimations()) {
  const dur = Math.max(0, ...a.listSamplers().map((s) => s.getInput()?.getMax([])[0] ?? 0));
  console.log(`${a.getName()}\t${dur.toFixed(2)}s\t${a.listChannels().length}ch`);
}
