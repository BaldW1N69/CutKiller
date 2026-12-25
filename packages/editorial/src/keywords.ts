/**
 * Keywords worth a picture: what the viewer could see (« shuttle », « space
 * station », « Hurley »), not how the speaker feels (« really », « think »).
 * No part-of-speech tagger: stop words, fillers and intensifiers out, adverbs and
 * gerunds out, then proper nouns, two-word names and long rare words first.
 */
import { lexicon } from "@cutkiller/core";

export interface KeywordCandidate {
  /** Lower case, one or two words. */
  term: string;
  /** As first said (case kept), for the search query. */
  display: string;
  score: number;
  /** Index of the word where it is first said. */
  firstIndex: number;
  /** A name: every word capitalized (« Crew Dragon », « SpaceX »). */
  proper: boolean;
}

/** Common words that name no picture (English and French). */
const ABSTRACT = new Set(
  `across through throughout toward towards around along behind beyond inside outside onto among against
  within without beside above below under during until since
  thing things something anything everything nothing people person time times way ways lot lots kind sort
  part point fact reason idea question answer moment year years day days today week month minute minutes
  second seconds hour hours first last next back again still also always never maybe really actually
  think thought know knew feel felt want wanted said says saying tell told talk talking look looking
  make made take took come came goes going gone give gave work working being doing getting having
  great good better best pretty little big huge whole different important same other another every
  start started end ended matter matters folks agree thinks thumbs name names stuff guys
  beyond both before after during while since because enough lucky cool nice fine okay
  area areas region place places process opinion wait counterparts ever yeah down level side sides
  hear heard listen weeks months tight news some many much most more less three four five seven eight
  nine hundred thousand million billion partnership partnerships administration relationship opportunity
  experience challenge support business company program programs questions away mean means believe imagine
  appreciate
  confident excited ready whirlwind long short humble sleek tough real true full high hard easy fast slow quick
  course sure certainly obviously probably basically literally especially exactly definitely
  chose choses truc trucs gens personne fois temps moment année années jour jours aujourd'hui semaine
  question réponse raison idée façon manière vraiment toujours jamais peut-être aussi encore déjà
  pense pensé sais savoir veux voulu dire dit parler regarder faire fait prendre venir aller donner
  grand grande petit petite bien mieux meilleur autre autres même chaque`.split(/\s+/),
);

/** French words that join, point or act: never a thing to show (« puis », « parce », « rappelle »). */
const FRENCH_OTHER = new Set(
  `puis parce quand lors lorsque juste puisque tandis pendant depuis avant après entre contre envers malgré selon hors
  jusque jusqu'à dès afin ainsi ensuite alors sinon sauf vers loin près dessus dessous dehors dedans ailleurs
  partout ici aussitôt bientôt tôt tard hier demain maintenant souvent parfois rarement quelquefois longtemps
  plus moins très trop assez peu tant tellement presque plutôt surtout seulement quasiment environ
  tout toute tous toutes quel quelle quels quelles quelque quelques plusieurs certain certaine certains
  certaines aucun aucune chacun chacune celui celle ceux celles ceci cela lequel laquelle lesquels lesquelles
  mien mienne nôtre leurs eux elles lui-même elle-même eux-mêmes moi-même mêmes autre autres
  était étaient étais étant sera serait seront soit soient suis sommes êtes furent avait avaient avais avons
  avez aura aurait auront aurais ayant peut peux peuvent pouvait pouvoir pourrait pourra doit doivent devait
  devoir devrait faut fallait faudrait fait fais font faisait faisaient ferait fera faites veut veulent voulait
  vouloir voudrait sait savent savait savoir voit vois voient voir voyais vient viens viennent venait vont vais
  allait allais allaient irait dit dis disent disait dire prend prends prennent prenait pris prise met mets
  mettent mettait mise donne donnent donnait trouve trouvent trouvait passe passent passait part partent
  partait parti partie reste restent restait restais arrive arrivent arrivait parle parlent parlait
  pense pensent pensait croit crois croient croyait aime aiment aimait rappelle rappelles appelle appellent
  comprend comprendre commence commencent essaie essaye regarde regardent écoute demande demandent demandait
  tombe tombé devient deviennent devenait devenu devenir tient tiens tenir sent sens sentir retourne
  choisi choisir découvert vécu vivre appris apprend coûte coûtait coûté eu été venu allé né dur dure durs
  difficile facile possible impossible vrai vraie faux fausse super fameux fameuse nouveau nouvelle nouveaux nouvelles vieux
  vieille vieilles jeune jeunes beau belle beaux belles long longue longs longues court courte haut haute
  hautes bas basse gros grosse grands grandes petits petites bonne bonnes mauvais mauvaise seul seule seuls
  plein pleine premier première premiers premières dernier dernière derniers dernières prochain prochaine
  sorte sortes genre côté cas suite reste début bout milieu ensemble niveau rapport exemple besoin envie
  chose choses choix cause effet problème problèmes situation élément éléments résultat résultats période
  périodes mois heure heures minute minutes seconde secondes matin soir ans siècle siècles époque instant
  deux trois quatre cinq sept huit neuf onze douze treize quatorze quinze seize vingt trente quarante
  cinquante soixante cent cents mille million millions milliard milliards dizaine dizaines centaine centaines
  profession carrière métier métiers responsabilité responsabilités personnalité personnalités personnes
  cours cheminement parcours connexion connexions communication communications description interaction interactions session
  sessions différent différente différents différentes grandement ressenti vidéo vidéos travail travaille travailles travaillent
  social sociale sociales sociaux dollar dollars euro euros sou sous
  père mère frère frères sœur soeur sœurs soeurs fils fille filles garçon garçons femme femmes mari conjoint
  conjointe parent parents enfant enfants famille ami amis amie amies collègue collègues professeur professeure
  professeurs monsieur madame homme hommes voisin voisine curiosité pression intérêt avenir souvenir plaisir espoir`.split(
    /\s+/,
  ),
);
/** Nouns that look like an infinitive (« hiver ») or a participle (« marché »). */
const FRENCH_NOUNS = new Set(
  `hiver enfer cancer laser container conteneur leader scanner poster hamster rocher plancher clocher boucher
  berger boulanger verger danger étranger navire café cafés bébé bébés marché marchés musée clé clés thé blé
  canapé canapés député employé employés traité côte défilé carré scellé fossé comté santé`.split(/\s+/),
);
/** Infinitives, participles, adverbs and « vous » forms: an action or a manner, not a thing. */
const frenchAction = (w: string) =>
  !FRENCH_NOUNS.has(w) &&
  ((/er$/.test(w) &&
    (!/ier$/.test(w) || /(fier|udier|ublier|crier|copier|arier|précier|rcier|graphier)$/.test(w))) ||
    /(prendre|tendre|mettre|naître|duire|crire|pondre|enir|artir|ortir|ouvrir|aisir|cevoir)$/.test(w) ||
    (/(é|és|ée|ées)$/.test(w) && !/(ité|iété|berté|auté|ée)s?$/.test(w)) ||
    /[^n]ez$/.test(w) ||
    /(emment|amment|ivement|alement|ellement|eusement|èrement|iquement|ablement|raiment|ûrement)$/.test(w));

