import type { Metadata } from "next";
import { Anek_Tamil } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

// One typeface for English, Tamil and numbers.
const anekTamil = Anek_Tamil({
  variable: "--font-anek",
  subsets: ["latin", "tamil"],
});

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME ?? "GoldLedger",
  description: "Orders, gold weights and dues for a jewellery workshop",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${anekTamil.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
