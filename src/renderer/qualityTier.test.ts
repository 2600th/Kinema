import { describe, expect, it } from "vitest";
import { detectGraphicsProfile, readDeviceHints } from "./qualityTier";

describe("detectGraphicsProfile", () => {
  const desktop = { isMobile: false, advancedGpuPipeline: true, hardwareConcurrency: 12, deviceMemoryGb: 8 };

  it("starts capable desktops on balanced", () => {
    expect(detectGraphicsProfile(desktop)).toBe("balanced");
    expect(detectGraphicsProfile({ ...desktop, deviceMemoryGb: undefined })).toBe("balanced");
  });

  it("starts phones, tablets and the WebGL fallback on performance", () => {
    expect(detectGraphicsProfile({ ...desktop, isMobile: true })).toBe("performance");
    expect(detectGraphicsProfile({ ...desktop, advancedGpuPipeline: false })).toBe("performance");
  });

  it("starts low-core or low-memory machines on performance", () => {
    expect(detectGraphicsProfile({ ...desktop, hardwareConcurrency: 4 })).toBe("performance");
    expect(detectGraphicsProfile({ ...desktop, deviceMemoryGb: 4 })).toBe("performance");
  });
});

describe("readDeviceHints", () => {
  it("detects mobile from UA-CH, user agent and iPadOS", () => {
    expect(readDeviceHints({ userAgentData: { mobile: true } }, true).isMobile).toBe(true);
    expect(readDeviceHints({ userAgent: "Mozilla/5.0 (Linux; Android 14) Mobile" }, true).isMobile).toBe(true);
    expect(readDeviceHints({ platform: "MacIntel", maxTouchPoints: 5 }, true).isMobile).toBe(true);
    expect(readDeviceHints({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, true).isMobile).toBe(false);
  });
});
