import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { addSubtitle, attach, createUser, createVideo, resetLibrary } from "../support/library";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

const SRT = '1\r\n00:00:01,500 --> 00:00:03,000\r\n<font color="red">Tom & Jerry</font> {\\an8}a < b\r\n';

let listener: number;
let video: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  video = await createVideo(listener, "Heat");
  await attach("Video", video, "file", { key: "heat", filename: "Heat.mkv" });
});

const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const addFile = (filename: string, text: string, extra: Record<string, unknown> = {}, id = video) =>
  sendJson("POST", `/api/import/videos/${id}/subtitles`, { filename, content_base64: base64(text), ...extra });

describe("POST /api/import/videos/:video_id/subtitles", () => {
  it("answers JSON as Rails renders it, a filed subtitle and a refusal alike", async () => {
    const answers = [
      await addFile("Heat.en.srt", "1\n00:00:01,000 --> 00:00:02,000\nHi\n"),
      await addFile("x.srt", ""),
    ];

    expect(answers.map((answer) => answer.type)).toEqual(Array(2).fill("application/json; charset=utf-8"));
  });

  it("files an SRT file as WebVTT and answers it", async () => {
    const { status, body } = await addFile("Heat.en.srt", SRT);

    const subtitle = (await one("SELECT * FROM video_subtitles"))!;
    expect([status, body]).toEqual([201, { id: subtitle.id, label: "English", language: "en", kind: "subtitles" }]);
    expect(subtitle.vtt).toBe("WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nTom &amp; Jerry a &lt; b\n");
  });

  it("keeps a WebVTT file as it is", async () => {
    await addFile("Heat.fre.vtt", "WEBVTT\n\n00:01.000 --> 00:02.000\n<i>Bonjour</i>\n");

    expect(await one("SELECT label, language, vtt FROM video_subtitles")).toEqual({
      label: "French",
      language: "fr",
      vtt: "WEBVTT\n\n00:01.000 --> 00:02.000\n<i>Bonjour</i>\n",
    });
  });

  it("reads captions and qualifiers from the name, beyond the video's own", async () => {
    await addFile("Heat.SDH.eng.HI.srt", SRT);
    await addFile("Canadian.fre.srt", SRT);

    expect(
      (await env.DB.prepare("SELECT label, language, kind FROM video_subtitles ORDER BY id").all()).results,
    ).toEqual([
      { label: "English (SDH)", language: "en", kind: "captions" },
      { label: "French (Canadian)", language: "fr", kind: "subtitles" },
    ]);
  });

  it("numbers a label the video already has, and keeps a label it is given", async () => {
    await addSubtitle(video, "English");

    const { body } = await addFile("Heat.en.srt", SRT);
    const named = await addFile("x.srt", SRT, { label: "Director" });

    expect([body.label, named.body.label]).toEqual(["English 2", "Director"]);
  });

  it("reads UTF-16 with a byte order mark, and Windows-1252", async () => {
    const utf16 = new Uint8Array([
      0xff,
      0xfe,
      ...[..."1\n00:00:01,000 --> 00:00:02,000\nÉté\n"].flatMap((c) => [c.charCodeAt(0), 0]),
    ]);
    const cp1252 = new Uint8Array([...new TextEncoder().encode("1\n00:00:01,000 --> 00:00:02,000\nCaf"), 0xe9, 0x0a]);
    const send = (bytes: Uint8Array) =>
      sendJson("POST", `/api/import/videos/${video}/subtitles`, {
        filename: "x.srt",
        content_base64: btoa(String.fromCharCode(...bytes)),
      });

    await send(utf16);
    await send(cp1252);

    const vtts = (await env.DB.prepare("SELECT vtt FROM video_subtitles ORDER BY id").all()).results.map((r) => r.vtt);
    expect(vtts).toEqual([
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nÉté\n",
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nCafé\n",
    ]);
  });

  it("refuses a file with no cues, naming it", async () => {
    const { status, body } = await addFile("notes.srt", "just words");

    expect([status, body]).toEqual([422, { error: "notes.srt: no subtitle cues found" }]);
  });

  it("asks for a file", async () => {
    const { status, body } = await sendJson("POST", `/api/import/videos/${video}/subtitles`, { filename: "x.srt" });

    expect([status, body]).toEqual([422, { error: "Choose a subtitle file (.srt or .vtt)" }]);
  });

  it("answers 404 for a video the user doesn't have", async () => {
    const theirs = await createVideo(await createUser("other@example.com", "pw"), "Theirs");

    expect((await addFile("x.srt", SRT, {}, theirs)).status).toBe(404);
  });
});
