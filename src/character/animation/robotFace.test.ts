import { STATE } from "@core/types";
import { describe, expect, it } from "vitest";
import { baseMoodFor, MoodTimeline } from "./robotFace";

describe("baseMoodFor", () => {
  it("shows effort while pushing, climbing or sprinting", () => {
    expect(baseMoodFor(STATE.grab, 0, false)).toBe("effort");
    expect(baseMoodFor(STATE.climb, 0, false)).toBe("effort");
    expect(baseMoodFor(STATE.move, 0, true)).toBe("effort");
    expect(baseMoodFor(STATE.move, 0, false)).toBe("neutral");
  });

  it("widens the eyes only on a fast fall", () => {
    expect(baseMoodFor(STATE.air, 3, false)).toBe("neutral");
    expect(baseMoodFor(STATE.air, 9, false)).toBe("wide");
    expect(baseMoodFor(STATE.idle, 9, false)).toBe("neutral");
  });

  it("enjoys the rope and the air jump", () => {
    expect(baseMoodFor(STATE.rope, 0, false)).toBe("happy");
    expect(baseMoodFor(STATE.airJump, 0, false)).toBe("happy");
  });
});

describe("MoodTimeline", () => {
  it("lets a flash override the base mood until it runs out", () => {
    const timeline = new MoodTimeline(() => 0.5);
    timeline.setBase("effort");
    timeline.flash("happy", 0.5);
    expect(timeline.current).toBe("happy");
    timeline.step(0.3);
    expect(timeline.current).toBe("happy");
    timeline.step(0.3);
    expect(timeline.current).toBe("effort");
  });

  it("replaces an older flash with a newer one", () => {
    const timeline = new MoodTimeline(() => 0.5);
    timeline.flash("happy", 2);
    timeline.flash("hurt", 0.2);
    expect(timeline.current).toBe("hurt");
    timeline.step(0.25);
    expect(timeline.current).toBe("neutral");
  });

  it("blinks shut and open again after the gap", () => {
    // random() = 0 gives the shortest gap (1.6 s) and, being below the double-blink chance, a quick second blink.
    const timeline = new MoodTimeline(() => 0);
    expect(timeline.blinkOpen).toBe(1);
    for (let i = 0; i < 99; i++) timeline.step(1 / 60);
    expect(timeline.blinkOpen).toBeLessThan(1);
    let lowest = 1;
    for (let i = 0; i < 12; i++) {
      timeline.step(1 / 60);
      lowest = Math.min(lowest, timeline.blinkOpen);
    }
    expect(lowest).toBeLessThan(0.3);
    expect(timeline.blinkOpen).toBe(1);
  });

  it("keeps the eyes open between blinks", () => {
    const timeline = new MoodTimeline(() => 0.99);
    for (let i = 0; i < 200; i++) {
      timeline.step(1 / 60);
      expect(timeline.blinkOpen).toBe(1);
    }
  });
});
