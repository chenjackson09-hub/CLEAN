import Image from "next/image";

// The Cindy logo with the name beside it, used exactly as supplied (public/brand/cindy-mark.svg,
// a 16:9 mark, never smaller than 24px tall). Always drawn left to right, in Hebrew too.
export function BrandLogo({ size = "md" }: { size?: "md" | "lg" }) {
  const large = size === "lg";
  return (
    <span dir="ltr" className={`inline-flex items-center ${large ? "gap-2.5" : "gap-2"}`}>
      <Image src="/brand/cindy-mark.svg" alt="" width={large ? 50 : 43} height={large ? 28 : 24} priority />
      <span className={`font-bold tracking-tight text-gray-900 ${large ? "text-[23px]" : "text-xl"}`}>Cindy</span>
    </span>
  );
}
