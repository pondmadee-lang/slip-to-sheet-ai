import shark from "@/assets/sticker-shark.png";
import cat from "@/assets/sticker-cat.png";
import money from "@/assets/sticker-money.png";
import sheikh from "@/assets/sticker-sheikh.png";
import wordmark from "@/assets/sticker-text.png";

const stickers = { shark, cat, money, sheikh };

export function PageSticker({ name, className = "", compact = false }: { name: keyof typeof stickers; className?: string; compact?: boolean }) {
  return <img src={stickers[name]} alt="" decoding="async" fetchPriority="high" aria-hidden="true" width={1024} height={1024} className={`pointer-events-none shrink-0 select-none object-contain sticker-aura ${compact ? "h-16 w-16 sm:h-20 sm:w-20" : "h-20 w-20 sm:h-24 sm:w-24"} ${className}`} />;
}

export function LedgerWordmark({ hot = false, className = "w-48 sm:w-60" }: { hot?: boolean; className?: string }) {
  return <h1 key={hot ? "hot" : "idle"} className={`fx-laser fx-laser-img ${hot ? "fx-laser-hot" : ""} ${className}`}><span className="sr-only">ตารางเทพ</span><img src={wordmark} alt="" decoding="async" fetchPriority="high" aria-hidden="true" width={1152} height={576} className="pointer-events-none block w-full select-none" /></h1>;
}