/**
 * One expense or payment, in full: who paid, each person's share, the receipt
 * photo, everything that happened to it, and the conversation about it.
 *
 * Anyone who can open the group sees all of this and can comment as the member
 * they said they are. Whoever keeps the books can also edit, attach or remove
 * the photo, and delete a comment. History is written by the Worker inside the
 * handlers that change entries (worker/routes/fn/group-history.js), so what is
 * shown here is what happened, not what this phone remembers.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImageOff, Loader2, Lock, LockOpen, Pencil, Send, Trash2 } from "lucide-react";
import { invoke } from "@/api/functions";
import { compressImage } from "@/lib/compressImage";
import { getEditKey } from "@/lib/groupStore";
import { categoryLabel } from "../../../shared/group-ledger.js";
import { describeEvent, MAX_COMMENT } from "../../../shared/group-events.js";
import { Avatar, FieldLabel, Sheet, inputBase } from "./ui";
import { dateLocale, t } from "../../../shared/i18n.js";

/** A Blob as base64, without the data: prefix. */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(dateLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export default function EntrySheet({ open, onClose, groupId, group, entry, me, canEdit, nameOf, money, onEdit, onChanged }) {
  const [history, setHistory] = useState(null);
  const [photo, setPhoto] = useState({ url: null, busy: false, error: "" });
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const editKey = getEditKey(groupId) || undefined;
  // Locked expenses (migration 0043): nobody edits or deletes one until it is unlocked.
  const [locked, setLocked] = useState(Boolean(entry?.locked));
  const [lockBusy, setLockBusy] = useState(false);
  useEffect(() => { setLocked(Boolean(entry?.locked)); }, [entry]);

  const loadHistory = useCallback(async () => {
    if (!entry) return;
    try {
      const res = await invoke("getGroupEntryHistory", { group_id: groupId, entry_id: entry.id });
      setHistory(res.data.events || []);
      if (res.data.has_receipt) {
        const u = await invoke("getGroupReceiptUrl", { group_id: groupId, entry_id: entry.id });
        setPhoto({ url: u.data.url, busy: false, error: "" });
      } else {
        setPhoto({ url: null, busy: false, error: "" });
      }
    } catch (err) {
      setHistory([]);
      setError(err?.message || "Couldn't load the history.");
    }
  }, [entry, groupId]);

  useEffect(() => {
    if (!open) return;
    setHistory(null); setComment(""); setError(""); setPhoto({ url: null, busy: false, error: "" });
    loadHistory();
  }, [open, loadHistory]);

  if (!entry) return null;
  const isPayment = entry.type === "payment";
  const payers = Object.entries(entry.paid || {});
  const shares = Object.entries(entry.owed || {}).filter(([, c]) => c > 0);
  const foreign = entry.orig_currency && entry.orig_amount_cents;

  const send = async () => {
    const text = comment.trim();
    if (!text || !me) return;
    setSending(true); setError("");
    try {
      const res = await invoke("commentOnGroupEntry", { group_id: groupId, entry_id: entry.id, actor: me, body: text });
      setHistory((h) => [...(h || []), res.data.event]);
      setComment("");
    } catch (err) {
      setError(err?.message || "Couldn't post that.");
    } finally {
      setSending(false);
    }
  };

  const toggleLock = async () => {
    setLockBusy(true); setError("");
    try {
      const res = await invoke("lockGroupEntry", { group_id: groupId, edit_key: editKey, entry_id: entry.id, locked: !locked, actor: me || undefined });
      setLocked(Boolean(res.data.entry?.locked));
      await loadHistory();
      onChanged?.();
    } catch (err) {
      setError(err?.message || t("Couldn't change the lock."));
    } finally {
      setLockBusy(false);
    }
  };

  const removeComment = async (ev) => {
    try {
      await invoke("deleteGroupComment", { group_id: groupId, edit_key: editKey, event_id: ev.id });
      setHistory((h) => (h || []).filter((x) => x.id !== ev.id));
    } catch (err) {
      setError(err?.message || "Couldn't delete that.");
    }
  };

  const attach = async (file) => {
    if (!file) return;
    setPhoto((p) => ({ ...p, busy: true, error: "" }));
    try {
      const small = await compressImage(file);
      await invoke("attachGroupReceipt", { group_id: groupId, edit_key: editKey, entry_id: entry.id, actor: me || undefined, image: await blobToBase64(small) });
      await loadHistory();
      onChanged?.();
    } catch (err) {
      setPhoto((p) => ({ ...p, busy: false, error: err?.message || t("Couldn't attach that photo.") }));
    }
  };

  const removePhoto = async () => {
    setPhoto((p) => ({ ...p, busy: true, error: "" }));
    try {
      await invoke("removeGroupReceipt", { group_id: groupId, edit_key: editKey, entry_id: entry.id, actor: me || undefined });
      await loadHistory();
      onChanged?.();
    } catch (err) {
      setPhoto((p) => ({ ...p, busy: false, error: err?.message || t("Couldn't remove it.") }));
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isPayment ? t("Payment") : entry.description}
      footer={canEdit ? (
        <div className="flex gap-2">
          {!isPayment && (
            <button type="button" onClick={onEdit} disabled={locked} className="press flex-1 h-12 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2 disabled:opacity-40"><Pencil className="w-4 h-4" aria-hidden="true" />{" "}{t("Edit")}</button>
          )}
          <button type="button" onClick={toggleLock} disabled={lockBusy} aria-pressed={locked} className={`press h-12 rounded-xl border border-border font-semibold flex items-center justify-center gap-2 px-4 disabled:opacity-50 ${isPayment ? "flex-1" : ""}`}>
            {locked ? <LockOpen className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}{" "}{locked ? t("Unlock") : t("Lock")}
          </button>
        </div>
      ) : null}
    >
      <div className="space-y-5">
        <div>
          <p className="mono text-3xl font-semibold tabular-nums text-foreground">{money(entry.amount_cents)}</p>
          {foreign && <p className="text-sm text-muted-foreground">{t("Paid as {amount} {orig_currency} at {fx_rate}", { amount: (entry.orig_amount_cents / 100).toFixed(2), orig_currency: entry.orig_currency, fx_rate: entry.fx_rate })}</p>}
          <p className="text-sm text-muted-foreground mt-1">
            {entry.occurred_on}{!isPayment && entry.category ? ` · ${categoryLabel(entry.category)}` : ""}
            {isPayment && entry.status === "reported" ? t(" · on its way, not yet confirmed") : ""}
            {isPayment && entry.status === "rejected" ? t(" · marked as not received") : ""}
          </p>
          {entry.note && <p className="text-sm text-foreground mt-2">{entry.note}</p>}
          {locked && (
            <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground" role="status">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t("Locked. Nobody can change or delete it until someone who keeps the books unlocks it.")}
            </p>
          )}
        </div>

        <section aria-label={t("Who paid and who owes")} className="rounded-xl divide-y divide-foreground/5 bg-panel-fill border border-panel-edge">
          {isPayment ? (
            <p className="px-4 py-3 text-sm text-foreground">{t("{name} paid {name2}", { name: payers.map(([id]) => nameOf(id)).join(" & "), name2: shares.map(([id]) => nameOf(id)).join(" & ") })}</p>
          ) : (
            <>
              {payers.map(([id, c]) => (
                <div key={`p-${id}`} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar id={id} name={nameOf(id)} size={28} />
                  <span className="flex-1 text-sm text-foreground">{id === me ? t("{name} (you) paid", { name: nameOf(id) }) : t("{name} paid", { name: nameOf(id) })}</span>
                  <span className="mono tabular-nums text-sm font-semibold text-owed">{money(c)}</span>
                </div>
              ))}
              {shares.map(([id, c]) => (
                <div key={`o-${id}`} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar id={id} name={nameOf(id)} size={28} />
                  <span className="flex-1 text-sm text-muted-foreground">{id === me ? t("Your share ({name})", { name: nameOf(id) }) : t("{name}'s share", { name: nameOf(id) })}</span>
                  <span className="mono tabular-nums text-sm text-foreground">{money(c)}</span>
                </div>
              ))}
            </>
          )}
        </section>

        {!isPayment && (
          <section aria-label={t("Receipt photo")} className="space-y-2">
            <FieldLabel>{t("Receipt")}</FieldLabel>
            {photo.url ? (
              <a href={photo.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl overflow-hidden border border-border bg-white">
                <img src={photo.url} alt={t("Receipt for {description}", { description: entry.description })} className="w-full max-h-80 object-contain" />
              </a>
            ) : history !== null && (
              <p className="text-sm text-muted-foreground flex items-center gap-2"><ImageOff className="w-4 h-4" aria-hidden="true" />{" "}{t("No photo attached")}</p>
            )}
            {canEdit && (
              <div className="flex gap-2">
                <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label={t("Receipt photo file")} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" disabled={photo.busy} onClick={() => fileRef.current?.click()} className="press h-10 px-3 rounded-lg border border-border text-sm font-semibold flex items-center gap-2 hover:bg-foreground/5 disabled:opacity-60">
                  {photo.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />}
                  {photo.url ? t("Replace photo") : t("Attach photo")}
                </button>
                {photo.url && (
                  <button type="button" disabled={photo.busy} onClick={removePhoto} className="press h-10 px-3 rounded-lg border border-border text-sm font-semibold hover:bg-foreground/5 disabled:opacity-60">{t("Remove")}</button>
                )}
              </div>
            )}
            {photo.error && <p className="text-sm text-error-ink" role="alert">{photo.error}</p>}
          </section>
        )}

        <section aria-label={t("History and comments")} className="space-y-3">
          <FieldLabel>{t("History and comments")}</FieldLabel>
          {history === null ? (
            <div className="h-12 rounded-xl bg-foreground/5 animate-pulse" aria-busy="true" />
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Nothing recorded yet. Changes made from now on are listed here.")}</p>
          ) : (
            <ol className="space-y-3">
              {history.map((ev) => {
                const actorName = ev.actor_member_id ? nameOf(ev.actor_member_id) : null;
                const isComment = ev.kind === "comment";
                return (
                  <li key={ev.id} className="flex gap-3">
                    {isComment ? <Avatar id={ev.actor_member_id || "x"} name={actorName || "?"} size={28} /> : <span className="w-7 flex justify-center pt-1.5"><span className="w-2 h-2 rounded-full bg-foreground/25" aria-hidden="true" /></span>}
                    <div className="flex-1 min-w-0">
                      {isComment && <p className="text-xs font-semibold text-foreground">{actorName || t("Someone")}</p>}
                      <p className={`text-sm whitespace-pre-wrap break-words ${isComment ? "text-foreground" : "text-muted-foreground"}`}>
                        {describeEvent(ev, { nameOf, currency: group?.currency || "USD", actorName })}
                      </p>
                      <p className="text-[11px] text-muted-foreground">{when(ev.created_date)}</p>
                    </div>
                    {isComment && canEdit && (
                      <button type="button" onClick={() => removeComment(ev)} aria-label={t("Delete comment")} className="press w-8 h-8 rounded-lg flex items-center justify-center hover:bg-foreground/5"><Trash2 className="w-4 h-4 text-muted-foreground" aria-hidden="true" /></button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {me ? (
            <div className="flex gap-2 items-end">
              <textarea
                aria-label={t("Write a comment")}
                rows={2}
                maxLength={MAX_COMMENT}
                placeholder={t("Comment as {name}", { name: nameOf(me) })}
                className={`${inputBase} flex-1 min-w-0 py-2 resize-none`}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <button type="button" onClick={send} disabled={sending || !comment.trim()} aria-label={t("Post comment")} className="press w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-50">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t("Tap your name at the top of the group to comment.")}</p>
          )}
          {error && <p className="text-sm text-error-ink" role="alert">{t(error)}</p>}
        </section>
      </div>
    </Sheet>
  );
}
