import Image from "next/image";

// The Cindy logo with the name beside it (public/brand/cindy-open-middle.svg: two overlapping squares
// with the overlap left open; a square mark, never smaller than 24px). Always drawn left to right, in Hebrew too.
export function BrandLogo({ size = "md" }: { size?: "md" | "lg" }) {
  const large = size === "lg";
  return (
    <span dir="ltr" className={`inline-flex items-center ${large ? "gap-2.5" : "gap-2"}`}>
      <Image src="/brand/cindy-open-middle.svg" alt="" width={large ? 36 : 30} height={large ? 36 : 30} priority />
      <span className={`font-bold tracking-tight text-gray-900 ${large ? "text-[23px]" : "text-xl"}`}>Cindy</span>
    </span>
  );
}
