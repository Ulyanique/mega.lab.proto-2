import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "labs.hub — procedural laboratory",
  description: "Central lab that assembles generators, materials, FX and worlds from the Ulyanique repositories through compatible contracts.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
