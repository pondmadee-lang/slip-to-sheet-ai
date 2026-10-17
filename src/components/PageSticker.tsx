import shark from "@/assets/sticker-shark.png";
import cat from "@/assets/sticker-cat.png";
import money from "@/assets/sticker-money.png";
import sheikh from "@/assets/sticker-sheikh.png";
import wordmark from "@/assets/sticker-text.png";

const stickers = { shark, cat, money, sheikh };

export function PageSticker({ name, className = "" }: { name: keyof typeof stickers; className?: string }) {
  return <img src={stickers[name]} alt="" aria-hidden="true" width={1024} height={1024} className={`pointer-events-none h-20 w-20 shrink-0 select-none object-contain sm:h-24 sm:w-24 ${className}`} />;
}

export function LedgerWordmark() {
  return <h1 className="w-48 sm:w-60"><span className="sr-only">ตารางเทพ</span><img src={wordmark} alt="" aria-hidden="true" width={1152} height={576} className="pointer-events-none block w-full select-none" /></h1>;
}