export const metadata = { title: "Privacy Policy | eBay Lister" };

export default function Privacy() {
  return (
    <main>
      <h1>Privacy Policy</h1>
      <p className="sub">Last updated December 16, 2026</p>
      <section className="card">
        <p>
          eBay Lister is a private tool used by a single eBay seller to create listings for their own store. It is not offered to
          the public and does not collect information from eBay buyers.
        </p>
        <h2>What the app handles</h2>
        <ul>
          <li>Photos of items for sale, uploaded by the seller and stored in Vercel Blob storage.</li>
          <li>Listing text generated from those photos by Anthropic&apos;s Claude API.</li>
          <li>
            The seller&apos;s own eBay authorization, used only to read their business policies and inventory locations and to create
            or publish their own listings.
          </li>
        </ul>
        <h2>What it does not do</h2>
        <ul>
          <li>It does not collect, store or process eBay buyer data or other users&apos; personal information.</li>
          <li>It does not sell or share data with anyone other than the services needed to run it (Vercel, Anthropic and eBay).</li>
          <li>It does not use cookies for tracking or advertising.</li>
        </ul>
        <h2>eBay account deletion</h2>
        <p>
          Because the app stores no eBay user data, there is nothing to delete when an eBay account is closed. The seller can
          revoke this app&apos;s access at any time in their eBay account settings.
        </p>
        <h2>Contact</h2>
        <p>Questions about this policy can be sent to the seller through eBay messages.</p>
      </section>
    </main>
  );
}
