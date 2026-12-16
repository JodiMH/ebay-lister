import { NextResponse } from "next/server";
import { ebay, CONDITION_ENUM, MARKETPLACE } from "@/lib/ebay";

let treeId: string | null = null;
async function categoryTree() {
  if (!treeId) {
    const r = await ebay(`/commerce/taxonomy/v1/get_default_category_tree_id?marketplace_id=${MARKETPLACE}`, { user: false });
    treeId = r.categoryTreeId as string;
  }
  return treeId;
}

// ?q=... returns category suggestions. ?id=... returns that category's item specifics and allowed conditions.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q");
  const id = url.searchParams.get("id");
  try {
    const tree = await categoryTree();
    if (q) {
      const r = await ebay(`/commerce/taxonomy/v1/category_tree/${tree}/get_category_suggestions?q=${encodeURIComponent(q)}`, { user: false });
      return NextResponse.json({
        suggestions: (r.categorySuggestions ?? []).slice(0, 8).map((s: any) => ({
          id: s.category.categoryId,
          name: s.category.categoryName,
          path: [...(s.categoryTreeNodeAncestors ?? [])].reverse().map((a: any) => a.categoryName).join(" > "),
        })),
      });
    }
    if (id) {
      const [aspects, conditions] = await Promise.all([
        ebay(`/commerce/taxonomy/v1/category_tree/${tree}/get_item_aspects_for_category?category_id=${id}`, { user: false }),
        ebay(`/sell/metadata/v1/marketplace/${MARKETPLACE}/get_item_condition_policies?filter=categoryIds:%7B${id}%7D`, { user: false }),
      ]);
      return NextResponse.json({
        aspects: (aspects.aspects ?? []).map((a: any) => ({
          name: a.localizedAspectName,
          required: !!a.aspectConstraint?.aspectRequired,
          usage: a.aspectConstraint?.aspectUsage,
          multi: a.aspectConstraint?.itemToAspectCardinality === "MULTI",
          values: (a.aspectValues ?? []).slice(0, 200).map((v: any) => v.localizedValue),
        })),
        conditions: (conditions.itemConditionPolicies?.[0]?.itemConditions ?? [])
          .map((c: any) => ({ id: c.conditionId, enum: CONDITION_ENUM[c.conditionId], label: c.conditionDescription }))
          .filter((c: any) => c.enum),
      });
    }
    return NextResponse.json({ error: "Pass q or id." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
