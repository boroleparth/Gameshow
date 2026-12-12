import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function Qr({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(value, { margin: 1, width: 360, color: { dark: "#2a1530", light: "#f6efe6" } }).then(setSrc).catch(() => setSrc(""));
  }, [value]);
  return src ? <img className="qr" src={src} alt={label} /> : <div className="qr" aria-label={label} />;
}
