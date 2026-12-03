import Link from "next/link";
import { Heading } from "@/components/commerce-ui";

export default function AI() {
  return <div className="stack">
    <Heading title="AI insights" description="Advisory tools for risk assessment and evidence review." />
    <div className="grid-cards">
      <section className="panel stack"><h2>Transaction risk</h2><p className="muted">Isolation Forest uses synthetic training data. Results depend on the historical inputs provided by the user and the order terms on chain.</p></section>
      <section className="panel stack"><h2>Claim analysis</h2><p className="muted">Gemini reviews consented, unverified claims and identifies missing evidence for a human reviewer.</p></section>
      <section className="panel stack"><h2>Image comparison</h2><p className="muted">Compare expected and received product photographs after granting consent. Treat similarities and differences as advisory.</p></section>
    </div>
    <div className="row"><Link className="button primary" href="/dispute">Open disputes</Link><Link className="button" href="/orders">Find an order</Link></div>
  </div>;
}
