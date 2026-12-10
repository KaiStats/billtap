import { QRCodeSVG } from 'qrcode.react';
import { Smartphone } from "lucide-react";
import { t } from "../../shared/i18n.js";

export default function DesktopWarningModal({ url, onDismiss }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-modal-title"
    >
      <div className="glass-strong rounded-3xl shadow-float max-w-sm w-full p-8 text-center">
        <Smartphone className="mx-auto mb-4 w-10 h-10 text-ink" aria-hidden="true" />
        <h2 id="desktop-modal-title" className="font-display text-xl font-bold text-foreground mb-2">
          {t("BillTap works best on mobile")}
        </h2>
        <p className="text-muted-foreground mb-6 text-sm">
          {t("Scan this QR code with your phone to continue")}
        </p>
        <div className="flex justify-center mb-6">
          <div className="p-3 bg-white rounded-2xl shadow-glow inline-block">
            <QRCodeSVG
              value={url}
              size={160}
              bgColor="#ffffff"
              fgColor="#070b16"
              level="M"
              aria-label={t("QR code to open BillTap on your phone")}
            />
          </div>
        </div>
        <p className="mono text-xs text-muted-foreground break-all">{url}</p>
        <button
          onClick={onDismiss}
          className="mt-4 block w-full text-primary text-sm underline hover:opacity-80 bg-transparent border-0 cursor-pointer"
        >
          {t("Or continue on desktop anyway →")}
        </button>
      </div>
    </div>
  );
}