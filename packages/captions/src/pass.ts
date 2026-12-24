import {
  type Diagnostic,
  type Edl,
  EdlSchema,
  edlDurationFrames,
  type Pass,
  type PassContext,
  ThemeParamsSchema,
  tr,
} from "@cutkiller/core";
import { buildCaptions } from "./chunk";
import { profileSafeArea } from "./layout";
import { markStrong } from "./strong";
import { captionStyle, displayText } from "./style";
import { timelineWords } from "./words";

/** The caption styles of the built-in profiles: any other one was chosen by the user. */
const BUILT_IN = new Set(["karaoke-pop@1", "subtitle-clean@1"]);

/** The style of the edit's theme, when it has one and the user did not give their own; else the profile's. */
function styleOf(edl: Edl, ctx: PassContext & { presets: NonNullable<PassContext["presets"]> }): string {
  const own = ctx.profile.captions.style;
  const theme = edl.output.theme;
  if (!theme || !(ctx.profile.graphics.motion.themeChosen || BUILT_IN.has(own))) return own;
  return ThemeParamsSchema.parse(ctx.presets.resolve(theme).params).captions ?? own;
}

/**
 * Passe « captions » : sous-titres incrustés, synchronisés au mot (karaoké), découpés
 * selon le profil (1–3 mots en court, 2 lignes × 32 caractères en long), dans le style
 * de preset du profil.
 */
export const captionsPass: Pass = {
  id: "captions",
  run(edl: Edl, ctx) {
    const c = ctx.profile.captions;
    const diagnostics: Diagnostic[] = [];
    if (!c.enabled) return { edl, diagnostics };
    if (!ctx.presets) throw new Error("la passe captions a besoin du registre de presets");
    const words = timelineWords(edl, ctx.analysis.transcripts);
    if (words.length === 0) return { edl, diagnostics };
    const ref = styleOf(edl, { ...ctx, presets: ctx.presets });
    const style = captionStyle(ctx.presets, ref);
    const preset = ctx.presets.resolve(ref);
    const built = buildCaptions(
      words,
      style,
      `${preset.name}@${preset.version}`,
      ctx.profile,
      edl.output.fps,
      edlDurationFrames(edl),
    );
    const captions = style.strong ? markStrong(built, ctx.analysis, ctx.profile, edl.output.fps) : built;
    diagnostics.push({
      level: "info",
      code: "captions.summary",
      message: tr(
        `${captions.length} caption screen(s), ${words.length} word(s), style ${preset.name}@${preset.version}`,
        `${captions.length} sous-titre(s), ${words.length} mot(s), style ${preset.name}@${preset.version}`,
      ),
    });
    const output = {
      ...edl.output,
      captions: { safeArea: profileSafeArea(ctx.profile), placement: c.placement },
    };
    return { edl: EdlSchema.parse({ ...edl, output, captions }), diagnostics };
  },
};

/**
 * The captions of a planned edit in the style of another look: the same screens, each word
 * written as that style shows it. A word retyped by hand is kept as typed.
 */
export function restyleCaptions(
  edl: Edl,
  { presets, analysis, profile }: PassContext & { presets: NonNullable<PassContext["presets"]> },
  theme: string,
): Edl {
  const { transcripts } = analysis;
  const ref = ThemeParamsSchema.parse(presets.resolve(theme).params).captions;
  if (!ref) return edl;
  const preset = presets.resolve(ref);
  const style = captionStyle(presets, ref);
  const captions = edl.captions.map((c, k) => {
    const old = captionStyle(presets, c.style);
    const words = c.words.map((w, i) => {
      const said = w.source === undefined ? undefined : transcripts?.[w.source]?.words[w.wordId ?? -1]?.text;
      if (said === undefined) return w;
      // As typed by the captions pass, the opening capital aside.
      if (displayText(old, said).toLocaleLowerCase("fr-FR") !== w.text.toLocaleLowerCase("fr-FR")) return w;
      const shown = displayText(style, said);
      const text = k === 0 && i === 0 ? shown.charAt(0).toLocaleUpperCase("fr-FR") + shown.slice(1) : shown;
      return { ...w, text: text || w.text };
    });
    return { ...c, style: `${preset.name}@${preset.version}`, words };
  });
  const plain = captions.map((c) => ({ ...c, words: c.words.map(({ strong: _, ...w }) => w) }));
  return { ...edl, captions: style.strong ? markStrong(plain, analysis, profile, edl.output.fps) : plain };
}
