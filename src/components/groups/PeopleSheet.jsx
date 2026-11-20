/**
 * The group's name, its people, and each person's payment app.
 *
 * A person is a name. Nobody added here gets an email, a text or an
 * invitation, and nobody has to sign up for anything to be counted; that is
 * the whole of the answer to "my retired in-laws will never install an app".
 *
 * Weekly reminders are switched on here for the whole group, and that too
 * emails nobody: each person opts in with their own address from their own
 * link (RemindersCard). See docs/GROUP-REMINDERS.md.
 *
 * Removing someone who is part of the history keeps them as "left" so every
 * old expense still adds up (the Worker decides that, not this screen).
 */
import { useEffect, useState } from "react";
import { Plus, Trash2, UserMinus } from "lucide-react";
import { HANDLE_PROMPT, normalizeHandle } from "../../../shared/payment-apps.js";
import { CURRENCIES, toCents } from "../../../shared/group-ledger.js";
import { DEFAULT_POLICY, MAX_MIN_CENTS, WEEKDAYS, sanitizePolicy } from "../../../shared/group-reminders.js";
import { Avatar, Chip, FieldLabel, Sheet, inputBase, inputClass } from "./ui";
import { t, weekdayName } from "../../../shared/i18n.js";

const KINDS = [
  { id: "home", label: t("Home") },
  { id: "trip", label: t("Trip") },
  { id: "couple", label: t("Couple") },
  { id: "other", label: t("Other") },
];

/**
 * @param {{
 *   open: boolean, onClose: () => void,
 *   group: { name: string, kind: string, members: Array<any>, currency?: string, default_split?: any, reminder_policy?: any }, hasEntries?: boolean,
 *   onSave: (patch: object) => Promise<void>,
 *   onDeleteGroup: () => void, onForget: () => void,
 *   me: string|null, onPickMe: (id: string) => void, remindersAvailable?: boolean,
 * }} props
 */
