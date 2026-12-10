import Seo from "@/components/Seo";
import { ReadingHeader } from "@/components/MarketingChrome";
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
    <div className="min-h-screen bg-background text-ink">
      <Seo
        path="/blog"
        title="BillTap Blog — Splitting Bills, Reviews & Restaurants"
        description="Notes on splitting checks, getting more Google reviews, and running a restaurant that guests come back to."
      />
      <ReadingHeader />

      <main id="main" className="max-w-[1200px] mx-auto px-5 sm:px-6 py-14 sm:py-20 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0 lg:sticky lg:top-10 lg:self-start">
          <h1 className="m-0 font-display font-bold text-ink leading-[1.05] text-[clamp(40px,5vw,60px)]">BillTap Blog</h1>
          <p className="m-0 mt-5 max-w-[30ch] text-xl leading-relaxed text-ink-2">
            Stories about building in public, split math, and making dinners less awkward.
          </p>
        </div>

        <div className="min-w-0">
          <ol className="m-0 p-0 list-none border-t border-card-edge">
            {posts.map((post) => (
              <li key={post.slug} className="py-6 border-b border-card-edge">
                <p className="m-0 text-sm text-ink-2"><time>{post.date}</time></p>
                <h2 className="m-0 mt-1 font-display font-bold text-2xl leading-snug text-ink">
                  {post.href !== "#" ? (
                    <a href={post.href} className="text-ink no-underline hover:underline underline-offset-4">{post.title}</a>
                  ) : post.title}
                </h2>
                <p className="m-0 mt-2 max-w-[64ch] text-base leading-relaxed text-ink-2">{post.excerpt}</p>
                {post.href !== "#" ? (
                  <a href={post.href} className="mt-2 inline-flex items-center min-h-11 text-base font-semibold text-link underline underline-offset-4">Read more</a>
                ) : (
                  <span className="mt-2 inline-block text-sm text-ink-2">Coming soon</span>
                )}
              </li>
            ))}
          </ol>

          <div className="mt-12">
            <h2 className="m-0 font-display font-bold text-2xl text-ink">Have a story idea?</h2>
            <p className="m-0 mt-2 max-w-[56ch] text-lg leading-relaxed text-ink-2">
              This blog is built from user questions. What do you want to learn about bill splitting?
            </p>
            <a href="mailto:hello@billtap.app" className="mt-4 inline-flex items-center min-h-11 px-5 rounded-xl border border-ink text-ink font-semibold no-underline hover:bg-secondary">
              Send a topic
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
