import type { Metadata } from "next";

import { AppShell } from "./qascade/AppShell";
import { WorkspaceProvider } from "./qascade/data";
import { AppearanceProvider } from "./qascade/appearance";
import { AuthProvider } from "./qascade/auth";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "QASCADE — Browser testing workspace",
  icons: { icon: "/qascade-mark.svg", shortcut: "/qascade-mark.svg" },
  description: "Test websites with real AI-driven browsers. Follow workers live, record case outcomes, and review reported findings with playback evidence.",
};

function RootProvider({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <WorkspaceProvider>
        <AppearanceProvider>
          <AppShell>{children}</AppShell>
        </AppearanceProvider>
      </WorkspaceProvider>
    </AuthProvider>
  );
}


export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <RootProvider>{children}</RootProvider>
      </body>
    </html>
  );
}
