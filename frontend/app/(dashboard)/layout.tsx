import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_COOKIE } from "@/lib/demo";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { DemoBanner } from "@/components/demo-banner";
import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { PrintOrientation } from "@/components/print-orientation";
import { AssistantPanel } from "@/components/assistant-panel";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isDemo = (await cookies()).has(DEMO_COOKIE);

  if (!isDemo) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      redirect("/login");
    }
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <PrintOrientation />
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-58 lg:flex-shrink-0">
        <Sidebar />
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <Topbar />
        {isDemo && <DemoBanner />}
        <main className="flex-1 overflow-y-auto p-4 pb-24 sm:p-6 sm:pb-24 lg:px-10 lg:py-8 lg:pb-24">{children}</main>
        <AssistantPanel />
      </div>
    </div>
  );
}
