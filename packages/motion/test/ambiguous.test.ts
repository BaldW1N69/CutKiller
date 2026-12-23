/**
 * Ordinary sentences with numbers: what may be shown, and what must not. A space separates
 * the words as the speech recognition splits them (« 3 ,5% » is two words).
 */
import type { ChoiceContent } from "@cutkiller/core";
import { describe, expect, it, test } from "vitest";
import { findMoments, unspoken } from "../src";

const say = (text: string) =>
  text.split(" ").map((t, i) => ({ text: t, fromFrame: i * 8, toFrame: i * 8 + 6 }));
/** Figures suggested, in short: « ring 80 », « number 20 clients », « chart 20>65 % ». */
const figures = (text: string, language: string) =>
  findMoments(say(text), language, 30).flatMap(({ suggestion: c }) => {
    if (c?.model === "ring") return [`ring ${c.percent}`];
    if (c?.model === "chart") return [`chart ${c.items.map((i) => i.value).join(">")} ${c.unit}`];
    if (c?.model === "number")
      return [`number ${c.prefix}${c.value}${c.suffix}${c.label ? ` ${c.label}` : ""}`];
    return [];
  });
/** Strong lines that show a number. */
const lines = (text: string, language: string) =>
  findMoments(say(text), language, 30).flatMap(({ suggestion: c }) =>
    c?.model === "phrase" && /\d/.test(c.text) ? [c.text] : [],
  );

