import { useState, useRef, useEffect } from "react";
import { useScroll, useTransform, useReducedMotion } from "framer-motion";

import { turnstileHeaders } from "@/lib/turnstile";
import { EMAIL_RE } from "./restaurants/content";
import PageHead from "./restaurants/PageHead";
import HeroSection from "./restaurants/HeroSection";
import StorySection from "./restaurants/StorySection";
import PreviewSection from "./restaurants/PreviewSection";
import SignupSection from "./restaurants/SignupSection";
import TrustSection from "./restaurants/TrustSection";
import DetailSection from "./restaurants/DetailSection";
import MoreSection from "./restaurants/MoreSection";
import ClosingSection from "./restaurants/ClosingSection";

export default function Restaurants() {
  const heroRef = useRef(null);
  const formRef = useRef(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({ target: heroRef, offset: ["start start", "end start"] });
  const heroY = useTransform(scrollYProgress, [0, 1], ["0%", reduced ? "0%" : "18%"]);
  const heroFade = useTransform(scrollYProgress, [0, 0.9], [1, reduced ? 1 : 0.15]);

  const [form, setForm] = useState({
    restaurant_name: "", contact_name: "", email: "", phone: "",
    locations: "1", company_website: "",
  });
  const [status, setStatus] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  /**
   * What the owner is asking for: the trial, or a demo page with their name on
   * it. Same form, same endpoint — the difference is the source the lead is
   * filed under, so whoever calls back knows whether to switch on a trial or
   * build a page at /new first.
   */
  const [intent, setIntent] = useState("trial");
  // Opens a folded panel when the URL points into it (blog posts link #turns).
  useEffect(() => {
    const open = () => {
      const key = window.location.hash.slice(1);
      const target = key ? document.getElementById(key) : null;
      const panel = target?.closest("details");
      if (panel) { panel.open = true; requestAnimationFrame(() => target.scrollIntoView()); }
      // The home page links straight to the form (/restaurants?intent=demo#signup).
      // A client-side navigation does not scroll to a hash on its own.
      else if (key === "signup") requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  // Set once from the URL: the monthly report's "forward this to an owner"
  // link carries utm_campaign=owner_referral (worker/routes/monthly-report.js).
  const [referral, setReferral] = useState(false);

  useEffect(() => {
    if (typeof window.fbq === "function") window.fbq("trackCustom", "RestaurantsPageView");
    try {
      const params = new URLSearchParams(window.location.search);
      setReferral(params.get("utm_campaign") === "owner_referral");
      // "See it with your name on it" on the home page arrives with this set,
      // so the form opens on the demo rather than the trial.
      if (params.get("intent") === "demo") setIntent("demo");
    } catch { /* no URL to read — not a referral */ }
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const scrollToForm = () =>
    formRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  const chooseIntent = (next) => {
    setIntent(next);
    if (status === "error") setStatus(null);
    scrollToForm();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status === "loading") return;

    const restaurant_name = form.restaurant_name.trim();
    const email = form.email.trim().toLowerCase();
    if (!restaurant_name) { setErrorMsg("Tell us the restaurant's name."); setStatus("error"); return; }
    if (!EMAIL_RE.test(email)) { setErrorMsg("That email doesn't look right."); setStatus("error"); return; }

    setStatus("loading");
    setErrorMsg("");

    const payload = {
      restaurant_name,
      contact_name: form.contact_name.trim(),
      email,
      phone: form.phone.trim(),
      locations: form.locations,
      company_website: form.company_website,
      source: (intent === "demo" ? "restaurants_page_demo" : "restaurants_page")
        + (referral ? "+owner_referral" : ""),
    };

    // The alert is now the whole of the save.
    //
    // This used to write a RestaurantLead row from the browser and treat the
    // email as a nicety on top. The row went to Base44 and there is nothing
    // writing one now — so the notification is the lead, and it is checked
    // rather than fired and forgotten. A lead that produces neither a row nor
    // an email is a restaurant that filled in a form and never heard back.
    try {
      const res = await fetch("/api/restaurant-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await turnstileHeaders()) },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`restaurant-lead responded ${res.status}`);
    } catch {
      setErrorMsg("Couldn't save that. Call (702) 844-0938 and we'll set you up by hand.");
      setStatus("error");
      return;
    }

    if (typeof window.fbq === "function") window.fbq("trackCustom", "RestaurantLead");
    if (typeof window.gtag === "function") window.gtag("event", "generate_lead", { value: 149, currency: "USD", lead_type: intent });
    setStatus("done");
  };

  return (
    <div data-fluid-type className="min-h-screen font-body" style={{ background: "hsl(var(--background))", color: "var(--text-primary)" }}>
      <PageHead />
      <HeroSection heroRef={heroRef} heroY={heroY} heroFade={heroFade} chooseIntent={chooseIntent} />
      <StorySection />
      <PreviewSection />
      <SignupSection formRef={formRef} form={form} set={set} status={status} errorMsg={errorMsg} intent={intent} setIntent={setIntent} chooseIntent={chooseIntent} handleSubmit={handleSubmit} />
      <TrustSection chooseIntent={chooseIntent} />
      <DetailSection />
      <MoreSection />
      <ClosingSection chooseIntent={chooseIntent} />
    </div>
  );
}
