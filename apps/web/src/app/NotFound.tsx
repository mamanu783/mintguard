import { ArrowRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

/** An unknown path says so, instead of silently showing another page. */
export function NotFound() {
  const { pathname } = useLocation();
  return (
    <section className="wrap py-16 sm:py-24">
      <span className="eyebrow">Page not found · 404</span>
      <h1 className="mt-3 max-w-2xl font-serif text-4xl font-medium leading-tight sm:text-5xl">
        There's no page at <span className="break-all font-mono text-[0.8em]">{pathname}</span>
      </h1>
      <p className="mt-4 max-w-xl text-muted">MintGuard has three pages. The public view shows the cap, the live requests and the proof, with no wallet needed.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/" className="btn btn-primary">
          Go to the public view <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
        <Link to="/operator" className="btn btn-secondary">
          Operator
        </Link>
        <Link to="/approvals" className="btn btn-secondary">
          Officers
        </Link>
      </div>
    </section>
  );
}
