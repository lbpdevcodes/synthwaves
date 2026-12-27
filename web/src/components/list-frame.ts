import { useLayoutEffect, useRef, useState } from "react";

interface Frame {
  width: number;
  top: number;
}

// The last width measured, so a page opened again lays out right the first time, and Back finds its
// place in a long list.
let lastWidth = 0;

// Where a windowed list sits on the page, and how wide it is, kept up as the page changes above it.
export function useListFrame() {
  const ref = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame>({ width: lastWidth, top: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      if (!ref.current) return;
      const box = ref.current.getBoundingClientRect();
      const next = { width: box.width, top: Math.round(box.top + window.scrollY) };
      lastWidth = next.width;
      setFrame((frame) => (frame.width === next.width && frame.top === next.top ? frame : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current!);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

  return { ref, ...frame };
}
