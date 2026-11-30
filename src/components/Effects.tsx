"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Page-wide motion, no dependencies:
 *  - .reveal elements fade/slide in when scrolled into view (stagger with style="--d:120ms")
 *  - [data-tilt] cards tilt toward the pointer
 */
export default function Effects() {
  const path = usePathname();

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal:not(.in)"));
    if (reduced) {
      els.forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            io.unobserve(en.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    els.forEach((e) => io.observe(e));

    const tilts = Array.from(document.querySelectorAll<HTMLElement>("[data-tilt]"));
    const handlers = tilts.map((el) => {
      const move = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width - 0.5;
        const y = (ev.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(900px) rotateX(${(-y * 8).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg) translateY(-4px)`;
      };
      const leave = () => (el.style.transform = "");
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerleave", leave);
      return () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerleave", leave);
      };
    });
    return () => {
      io.disconnect();
      handlers.forEach((h) => h());
    };
  }, [path]);

  return null;
}
