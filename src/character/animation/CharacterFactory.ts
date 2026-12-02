import type { AssetLoader } from "@level/AssetLoader";
import type * as THREE from "three";
import { AnimationController } from "./AnimationController";
import type { AnimationProfile } from "./AnimationProfile";
import { CharacterModel } from "./CharacterModel";

export interface CharacterCreateOptions {
  tint?: THREE.Color;
}

export async function createAnimatedCharacter(
  profile: AnimationProfile,
  parent: THREE.Object3D,
  loader: AssetLoader,
  options?: CharacterCreateOptions,
): Promise<{ model: CharacterModel; animator: AnimationController }> {
  const model = await CharacterModel.load(profile, parent, loader);
  // Styled profiles own their materials; plain mannequins start from a neutral base.
  if (!profile.appearance) model.neutralize();
  if (options?.tint) model.tint(options.tint);
  const animator = new AnimationController(model, profile);
  return { model, animator };
}
