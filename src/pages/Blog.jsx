import { Link } from "react-router";
import { QrCode, Calendar } from "lucide-react";
import Seo from "@/components/Seo";
import { POSTS } from "@/lib/posts";

export default function Blog() {
  // Ordered by who they're for: the two an owner comparing tools searches for
  // first, then the two that answer the objection and the "is it worth it".
  // href drives the <a> below — anything still "#" renders as plain text, which
  // is why the placeholders that used to sit here were unclickable.
  /**
   * From src/lib/posts.js, which is also what each post's BlogPosting schema
   * is built from — so the index and the markup cannot drift apart. `href` is
   * derived rather than stored: a slug and a path are the same fact twice.
   */
  const posts = POSTS.map((p) => ({ ...p, href: `/blog/${p.slug}` }));

  return (
    <div className="min-h-screen" style={{ background: "#F6F3EC", color: "#14181f" }}>
      <Seo
        path="/blog"
        title="BillTap Blog — Splitting Bills, Reviews & Restaurants"
        description="Notes on splitting checks, getting more Google reviews, and running a restaurant that guests come back to."
      />
      <style>{`
        .font-heading { font-family: 'Inter Tight', 'Inter', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
      `}</style>

      {/* Nav */}
      <nav className="border-b" style={{ borderColor: "#E6DFCF" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "#f0b429" }}>
              <QrCode className="w-5 h-5" style={{ color: "#14181f" }} />
            </div>
            <span className="font-heading font-bold text-lg" style={{ color: "#14181f" }}>BillTap</span>
          </div>
          <Link to="/" className="text-sm font-medium hover:text-primary transition-colors" style={{ color: "#4A5060" }}>
            ← Back to Home
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="py-16 md:py-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h1 className="font-heading font-bold text-4xl md:text-5xl mb-6" style={{ color: "#14181f" }}>BillTap Blog</h1>
          <p className="text-lg md:text-xl leading-relaxed" style={{ color: "#4A5060" }}>
            Stories about building in public, split math, and making dinners less awkward.
          </p>
        </div>
      </section>

      {/* Posts */}
      <section className="py-16" style={{ background: "#FFFFFF" }}>
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="space-y-6">
            {posts.map((post, i) => (
              <article key={i} className="p-6 rounded-2xl border hover:border-[#f0b429] transition-colors" style={{ background: "#F6F3EC", borderColor: "#E6DFCF" }}>
                <div className="flex items-center gap-2 text-xs mb-3" style={{ color: "#4A5060" }}>
                  <Calendar className="w-3 h-3" />
                  {post.date}
                </div>
                <h3 className="font-heading font-bold text-xl mb-2" style={{ color: "#14181f" }}>{post.title}</h3>
                <p className="text-sm mb-4" style={{ color: "#4A5060" }}>{post.excerpt}</p>
                {post.href !== "#" ? (
                  <a href={post.href} className="inline-flex items-center text-sm font-semibold hover:text-primary transition-colors" style={{ color: "#7A5A00" }}>Read More →</a>
                ) : (
                  <span className="text-sm" style={{ color: "#5B6170" }}>Coming Soon</span>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="font-heading font-bold text-2xl md:text-3xl mb-6" style={{ color: "#14181f" }}>Have a Story Idea?</h2>
          <p className="text-lg mb-8" style={{ color: "#4A5060" }}>
            This blog is built from user questions. What do you want to learn about bill splitting?
          </p>
          <a href="mailto:hello@billtap.app" className="inline-block px-8 py-4 rounded-xl font-bold text-lg transition-all hover:opacity-90 border" style={{ borderColor: "#14181f", color: "#14181f" }}>
            Send a Topic →
          </a>
        </div>
      </section>
    </div>
  );
}