export default function PeopleSheet({ open, onClose, group, onSave, onDeleteGroup, onForget, me, onPickMe, hasEntries = false, remindersAvailable = false }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("other");
  const [currency, setCurrency] = useState("USD");
  const [splitMode, setSplitMode] = useState("equal");
  const [splitValues, setSplitValues] = useState({});
  const [people, setPeople] = useState([]);
  const [newName, setNewName] = useState("");
  const [remindOn, setRemindOn] = useState(false);
  const [remindDay, setRemindDay] = useState(/** @type {number} */ (DEFAULT_POLICY.weekday));
  const [remindMin, setRemindMin] = useState("5");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setKind(group.kind);
    setCurrency(group.currency || "USD");
    const d = group.default_split;
    setSplitMode(d?.mode || "equal");
    setSplitValues(d?.mode === "percent" ? { ...d.percents } : d?.mode === "shares" ? { ...d.shares } : {});
    setPeople(group.members.filter((m) => !m.left).map((m) => ({
      id: m.id,
      name: m.name,
      method: m.payment?.method || "",
      handle: m.payment?.handle || "",
    })));
    const policy = sanitizePolicy(group.reminder_policy);
    setRemindOn(Boolean(policy));
    setRemindDay(policy ? policy.weekday : DEFAULT_POLICY.weekday);
    setRemindMin(String(((policy ? policy.min_cents : DEFAULT_POLICY.min_cents) / 100)));
    setNewName("");
    setError("");
    // Only when it opens, so a background refresh cannot undo an edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const add = () => {
    const n = newName.trim();
    if (!n) return;
    setPeople((p) => [...p, { id: null, key: Date.now(), name: n, method: "", handle: "" }]);
    setNewName("");
  };

  const save = async () => {
    setError("");
    const members = [];
    for (const p of people) {
      if (!p.name.trim()) continue;
      let payment = null;
      if (p.method && p.handle.trim()) {
        const r = normalizeHandle(p.method, p.handle);
        if ("error" in r) { setError(`${p.name}: ${r.error}`); return; }
        payment = { method: p.method, handle: r.handle };
      }
      members.push({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), payment });
    }
    if (!members.length) { setError(t("A group needs at least one person.")); return; }
    setSaving(true);
    try {
      const values = Object.fromEntries(Object.entries(splitValues).map(([k, v]) => [k, Number(v) || 0]));
      if (splitMode === "percent") {
        const sum = Object.values(values).reduce((a, b) => a + b, 0);
        if (Math.abs(sum - 100) > 0.001) { setError(t("The default percentages add up to {sum}%, not 100%.", { sum })); setSaving(false); return; }
      }
      const default_split = splitMode === "equal" ? null : splitMode === "percent" ? { mode: "percent", percents: values } : { mode: "shares", shares: values };
      let reminderPatch = {};
      if (remindersAvailable) {
        const minCents = remindMin.trim() === "" ? 0 : toCents(remindMin);
        if (remindOn && (!Number.isInteger(minCents) || minCents < 0 || minCents > MAX_MIN_CENTS)) {
          setError(t("Set a reminder minimum between $0 and $1,000.")); setSaving(false); return;
        }
        reminderPatch = { reminder_policy: remindOn ? { every: "week", weekday: Number(remindDay), min_cents: minCents } : null };
      }
      await onSave({ name, kind, members, default_split, ...reminderPatch, ...(currency !== (group.currency || "USD") ? { currency } : {}) });
      onClose();
    } catch (err) {
      setError(err?.message || "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const left = group.members.filter((m) => m.left);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("People & settings")}
      footer={
        <button type="button" onClick={save} disabled={saving} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {saving ? t("Saving…") : t("Save")}
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <FieldLabel htmlFor="grp-name">{t("Group name")}</FieldLabel>
          <input id="grp-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}
        </div>

        <div>
          <FieldLabel htmlFor="grp-currency">{t("Group currency")}</FieldLabel>
          <select id="grp-currency" className={inputClass} value={currency} disabled={hasEntries} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <p className="text-xs text-muted-foreground mt-1.5">
            {hasEntries
              ? t("Balances are kept in this currency. Add expenses in any other currency and they're converted.")
              : t("Balances are kept in this currency. Expenses in other currencies are converted when you add them.")}
          </p>
        </div>

        <div>
          <FieldLabel>{t("Usual split for new expenses")}</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {[["equal", t("Equally")], ["percent", "By %"], ["shares", t("By shares")]].map(([id, label]) => (
              <Chip key={id} active={splitMode === id} onClick={() => setSplitMode(id)}>{label}</Chip>
            ))}
          </div>
          {splitMode !== "equal" && (
            <div className="mt-3 space-y-1.5">
              {people.filter((p) => p.id).map((p) => (
                <div key={p.id} className="flex items-center gap-3">
                  <span className="flex-1 min-w-0 truncate text-sm">{p.name}</span>
                  <input
                    aria-label={(splitMode === "percent" ? t("{name} default percent", { name: p.name }) : t("{name} default shares", { name: p.name }))}
                    className={`${inputBase} h-9 w-20 mono tabular-nums text-right`}
                    inputMode="decimal"
                    value={splitValues[p.id] ?? ""}
                    placeholder={splitMode === "percent" ? "%" : "1"}
                    onChange={(e) => setSplitValues({ ...splitValues, [p.id]: e.target.value })}
                  />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">{t("Rent split 60/40 by income, or a couple who share 70/30. Every new expense starts this way and can still be changed.")}</p>
            </div>
          )}
        </div>

        {remindersAvailable && (
          <div>
            <FieldLabel>{t("Weekly email reminders")}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <Chip active={!remindOn} onClick={() => setRemindOn(false)}>{t("Off")}</Chip>
              <Chip active={remindOn} onClick={() => setRemindOn(true)}>{t("On")}</Chip>
            </div>
            {remindOn && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="grp-remind-day">{t("Day")}</FieldLabel>
                  <select id="grp-remind-day" className={inputClass} value={remindDay} onChange={(e) => setRemindDay(Number(e.target.value))}>
                    {WEEKDAYS.map((d, i) => <option key={d} value={i}>{weekdayName(i, d)}</option>)}
                  </select>
                </div>
                <div>
                  <FieldLabel htmlFor="grp-remind-min">{t("Only if they owe at least")}</FieldLabel>
                  <input id="grp-remind-min" className={`${inputClass} mono tabular-nums`} inputMode="decimal" value={remindMin} onChange={(e) => setRemindMin(e.target.value)} />
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1.5">
              {t("This emails nobody by itself. Each person can ask for a weekly email from their own link, with an address they type in. Every email has a link to stop it.")}
            </p>
          </div>
        )}

        <div className="space-y-3">
          <FieldLabel>{t("People")}</FieldLabel>
          {people.map((p, idx) => (
            <div key={p.id || p.key} className="rounded-xl p-3 space-y-2" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
              <div className="flex items-center gap-2">
                <Avatar id={p.id || String(p.key)} name={p.name} size={30} />
                <input
                  aria-label={t("Name")}
                  className={`${inputBase} h-10 flex-1 min-w-0`}
                  value={p.name}
                  maxLength={40}
                  onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                />
                {p.id && p.id !== me && (
                  <button type="button" onClick={() => onPickMe(p.id)} className="text-xs font-semibold text-primary px-2 whitespace-nowrap">{t("This is me")}</button>
                )}
                {p.id === me && <span className="text-xs font-semibold text-muted-foreground px-2">{t("You")}</span>}
                <button
                  type="button"
                  aria-label={t("Remove {name}", { name: p.name })}
                  onClick={() => setPeople(people.filter((_, i) => i !== idx))}
                  className="press w-10 h-10 rounded-lg text-muted-foreground hover:text-red-400 flex items-center justify-center"
                >
                  <UserMinus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex gap-2">
                <select
                  aria-label={t("{name}'s payment app", { name: p.name })}
                  className={`${inputBase} h-10 w-32 shrink-0`}
                  value={p.method}
                  onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, method: e.target.value } : x)))}
                >
                  <option value="">{t("No pay app")}</option>
                  <option value="venmo">Venmo</option>
                  <option value="cashapp">Cash App</option>
                  <option value="zelle">Zelle</option>
                  <option value="paypal">PayPal</option>
                </select>
                {p.method && (
                  <input
                    aria-label={HANDLE_PROMPT[p.method]?.label}
                    className={`${inputBase} h-10 flex-1 min-w-0`}
                    value={p.handle}
                    placeholder={HANDLE_PROMPT[p.method]?.placeholder}
                    onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, handle: e.target.value } : x)))}
                  />
                )}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              aria-label={t("Add a person")}
              className={`${inputBase} flex-1 min-w-0`}
              value={newName}
              maxLength={40}
              placeholder={t("Add a person — just a name")}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            />
            <button type="button" onClick={add} aria-label={t("Add person")} className="press w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center"><Plus className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <p className="text-xs text-muted-foreground">{t("Nobody here is emailed or asked to sign up. Share the view link with anyone who wants to see what they owe.")}</p>
          {left.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("Left the group but still in past expenses: {name}.", { name: left.map((m) => m.name).join(", ") })}</p>
          )}
        </div>
        {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}

        <div className="pt-2 border-t border-border space-y-2">
          <button type="button" onClick={onForget} className="press w-full h-11 rounded-xl border border-border text-sm font-semibold text-muted-foreground hover:text-foreground">
            {t("Remove from this phone only")}
          </button>
          <button type="button" onClick={onDeleteGroup} className="press w-full h-11 rounded-xl border border-red-500/30 text-sm font-semibold text-red-400 hover:bg-red-500/10 flex items-center justify-center gap-2">
            <Trash2 className="w-4 h-4" aria-hidden="true" />{" "}{t("Delete the group for everyone")}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
