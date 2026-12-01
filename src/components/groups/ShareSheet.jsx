/**
 * Getting people into a group without making anyone sign up.
 *
 *   QR code     for the people in the room: the cabin's kitchen, the table
 *   Text it     opens Messages with the link already written
 *   View link   anyone can see balances and pay links, nobody can change them
 *   Edit link   for a roommate or partner who should add expenses too
 *   Save        a signed-in person keeps the group in their list on every
 *               device. Optional, never required, and it grants no edit rights.
 */
import { Bookmark, BookmarkCheck, Eye, Link2, MessageSquare, Settings } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Sheet } from "./ui";
import { t } from "../../../shared/i18n.js";

export default function ShareSheet({ open, onClose, group, viewUrl, canShareEdit, onShare, isAuthenticated, saved, onSave, onSignIn }) {
  const smsBody = encodeURIComponent(t("See what you owe in \"{name}\" on BillTap, no app or sign-up needed: {viewUrl}", { name: group.name, viewUrl }));
  return (
    <Sheet open={open} onClose={onClose} title={t("Invite people")}>
      <div className="space-y-4">
        <div className="rounded-xl p-4 flex gap-4 items-center bg-card-fill border border-card-edge shadow-surface">
          <div className="bg-white p-2 rounded-lg shrink-0">
            <QRCodeSVG value={viewUrl} size={104} level="M" aria-label={t("QR code for the group's view link")} />
          </div>
          <div className="text-sm text-muted-foreground">
            <p className="font-semibold text-foreground mb-1">{t("Scan to view")}</p>
            {t("Point a phone camera at this. It opens the group in the browser, with nothing to install and no account.")}
          </div>
        </div>

        <div className="rounded-xl p-4 space-y-2 bg-card-fill border border-card-edge shadow-surface">
          <p className="font-semibold text-foreground flex items-center gap-2"><Eye className="w-4 h-4 text-primary" aria-hidden="true" />{" "}{t("View link")}</p>
          <p className="text-sm text-muted-foreground">{t("Balances and pay links for anyone. They can say they've paid, but can't change anything else.")}</p>
          <div className="grid grid-cols-2 gap-2">
            <a href={`sms:?&body=${smsBody}`} className="press h-11 rounded-xl border border-border font-semibold flex items-center justify-center gap-2 hover:bg-foreground/5"><MessageSquare className="w-4 h-4" aria-hidden="true" />{" "}{t("Text it")}</a>
            <button type="button" onClick={() => onShare("view")} className="press h-11 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2"><Link2 className="w-4 h-4" aria-hidden="true" />{" "}{t("Share link")}</button>
          </div>
        </div>

        {canShareEdit && (
          <div className="rounded-xl p-4 space-y-2 bg-card-fill border border-card-edge shadow-surface">
            <p className="font-semibold text-foreground flex items-center gap-2"><Settings className="w-4 h-4 text-primary" aria-hidden="true" />{" "}{t("Edit link")}</p>
            <p className="text-sm text-muted-foreground">{t("For people who should add expenses and confirm payments too, like a roommate or partner. Share it only with them.")}</p>
            <button type="button" onClick={() => onShare("edit")} className="press w-full h-11 rounded-xl border border-border font-semibold flex items-center justify-center gap-2 hover:bg-foreground/5"><Link2 className="w-4 h-4" aria-hidden="true" />{" "}{t("Share edit link")}</button>
          </div>
        )}

        <div className="rounded-xl p-4 space-y-2 bg-card-fill border border-card-edge shadow-surface">
          <p className="font-semibold text-foreground flex items-center gap-2">
            {saved ? <BookmarkCheck className="w-4 h-4 text-primary" aria-hidden="true" /> : <Bookmark className="w-4 h-4 text-primary" aria-hidden="true" />}
            {t("Keep it on every device")}
          </p>
          <p className="text-sm text-muted-foreground">{t("Optional. Groups are kept on this phone already; an account keeps them if you change phones.")}</p>
          {isAuthenticated ? (
            <button type="button" onClick={onSave} className="press w-full h-11 rounded-xl border border-border font-semibold hover:bg-foreground/5">
              {saved ? t("Saved to your account · remove") : t("Save to my account")}
            </button>
          ) : (
            <button type="button" onClick={onSignIn} className="press w-full h-11 rounded-xl border border-border font-semibold hover:bg-foreground/5">{t("Sign in to save it (email or Google, free)")}</button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
