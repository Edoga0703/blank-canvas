import { brand } from "@/config/brand";

export function BrandMark({ className = "size-10 rounded-xl" }: { className?: string }) {
  return (
    <img
      src="/favicon.png"
      alt={brand.name}
      className={`${className} object-contain shrink-0`}
      loading="eager"
      decoding="async"
    />
  );
}