describe("shows nothing", () => {
  test.each([
    // An elided multiplier.
    ["en", "we went from 2 to 3 million users"],
    ["en", "we went from two to three million users"],
    ["fr", "on est passés de 2 à 3 millions d'euros"],
    ["en", "we went from 1 to 100 thousand"],
    ["fr", "on est passés de 1000 à 1 million d'abonnés"],
    // Ratios, times, scores, schedules.
    ["fr", "8 personnes sur 10 abandonnent"],
    ["fr", "9 fois sur 10 ça marche"],
    ["fr", "une personne sur 10 abandonne"],
    ["fr", "un Français sur deux est concerné"],
    ["en", "eight out of 10 people quit"],
    ["en", "one in 20 people"],
    ["fr", "il y a 2 clients sur 100"],
    ["fr", "20 clients sur 100 reviennent"],
    ["fr", "on a noté 18 sur 20"],
    ["fr", "rendez-vous à 12 h 30"],
    ["fr", "je passe de 9 à 18 heures au bureau"],
    ["fr", "il est passé de 14 à 16 heures"],
    ["en", "I went from 9 to 5 job"],
    // A wish, a goal, a future, a supposition.
    ["fr", "on veut passer de 20 % à 65 %"],
    ["fr", "on va passer de 20 % à 65 %"],
    ["fr", "on passera de 20 % à 65 %"],
    ["fr", "si on passe de 20 % à 65 %"],
    ["fr", "l'objectif est de passer de 20 % à 65 %"],
    ["en", "we want to go from 20 to 65 percent"],
    ["en", "we will go from 20 to 65 percent"],
    ["en", "if we go from 20 to 65 percent"],
    ["fr", "imaginez que 80 % des gens partent"],
    // Identifiers and decades.
    ["fr", "un iPhone 15 coûte cher"],
    ["fr", "dans les années 80 tout changeait"],
    ["fr", "Covid 19 a tout changé"],
    ["fr", "il habite au 42 rue Victor Hugo"],
    ["en", "call 911 now"],
    ["fr", "un Boeing 747 décolle"],
    // Denials.
    ["fr", "personne n'a 100 000 abonnés"],
    ["fr", "personne a 100 000 abonnés ici"],
    ["en", "nobody has 100 subscribers"],
    ["en", "no one has 100 subscribers"],
    ["en", "none of them has 100 subscribers"],
    ["fr", "rien ne vaut 100 clients"],
    ["fr", "sur 100 clients 80 reviennent"],
    ["fr", "bientôt 100 000 abonnés"],
    ["fr", "on aura 100 000 abonnés"],
    ["fr", "on n'a absolument jamais réussi à atteindre les 100 000 abonnés"],
    ["fr", "je ne dis pas qu'on est passés de 20 % à 65 %"],
    // A rise by so much, time spent.
    ["fr", "la température est montée de 2 à 3 degrés"],
    ["fr", "les prix sont montés de 20 à 30 %"],
    ["fr", "il a passé de 20 à 30 minutes"],
    ["fr", "ça coûte dans les 20, 30 euros"],
    ["fr", "ça a pris 5, 6 %"],
    ["fr", "on est passés de 20 % à presque 65 %"],
    ["fr", "on est passés de 5 minutes à 2 heures"],
    ["fr", "on est passés de 20 % à 65 000 €"],
    ["en", "it takes from 20 to 30 minutes"],
    // An elided multiplier, whatever the unit of the other side and the words between.
    ["en", "we went from $2 to $3 million"],
    ["en", "we went from $2 to $3 million in revenue"],
    ["en", "revenue went from £2 to £5 billion"],
    ["en", "we raised between $2 and $3 million"],
    ["en", "we went from 2 to about 3 million users"],
    ["en", "we went from 2 to maybe 3 million users"],
    ["en", "we went from 2 to as much as 3 million users"],
    ["en", "we went from 2 to over 3 million users"],
    ["en", "we went from 2 to 3k users"],
    ["en", "we have 2, maybe 3 million users"],
    ["en", "we went from 2 to 3 hundred users"],
    ["en", "2 or 3 billion dollars"],
    ["en", "2-3 million users"],
    ["en", "we went from 2% to 3 million users"],
    ["en", "we went from 10,000 to 1 million users"],
    ["fr", "on est passés de 2 à quasiment 3 millions"],
    ["fr", "on est passés de 2 à plus de 3 millions d'euros"],
    ["fr", "on est passés de 2 € à 3 millions d'euros"],
    ["fr", "on est passés de 100 000 euros à 1,2 million d'euros"],
    ["fr", "entre 2 et 3 millions de vues"],
    ["fr", "2 ou 3 millions de vues"],
    ["fr", "de 2 à 3 k€"],
    // Ratios.
    ["fr", "3 clients sur les 10 reviennent"],
    ["fr", "8 sur dix abandonnent"],
    ["fr", "on est à 4,8 sur 5 étoiles"],
    ["fr", "le PSG a gagné 3-0 hier"],
    ["fr", "10 clients sur un total de 50"],
    ["fr", "8 personnes, sur 10, abandonnent"],
    ["fr", "7 jours sur 7"],
    ["fr", "sur les 10 clients 8 reviennent"],
    ["fr", "parmi 10 clients 8 reviennent"],
    ["fr", "un rapport de 3 pour 1"],
    ["en", "3 out of every 10 people quit"],
    ["en", "1 in every 5 people quit"],
    ["en", "8 of 10 users quit"],
    ["en", "10 times out of 10"],
    ["en", "4.8 out of 5 stars"],
    ["en", "of 10 users 8 quit"],
    ["en", "of the 10 users we lost 8"],
    ["en", "a 2:1 ratio"],
    ["en", "the score was 30 to 15"],
    ["en", "a 50 50 chance"],
    // Hours that tell the time.
    ["fr", "ouvert de 9h à 18h"],
    ["fr", "de neuf heures à dix-huit heures"],
    ["fr", "la réunion est à 14 heures 30"],
    ["fr", "ça commence vers 20 heures"],
    ["fr", "rendez-vous 18 heures"],
    ["fr", "il est 15 heures"],
    ["fr", "on a fait les 24 heures du Mans"],
    ["en", "it is 15 hours"],
    ["en", "we start around 20 hours"],
    ["en", "we open from nine to five"],
    ["en", "the meeting is at 10 30"],
    // Not done yet: an infinitive, a present, a future.
    ...[
      "notre objectif est de",
      "on aimerait",
      "l'idée c'est de",
      "on compte",
      "on souhaite",
      "tu pourras",
      "pour",
      "comment",
      "on pourrait",
      "on essaie de",
    ].map((t) => ["fr", `${t} passer de 20 % à 65 %`]),
    ["fr", "l'an prochain on passe de 20 % à 65 %"],
    ["fr", "demain on passe de 20 % à 65 %"],
    ["fr", "d'ici 2030 on passe de 20 % à 65 %"],
    ["fr", "promis on passe de 20 % à 65 %"],
    ["fr", "passez de 20 % à 65 %"],
    ["fr", "j'aurais passé de 20 % à 65 %"],
    ["fr", "on serait passés de 20 % à 65 %"],
    ["fr", "si on était passés de 20 % à 65 %"],
    ...[
      "i'd love to",
      "we'll",
      "we hope to",
      "next year we",
      "how to",
      "we are trying to",
      "to",
      "we're going to",
      "we expect to",
      "we intend to",
      "we may",
    ].map((t) => ["en", `${t} go from 20 to 65 percent`]),
    ["en", "what if we went from 20 to 65 percent"],
    ["en", "we could have gone from 20 to 65 percent"],
    ["en", "we claim to have gone from 20 to 65 percent"],
    // A decimal cut in a way that can be read twice.
    ["fr", "on a perdu 3, 5 kilos"],
    ["fr", "en 3, 5 secondes tout est joué"],
    ["fr", "il en reste 5 , 6 % sont partis"],
    ["fr", "il en reste 3 , 75 % des gens sont partis"],
  ] as [string, string][])("%s: %s", (language, text) => {
    expect(figures(text, language)).toEqual([]);
    // A line may only show such a figure with all that is said of it.
    expect(lines(text, language).filter((t) => t !== text)).toEqual([]);
  });
});

