/** The drawing of each model: a pure function of the timeline time. */

import { draw as annotate } from "./annotate/draw";
import { draw as chart } from "./chart/draw";
import { draw as checklist } from "./checklist/draw";
import { draw as curve } from "./curve/draw";
import { draw as diagram } from "./diagram/draw";
import { draw as headline } from "./headline/draw";
import type { MotionModel, SceneOf } from "./kit";
import { draw as lowerThird } from "./lower-third/draw";
import { draw as map } from "./map/draw";
import { draw as morph } from "./morph/draw";
import { draw as quote } from "./quote/draw";
import { draw as ring } from "./ring/draw";
import { draw as swap } from "./swap/draw";
import { draw as timeline } from "./timeline/draw";
import { draw as window } from "./window/draw";

export const DRAWS: { [M in MotionModel]: (sc: SceneOf<M>) => void } = {
  swap,
  annotate,
  chart,
  ring,
  checklist,
  quote,
  "lower-third": lowerThird,
  headline,
  curve,
  window,
  morph,
  map,
  timeline,
  diagram,
};
