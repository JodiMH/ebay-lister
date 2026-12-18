export const metadata = { title: "Sign in | eBay Lister" };

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return (
    <main style={{ maxWidth: 380 }}>
      <h1>eBay Lister</h1>
      <p className="sub">Enter the app password (APP_PASSWORD in Vercel).</p>
      <form className="card" method="post" action="/api/login">
        <input type="hidden" name="next" value={next ?? "/"} />
        {/* Lets the browser's password manager save and fill this sign-in. */}
        <input name="username" autoComplete="username" defaultValue="ebay-lister" readOnly hidden />
        <label htmlFor="pw">Password</label>
        <input id="pw" name="password" type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required />
        {error && <p className="err">That password didn&apos;t match. Check it in Vercel under Settings, Environment Variables.</p>}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" type="submit">Sign in</button>
        </div>
      </form>
    </main>
  );
}
