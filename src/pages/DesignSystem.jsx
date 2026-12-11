import { useState } from "react";
import { MoreHorizontal, Inbox, Check, MessageSquare, Copy, RotateCcw, Trash2 } from "lucide-react";

import Seo from "@/components/Seo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-label";
import { Pill } from "@/components/ui/pill";
import { SegmentedControl } from "@/components/ui/segmented";
import { Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import EmptyState from "@/components/ui/empty-state";
import Money from "@/components/ui/money";
import ErrorNotice from "@/components/ErrorNotice";
import AvatarStack from "@/components/diner/AvatarStack";
import WhoIsJoining from "@/components/diner/WhoIsJoining";
import StatusChip from "@/components/owner/StatusChip";
import { FinancialMetric } from "@/components/ui/financial-metric";
import { TransactionRow } from "@/components/ui/transaction-row";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { ArrowUpRight, Receipt, Repeat } from "lucide-react";

/**
 * /design-system — the BillTap 2.0 kit on one page (internal, noindex,
 * disallowed in robots.txt, like /icon-generator).
 *
 * Every token and shared component, rendered by the real components in the
 * real theme, so a change to one shows up here before it shows up on a
 * screen. The browser suite and an axe pass run against this page too.
 *
 * The names and amounts are illustrations of the components, labelled as
 * such; nothing here reads or writes data.
 */

const SWATCHES = [
  ["Page", "bg-background", "--background"],
  ["Card", "bg-card-fill", "--card-fill"],
  ["Secondary", "bg-secondary", "--secondary"],
  ["Gold (action)", "bg-primary", "--primary"],
  ["Ink", "bg-ink", "--text-primary"],
  ["Ink fill", "bg-ink-fill", "--ink-fill"],
  ["Owed", "bg-owed", "--money-owed"],
  ["Owe", "bg-owe", "--money-owe"],
  ["Notice ink", "bg-notice-ink", "--notice-text"],
  ["Info", "bg-info", "--info"],
  ["Edge", "bg-card-edge", "--card-edge"],
];

const SAMPLE_PEOPLE = [
  { participant_id: "ds_1", name: "Kai", amount_owed: 42.69, payment_status: "unpaid" },
  { participant_id: "ds_2", name: "Darmawan", amount_owed: 86.4, payment_status: "paid" },
  { participant_id: "ds_3", name: "Herlina", amount_owed: 21.9, payment_status: "pending_verification" },
  { participant_id: "ds_4", name: "Ningrum", amount_owed: 61.7, payment_status: "unpaid" },
  { participant_id: "ds_5", name: "Alsyah", amount_owed: 5.6, payment_status: "unpaid" },
];

/** @param {{ id: string, title: string, note?: string, children: any }} props */
function Section({ id, title, note, children }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div>
        <h2 id={id} className="text-xl font-bold text-ink">{title}</h2>
        {note ? <p className="mt-1 text-sm text-ink-2">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default function DesignSystem() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmFails, setConfirmFails] = useState(false);
  const [lastResult, setLastResult] = useState("");
  const [interval, setInterval_] = useState("monthly");
  const [amount, setAmount] = useState("");
  const [search, setSearch] = useState("");

  // Stands in for a server call so the dialog's waiting and failure states can
  // be seen. Nothing is sent anywhere.
  const fakeServer = () => new Promise((resolve, reject) => {
    setTimeout(() => {
      if (confirmFails) reject(Object.assign(new Error("The server said no. Nothing was changed."), { status: 409 }));
      else { setLastResult("Confirmed by the (sample) server."); resolve(); }
    }, 1200);
  });

  return (
    <div className="min-h-screen bg-background">
      <Seo title="Design system — BillTap" description="Internal component reference." path="/design-system" noindex />
      <main className="mx-auto max-w-5xl space-y-12 px-4 py-10 sm:px-6">
        <header>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-notice-ink">BillTap premium · internal</p>
              <h1 className="mt-1 text-3xl font-black text-ink sm:text-4xl">Design system</h1>
            </div>
            <ThemeSwitcher className="w-56" />
          </div>
          <p className="mt-2 max-w-2xl text-ink-2">
            Luxury fintech: porcelain and ink by day, midnight navy by night, gold for the one action on a screen.
            Every swatch and component below is the real one, in the live theme: switch it above.
            Names and amounts are samples. Rules and contrast figures: docs/THEME.md.
          </p>
        </header>

        <Section id="ds-color" title="Colour tokens" note="Use the class, never the hex. Gold is a fill; words in gold use notice-ink.">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {SWATCHES.map(([name, cls, v]) => (
              <li key={name} className="overflow-hidden rounded-xl border border-card-edge bg-card-fill">
                <div className={`h-14 ${cls}`} aria-hidden="true" />
                <div className="p-2.5">
                  <p className="text-sm font-semibold text-ink">{name}</p>
                  <p className="mono text-xs text-ink-3">{v}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
            <span className="text-ink">text-ink</span>
            <span className="text-ink-2">text-ink-2</span>
            <span className="text-ink-3">text-ink-3</span>
            <span className="text-owed">text-owed</span>
            <span className="text-owe">text-owe</span>
            <span className="text-notice-ink">text-notice-ink</span>
            <span className="text-link underline">text-link</span>
          </div>
        </Section>

        <Section id="ds-type" title="Type" note="Inter for text, Inter Tight for headings, JetBrains Mono with tabular numerals for money.">
          <div className="space-y-2">
            <p className="text-4xl font-black text-ink">Scan. Claim. Split. Settle.</p>
            <p className="text-2xl font-bold text-ink">Listen. Understand. Recover. Improve.</p>
            <p className="text-base text-ink-2">Body text is 16px on every screen width, so nothing on a phone is set below the reader's own default.</p>
            <p className="text-sm text-ink-3">Small print is for context, never for the number that matters.</p>
          </div>
        </Section>

        <Section id="ds-money" title="Money" note="Formats only. The arithmetic stays in shared/ with its tests.">
          <div className="flex flex-wrap items-end gap-6">
            <Money value={143.32} size="hero" />
            <Money value={86.4} tone="owed" size="xl" />
            <Money value={21.9} tone="owe" size="lg" />
            <Money value={6.04} tone="notice" />
            <Money value={0} tone="muted" size="sm" />
          </div>
        </Section>

        <Section id="ds-buttons" title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Pay $42.69</Button>
            <Button variant="success"><Check aria-hidden="true" />Got $21.90 from Herlina</Button>
            <Button variant="outline">Nudge the 3 who haven't paid</Button>
            <Button variant="subtle">Add a note</Button>
            <Button variant="ghost">Just looking</Button>
            <Button variant="destructive">Delete group</Button>
            <Button variant="link">Read the receipt again</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button size="xl">Extra large</Button>
            <Button size="icon" variant="outline" aria-label="Copy"><Copy aria-hidden="true" /></Button>
          </div>
        </Section>

        <Section id="ds-premium" title="Premium components" note="Type, space and hairlines carry the hierarchy; figures in Inter Tight with tabular numerals. One ink action per screen, champagne gold as an accent only. They format numbers handed to them; every sum comes from shared/.">
          <FinancialMetric size="hero" label="Net balance (sample)" figure="+$1,548.07" />
          <div className="grid grid-cols-3 divide-x divide-hairline border-t border-hairline pt-5">
            <FinancialMetric className="pr-4" label="Owed to you" figure="$1,610.88" tone="owed" />
            <FinancialMetric className="px-4" label="You owe" figure="$62.81" tone="owe" />
            <FinancialMetric className="pl-4" label="Spent this month" figure="$1,591.41" hint="Sample figures" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button variant="ink" size="action">Add expense</Button>
            <Button variant="quiet" size="action">Scan receipt</Button>
          </div>
          <div className="divide-y divide-hairline border-y border-hairline">
            <TransactionRow onClick={() => {}} icon={<Receipt className="h-4 w-4" aria-hidden="true" />} title="Dinner at Lone Eagle" meta="Daniela paid · Tahoe cabin weekend" amount="$212.75" />
            <TransactionRow onClick={() => {}} icon={<Repeat className="h-4 w-4" aria-hidden="true" />} title="Rent, December" meta="Apt 4B · Jan 1" amount="$2,400.00" />
            <TransactionRow icon={<ArrowUpRight className="h-4 w-4 text-owe" aria-hidden="true" />} title="You owe Jordan" meta="Kai & Jordan" amount="$62.81" amountClassName="text-owe" />
          </div>
          <PageHeader size="compact" title="Tahoe cabin weekend" subtitle="4 people · sample" actions={<ThemeSwitcher compact />} />
          <SearchInput value={search} onChange={setSearch} label="Search, sample" placeholder="Search every group: tacos, Ana, $45…" />
        </Section>

        <Section id="ds-2" title="2.0 screen components" note="What the redesigned screens use. One gold action per screen; the rest are ink or white. Every control is at least 44px.">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="gold" size="cta">Split a bill, free</Button>
            <Button variant="ink" size="cta">Start a group</Button>
            <Button variant="white" size="cta">See how it works</Button>
            <Button variant="white" size="touch">Add a note</Button>
            <Button variant="inline" size="touch" className="px-0">Or see it with your name on it</Button>
            <Button variant="white" size="icon-touch" aria-label="Copy the link"><Copy aria-hidden="true" /></Button>
          </div>
          <div className="space-y-2">
            <SectionLabel>You&apos;re owed</SectionLabel>
            <SectionLabel as="h3">What happened?</SectionLabel>
          </div>
          <div className="flex flex-wrap gap-2">
            <Pill dot>Best value</Pill>
            <Pill>Sample alert</Pill>
            <Pill tone="success" dot>Settled</Pill>
            <Pill tone="warning" dot>Waiting for Maya</Pill>
            <Pill tone="danger" dot>Alert sent</Pill>
            <Pill tone="info" dot>Sent to Google</Pill>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <SegmentedControl
              label="Billing interval"
              value={interval}
              onChange={setInterval_}
              options={[{ value: "monthly", label: "Monthly" }, { value: "annual", label: "Yearly" }]}
            />
            <span className="text-sm text-ink-2" data-testid="ds-interval">Chosen: {interval}</span>
          </div>
          <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <Field label="What was it for?" hint="Shown to everyone in the group.">
              <Input placeholder="Costco run" autoComplete="off" />
            </Field>
            <Field label="Amount" error={amount && !/^\d+(\.\d{1,2})?$/.test(amount) ? "Enter an amount, like 42.50." : null}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoComplete="off" />
            </Field>
          </div>
        </Section>

        <Section id="ds-status" title="Status" note="The words carry the meaning; the tint repeats it.">
          <div className="flex flex-wrap gap-2">
            <Badge variant="success">Paid</Badge>
            <Badge variant="warning">Says they sent it</Badge>
            <Badge variant="danger">Not paid yet</Badge>
            <Badge variant="info">Follow-up</Badge>
            <Badge variant="neutral">Guest left</Badge>
            <Badge variant="brand">Pro</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusChip status={null} />
            <StatusChip status="handling" />
            <StatusChip status="follow_up" />
            <StatusChip status="recovered" />
            <StatusChip status="partial" />
            <StatusChip status="not_recovered" />
            <StatusChip status="guest_left" />
          </div>
        </Section>

        <Section id="ds-people" title="People">
          <div className="flex flex-wrap items-center gap-6">
            <AvatarStack people={SAMPLE_PEOPLE.map(p => ({ id: p.participant_id, name: p.name }))} size={32} max={4} />
            <AvatarStack people={SAMPLE_PEOPLE.slice(0, 3).map(p => ({ id: p.participant_id, name: p.name }))} size={24} />
          </div>
          <div className="max-w-lg">
            <WhoIsJoining participants={SAMPLE_PEOPLE} myId="ds_1" />
          </div>
        </Section>

        <Section id="ds-forms" title="Inputs">
          <div className="grid max-w-2xl gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ds-name">Your name</Label>
              <Input id="ds-name" placeholder="First name is fine" autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ds-total">Total</Label>
              <Input id="ds-total" inputMode="decimal" defaultValue="abc" aria-invalid="true" aria-describedby="ds-total-err" />
              <p id="ds-total-err" className="text-xs text-error-ink">Enter an amount, like 42.50.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ds-off">Disabled</Label>
              <Input id="ds-off" disabled defaultValue="Read only" />
            </div>
          </div>
        </Section>

        <Section id="ds-surfaces" title="Cards and tabs">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Still owed to you</CardTitle>
                <CardDescription>The card every hand-built surface already matches.</CardDescription>
              </CardHeader>
              <CardContent className="flex items-end justify-between">
                <Money value={143.32} size="xl" />
                <AvatarStack people={SAMPLE_PEOPLE.slice(0, 4).map(p => ({ id: p.participant_id, name: p.name }))} size={28} />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <Tabs defaultValue="open">
                  <TabsList aria-label="Guest Recovery queue">
                    <TabsTrigger value="open">Open · 3</TabsTrigger>
                    <TabsTrigger value="handling">Handling · 1</TabsTrigger>
                    <TabsTrigger value="done">Done · 12</TabsTrigger>
                  </TabsList>
                  <TabsContent value="open"><p className="text-sm text-ink-2">Three guests rated you low and nobody has picked them up yet.</p></TabsContent>
                  <TabsContent value="handling"><p className="text-sm text-ink-2">One guest is being looked after.</p></TabsContent>
                  <TabsContent value="done"><p className="text-sm text-ink-2">Twelve finished this month.</p></TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section id="ds-menus" title="Menus and confirmation" note="ConfirmDialog stays open, busy, until the server answers; a failure stays on screen.">
          <div className="flex flex-wrap items-center gap-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions for this guest"><MoreHorizontal aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Guest · 2 stars</DropdownMenuLabel>
                <DropdownMenuItem><Check aria-hidden="true" />Mark recovered</DropdownMenuItem>
                <DropdownMenuItem><MessageSquare aria-hidden="true" />Add a note</DropdownMenuItem>
                <DropdownMenuItem><Copy aria-hidden="true" />Copy guest email</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive><Trash2 aria-hidden="true" />Dismiss</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" onClick={() => { setConfirmFails(false); setLastResult(""); setConfirmOpen(true); }}>
              <RotateCcw aria-hidden="true" />Undo a payment
            </Button>
            <Button variant="outline" onClick={() => { setConfirmFails(true); setLastResult(""); setConfirmOpen(true); }}>
              Same, but the server refuses
            </Button>
            <p role="status" className="text-sm text-owed">{lastResult}</p>
          </div>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Undo Darmawan's payment?"
            description="Darmawan goes back to owing $86.40, and the bill shows it as not paid."
            confirmLabel="Undo payment"
            cancelLabel="Keep it"
            tone="destructive"
            onConfirm={fakeServer}
          />
        </Section>

        <Section id="ds-states" title="Empty, loading and error">
          <div className="grid gap-4 md:grid-cols-3">
            <EmptyState icon={Inbox} title="No low ratings this week" compact>
              When a guest rates you below your threshold, they show up here with what they said.
            </EmptyState>
            <div className="space-y-2 rounded-2xl border border-card-edge bg-card-fill p-4" aria-hidden="true">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
            <ErrorNotice error={{ message: "We couldn't reach BillTap. Check your connection.", status: 503 }} onRetry={() => {}} />
          </div>
        </Section>
      </main>
    </div>
  );
}
