// Runs on GitHub every hour. Fetches the Schoology calendar and saves it
// locked (AES-256-GCM) as sgy-feed.json next to the app. The key is made from
// the iCal link itself, so only someone who has the link can read the copy.
import { createHash, createCipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const link = (process.env.FEED_URL || "").trim().replace(/^webcal:/i, "https:");
if (!/^https:\/\//.test(link)) { console.error("The SCHOOLOGY_ICAL secret is missing or isn't a link."); process.exit(1); }

const res = await fetch(link, { headers: { "User-Agent": "lukes-calendar" } });
const type = res.headers.get("content-type") || "";
if (!res.ok || !/calendar/i.test(type)) { console.error(`Schoology answered ${res.status} (${type}). Check the iCal link.`); process.exit(1); }
// DTSTAMP changes on every download, so drop it: then the file only changes when the calendar does
const ics = (await res.text()).replace(/^DTSTAMP[^\n]*\n/gm, "");

const hash = createHash("sha256").update(ics).digest("base64url");
const old = await readFile("sgy-feed.json", "utf8").then(JSON.parse).catch(() => null);
if (old?.hash === hash) { console.log("No changes in Schoology."); process.exit(0); }

const key = createHash("sha256").update(link).digest();
const iv = randomBytes(12);
const c = createCipheriv("aes-256-gcm", key, iv);
const data = Buffer.concat([c.update(ics, "utf8"), c.final(), c.getAuthTag()]);
await writeFile("sgy-feed.json", JSON.stringify({ v: 1, at: new Date().toISOString(), hash, iv: iv.toString("base64"), data: data.toString("base64") }));
console.log(`Saved ${(ics.match(/BEGIN:VEVENT/g) || []).length} calendar items.`);
