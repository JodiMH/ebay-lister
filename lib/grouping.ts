import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { makeClient, MODEL } from "./claude";

const GroupsSchema = z.object({
  // Every sticky-note photo in the set, listed separately so the app can make sure each item gets its own.
  sticky_notes: z.array(z.object({ photo: z.number().int(), box_number: z.string().nullable(), item_number: z.string().nullable() })),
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

export type Groups = { items: Omit<z.infer<typeof GroupsSchema>["items"][number], never>[] };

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
      "The seller often adds a photo of a handwritten sticky note with a box number (a storage location). Each sticky note belongs to exactly ONE item: " +
      "the item photographed right before it (the note is the last photo of that item). Sticky notes look alike, but never group them together: " +
      "an item has at most one sticky note, and a sticky note is never an item on its own. A new sticky note usually means the next photos are a new item. " +
      "List every sticky note photo in sticky_notes with what is written on it. In the item it belongs to, set sticky_note_photo to its photo number, " +
      "box_number to the box code exactly as written, letters included (e.g. \"12\" or \"J\"), and item_number to an item number if one is written too (e.g. \"3\"; " +
      "for a note like \"J-10\" use box \"J\" and item \"10\"). Use null for anything not on the note.",
  });

  const msg = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: zodOutputFormat(GroupsSchema) },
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
  fixStickyNotes(items, msg.parsed_output.sticky_notes.filter((x) => x.photo >= 1 && x.photo <= n));
  const leftover = Array.from({ length: n }, (_, i) => i + 1).filter((p) => !used.has(p));
  if (leftover.length) items.push({ label: "Unsorted photos", photos: leftover, sticky_note_photo: null, box_number: null, item_number: null });
  return { items };
}

type Item = { label: string; photos: number[]; sticky_note_photo: number | null; box_number: string | null; item_number: string | null };

// Safety net: if sticky notes got lumped together (or sit alone), give each note to the item
// photographed just before it, since the note is shot last.
function fixStickyNotes(items: Item[], notes: { photo: number; box_number: string | null; item_number: string | null }[]) {
  const noteSet = new Set(notes.map((x) => x.photo));
  const holders = items.filter((it) => it.photos.filter((p) => noteSet.has(p)).length);
  const clumped = holders.some((it) => it.photos.filter((p) => noteSet.has(p)).length > 1 || it.photos.every((p) => noteSet.has(p)));
  if (!clumped) return;
  for (const it of items) {
    it.photos = it.photos.filter((p) => !noteSet.has(p));
    it.sticky_note_photo = null;
    it.box_number = null;
    it.item_number = null;
  }
  const real = items.filter((it) => it.photos.length);
  const orphans: number[] = [];
  for (const note of [...notes].sort((a, b) => a.photo - b.photo)) {
    let best: Item | null = null;
    for (const it of real) {
      const before = Math.max(...it.photos.filter((p) => p < note.photo), -1);
      if (before < 0 || it.sticky_note_photo) continue;
      if (!best || before > Math.max(...best.photos.filter((p) => p < note.photo))) best = it;
    }
    if (!best) {
      orphans.push(note.photo);
      continue;
    }
    best.photos.push(note.photo);
    best.sticky_note_photo = note.photo;
    best.box_number = note.box_number;
    best.item_number = note.item_number;
  }
  items.splice(0, items.length, ...real);
  if (orphans.length) items.push({ label: "Sticky notes to check", photos: orphans, sticky_note_photo: null, box_number: null, item_number: null });
}