describe("a ring only for a share that opens its clause and does something", () => {
  const rings = (text: string, language: string) =>
    figures(text, language).filter((f) => f.startsWith("ring"));
  test.each([
    ["fr", "les ventes ont bondi de 40 % des cas"],
    ["fr", "on a perdu 40 % de nos clients"],
    ["fr", "une chute de 40 % des ventes"],
    ["fr", "40 % de clients en moins"],
    ["fr", "40 % de nos clients en moins sont partis"],
    ["fr", "on a récupéré 30 % de clients en plus"],
    ["fr", "le chiffre a doublé soit 100 % de croissance"],
    ["fr", "les ventes ont explosé avec 80 % de ventes"],
    ["fr", "on a économisé 30 % de notre temps"],
    ["fr", "nos ventes reculent avec 20 % de commandes"],
    ["fr", "on a divisé le stock avec 50 % de pertes"],
    ["fr", "nous avons amélioré de 30 % des résultats"],
    ["fr", "60 % des Français"],
    ["fr", "80 % des gens qui abandonnent"],
    ["en", "we lost 40% of our customers"],
    ["en", "we saved 30% of our time"],
    ["en", "sales are up 40% of last year"],
    ["en", "we added 30% of new users"],
    ["en", "a 40% of growth"],
    ["en", "our churn shrank 20% of the time"],
    ["en", "40% of our customers"],
  ])("%s: no ring for « %s »", (language, text) => {
    expect(rings(text, language)).toEqual([]);
  });

  test.each([
    ["fr", "80 % des gens abandonnent", 80],
    ["fr", "environ 60 % de nos clients reviennent", 60],
    ["fr", "soixante-cinq pour cent des gens abandonnent", 65],
    ["fr", "en 2019, 80 % des gens abandonnaient", 80],
    ["fr", "40 % de nos clients sont partis", 40],
    ["fr", "mais 60 % des Français dorment mal", 60],
    ["fr", "70 % de la population est connectée", 70],
    ["fr", "60 % des gens changent d'avis", 60],
    ["en", "80 percent of people quit", 80],
    ["en", "80% of people give up", 80],
    ["en", "40% of our customers left", 40],
  ])("%s: a ring for « %s »", (language, text, percent) => {
    expect(rings(text, language)).toEqual([`ring ${percent}`]);
  });
});

