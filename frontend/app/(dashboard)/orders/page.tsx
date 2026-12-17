"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useReceivingFormStore } from "@/lib/stores/receiving-form-store";
import { StageTabs } from "@/components/screen-parts";
import { ReceivingTab } from "./_components/receiving-tab";
import { PendingTab } from "./_components/pending-tab";
import { ProcessingTab } from "./_components/processing-tab";
import { CompletedTab } from "./_components/completed-tab";
import { DeliveryTab } from "./_components/delivery-tab";
import { DueTab } from "./_components/due-tab";
import { HistoryTab } from "./_components/history-tab";

/* The first five are the steps an order goes through, in this order. */
const STAGES = [
  { value: "receiving",  label: "Receiving",  Tab: ReceivingTab },
  { value: "pending",    label: "Pending",    Tab: PendingTab },
  { value: "processing", label: "Processing", Tab: ProcessingTab },
  { value: "completed",  label: "Completed",  Tab: CompletedTab },
  { value: "delivery",   label: "Delivery",   Tab: DeliveryTab },
] as const;
const OTHERS = [
  { value: "due",     label: "Due",     Tab: DueTab },
  { value: "history", label: "History", Tab: HistoryTab },
] as const;
const TABS = [...STAGES, ...OTHERS];

type TabValue = (typeof TABS)[number]["value"];

export default function OrdersPage() {
  const [activeTab, setActiveTab] = useState<TabValue>("receiving");
  // The Shop Assistant filled the form: show Receiving, reloaded with the new values.
  const fillCount = useReceivingFormStore((s) => s.fillCount);
  const [seenFill, setSeenFill] = useState(fillCount);
  if (fillCount !== seenFill) {
    setSeenFill(fillCount);
    setActiveTab("receiving");
  }
  const { Tab } = TABS.find((t) => t.value === activeTab)!;

  return (
    <div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight">Orders</h1>

      <StageTabs label="Order stages" tabs={STAGES} others={OTHERS} active={activeTab} onChange={setActiveTab} />

      <Tab key={`${activeTab}-${fillCount}`} />
    </div>
  );
}
