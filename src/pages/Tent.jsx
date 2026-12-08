import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { QRCodeSVG } from "qrcode.react";
import { invoke } from "@/api/functions";
import Seo from "@/components/Seo";

/**
 * /tent/<slug> — the print-ready table tent, so the GM is not left to design
 * the one physical piece of setup themselves.
 *
 * One US Letter sheet, folded in half across the middle: the top panel is
 * printed upside down so both faces read right way up once it stands. The QR
 * is the same link the dashboard shows. ?rate=1 prints the rating code
 * (cups, bags, counters) instead of the split code.
 *
 * BillTap 2.0 (Figma "31 · split tent" and "32 · rating tent"): the
 * restaurant's name with a short gold rule, the line in the display face, the
 * QR on a white rounded card and a small gold-dot BillTap mark. The design's
 * "Table 12" is left out: one tent is printed per restaurant, not per table,
 * and the code does not know which table it will stand on. The sheet stays
 * white: a home printer cannot print the paper tint to the edge, and the
 * white is what the guest's camera reads best against.
 *
 * The copy keeps BillTap optional — "rather pay the usual way? just ask" — so
 * the tent never tells a guest the server is out of the picture.
 */
function Panel({ name, url, rate }) {
  return (
    <div className="tent-panel">
      <p className="tent-name">{name}</p>
      <span className="tent-rule" aria-hidden="true" />
      <h1 className="tent-title">{rate ? "How was everything?" : "Split the check your way"}</h1>
      <div className="tent-qr">
        <QRCodeSVG value={url} size={210} level="M" fgColor="#1E2430" bgColor="#FFFFFF"
          title={rate ? "QR code: scan to rate your visit" : "QR code: scan to split the check"} />
      </div>
      <p className="tent-step">
        {rate ? "Scan with your camera · tap the stars" : "Scan with your camera · claim what you ordered · pay your share"}
      </p>
      <p className="tent-small">No app needed. No account.{rate ? " Takes ten seconds." : " Rather pay the usual way? Just ask your server."}</p>
      <p className="tent-brand"><span className="tent-dot" aria-hidden="true" />BillTap</p>
    </div>
  );
}

export default function Tent() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const rate = params.get("rate") === "1";
  const [restaurant, setRestaurant] = useState(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    invoke("getPublicRestaurant", { slug })
      .then((res) => {
        if (!alive) return;
        const r = res?.data?.restaurant || res?.data;
        if (r?.name) setRestaurant(r); else setMissing(true);
      })
      .catch(() => alive && setMissing(true));
    return () => { alive = false; };
  }, [slug]);

  const url = `${window.location.origin}/r/${slug}${rate ? "/rate" : ""}`;

  return (
    <main data-fluid-type className="tent-page">
      <Seo path={`/tent/${slug}`} title="Table tent | BillTap" description="Print-ready BillTap table tent." noindex />
      <style>{`
        .tent-page{background:hsl(var(--background));min-height:100vh;color:#1E2430;font-family:'Inter',system-ui,-apple-system,sans-serif}
        .tent-bar{max-width:640px;margin:0 auto;padding:16px;text-align:center}
        .tent-bar button{min-height:48px;padding:0 24px;border-radius:12px;background:#1E2430;color:#fff;font-weight:600}
        .tent-bar button:disabled{opacity:.6}
        .tent-bar p{font-size:14px;color:#4A5060;margin-top:8px;line-height:1.5}
        .tent-sheet{width:8.5in;height:11in;margin:0 auto 24px;background:#fff;display:flex;flex-direction:column;box-shadow:0 1px 0 rgba(30,36,48,.04),0 24px 48px -32px rgba(30,36,48,.4)}
        .tent-half{flex:1;display:flex;align-items:center;justify-content:center;border-bottom:1px dashed #C9C2B2}
        .tent-half.flip{transform:rotate(180deg)}
        .tent-half:last-child{border-bottom:none}
        .tent-panel{text-align:center;padding:0 .6in;display:flex;flex-direction:column;align-items:center}
        .tent-name{font-family:var(--font-display);font-size:22px;font-weight:700;letter-spacing:-.01em}
        .tent-rule{display:block;width:44px;height:3px;border-radius:2px;background:#F0B429;margin-top:10px}
        .tent-title{font-family:var(--font-display);font-size:40px;font-weight:800;letter-spacing:-.035em;line-height:1.05;margin-top:22px}
        .tent-qr{display:inline-block;padding:18px;background:#fff;border:1.5px solid #E6DECB;border-radius:22px;margin-top:20px}
        .tent-step{font-size:16px;font-weight:500;color:#2B3140;margin-top:16px}
        .tent-small{font-size:13px;font-weight:600;color:#4A5060;margin-top:6px}
        .tent-brand{display:inline-flex;align-items:center;gap:8px;font-size:11px;font-weight:700;color:#4A5060;margin-top:18px;letter-spacing:.12em;text-transform:uppercase}
        .tent-dot{width:7px;height:7px;border-radius:999px;background:#F0B429;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .tent-rule{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        @page{size:letter;margin:0}
        @media print{.tent-bar{display:none}.tent-page{background:#fff}.tent-sheet{margin:0;box-shadow:none}}
      `}</style>
      <div className="tent-bar">
        <button onClick={() => window.print()} disabled={!restaurant}>Print this tent</button>
        <p>Print on card stock if you can, fold along the dashed line, and stand it on the table. Both sides read the right way up.</p>
        {missing && <p role="alert" style={{ color: "hsl(var(--danger-muted-foreground))" }}>We couldn&apos;t find that restaurant. Open this page from your dashboard.</p>}
      </div>
      {restaurant && (
        <div className="tent-sheet">
          <div className="tent-half flip"><Panel name={restaurant.name} url={url} rate={rate} /></div>
          <div className="tent-half"><Panel name={restaurant.name} url={url} rate={rate} /></div>
        </div>
      )}
    </main>
  );
}
