import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { makeClient, MODEL } from "./claude";

const GroupsSchema = z.object({
  items: z.array(
    z.object({
      label: z.string(),
      photos: z.array(z.number().int()),
      sticky_note_photo: z.number().int().nullable(),
      box_number: z.string().nullable(),
      item_number: z.string().nullable(),
    }),
  ),
});

export type Groups = z.infer<typeof GroupsSchema>;

// Sorts small thumbnails (base64 JPEG) into items. Photo numbers are 1-based.
export async function groupPhotos(thumbs: string[]): Promise<Groups> {
  const client = makeClient();
  const content: Anthropic.ContentBlockParam[] = [];
  thumbs.forEach((data, i) => {
    content.push({ type: "text", text: `Photo ${i + 1}` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  });
  content.push({
    type: "text",
    text:
      `These ${thumbs.length} photos are of several different items a reseller is listing on eBay. ` +
      "Each item usually has several photos: front, back, tags/labels, details and flaws, and sometimes a background-removed shot. " +
      "Group the photos by physical item. Tag and close-up photos belong with the item whose color, fabric, print or brand matches. " +
      "Photos are often taken in order, so neighbouring photos are likely the same item, but trust what you see. " +
      "Use every photo number exactly once. Give each item a short label like \"Levi's 501 jeans, blue\". " +
      "The seller often adds a photo of a handwritten sticky note with a box number (a storage location). It is usually taken right after that item's photos; " +
      "include it in that item, set sticky_note_photo to its photo number, box_number to the box code exactly as written, letters included (e.g. \"12\" or \"J\") and item_number to an item number if one is written too (e.g. \"3\"). Use null for anything not on the note.",
  });

  const msg = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(GroupsSchema) },
    messages: [{ role: "user", content }],
  });
  if (msg.stop_reason === "refusal") throw new Error("Claude declined to sort these photos.");
  if (!msg.parsed_output) throw new Error("Claude's sorting came back incomplete. Try again.");

  // Make sure every photo lands in exactly one item.
  const n = thumbs.length;
  const used = new Set<number>();
  const items = msg.parsed_output.items
    .map((it) => {
      const photos = it.photos.filter((p) => p >= 1 && p <= n && !used.has(p) && (used.add(p), true));
      const sticky = it.sticky_note_photo && photos.includes(it.sticky_note_photo) ? it.sticky_note_photo : null;
      return { label: it.label, photos, sticky_note_photo: sticky, box_number: it.box_number, item_number: it.item_number };
    })
    .filter((it) => it.photos.length);
  const leftover = Array.from({ length: n }, (_, i) => i + 1).filter((p) => !used.has(p));
  if (leftover.length) items.push({ label: "Unsorted photos", photos: leftover, sticky_note_photo: null, box_number: null, item_number: null });
  return { items };
}
