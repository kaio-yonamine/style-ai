// src/app/page.tsx
"use client";

import SwipeDeck from "../components/SwipeDeck";

export default function HomePage() {
  return (
    <main className="min-h-dvh flex items-center justify-center p-4">
      <div className="w-[min(420px,100%)]">
        <SwipeDeck />
      </div>
    </main>
  );
}
