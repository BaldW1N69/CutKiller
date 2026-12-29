/** What the card of a `motion` model says (`effects/motion/<model>/card.ts`), and the fields it is made of. */
import { z } from "zod";

export { z };

/** Letters a title may be set in, whatever the theme. */
export const LETTERINGS = ["poster", "serif", "sans", "italic", "heavy", "display"] as const;
export const LetteringSchema = z.enum(LETTERINGS);
/** Those of a title whose letters are the subject; left out, those of the theme. */
export const lettering = LetteringSchema.optional();

/** Never blank: what is made of spaces only would hold a place, and the time to come in, for nothing. */
export const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim() !== "", "blank text");
/** A part of a phrase or a caption that may be left empty. */
export const extra = (max: number) => z.string().max(max).default("");

/** Nothing but punctuation, or nothing at all: a swap draws such a suffix with each option. */
export const onlyStops = (suffix: string): boolean => /^[.,;:!?…)»”\s]*$/.test(suffix);

/** Ways to hold what is shown to what was said. */
export interface Said {
  /** Free words: only the numbers in them have to be said. */
  text(t: string | undefined): void;
  /** A name or a quote, word for word. */
  verbatim(t: string): void;
  percent(value: number): void;
  /** Each value with its unit, under its label. */
  series(items: readonly { label: string; value: number }[], unit: string): void;
}

/** Everything the edit has to know about a model with these contents, its drawing aside. */
export interface Card<C> {
  /** What it is for, its fields and their limits, when not to use it: what Claude reads, in English. */
  use: string;
  example: C;
  /** Its sounds. */
  sounds: "text" | "number" | "list" | "card";
  /** All the text it shows, in reading order. */
  shown(c: C): (string | undefined)[];
  /** What comes on screen one after the other, each at its cue; a figure with the unit that scales it. */
  steps(c: C): (string | { value: number; unit: string })[];
  /** Whether nothing is drawn before the first cue; left out, it shows as soon as it comes in. */
  waits?(c: C): boolean;
  /** Holds what it shows to what was said. */
  check(c: C, said: Said): void;
  /** It always shows a number, a name or a quote: never placed where those cannot be checked. */
  facts?: boolean;
  /** What it shows may be said anywhere in the edit, not only in the sentence it goes with. */
  anywhere?: boolean;
  /** Shape (width / height) and least width and height over the shot, in shorter sides of the frame. */
  room(c: C): { aspect: number; w: number; h: number };
  /** Only drawn over the shot: it points at it, or names who is in it. */
  overOnly?: boolean;
  /** It lays its own ground, and shows the shot through it: nothing is put between them. */
  ownGround?: boolean;
  /** At the bottom of the shot, under the face, rather than wherever there is room. */
  low?: boolean;
  /** A part of its text to bring out. */
  emphasis?(c: C): { of: string; part: string | undefined };
  /** Which of its items matters, of how many. */
  item?(c: C): { index: number | undefined; of: number };
  /** The field it uses that a Short has no room for. */
  notInShort?(c: C): string | undefined;
}

export const card = <S extends z.ZodObject>(content: S, about: Card<z.output<S>>) => ({ content, ...about });