describe("still shows", () => {
  test.each([
    ["fr", "on est passés de 20 % à 65 %", ["chart 20>65 %"]],
    ["fr", "on est passés de 20 % à 65 % sans pub", ["chart 20>65 %"]],
    ["fr", "on est passés de vingt à soixante-cinq pour cent", ["chart 20>65 %"]],
    ["fr", "le taux est monté de 2,5 % à 3,75 %", ["chart 2.5>3.75 %"]],
    ["fr", "on est passés de zéro à cent mille abonnés", ["chart 0>100000 abonnés"]],
    ["fr", "nos ventes ont grimpé de 10 à 40 %", ["chart 10>40 %"]],
    ["fr", "les prix ont augmenté de 20 % à 30 %", ["chart 20>30 %"]],
    ["fr", "on est rapidement passés de 20 % à 65 %", ["chart 20>65 %"]],
    ["en", "we went from 20 to 65 percent", ["chart 20>65 %"]],
    ["en", "we have gone from 20 to 65 percent", ["chart 20>65 %"]],
    ["en", "sales climbed from $2 million to $3 million", ["chart 2000000>3000000 $"]],
    ["fr", "12 clients", ["number 12 clients"]],
    ["fr", "3 millions de vues", ["number 3000000 vues"]],
    ["fr", "pendant 3 heures", ["number 3 heures"]],
    ["fr", "il faut environ 20 heures pour apprendre", ["number 20 heures"]],
    ["en", "it took 20 hours to build", ["number 20 hours"]],
    ["fr", "cette caméra a 250 clients", ["number 250 clients"]],
    ["fr", "avec ma caméra 80 % des gens abandonnent", ["number 80%"]],
    ["fr", "en 0 , 5 seconde c'est fini", ["number 0.5 seconde"]],
    ["fr", "en 3 , 5 secondes tout est joué", ["number 3.5 secondes"]],
    ["fr", "en 0, 5 seconde c'est fini", ["number 0.5 seconde"]],
    ["en", "it went from 20 to 30 minutes", ["chart 20>30 minutes"]],
    ["en", "we went from 800 thousand to 2 million users", ["chart 800000>2000000 users"]],
    ["fr", "80 % des gens abandonnent", ["ring 80"]],
    ["fr", "près de 80 % de nos clients reviennent", ["ring 80"]],
    ["fr", "12 clients et 40 %", ["number 12 clients", "number 40%"]],
    ["fr", "1 234,5 €", ["number 1234.5 €"]],
    ["fr", "ça a rapporté 1,5 million d'euros", ["number 1500000 €"]],
    ["en", "it cost five million dollars", ["number $5000000"]],
    ["en", "we had 300 people on board", ["number 300 people"]],
    ["fr", "on a travaillé sur 12 projets", ["number 12 projets"]],
    // Gains and losses are no share of a whole.
    ["fr", "on a gagné 30 % de clients", ["number 30%"]],
    ["fr", "les prix ont pris 30 % de valeur", ["number 30%"]],
    ["fr", "les prix ont pris 30 %", ["number 30%"]],
    ["fr", "on fait +30 % de ventes", ["number +30%"]],
    ["fr", "on a perdu 40 % de nos clients", ["number 40%"]],
    ["en", "we lost 40% of our customers", ["number 40%"]],
    // Decimals split by the recognition.
    ["fr", "3 ,5% des gens partent", ["ring 3.5"]],
    ["fr", "3, 5 % des gens partent", ["ring 3.5"]],
    ["fr", "3 , 5 % des gens partent", ["ring 3.5"]],
    ["fr", "on perd 1 ,5 million d'euros", ["number 1500000 €"]],
    ["en", "1 .5 million people", ["number 1500000 people"]],
    ["en", "10 ,000 people came", ["number 10000 people"]],
    ["fr", "soixante -dix clients", ["number 70 clients"]],
  ])("%s: %s", (language, text, shown) => {
    expect(figures(text, language)).toEqual(shown);
  });
});

