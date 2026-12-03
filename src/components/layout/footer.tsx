import Link from 'next/link';

export function Footer() {
  return (
    <footer className="site-footer">
      <div><Link href="/" className="wordmark">Anon Connect</Link><p>Conversations with a little more room to be yourself.</p></div>
      <nav aria-label="Footer navigation">
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/guidelines">Guidelines</Link>
        <Link href="/safety">Safety</Link>
      </nav>
      <p>c {new Date().getFullYear()} Anon Connect � 18+ only</p>
    </footer>
  );
}

