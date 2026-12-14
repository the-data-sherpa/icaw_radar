import { createLightningSource, localLightning } from "./glm.ts";
import { flashStyle, WINDOW_MS } from "./lightning.ts";
import { handler } from "../routes/api/lightning.ts";

function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw Error(`Expected ${expected}, got ${actual}`);
}
const now = Date.parse("2027-01-01T00:05:00Z");

Deno.test("Lightning uses local radius and a rolling 15 minutes, sorted oldest first", () => {
  const snapshot = {
    through: now,
    checked: now,
    partial: false,
    files: [[
      { lat: 35, lon: -80, time: now - 1000 },
      { lat: 35, lon: -80, time: now - WINDOW_MS },
      { lat: 36, lon: -80, time: now - 2000 },
      { lat: 37, lon: -80, time: now - 3000 },
      { lat: 35, lon: -80, time: now + 1000 },
    ]],
  };
  const data = localLightning(snapshot, 35, -80, 100, now);
  equal(data.flashes.length, 2);
  equal(data.flashes[0].time, now - 2000);
  equal(localLightning(snapshot, 35, -80, 10, now).flashes.length, 1);
  equal(
    localLightning(snapshot, 35, -80, 100, now + WINDOW_MS + 2000).flashes
      .length,
    0,
  );
});
Deno.test("Flash markers change color at 2 and 5 minutes and fade to zero", () => {
  const fresh = flashStyle(now, now);
  const second = flashStyle(now - 120000, now);
  const third = flashStyle(now - 300000, now);
  equal(new Set([fresh.color, second.color, third.color]).size, 3);
  equal(fresh.opacity, 1);
  equal(second.opacity > third.opacity, true);
  equal(flashStyle(now - WINDOW_MS, now).opacity, 0);
});

// Two catalogs spanning a UTC year boundary, keyed like NOAA's public bucket.
function catalog() {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (input) => {
    const path = new URL(String(input)).searchParams.get("prefix")!;
    calls.push(path);
    const prev = path === "GLM-L2-LCFA/2026/365/23/";
    if (!prev && path !== "GLM-L2-LCFA/2027/001/00/") {
      throw Error("Wrong GLM hour");
    }
    const keys = Array.from({ length: prev ? 30 : 15 }, (_, i) => {
      const minute = String((prev ? 50 : 0) + Math.floor(i / 3)).padStart(
        2,
        "0",
      );
      const stamp = (prev ? "202636523" : "202700100") + minute +
        ["00", "20", "40"][i % 3] + "0";
      return `<Key>${path}OR_GLM-L2-LCFA_G19_s${stamp}_e${stamp}_c${stamp}.nc</Key>`;
    });
    return Promise.resolve(
      new Response(
        "<ListBucketResult>" + keys.join("") + keys[0] + "</ListBucketResult>",
      ),
    );
  };
  return {
    calls,
    [Symbol.dispose]() {
      globalThis.fetch = original;
    },
  };
}

Deno.test("One shared poll spans both UTC years and only retries missing files", async () => {
  using mock = catalog();
  let reads = 0;
  const read = createLightningSource(({ start }) => {
    reads++;
    if (reads === 2) return Promise.reject(Error("simulated missing interval"));
    return Promise.resolve([{ lat: 35, lon: -80, time: start }]);
  }, () => now);
  const [first, other] = await Promise.all([read(), read()]);
  equal(first, other);
  equal(first.partial, true);
  equal(first.files.length, 44);
  equal(first.through, now);
  equal(mock.calls.length, 2);
  const recovered = await read();
  equal(recovered.partial, false);
  equal(recovered.files.length, 45);
  equal(reads, 46);
  equal(await read(), recovered);
  equal(mock.calls.length, 4);
});

Deno.test("Old or undecodable files cannot produce a false zero", async () => {
  using _mock = catalog();
  for (const age of [240000, Infinity]) {
    const read = createLightningSource(
      ({ start }) =>
        start < now - age
          ? Promise.resolve([])
          : Promise.reject(Error("bad file")),
      () => now,
    );
    const result = await read().then(() => "ok", () => "failed");
    equal(result, "failed");
  }
});
Deno.test("Invalid coordinates or excessive search radius fail before fetching NOAA", async () => {
  for (
    const q of ["lat=99", "lon=200", "radius=101", "radius=NaN", "radius=-1"]
  ) {
    const response = await handler(
      new Request("http://localhost/api/lightning?" + q),
    );
    equal(response.status, 400);
  }
});