/** Sentences of our own, each decided before it was run. */
describe("ordinary speech", () => {
  test.each([
    ["fr", "franchement, en 6 mois, on a doublé, on est à 40 000 euros par mois", ["number 40000 €"]],
    ["fr", "j'ai 32 ans et j'habite à Lyon", ["number 32 ans"]],
    ["fr", "il me faut 20 minutes pour monter une vidéo", ["number 20 minutes"]],
    ["fr", "tu peux gagner jusqu'à 3 000 euros par mois", []],
    ["fr", "la vidéo a fait 2 millions de vues en 3 jours", ["number 2000000 vues"]],
    ["fr", "c'était en mars 2020, le 15 exactement", []],
    ["fr", "je me lève à 5 heures du matin", []],
    ["fr", "on tourne 24 heures sur 24", []],
    ["fr", "ils ont perdu le match 3 à 1", []],
    ["fr", "il y avait 300 personnes dans la salle mais personne n'a acheté", ["number 300 personnes"]],
    ["fr", "60 % des Français dorment mal et 40 % des jeunes aussi", ["ring 60", "number 40%"]],
    ["fr", "l'interview a duré 31 minutes", ["number 31 minutes"]],
    ["fr", "on a parlé 5 minutes", []],
    ["fr", "ça coûtait 780 dollars la minute", ["number 780\u00a0$"]],
    ["fr", "ça coûtait 700, 780 quelques dollars", ["number 780\u00a0$"]],
    ["fr", "ça coûtait 700, 780 dollars", ["number 780\u00a0$"]],
    ["fr", "ça coûtait 100, 120 dollars", []],
    ["fr", "ça coûtait 200, 300 dollars", []],
    ["fr", "il y avait 60 quelques personnes", ["number 60 personnes"]],
    ["fr", "on n'a que 20 minutes", []],
    ["fr", "le bus 72 passe toutes les 10 minutes", []],
    ["fr", "j'ai dépensé entre 100 et 200 euros", []],
    ["fr", "95 % du travail, c'est la préparation", ["ring 95"]],
    ["fr", "le prix a baissé de 15 % en un an", ["number 15%"]],
    ["fr", "il reste moins de 50 places", []],
    ["fr", "tournez à droite dans 200 mètres", ["number 200 mètres"]],
    ["fr", "l'article 49 alinéa 3", []],
    ["fr", "mon deuxième live a réuni 1 200 personnes", ["number 1200 personnes"]],
    ["en", "so basically I made $10,000 in my first month", ["number $10000"]],
    ["en", "I'm 25 years old and I quit my job", ["number 25 years"]],
    ["en", "our churn dropped from 12% to 4%", ["chart 12>4 %"]],
    ["en", "it takes 10 to 15 minutes a day", []],
    ["en", "the meeting is at 10 30 on Monday", []],
    ["en", "about 70% of the traffic is mobile", ["ring 70"]],
    ["en", "we raised 5 million in 2021", ["number 5000000"]],
    ["en", "you could save 40% of your time", []],
    ["en", "they won 21 to 14 last night", []],
    ["en", "he ran 26 miles in under 3 hours", []],
    ["en", "chapter 12 is my favorite", []],
    ["en", "I don't think 50 people will come", []],
    ["en", "flight 370 had 239 people on board", ["number 239 people"]],
  ])("%s: %s", (language, text, shown) => {
    expect(figures(text, language)).toEqual(shown);
  });
});

it("a strong line never cuts a number, nor what makes it untrue", () => {
  expect(lines("0 ,5 seconde suffit pour juger.", "fr")).toEqual([]);
  expect(lines("8 personnes sur 10 abandonnent", "fr")).toEqual([]);
  expect(lines("one in 20 people", "en")).toEqual([]);
  expect(lines("en 5 , 6 secondes tout est joué", "fr")).toEqual([]);
  expect(lines("0 , 5 seconde suffit pour juger.", "fr").filter((t) => /^5/.test(t))).toEqual([]);
  expect(lines("on perd 1 ,5 million d'euros.", "fr")).toEqual(["on perd 1,5 million d'euros"]);
  expect(lines("eight and a half years ago", "en")).toEqual(["8.5 years ago"]);
});

