import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RACE_CAR_LIST } from "./racingCars";
import { RACE_ENV_LIST } from "./racingEnvironments";
import { IMPORTED_RACE_TRACKS } from "./racingImportedTracks";

function publicFile(url: string): string {
  return path.join(process.cwd(), "public", url.replace(/^\//, ""));
}

describe("racing 3D assets", () => {
  it("ships every car GLB referenced by the showroom", () => {
    for (const car of RACE_CAR_LIST) {
      if (!car.modelUrl) continue;
      const file = publicFile(car.modelUrl);
      expect(existsSync(file), `${car.id} model missing: ${car.modelUrl}`).toBe(
        true,
      );
      expect(statSync(file).size).toBeGreaterThan(1024);
    }
  });

  it("ships every imported environment map", () => {
    for (const env of RACE_ENV_LIST) {
      if (!env.mapUrl) continue;
      const file = publicFile(env.mapUrl);
      expect(existsSync(file), `${env.id} map missing: ${env.mapUrl}`).toBe(
        true,
      );
      expect(statSync(file).size).toBeGreaterThan(1024);
    }
  });

  it("ships every imported sprint map", () => {
    for (const track of Object.values(IMPORTED_RACE_TRACKS)) {
      const file = publicFile(track.mapUrl);
      expect(existsSync(file), `${track.id} map missing`).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(1024);
    }
  });
});
