import { isAppleMobileBrowser } from "@core/mobilePlatform";
import type { GraphicsProfile } from "@core/UserSettings";

/** What the browser tells us about the device, normalised for {@link detectGraphicsProfile}. */
export interface DeviceHints {
  isMobile: boolean;
  /** True when the WebGPU post-processing pipeline is available (not the WebGL fallback). */
  advancedGpuPipeline: boolean;
  hardwareConcurrency?: number;
  /** navigator.deviceMemory in GB (Chromium only, capped at 8). */
  deviceMemoryGb?: number;
}

interface NavigatorHintsLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  userAgentData?: { mobile?: boolean };
}

export function readDeviceHints(nav: NavigatorHintsLike, advancedGpuPipeline: boolean): DeviceHints {
  const isMobile =
    nav.userAgentData?.mobile ??
    (/Android|Mobile|iPhone|iPad|iPod/i.test(nav.userAgent ?? "") || isAppleMobileBrowser(nav));
  return {
    isMobile,
    advancedGpuPipeline,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemoryGb: nav.deviceMemory,
  };
}

/**
 * First-run graphics profile. Conservative by design: phones, tablets, low-core or low-memory
 * machines and the WebGL fallback start on "performance"; everything else on "balanced".
 * "cinematic" (SSR, full-res effects) is always an explicit opt-in. Adaptive resolution then
 * trims pixel cost at runtime, so the profile only has to be in the right ballpark.
 */
export function detectGraphicsProfile(hints: DeviceHints): GraphicsProfile {
  if (!hints.advancedGpuPipeline || hints.isMobile) return "performance";
  const cores = hints.hardwareConcurrency ?? 4;
  if (cores <= 4) return "performance";
  if (hints.deviceMemoryGb !== undefined && hints.deviceMemoryGb <= 4) return "performance";
  return "balanced";
}
