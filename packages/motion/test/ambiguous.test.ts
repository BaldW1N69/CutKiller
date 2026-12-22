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
  ])("%s: %s", (language, text) => {
    expect(figures(text, language)).toEqual([]);
    // A line may only show such a figure with all that is said of it.
    expect(lines(text, language).filter((t) => t !== text)).toEqual([]);
  });
});

describe("still shows", () => {
  test.each([
    ["fr", "on est passés de 20 % à 65 %", ["chart 20>65 %"]],
    ["fr", "on est passés de 20 % à 65 % sans pub", ["chart 20>65 %"]],
    ["fr", "on est passés de vingt à soixante-cinq pour cent", ["chart 20>65 %"]],
    ["fr", "le taux est monté de 2,5 % à 3,75 %", ["chart 2.5>3.75 %"]],
    ["fr", "on est passés de zéro à cent mille abonnés", ["chart 0>100000 abonnés"]],
    ["fr", "on est passés de 500 € à 2 k€", ["chart 500>2000 €"]],
    ["fr", "on est passés de 100 000 euros à 1,2 million d'euros", ["chart 100000>1200000 €"]],
    ["en", "we went from 10,000 to 1 million users", ["chart 10000>1000000 users"]],
    ["en", "it went from 20 to 30 minutes", ["chart 20>30 minutes"]],
    ["en", "we went from 800 thousand to 2 million users", ["chart 800000>2000000 users"]],
    ["fr", "80 % des gens abandonnent", ["ring 80"]],
    ["fr", "près de 80 % de nos clients reviennent", ["ring 80"]],
    ["en", "80 percent of people quit", ["ring 80"]],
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
    ["fr", "3 ,5% des gens", ["ring 3.5"]],
    ["fr", "3, 5 % des gens", ["ring 3.5"]],
    ["fr", "3 , 5 % des gens", ["ring 3.5"]],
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
    ["fr", "60 % des Français dorment mal et 40 % des jeunes aussi", ["ring 60", "ring 40"]],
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
    ["en", "he ran 26 miles in under 3 hours", ["number 26 miles"]],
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
