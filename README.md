# eBay Lister

Drop photos of an item, Claude authenticates it and writes the listing in your reseller format, then the app sends it to eBay (saved unpublished, or published live).

## How it works

1. Photos are shrunk in the browser to 1600px and uploaded to Vercel Blob.
2. `/api/generate` sends the photo URLs and your notes to Claude (Sonnet 5.5) with your listing rules (`lib/prompt.ts`) and web search for sold comps.
3. You review: title (SEO-Classic or Trend-Aware), description, keywords, price, eBay category, item specifics, condition.
4. **Publish live** lists it through eBay's Trading API as a normal fixed-price listing, editable in Seller Hub. **Save for later** keeps it in the app (Vercel Blob) on the Saved for later page (/saved). These are not Seller Hub drafts; eBay doesn't let outside apps create those.

Early listings made with the Inventory API can't be revised in Seller Hub. /saved has a "Move to Seller Hub" button that ends and relists them as normal listings.

The whole app is behind a sign-in page that checks `APP_PASSWORD`. You stay signed in for a year on each device; changing the password signs everyone out.

## Batch mode (/batch)

1. Drop photos of many items at once (up to 200).
2. **Sort into items**: Claude looks at small thumbnails and groups photos by item. Fix mistakes with the "Move to..." menu under each photo.
3. Add notes per item, then **Write listings** (two at a time).
4. **Review and send to eBay** opens each item in the editor. Status comes back to the batch page.

The batch is saved to your account (Vercel Blob), so you can upload on your phone and sort and review on your desktop. Open pages refresh every 20 seconds and when you switch back to them.

## One-time setup

### 1. eBay developer keys
1. Sign up at https://developer.ebay.com (free; approval can take a day).
2. Under **Application Keys**, create a **Production** keyset. Copy the **App ID** (`EBAY_CLIENT_ID`) and **Cert ID** (`EBAY_CLIENT_SECRET`). If eBay asks about marketplace account deletion notifications, choose the exemption (this app stores no buyer data).
3. Under **User Tokens** > **Get a Token from eBay via Your Application**, add a redirect (RuName):
   - Auth accepted URL: `https://YOUR-APP.vercel.app/api/ebay/callback`
   - Auth declined URL: `https://YOUR-APP.vercel.app/`
   - Copy the RuName string (looks like `Your_Name-YourApp-PRD-xxxx`) into `EBAY_RUNAME`.
4. In eBay Seller Hub, make sure you have shipping, payment and return **business policies**.

### 2. Anthropic API key
Create a key at https://console.anthropic.com (Settings > API keys) and add billing. This is pay as you go and separate from a Claude.ai subscription.

### 3. Vercel
1. At https://vercel.com/new, import this GitHub repo and deploy.
2. In the project, **Storage** > **Create** > **Blob**, and connect it to the project (adds `BLOB_READ_WRITE_TOKEN`).
3. **Settings** > **Environment Variables**: add `APP_PASSWORD`, `ANTHROPIC_API_KEY`, `EBAY_ENV=production`, `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RUNAME` (see `.env.example`).
4. Redeploy (Deployments > ... > Redeploy).
5. Open the app, click **Connect eBay**, approve, and copy the token it shows into a new env var `EBAY_REFRESH_TOKEN`. Redeploy once more. The token lasts about 18 months.
6. In the app's **eBay settings**, pick your policies and ship-from location (or add one by ZIP).

To test without touching your real store, use sandbox keys and `EBAY_ENV=sandbox`.

## Notes
- iPhone HEIC photos work in Safari; in Chrome, export to JPEG first.
- Edit `lib/prompt.ts` to change the listing rules.
