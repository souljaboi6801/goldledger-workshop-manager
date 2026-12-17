"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Box, FileText, LayoutDashboard, LogOut, Moon, PencilLine, Receipt, Scale, ShoppingBag, Sun, Sunrise, Tag,
  TrendingUp, UserCog, Users,
} from "lucide-react";
import { toast } from "sonner";
import { endDemo } from "@/lib/demo";
import { useIsDemo } from "@/lib/use-is-demo";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

const MAIN = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Morning report", href: "/morning", icon: Sunrise },
  { label: "Orders", href: "/orders", icon: ShoppingBag },
  { label: "Edit Orders", href: "/edit-orders", icon: PencilLine },
  { label: "Due", href: "/due", icon: Scale },
  { label: "Expense", href: "/expense", icon: Receipt },
  { label: "Reports", href: "/reports", icon: FileText },
];

const MASTER = [
  { label: "Customers", href: "/master/customers", icon: Users },
  { label: "Models", href: "/master/models", icon: Box },
  { label: "Employees", href: "/master/employees", icon: UserCog },
  { label: "Gold Rates", href: "/master/rates", icon: TrendingUp },
  { label: "Expense Types", href: "/master/expense-types", icon: Tag },
];

const item =
  "flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-[15px] font-medium leading-5 text-white outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-gold-bright lg:py-2";

interface SidebarProps {
  onClose?: () => void;
}

export function Sidebar({ onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const isDemo = useIsDemo();

  const handleSignOut = async () => {
    if (isDemo) {
      endDemo();
      router.push("/login");
      return;
    }
    await createClient().auth.signOut();
    toast.success("Signed out successfully");
    router.push("/login");
  };

  const link = ({ label, href, icon: Icon }: (typeof MAIN)[number]) => (
    <Link
      key={href}
      href={href}
      onClick={onClose}
      aria-current={isActive(href) ? "page" : undefined}
      className={cn(item, isActive(href) && "bg-brand-active font-semibold hover:bg-brand-active")}
    >
      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} />
      {label}
    </Link>
  );

  return (
    <div className="flex h-full flex-col bg-brand px-3 py-7 text-white">
      <p className="px-3 pb-6 text-[17px] font-semibold leading-6">{SHOP_NAME}</p>

      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto p-0.5">
        {MAIN.map(link)}
        <p className="px-3 pb-1 pt-5 text-sm font-medium text-brand-mist/80">Master</p>
        {MASTER.map(link)}
      </nav>

      <div className="space-y-0.5 p-0.5 pt-4">
        {/* Both labels are in the page and CSS shows the right one, so nothing jumps on load. */}
        <button
          type="button"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className={item}
        >
          <Moon className="h-5 w-5 shrink-0 dark:hidden" strokeWidth={1.75} />
          <Sun className="hidden h-5 w-5 shrink-0 dark:block" strokeWidth={1.75} />
          <span className="dark:hidden">Dark mode</span>
          <span className="hidden dark:inline">Light mode</span>
        </button>
        <button type="button" onClick={handleSignOut} className={item}>
          <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.75} />
          {isDemo ? "Exit demo" : "Sign out"}
        </button>
      </div>
    </div>
  );
}