describe("binds unit and sign to the value", () => {
  const number = (value: number, prefix = "", suffix = "", label?: string): ChoiceContent => ({
    model: "number",
    value,
    decimals: Number.isInteger(value) ? 0 : 1,
    prefix,
    suffix,
    ...(label ? { label } : {}),
  });
  const headline = (text: string): ChoiceContent => ({
    model: "headline",
    lines: [{ text, voice: "display" }],
    align: "center",
  });
  test.each<[string, string, ChoiceContent, string[]]>([
    ["fr", "20 minutes puis deux secondes", number(20, "", " secondes"), ["secondes"]],
    ["fr", "20 vidéos pour mes clients", number(20, "", " clients"), ["clients"]],
    ["fr", "20 vidéos pour mes clients", number(20, "", "", "clients"), ["clients"]],
    ["fr", "20 vidéos pour mes clients", headline("20 clients"), ["20 clients"]],
    ["fr", "20 vidéos pour mes clients", headline("20 vidéos"), []],
    ["fr", "20 nouveaux clients", number(20, "", " clients"), []],
    ["fr", "de 20 à 65 salariés", number(20, "", " salariés"), []],
    ["fr", "une baisse de 20 %", number(20, "+", "%"), ["+20%"]],
    ["fr", "une baisse de 20 %", number(20, "-", "%"), []],
    ["fr", "une baisse de 20 %", number(20, "", "%"), []],
    ["fr", "une baisse de 20 %", headline("+20 %"), ["+20 %"]],
    ["fr", "une hausse de 20 %", headline("+20 %"), []],
    ["fr", "une hausse de 20 %", number(20, "-", "%"), ["-20%"]],
    ["fr", "20 % des gens", headline("+ 20 %"), ["20 %"]],
    ["en", "we went from 2 to 3 million users", number(2), ["2"]],
    ["en", "we went from 2 to 3 million users", number(3, "", " million users"), []],
    [
      "en",
      "we went from 2 to 3 million users",
      {
        model: "chart",
        kind: "bars",
        items: [
          { label: "before", value: 2 },
          { label: "after", value: 3e6 },
        ],
        unit: "",
      },
      ["2"],
    ],
    ["en", "we went from $2 to $3 million", number(2, "$"), ["2"]],
    ["en", "we went from $2 to $3 million", number(3, "$", " million"), []],
    ["fr", "on est passés de 2 € à 3 millions d'euros", number(2, "", " €"), ["2"]],
    ["fr", "en 3 , 5 secondes", number(5, "", " secondes"), ["5"]],
    ["fr", "8 personnes sur 10", number(8, "", " personnes"), ["8"]],
    ["fr", "8 personnes sur 10", headline("8 personnes"), ["8"]],
    ["fr", "8 personnes sur 10", headline("8 personnes sur 10"), []],
    ["fr", "un iPhone 15 coûte cher", number(15), ["15"]],
    ["fr", "un iPhone 15 coûte cher", headline("iPhone 15"), []],
    ["fr", "3 ,5% des gens", number(3.5, "", "%"), []],
    ["fr", "3, 5 % des gens", number(3.5, "", "%"), []],
    ["fr", "3, 5 % des gens", number(5, "", "%"), ["5"]],
    ["fr", "0 ,5 seconde", headline("5 secondes"), ["5"]],
    ["fr", "1 ,5 million", number(1.5, "", " M"), []],
    ["fr", "les Français", headline("½ des Français, ×2"), ["½", "×2"]],
    ["fr", "deux et demi pour cent", headline("2½ %"), []],
    ["fr", "20 vidéos", headline("x 20"), ["x 20"]],
    ["fr", "deux clients", number(2, "×"), ["×2"]],
    ["fr", "deux fois plus de ventes", number(2, "×"), []],
    ["fr", "c'est monté à 30 %", headline("+30 %"), ["+30 %"]],
    ["fr", "il fait un froid de moins 5 degrés", number(5, "", " degrés"), ["5"]],
    ["fr", "20 clients et 30 vidéos", headline("30 clients, 20 vidéos"), ["30 clients", "20 vidéos"]],
    ["fr", "40 000 euros par mois", number(40, "", " k€/mois"), []],
  ])("%s: « %s »", (language, text, content, wrong) => {
    expect(unspoken(content, say(text), language)).toEqual(wrong);
  });
});
