/** Who is speaking: an upright stroke, then the name and the role coming out from behind it. */
import { capHeight, sizeForXHeight } from "./kit";
import {
  asideSize,
  balanced,
  climbs,
  fade,
  goesWith,
  lay,
  mainSize,
  type Placed,
  type SceneOf,
  type Style,
  settle,
  sprite,
} from "./scene";

export function drawLowerThird(sc: SceneOf<"lower-third">): void {
  const { ctx, c, theme, area, base, over } = sc;
  const { pace } = theme;
  const made = sc.cache.get(sc.g, "layout", () => {
    const k = over ? 1 : 1.5;
    // The stroke and the space after it: no more than an eighth of a narrow box.
    const start = Math.min(0.035 * k * base, area.w / 8);
    const [bar, gap] = [(0.009 / 0.035) * start, (0.026 / 0.035) * start];
    const w = area.w - bar - gap;
    const first: Style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade: 2 };
    const second: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade: 2 };
    const name = balanced(
      ctx,
      c.name,
      first,
      { w, h: (c.role ? 0.54 : 1) * area.h },
      {
        maxPx: mainSize(sc, Math.max(0.08 * k * base, sizeForXHeight(ctx, first.font, 0.043 * k * base))),
        maxLines: 2,
        leading: 1.04,
      },
    );
    const role = c.role
      ? goesWith(
          sc,
          c.role,
          second,
          { w, h: 0.46 * area.h },
          { maxPx: asideSize(ctx, second.font, k * base), maxLines: 2, leading: 1.08 },
          name.fontPx,
        )
      : undefined;
    const x = Math.round(area.x + bar + gap);
    const top = Math.round(area.y + area.h - name.h - (role?.h ?? 0));
    const texts: Placed[] = [{ sprite: sprite(name, first), x, y: top }];
    if (role) texts.push({ sprite: sprite(role, second), x, y: Math.round(top + name.h) });
    // The stroke runs from the top of the capitals to the last baseline.
    const last = role ?? name;
    const from = top + (name.lines[0]?.baseline ?? 0) - capHeight(ctx, theme.display, name.fontPx);
    const to = area.y + area.h - last.h + (last.lines.at(-1)?.baseline ?? 0);
    return { texts, x, bar: { x: area.x, y: from, w: bar, h: to - from }, gap };
  });
  const { bar } = made;
  const s = sc.hurried(sc.s, 0.9);
  const grown = pace === "still" ? 1 : climbs(s, 0.45);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 0.008 * base;
  ctx.fillStyle = theme.accent;
  ctx.fillRect(bar.x, bar.y + bar.h * (1 - grown), bar.w, bar.h * grown);
  ctx.restore();
  ctx.save();
  if (pace !== "still") {
    ctx.beginPath();
    ctx.rect(bar.x + bar.w, area.y - area.h, area.w + base, 3 * area.h);
    ctx.clip();
  }
  lay(
    ctx,
    made.texts.map((p, i) => {
      const elapsed = s - (pace === "still" ? 0 : 0.16 + 0.1 * i);
      const from = Math.min(p.sprite.block.w + made.gap, 0.35 * base);
      return { ...p, x: p.x - (1 - settle(pace, elapsed, 0.55)) * from, alpha: fade(pace, elapsed) };
    }),
  );
  ctx.restore();
}
