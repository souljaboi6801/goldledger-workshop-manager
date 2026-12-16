"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState } from "react";
import { ReceivingTab } from "./_components/receiving-tab";
import { PendingTab } from "./_components/pending-tab";
import { ProcessingTab } from "./_components/processing-tab";
import { CompletedTab } from "./_components/completed-tab";
import { DeliveryTab } from "./_components/delivery-tab";
import { DueTab } from "./_components/due-tab";
import { HistoryTab } from "./_components/history-tab";

const TABS = [
  { value: "receiving",  label: "Receiving" },
  { value: "pending",    label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "completed",  label: "Completed" },
  { value: "delivery",   label: "Delivery" },
  { value: "due",        label: "Due" },
  { value: "history",    label: "History" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

export default function OrdersPage() {
  const [activeTab, setActiveTab] = useState<TabValue>("receiving");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const el = tabRefs.current[activeTab];
    if (el) {
      setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    }
  }, [activeTab]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--ord-bg)" }}>

      {/* ── Top header bar ── */}
      <div style={{
        background: "var(--c-primary)",
        height: "52px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 24px",
        flexShrink: 0,
        boxShadow: "0 2px 8px rgba(45,106,159,0.18)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div style={{ width: "3px", height: "22px", background: "#c8960c", borderRadius: "2px" }} />
          <span style={{ color: "white", fontSize: "17px", fontWeight: 600 }}>
            Orders Management
          </span>
        </div>
        <span style={{ color: "rgba(255,255,255,0.6)", fontSize: "12px" }}>
          Receiving → Pending → Processing → Completed → Delivery
        </span>
      </div>

      {/* ── Tab Bar with sliding indicator ── */}
      <div style={{
        background: "var(--ord-card)",
        borderBottom: "1px solid var(--ord-border)",
        padding: "0 24px",
        display: "flex",
        flexShrink: 0,
        position: "relative",
      }}>
        {TABS.map((tab) => {
          const isActive = activeTab === tab.value;
          return (
            <button
              key={tab.value}
              ref={(el) => { tabRefs.current[tab.value] = el; }}
              onClick={() => setActiveTab(tab.value)}
              style={{
                fontSize: "13px",
                fontWeight: isActive ? 600 : 500,
                color: isActive ? "var(--c-primary)" : "var(--ord-text-secondary)",
                padding: "13px 20px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                transition: "color 0.2s ease, background-color 0.2s ease",
                outline: "none",
                position: "relative",
                zIndex: 1,
              }}
              onMouseOver={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = "var(--c-primary)";
                  e.currentTarget.style.background = "var(--ord-row-hover)";
                }
              }}
              onMouseOut={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = "var(--ord-text-secondary)";
                  e.currentTarget.style.background = "transparent";
                }
              }}
            >
              {tab.label}
            </button>
          );
        })}
        {/* Sliding gold underline */}
        <div
          style={{
            position: "absolute",
            bottom: -1,
            left: indicator.left,
            width: indicator.width,
            height: "2px",
            background: "#c8960c",
            transition: "left 0.25s ease, width 0.25s ease",
            pointerEvents: "none",
          }}
        />
      </div>

      {/* ── Tab Content ── */}
      <div key={activeTab} className="anim-fade" style={{ flex: 1, overflowY: "auto" }}>
        {activeTab === "receiving"  && <ReceivingTab />}
        {activeTab === "pending"    && <PendingTab />}
        {activeTab === "processing" && <ProcessingTab />}
        {activeTab === "completed"  && <CompletedTab />}
        {activeTab === "delivery"   && <DeliveryTab />}
        {activeTab === "due"        && <DueTab />}
        {activeTab === "history"    && <HistoryTab />}
      </div>
    </div>
  );
}
