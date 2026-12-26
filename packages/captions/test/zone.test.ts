import { parseEdl } from "@cutkiller/core";
import { captionZone } from "@cutkiller/motion";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { expect, it } from "vitest";
import { CaptionTimeline, profileSafeArea } from "../src";

it("the band graphics keep clear of holds every caption as it is drawn", async () => {
  const presets = await PresetRegistry.load();
  for (const id of ["short", "long", "tutorial", "cinematic"]) {
    const profile = await loadProfile(id);
    const { placement } = profile.captions;
    const words = ["ÉGYPTE", "jaïque", "ÀÇpqgj", "Encore"].map((text, i) => ({
      text,
      fromFrame: 10 * i,
      toFrame: 10 * i + 8,
      line: i >> 1,
    }));
    const style = profile.captions.style;
    const parsed = parseEdl({
      version: "1.6.0",
      sources: { s: { path: "s.mp4" } },
      output: {
        format: profile.format.kind,
        width: id === "short" ? 1080 : 1920,
        height: id === "short" ? 1920 : 1080,
        fps: 30,
        video: { bitrateMbps: 16 },
        audio: {},
        captions: { placement, safeArea: profileSafeArea(profile) },
      },
      video: [{ id: "main", clips: [{ id: "c", source: "s", in: 0, out: 4, at: 0 }] }],
      captions: [
        { id: "one", fromFrame: 0, toFrame: 40, words: words.slice(0, 2), style },
        {
          id: "two",
          fromFrame: 40,
          toFrame: 80,
          words: words.map((w) => ({ ...w, fromFrame: w.fromFrame + 40, toFrame: w.toFrame + 40 })),
          style,
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const { width: W, height: H } = parsed.edl.output;
    const ctx = { analysis: { sources: {} } as never, profile, presets };
    for (const { caption, layout, maxScale } of new CaptionTimeline(parsed.edl, presets).placed) {
      const zone = captionZone(parsed.edl, ctx, caption.fromFrame, caption.toFrame);
      if (!zone) throw new Error("no zone");
      const [w, h] = [layout.box.w * maxScale, layout.box.h * maxScale];
      const where = `${id} ${caption.id}`;
      expect(layout.cy - h / 2, where).toBeGreaterThanOrEqual(zone.y * H - 1);
      expect(layout.cy + h / 2, where).toBeLessThanOrEqual((zone.y + zone.h) * H + 1);
      expect(layout.cx - w / 2, where).toBeGreaterThanOrEqual(zone.x * W - 1);
      expect(layout.cx + w / 2, where).toBeLessThanOrEqual((zone.x + zone.w) * W + 1);
    }
  }
});
