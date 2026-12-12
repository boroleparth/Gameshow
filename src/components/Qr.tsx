import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function Qr({ value, label, className = "qr" }: { value: string; label: string; className?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(value, { margin: 1, width: 360, color: { dark: "#2a1530", light: "#f6efe6" } }).then(setSrc).catch(() => setSrc(""));
  }, [value]);
  return src ? <img className={className} src={src} alt={label} /> : <div className={className} aria-label={label} />;
}
