import Anthropic from "@anthropic-ai/sdk";
import { LISTING_RULES, OUTPUT_CONTRACT } from "./prompt";
import { ListingSchema, type Listing } from "./listing-schema";
import { readPhoto, type Photo } from "./photos";

export const MODEL = "claude-sonnet-5-5"; // chosen to cut cost (was Opus 5.5)

export function makeClient() {
  const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s+/g, "");
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is missing in Vercel environment variables.");
  if (!apiKey.startsWith("sk-ant-")) throw new Error("ANTHROPIC_API_KEY doesn't look like an Anthropic key (it should start with sk-ant-).");
  return new Anthropic({ apiKey });
}

export async function generateListing(
  photos: Photo[],
  notes: string,
): Promise<{ listing: Listing; usage: { input: number; output: number; searches: number } }> {
  const client = makeClient();

  const images = await Promise.all(
    photos.map(async (p): Promise<Anthropic.Beta.BetaImageBlockParam> =>
      p.access === "public"
        ? { type: "image", source: { type: "url", url: p.url } }
        : { type: "image", source: { type: "base64", media_type: "image/jpeg", data: (await readPhoto(p)).toString("base64") } },
    ),
  );
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...images,
    {
      type: "text",
      text:
        `Here are ${photos.length} photos of one item for an eBay listing.\n\n` +
        (notes.trim()
          ? `Seller notes (measurements, identifiers, flaws):\n${notes.trim()}`
          : "No seller notes were provided, so leave measurements empty."),
    },
  ];

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
  let input = 0;
  let output = 0;
  let searches = 0;
  let final: Anthropic.Beta.BetaMessage | null = null;

  // Server-side web search can pause a long turn; continue it up to a few times.
  for (let i = 0; i < 4; i++) {
    const msg = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 32000,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: [{ type: "text", text: `${LISTING_RULES}\n\n${OUTPUT_CONTRACT}`, cache_control: { type: "ephemeral" } }],
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 5 }],
        messages,
      })
      .finalMessage();

    input += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    output += msg.usage.output_tokens;
    searches += msg.usage.server_tool_use?.web_search_requests ?? 0;

    if (msg.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: msg.content });
      continue;
    }
    final = msg;
    break;
  }

  if (!final) throw new Error("Claude did not finish the listing. Try again.");
  if (final.stop_reason === "refusal") throw new Error("Claude declined to write this listing.");
  if (final.stop_reason === "max_tokens") throw new Error("The listing was cut off. Try again with fewer photos.");

  const text = final.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const match = text.match(/<listing_json>([\s\S]*?)<\/listing_json>/);
  if (!match) throw new Error("Claude's reply had no listing data. Try again.");

  const parsed = ListingSchema.safeParse(JSON.parse(match[1]));
  if (!parsed.success) throw new Error(`Listing data was incomplete: ${parsed.error.message}`);

  // Belt and braces for the "no em dashes" rule.
  const listing = JSON.parse(JSON.stringify(parsed.data).replace(/—/g, ", ")) as Listing;
  listing.titles.seo_classic = titleCase(listing.titles.seo_classic);
  listing.titles.trend_aware = titleCase(listing.titles.trend_aware);
  return { listing, usage: { input, output, searches } };
}

// Capitalizes the first letter of each word, except "the" and "of" (unless first).
// Letters already in capitals (USA, Y2K, XL) are left alone.
export function titleCase(t: string) {
  return t
    .split(" ")
    .map((w, i) => {
      if (i > 0 && /^(the|of)$/i.test(w)) return w.toLowerCase();
      return w.replace(/^([^A-Za-z0-9]*)([a-z])/, (_, pre, c) => pre + c.toUpperCase());
    })
    .join(" ");
}
