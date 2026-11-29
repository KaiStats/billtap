import { Link, useLocation } from 'react-router';
import { Home } from 'lucide-react';

/**
 * There was an auth lookup here, and a panel below it that read "this could
 * mean the AI hasn't implemented this page yet — ask it to in the chat". Both
 * belonged to the Base44 builder rather than to this app: the only thing they
 * did on billtap.app was fetch the current user on every 404 in order to show
 * an admin a message about an editor they are not in.
 */
export default function PageNotFound() {
    const location = useLocation();
    const pageName = location.pathname.substring(1);

    // BillTap 2.0 phase 6: the last page still in the pre-2.0 slate look,
    // with a "404" heading at 1.4:1 contrast. Theme tokens now, and the
    // heading is the words, not the number.
    return (
        <div className="min-h-screen flex items-center justify-center p-6">
            <div className="max-w-md w-full">
                <div className="text-center space-y-6">
                    <div className="space-y-2">
                        <p aria-hidden="true" className="text-7xl font-light" style={{ color: "var(--notice-text)" }}>404</p>
                        <div className="h-0.5 w-16 mx-auto" style={{ background: "var(--card-edge)" }}></div>
                    </div>

                    <div className="space-y-3">
                        <h1 className="text-2xl font-semibold" style={{ color: "var(--text-primary)" }}>
                            Page not found
                        </h1>
                        <p className="leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                            There is no page at <span className="font-medium" style={{ color: "var(--text-primary)" }}>&ldquo;/{pageName}&rdquo;</span>.
                        </p>
                    </div>

                    <div className="pt-6">
                        <Link
                            to="/"
                            className="inline-flex items-center justify-center min-h-12 px-5 text-sm font-semibold rounded-xl bg-primary text-primary-foreground"
                        >
                            <Home className="w-4 h-4 mr-2" aria-hidden="true" />
                            Go to BillTap
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    )
}
