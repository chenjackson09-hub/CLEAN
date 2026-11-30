import Link from "next/link";

// "Notifications" in the account menu. Plain strings, like InstallMenuItem, because the host
// and cleaner headers use different translation systems.
export default function PushMenuItem({ href, lang, onPress }: { href: string; lang: "en" | "he"; onPress?: () => void }) {
  return (
    <Link
      href={href}
      onClick={onPress}
      className="w-full flex items-center rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
    >
      {lang === "he" ? "התראות" : "Notifications"}
    </Link>
  );
}
