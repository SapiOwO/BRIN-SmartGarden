import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en" className="dark">
      <body className="h-screen w-screen overflow-hidden bg-[#090b0f] antialiased">
        {children}
      </body>
    </html>
  );
}
