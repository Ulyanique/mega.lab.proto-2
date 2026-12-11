"use client";
import dynamic from "next/dynamic";

const Shell = dynamic(() => import("@/ui/Shell"), {
  ssr: false,
  loading: () => <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", color: "#4b4b52" }}>labs.hub …</div>,
});

export default function LabClient() {
  return <Shell />;
}
