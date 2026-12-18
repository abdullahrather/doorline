"use client";

import { useEffect } from "react";

/** Registers the service worker, which shows an offline page when a page can't load. Not in
 * development, where it would get in the way of reloading changed code. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