/** Consonants only, but a unit or an abbreviation, not the acronym of a name (« km 12 »). */
const UNIT = new Set(
  "km kg cm mm ml hz khz mhz ghz kb mb gb tb kw mph hrs mr mrs dr vs th st nd rd pm".split(" "),
);

/** Short words that open a place name: « Los Angeles », « New York », « El Paso ». */
const PLACE_START = new Set("los las san new el la le les st sao são rio fort lake saint santa".split(" "));

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

const SENTENCE_END = /[.!?…]["»”)]?$/;
/** « au Liban, puis »: two words on either side of a comma are not one thing. */
const BREAK = /[.!?…,;:]["»”)]?$/;

/** Words before a name said to someone (« Hey, Kristen, »). */
const CALL = new Set("hey hi hello thanks thank yeah yes okay ok alright bonjour salut merci oui".split(" "));

/**
 * Names of people the speaker talks to (« Hey, Kristen, how are you? », « Kristen
 * Kristen can you hear me »): the host, not the subject, so no picture of them.
 */
export function vocatives(words: readonly { text: string }[]): Set<string> {
  const out = new Set<string>();
  words.forEach((w, i) => {
    const raw = w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (!/^\p{Lu}\p{Ll}/u.test(raw)) return;
    const t = norm(w.text);
    const prev = words[i - 1]?.text ?? "";
    const next = words[i + 1]?.text ?? "";
    const called = CALL.has(norm(prev));
    const pause = /[,?!.]$/.test(w.text);
    if (!CALL.has(t) && !/ing$/.test(t) && ((called && pause) || (!pause && norm(next) === t))) out.add(t);
  });
  // Their last name too (« Kristen Fisher »).
  words.forEach((w, i) => {
    const next = words[i + 1]?.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "") ?? "";
    if (out.has(norm(w.text)) && !/[,?!.]$/.test(w.text) && /^\p{Lu}\p{Ll}/u.test(next)) out.add(norm(next));
  });
  return out;
}

export interface TopicWord {
  word: string;
  count: number;
  proper: boolean;
}

/**
 * What the edit is about: names said at least twice and things said at least
 * three times (« spacex », « dragon », « vehicle »), most said first. A picture of
 * a common word must show one of them: « vehicle » in a SpaceX talk is a
 * spacecraft, not a car.
 */
export function topicWords(words: readonly { text: string }[], language?: string, max = 15): TopicWord[] {
  const usable = usableWord(language);
  const called = vocatives(words);
  const seen = new Map<string, TopicWord>();
  words.forEach((w, i) => {
    const t = norm(w.text).replace(/'s$/, "");
    if (!usable(t) || called.has(t)) return;
    const raw = w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const sentenceStart = i === 0 || SENTENCE_END.test(words[i - 1]?.text ?? "");
    const proper = !sentenceStart && /^\p{Lu}/u.test(raw) && raw !== raw.toUpperCase();
    const c = seen.get(t) ?? { word: t, count: 0, proper: false };
    c.count++;
    c.proper ||= proper;
    seen.set(t, c);
  });
  return [...seen.values()]
    .filter((c) => c.count >= (c.proper ? 2 : 3))
    .sort((a, b) => b.count - a.count || Number(b.proper) - Number(a.proper))
    .slice(0, max);
}

/** Whether a word may name a thing to show: not a tool word, a verb form, a feeling or a number. */
export function usableWord(language?: string): (w: string) => boolean {
  const lex = lexicon(language);
  const blocked = new Set(
    [...lex.stopWords, ...lex.fillerWords, ...lex.emphasisWords, ...lex.contextualFillers].map((w) =>
      w.toLowerCase(),
    ),
  );
  const french = /^fr/i.test(language ?? "");
  return (w) =>
    w.length >= 4 &&
    !(french && (FRENCH_OTHER.has(w) || frenchAction(w))) &&
    /^\p{L}[\p{L}'-]*$/u.test(w) &&
    !blocked.has(w) &&
    !ABSTRACT.has(w) &&
    !/ly$/.test(w) &&
    // « decade-long », « hour-long »: a length, not a thing.
    !/-(long|old|day|year|week|time)$/.test(w) &&
    // « ten-year-old », « 3-day »: an age or a length, not a thing to show.
    !/^(\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b-/.test(w) &&
    !w.includes("'");
}

/**
 * Ranked candidates from the words of an edit, in the order they are said for
 * equal scores. `max` caps the list.
 */
export function keywordCandidates(
  words: readonly { text: string }[],
  language?: string,
  max = 12,
): KeywordCandidate[] {
  const usable = usableWord(language);
  const called = vocatives(words);
  const found = new Map<string, KeywordCandidate>();
  const add = (term: string, display: string, score: number, index: number, proper: boolean) => {
    const c = found.get(term);
    if (c) c.score += 0.75;
    else found.set(term, { term, display, score, firstIndex: index, proper });
  };
  const isName = (raw: string) => /^\p{Lu}/u.test(raw) && raw !== raw.toUpperCase();
  words.forEach((w, i) => {
    const t = norm(w.text);
    // « sts 135 »: an acronym and its number name one thing, however they are written.
    const num = norm(words[i + 1]?.text ?? "");
    if (
      /^[b-df-hj-np-tv-xz]{2,5}$/.test(t) &&
      !UNIT.has(t) &&
      /^\d{1,4}$/.test(num) &&
      !SENTENCE_END.test(w.text)
    ) {
      add(`${t} ${num}`, `${t.toUpperCase()}-${num}`, 5.5, i, true);
      return;
    }
    if (!usable(t) || called.has(t)) return;
    const raw = w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const sentenceStart = i === 0 || SENTENCE_END.test(words[i - 1]?.text ?? "");
    const proper = !sentenceStart && /^\p{Lu}/u.test(raw) && raw !== raw.toUpperCase();
    // A gerund or a past participle is an action, rarely a picture, unless it is a name.
    if (!proper && /(ing|ed|ait|aient|ant)$/.test(t)) return;
    // Nor is a quality: « innovative », « powerful », « dangerous ».
    if (!proper && /(ative|itive|ful|ous|less)$/.test(t)) return;
    const score = 1 + (t.length >= 7 ? 1 : 0) + (proper ? 2.5 : 0);
    // « Angeles » alone names nothing: the place is « Los Angeles ».
    const before = (words[i - 1]?.text ?? "").replace(/^[^\p{L}]+/u, "");
    const opens = i < 2 || SENTENCE_END.test(words[i - 2]?.text ?? "");
    if (proper && !opens && /^\p{Lu}[\p{Ll}]*$/u.test(before) && PLACE_START.has(norm(before))) {
      add(`${norm(before)} ${t}`, `${before} ${raw}`, score + 2, i - 1, true);
      return;
    }
    const next = words[i + 1];
    const t2 = next ? norm(next.text) : "";
    if (
      next &&
      t2 !== t &&
      !BREAK.test(w.text) &&
      usable(t2) &&
      !called.has(t2) &&
      !/(ing|ly|ed)$/.test(t2)
    ) {
      const raw2 = next.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
      add(
        `${t} ${t2}`,
        `${raw} ${raw2}`,
        score + 2,
        i,
        (proper || (sentenceStart && isName(raw))) && isName(raw2),
      );
    }
    add(t, raw, score, i, proper);
  });
  // A word inside a kept two-word term is that term, not a second picture.
  const all = [...found.values()];
  const pairs = all.filter((c) => c.term.includes(" ") && c.score >= 3);
  const out = all.filter((c) =>
    c.term.includes(" ") ? c.score >= 3 : !pairs.some((p) => p.term.split(" ").includes(c.term)),
  );
  return out.sort((a, b) => b.score - a.score || a.firstIndex - b.firstIndex).slice(0, max);
}
