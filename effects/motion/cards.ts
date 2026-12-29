/** The card of each model. One line here and one in `draws.ts` add a folder to the tool: the type check wants both. */

import annotate from "./annotate/card";
import chart from "./chart/card";
import checklist from "./checklist/card";
import curve from "./curve/card";
import diagram from "./diagram/card";
import headline from "./headline/card";
import lowerThird from "./lower-third/card";
import map from "./map/card";
import morph from "./morph/card";
import quote from "./quote/card";
import ring from "./ring/card";
import swap from "./swap/card";
import timeline from "./timeline/card";
import window from "./window/card";

export const CARDS = {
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
