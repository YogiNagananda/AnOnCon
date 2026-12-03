import Link from 'next/link';
import { ArrowRight, MessageCircle, Check, Phone, MapPin } from 'lucide-react';
import { Footer } from '@/components/layout/footer';

export default function LandingPage() {
  return (
    <div className="landing">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="landing-header">
        <Link href="/" className="wordmark" aria-label="Anon Connect home">
          <MessageCircle size={22} strokeWidth={1.5} /> Anon Connect
        </Link>
        <nav aria-label="Main navigation">
          <Link href="/auth/login" className="quiet-link">Sign in</Link>
          <Link href="/auth/signup" className="landing-button compact">Create account</Link>
        </nav>
      </header>

      <main id="main-content">
        <section className="landing-hero" aria-labelledby="hero-heading">
          <div className="hero-copy">
            <p className="eyebrow">For the people you haven't met yet</p>
            <h1 id="hero-heading">Same campus.<br />A new conversation.</h1>
            <p className="hero-description">Find someone who shares your interests. Start with a short hello, keep your real name to yourself, and see where the conversation goes.</p>
            <div className="hero-actions">
              <Link href="/auth/signup" className="landing-button">Find your people <ArrowRight size={18} strokeWidth={1.5} /></Link>
              <Link href="/safety" className="quiet-link">How safety works</Link>
            </div>
            <p className="hero-note">For adults 18 and over � You choose who you talk to</p>
          </div>

          <div className="connection-preview" aria-label="Example profile and connection request">
            <div className="preview-heading"><span>A shared interest is a start</span><span className="preview-caption">Example</span></div>
            <div className="preview-profile">
              <div className="preview-person">
                <span className="profile-monogram" aria-hidden="true">n</span>
                <div><h2>nocturne_99</h2><p>21-24 � English, Telugu</p></div>
              </div>
              <p className="preview-bio">Anyone else have a film they keep telling their friends to watch?</p>
              <ul className="preview-interests" aria-label="Interests"><li>Films</li><li>Music</li><li>Late-night talks</li></ul>
            </div>
            <div className="preview-request">
              <div className="request-rule" aria-hidden="true" />
              <div className="request-content">
                <p className="preview-caption">A connection request</p>
                <p>"Finally, someone to talk films with. What's your favourite?"</p>
                <span className="request-status"><Check size={16} strokeWidth={1.5} /> A conversation starts when you both agree</span>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-how" aria-labelledby="how-heading">
          <div className="section-intro"><p className="eyebrow">A little less pressure</p><h2 id="how-heading">Say hello on your terms</h2><p>No public real name. No need to share your number. Just a place to find something in common.</p></div>
          <div className="how-list">
            <article><span className="step-number">01</span><div><MessageCircle size={20} strokeWidth={1.5} /><h3>A request before a chat</h3><p>Send a short introduction. Messages open after the other person accepts.</p></div></article>
            <article><span className="step-number">02</span><div><Phone size={20} strokeWidth={1.5} /><h3>Talk when you're ready</h3><p>Start a voice call with a connection. Video needs both people to opt in.</p></div></article>
            <article><span className="step-number">03</span><div><MapPin size={20} strokeWidth={1.5} /><h3>Find people nearby</h3><p>Choose whether to use Nearby or join an event zone. Other members see approximate distance bands.</p></div></article>
          </div>
        </section>

        <section className="landing-join" aria-labelledby="join-heading"><div><p className="eyebrow">Your name can wait</p><h2 id="join-heading">Start with something in common</h2><p>Pick a handle, add your interests, and make your first introduction.</p></div><Link href="/auth/signup" className="landing-button">Create your profile <ArrowRight size={18} strokeWidth={1.5} /></Link></section>
      </main>
      <Footer />
    </div>
  );
}

