import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { PwaUpdatePrompt } from "@/components/PwaUpdatePrompt";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Eat Well — AI Schedule & Macro Tracker",
  description:
    "Schedule-aware AI calorie, macro, and Filipino meal tracker.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Eat Well",
  },
};

export const viewport: Viewport = {
  themeColor: "#0A0C0B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jakarta.variable} dark`}>
      <body className="bg-[#0A0C0B] text-[#F5F7F5] antialiased selection:bg-[#22C58B]/30">
        <PwaUpdatePrompt />
        {children}
      </body>
    </html>
  );
}
