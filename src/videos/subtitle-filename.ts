import { basename, downcase } from "../lib/ruby";

// SubtitleLanguage::LIST: ISO 639-1 code, English name, then the other words releases use.
const LANGUAGES = [
  ["ar", "Arabic", "ara"],
  ["bg", "Bulgarian", "bul"],
  ["ca", "Catalan", "cat"],
  ["cs", "Czech", "cze", "ces"],
  ["da", "Danish", "dan"],
  ["de", "German", "ger", "deu"],
  ["el", "Greek", "gre", "ell"],
  ["en", "English", "eng"],
  ["es", "Spanish", "spa"],
  ["et", "Estonian", "est"],
  ["fa", "Persian", "per", "fas", "Farsi"],
  ["fi", "Finnish", "fin"],
  ["fr", "French", "fre", "fra"],
  ["he", "Hebrew", "heb"],
  ["hi", "Hindi", "hin"],
  ["hr", "Croatian", "hrv"],
  ["hu", "Hungarian", "hun"],
  ["id", "Indonesian", "ind"],
  ["is", "Icelandic", "ice", "isl"],
  ["it", "Italian", "ita"],
  ["ja", "Japanese", "jpn"],
  ["ko", "Korean", "kor"],
  ["lt", "Lithuanian", "lit"],
  ["lv", "Latvian", "lav"],
  ["ms", "Malay", "may", "msa"],
  ["nl", "Dutch", "dut", "nld"],
  ["no", "Norwegian", "nor", "nob", "nno"],
  ["pl", "Polish", "pol"],
  ["pt", "Portuguese", "por"],
  ["ro", "Romanian", "rum", "ron"],
  ["ru", "Russian", "rus"],
  ["sk", "Slovak", "slo", "slk"],
  ["sl", "Slovenian", "slv"],
  ["sr", "Serbian", "srp"],
  ["sv", "Swedish", "swe"],
  ["th", "Thai", "tha"],
  ["tl", "Tagalog", "tgl", "Filipino", "fil"],
  ["tr", "Turkish", "tur"],
  ["uk", "Ukrainian", "ukr"],
  ["vi", "Vietnamese", "vie"],
  ["zh", "Chinese", "chi", "zho"],
] as const;

const BY_WORD = new Map(
  LANGUAGES.flatMap(([code, name, ...others]) =>
    [code, name, ...others].map((word) => [downcase(word), { code, name }] as const),
  ),
);

const languageNamed = (word: string) => BY_WORD.get(downcase(word));

// Marks for subtitles that also describe sounds, for deaf viewers.
const CAPTION_MARKERS = ["SDH", "HI", "CC"];
const WORD_BOUNDARY = /^(?:$|[ ._-])/;

// SubtitleFilename: what a subtitle file's name, beyond the video's own, says about it.
export function subtitleName(filename: string, videoBasename: string | null) {
  const tokens = ownName(filename, videoBasename ?? "")
    .replace(/^\d+_/, "")
    .split(".")
    .filter((token) => token !== "");
  const markers = tokens.filter((token) => CAPTION_MARKERS.includes(token.toUpperCase()));
  const languageToken = tokens.filter((token) => !markers.includes(token)).find((token) => languageNamed(token));
  const language = languageToken === undefined ? undefined : languageNamed(languageToken);
  const captions = markers.length > 0;
  const words = tokens.filter((token) => token !== languageToken);
  const qualifiers = captions ? [...words.filter((word) => !markers.includes(word)), "SDH"] : words;

  let label: string;
  if (tokens.length === 0) label = "Subtitles";
  else if (!language) label = qualifiers.join(" ");
  else if (qualifiers.length === 0) label = language.name;
  else label = `${language.name} (${qualifiers.join(", ")})`;
  return { label, language: language?.code ?? null, kind: captions ? "captions" : "subtitles" };
}

// "Heat.en.srt" beside Heat.mkv says "en". The video's name must end where a word does: Aliens.srt
// beside Alien.mkv adds nothing to it.
function ownName(filename: string, videoBasename: string): string {
  const stem = basename(filename.split("/").at(-1)!);
  const rest = stem.slice(videoBasename.length);
  return downcase(stem).startsWith(downcase(videoBasename)) && WORD_BOUNDARY.test(rest) ? rest : stem;
}
