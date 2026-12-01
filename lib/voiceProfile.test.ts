import { describe, expect, it } from "vitest";
import {
  applyVoiceCorrections,
  defaultVoiceProfile,
  formatVoiceProfileHint,
  upsertVoiceCorrection,
} from "./voiceProfile";

describe("voiceProfile", () => {
  it("applies learned Latin and Burmese pronunciation corrections longest-first", () => {
    const corrections = [
      { heard: "mean", intended: "မြင်း" },
      { heard: "mean f three", intended: "မြင်း f3" },
      { heard: "မင်း", intended: "မြင်း" },
    ];
    expect(applyVoiceCorrections("Mean f three ko", corrections)).toBe(
      "မြင်း f3 ko",
    );
    expect(applyVoiceCorrections("မင်း f3 ကို", corrections)).toBe("မြင်း f3 ကို");
  });

  it("deduplicates and updates existing corrections on upsert", () => {
    let profile = defaultVoiceProfile();
    profile = upsertVoiceCorrection(profile, "mean", "မြင်း");
    profile = upsertVoiceCorrection(profile, "MEAN", "မြင်း f3");
    expect(profile.corrections).toHaveLength(1);
    expect(profile.corrections[0]).toEqual({
      heard: "MEAN",
      intended: "မြင်း f3",
    });
  });

  it("formats speaking style tags, custom note, and pronunciation habits into a prompt hint", () => {
    const profile = upsertVoiceCorrection(
      {
        ...defaultVoiceProfile(),
        customNote: "Yangon accent, casual pace",
      },
      "myin",
      "မြင်း",
    );
    const hint = formatVoiceProfileHint(profile);
    expect(hint).toContain("စကားပြော");
    expect(hint).toContain("Bamarlish");
    expect(hint).toContain("Yangon accent, casual pace");
    expect(hint).toContain('"myin" -> "မြင်း"');
  });
});
