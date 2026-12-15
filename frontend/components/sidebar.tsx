"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ShoppingBag,
  FileText,
  Receipt,
  Settings,
  Users,
  Box,
  UserCog,
  TrendingUp,
  Tag,
  ChevronDown,
  ChevronRight,
  Gem,
  PencilLine,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useState } from "react";

interface NavItem {
  label: string;
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  children?: NavItem[];
}

const navItems: NavItem[] = [
  {
    label: "Dashboard",
    href: "/",
    icon: LayoutDashboard,
  },
  {
    label: "Orders",
    href: "/orders",
    icon: ShoppingBag,
  },
  {
    label: "Edit Orders",
    href: "/edit-orders",
    icon: PencilLine,
  },
  {
    label: "Expense",
    href: "/expense",
    icon: Receipt,
  },
  {
    label: "Reports",
    href: "/reports",
    icon: FileText,
  },
  {
    label: "Master",
    icon: Settings,
    children: [
      { label: "Customers", href: "/master/customers", icon: Users },
      { label: "Models", href: "/master/models", icon: Box },
      { label: "Employees", href: "/master/employees", icon: UserCog },
      { label: "Gold Rates", href: "/master/rates", icon: TrendingUp },
      { label: "Expense Types", href: "/master/expense-types", icon: Tag },
    ],
  },
];

interface SidebarProps {
  onClose?: () => void;
}

export function Sidebar({ onClose }: SidebarProps) {
  const pathname = usePathname();
  const [expandedItems, setExpandedItems] = useState<string[]>(["Master"]);

  const toggleExpand = (label: string) => {
    setExpandedItems((prev) =>
      prev.includes(label) ? prev.filter((i) => i !== label) : [...prev, label]
    );
  };

  const isActive = (href?: string) => {
    if (!href) return false;
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  };

  return (
    <div className="flex h-full flex-col bg-card border-r">
      {/* Logo */}
      <div className="flex items-center gap-3 px-6 py-5 border-b">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2d6a9f]">
          <Gem className="h-5 w-5 text-white" />
        </div>
        <div>
          <p className="font-bold text-sm leading-none">{process.env.NEXT_PUBLIC_SHOP_NAME ?? "Gold Admin"}</p>
          <p className="text-xs text-muted-foreground mt-0.5">Admin Panel</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          if (item.children) {
            const isExpanded = expandedItems.includes(item.label);
            const hasActiveChild = item.children.some((child) => isActive(child.href));

            return (
              <div key={item.label}>
                <button
                  onClick={() => toggleExpand(item.label)}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 text-sm transition-colors border-l-[3px] rounded-r-md",
                    hasActiveChild
                      ? "bg-[#e8f4fd] text-[#2d6a9f] font-semibold border-[#2d6a9f]"
                      : "border-transparent text-[#64748b] font-normal hover:bg-[#f0f7ff] hover:text-[#2d6a9f]"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>

                {isExpanded && (
                  <div className="mt-1 space-y-1">
                    {item.children.map((child) => (
                      <Link
                        key={child.href}
                        href={child.href!}
                        onClick={onClose}
                        className={cn(
                          "flex items-center gap-3 py-2 pl-10 pr-3 text-[13px] transition-colors border-l-[3px] rounded-r-md",
                          isActive(child.href)
                            ? "bg-[#e8f4fd] text-[#2d6a9f] font-semibold border-[#2d6a9f]"
                            : "border-transparent text-[#64748b] hover:bg-[#f0f7ff] hover:text-[#2d6a9f]"
                        )}
                      >
                        <child.icon className="h-4 w-4" />
                        {child.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href!}
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2 text-sm transition-colors border-l-[3px] rounded-r-md",
                isActive(item.href)
                  ? "bg-[#e8f4fd] text-[#2d6a9f] font-semibold border-[#2d6a9f]"
                  : "border-transparent text-[#64748b] font-normal hover:bg-[#f0f7ff] hover:text-[#2d6a9f]"
              )}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
