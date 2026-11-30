import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import NotificationSettings from "@/components/push/NotificationSettings";

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <NotificationSettings userId={user.id} role="cleaner" />;
}
