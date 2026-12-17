import { z } from "zod";

export const ListingSchema = z.object({
  authentication: z.object({
    era: z.string(),
    vintage_indicators_found: z.array(z.string()),
    collector_value_flag: z.boolean(),
    note: z.string(),
  }),
  titles: z.object({
    seo_classic: z.string(),
    trend_aware: z.string(),
  }),
  description: z.object({
    intro: z.string(),
    size: z.string(),
    material: z.string(),
    features: z.array(z.string()),
    origin: z.string(),
    condition: z.string(),
  }),
  measurements: z.array(z.object({ label: z.string(), value: z.string() })),
  style_keywords: z.array(z.string()),
  resale_value: z.object({
    low: z.number(),
    high: z.number(),
    justification: z.string(),
  }),
  ebay: z.object({
    category_query: z.string(),
    sticky_note_photo: z.number().int().nullable().optional(),
    box_number: z.string().nullable().optional(),
    item_number: z.string().nullable().optional(),
    suggested_price: z.number(),
    condition: z.string(),
    condition_description: z.string(),
    item_specifics: z.array(z.object({ name: z.string(), value: z.string() })),
  }),
});

export type Listing = z.infer<typeof ListingSchema>;
