import type { Metadata } from "next";
import { MuseoModerno, Ubuntu_Mono } from "next/font/google";
import "./globals.css";

const museoModerno = MuseoModerno({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-museo",
});

const ubuntuMono = Ubuntu_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-ubuntu-mono",
});

export const metadata: Metadata = {
  title: "SmartGarden BRIN — 3D Digital Twin Viewer",
  description:
    "Full-screen Web 3D model viewer with physically based studio lighting for the SmartGarden AMCS & Digital Twin.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${museoModerno.variable} ${ubuntuMono.variable} dark`}>
      <body className="h-screen w-screen overflow-hidden bg-[#090b0f] antialiased">
        {children}
      </body>
    </html>
  );
}
