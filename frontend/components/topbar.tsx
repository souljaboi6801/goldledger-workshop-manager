"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Sidebar } from "@/components/sidebar";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

/** Phones and tablets only: on a computer the menu is always open on the left. */
export function Topbar() {
  const [open, setOpen] = useState(false);

  return (
    <header className="no-print flex h-14 shrink-0 items-center justify-between bg-brand pl-4 pr-2 text-white lg:hidden">
      <span className="text-lg font-semibold">{SHOP_NAME}</span>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          aria-label="Open menu"
          className="flex h-11 w-11 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-gold-bright"
        >
          <Menu className="h-6 w-6" />
        </SheetTrigger>
        <SheetContent side="left" className="w-72 border-0 bg-brand p-0 text-white" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar onClose={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </header>
  );
}
