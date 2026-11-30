"use client";
import dynamic from "next/dynamic";

/** three.js only loads in the browser, after the page is interactive. */
const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

export default function Scene({ variant = "hero" }: { variant?: "hero" | "ambient" }) {
  return <HeroScene variant={variant} />;
}
