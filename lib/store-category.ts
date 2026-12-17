// Picks one of the seller's eBay store categories from the eBay category path,
// e.g. "Clothing, Shoes & Accessories > Women > Women's Clothing > Dresses" -> "Women's Clothing".
export type StoreCat = { id: string; name: string };

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();

export function pickStoreCategory(path: string, cats: StoreCat[]): string {
  if (!cats.length) return "";
  const p = norm(path);
  const find = (...words: string[]) => cats.find((c) => words.every((w) => norm(c.name).includes(w)))?.id;
  const rules: [boolean, string | undefined][] = [
    [p.includes("womens clothing"), find("women")],
    [p.includes("mens clothing") && !p.includes("womens"), find("men", "clothing") && cats.find((c) => /^men/i.test(norm(c.name)))?.id],
    [p.startsWith("jewelry") || p.includes("jewelry"), find("jewelry")],
    [p.includes("pottery") || p.includes("glass"), find("pottery")],
    [p.startsWith("clothing shoes"), find("clothing", "shoes")],
    [p.startsWith("collectibles") || p.startsWith("antiques") || p.includes("memorabilia") || p.includes("postcards"), find("collectibles")],
  ];
  for (const [match, id] of rules) if (match && id) return id;
  return find("other") ?? "";
}
