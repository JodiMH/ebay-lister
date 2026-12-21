import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { makeClient, MODEL } from "./claude";
import { readPhoto, type Photo } from "./photos";

export type AspectInfo = { name: string; required: boolean; multi: boolean; values: string[] };

const Out = z.object({ values: z.array(z.object({ name: z.string(), value: z.string() })) });

// Fills as many of the chosen eBay category's item specifics as the photos and listing support.
export async function fillAspects(photos: Photo[], context: string, aspects: AspectInfo[]): Promise<Record<string, string>> {
  const client = makeClient();
  // A few photos are enough here (main, tags, details); keeps cost down.
  const pick = photos.length > 6 ? [...photos.slice(0, 5), photos[photos.length - 1]] : photos;
  const images = await Promise.all(
    pick.map(async (p): Promise<Anthropic.ImageBlockParam> =>
      p.access === "public"
        ? { type: "image", source: { type: "url", url: p.url } }
        : { type: "image", source: { type: "base64", media_type: "image/jpeg", data: (await readPhoto(p)).toString("base64") } },
    ),
  );
  const list = aspects
    .map((a) => `- ${a.name}${a.required ? " (required)" : ""}${a.multi ? " (several values allowed, separate with ;)" : ""}${a.values.length ? `: choose from ${a.values.slice(0, 60).join(" | ")}${a.values.length > 60 ? " | ..." : ""}` : ""}`)
    .join("\n");
  const msg = await client.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: "low", format: zodOutputFormat(Out) },
    messages: [
      {
        role: "user",
        content: [
          ...images,
          {
            type: "text",
            text:
              `Fill in eBay item specifics for this item. Listing so far:\n${context}\n\nItem specifics for its eBay category:\n${list}\n\n` +
              "Fill as many as the photos (tags, labels, fabric, style, color, details) and the listing clearly support. " +
              "Use one of the listed choices when one fits; otherwise write a short standard value. " +
              'Always look for a "Made in ..." line on tags and labels and fill Country/Region of Manufacture with the matching choice (e.g. "Made in USA" is "United States"). ' +
              'For books, fill Edition and Special Attributes with "1st Edition" only if the listing or copyright page confirms it. ' +
              'If no brand is visible, Brand is "Unbranded". Leave out anything you would have to guess. Use the exact item specific names given.',
          },
        ],
      },
    ],
  });
  if (!msg.parsed_output) return {};
  const names = new Map(aspects.map((a) => [a.name.toLowerCase(), a.name]));
  const out: Record<string, string> = {};
  for (const { name, value } of msg.parsed_output.values) {
    const real = names.get(name.toLowerCase());
    if (real && value.trim()) out[real] = value.trim();
  }
  return out;
}
