// src/components/SwipeDeck.tsx
"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSprings, animated, to, SpringValue } from "@react-spring/web";
import { useDrag } from "@use-gesture/react";
import Image from "next/image";
import { supabase } from "@/lib/supabase";

/** ====== Tuning (しきい値と物理) ====== */
const TRIGGER_PX = 120;
const TRIGGER_VELOCITY = 0.35;
const EXIT_MARGIN = 240;

const FOLLOW_CONFIG = { mass: 0.85, tension: 310, friction: 22 };
const RETURN_CONFIG = { mass: 0.9, tension: 300, friction: 18 };
const EXIT_CONFIG   = { mass: 0.8, tension: 340, friction: 16 };

type Item = {
  id: string;        // UUID
  title: string | null;   // ← DBがnullの場合に備えてnullableに
  image_url: string | null;
};

type UndoPayload = { item: Item; direction: "left" | "right" };

/** 段差なし：全カード y=0, scale=1 固定 */
const toTransform = () => ({ x: 0, y: 0, scale: 1, rot: 0, delay: 0 });
const fromTransform = () => ({ x: 0, y: 0, scale: 1, rot: 0 });

/** ラベル（右=LIKE、左=NOPE） */
function SwipeLabel({ x }: { x: SpringValue<number> }) {
  const likeOpacity = x.to([20, TRIGGER_PX], [0, 1], "clamp");
  const nopeOpacity = x.to([-TRIGGER_PX, -20], [1, 0], "clamp");
  return (
    <>
      <animated.div
        className="absolute top-6 left-6 rounded-md px-3 py-1 text-lg font-bold border-4 select-none"
        style={{
          opacity: likeOpacity,
          borderColor: "rgb(34,197,94)",
          color: "rgb(34,197,94)",
          background: "rgba(34,197,94,0.15)",
          transform: "rotate(-10deg)",
          pointerEvents: "none",
        }}
      >
        LIKE
      </animated.div>
      <animated.div
        className="absolute top-6 right-6 rounded-md px-3 py-1 text-lg font-bold border-4 select-none"
        style={{
          opacity: nopeOpacity,
          borderColor: "rgb(239,68,68)",
          color: "rgb(239,68,68)",
          background: "rgba(239,68,68,0.15)",
          transform: "rotate(10deg)",
          pointerEvents: "none",
        }}
      >
        NOPE
      </animated.div>
    </>
  );
}

function ensureClientId(): string {
  if (typeof window === "undefined") return "";
  const k = "style_ai_client_id";
  let id = localStorage.getItem(k);
  if (!id) {
    id = self.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
    localStorage.setItem(k, id);
  }
  return id;
}

export default function SwipeDeck() {
  const [clientId, setClientId] = useState<string>("");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [undo, setUndo] = useState<UndoPayload | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");

  useEffect(() => setClientId(ensureClientId()), []);

  // アイテム取得
  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("items")
        .select("id,title,image_url")
        .order("id", { ascending: false })
        .limit(20);
      if (!error) setItems((data ?? []) as Item[]);
      setLoading(false);
    })();
  }, []);

  /** springs：段差なしで初期化 */
  const [springs, api] = useSprings(items.length, () => ({
    ...toTransform(),
    from: fromTransform(),
  }));

  /** 配列長が変わっても上下に動かさない */
  useEffect(() => {
    api.start(() => ({ ...toTransform(), config: RETURN_CONFIG }));
  }, [items.length, api]);

  /** UPSERT（最新の方向に更新） */
  const saveSwipe = useCallback(
    async (itemId: string, direction: "left" | "right") => {
      setSaving("saving");
      const { error } = await supabase
        .from("swipes")
        .upsert(
          { item_id: itemId, user_id: clientId || null, direction },
          { onConflict: "user_id,item_id", ignoreDuplicates: false }
        );
      if (error) {
        console.error("saveSwipe upsert error:", error);
        setSaving("error");
        return false;
      }
      setSaving("idle");
      return true;
    },
    [clientId]
  );

  const topIndex = useMemo(() => items.length - 1, [items.length]);

  /** 最前面のみドラッグ。成立ならそのまま外へ */
  const bindTop = useDrag(
    ({ active, movement: [mx], velocity: [vx], direction: [xDir] }) => {
      const trigger = Math.abs(mx) > TRIGGER_PX || vx > TRIGGER_VELOCITY;
      const dir = xDir < 0 ? -1 : 1;

      api.start((i) => {
        if (i !== topIndex) return;

        if (active) {
          return {
            x: mx,
            rot: mx / 100,
            scale: 1.02,
            delay: undefined,
            config: FOLLOW_CONFIG,
          };
        } else {
          if (trigger) {
            const out = (typeof window !== "undefined" ? window.innerWidth : 800) + EXIT_MARGIN;
            const x = out * dir;
            const swiped = items[topIndex];
            return {
              x,
              rot: (mx / 100) + dir * 12 * Math.max(vx, 0.25),
              scale: 1.02,
              delay: undefined,
              config: EXIT_CONFIG,
              onRest: async () => {
                setItems((prev) => prev.filter((_, idx) => idx !== topIndex));
                setUndo({ item: swiped, direction: dir === 1 ? "right" : "left" });
                await saveSwipe(swiped.id, dir === 1 ? "right" : "left");
              },
            };
          } else {
            return {
              x: 0,
              rot: 0,
              scale: 1,
              delay: undefined,
              config: RETURN_CONFIG,
            };
          }
        }
      });
    },
    {
      axis: "x",
      filterTaps: true,
      pointer: { touch: true },
      rubberband: 0.2,
      preventScroll: true,
      eventOptions: { passive: false },
    }
  );

  // Undo（直前カードを最前面として復帰）
  const onUndo = useCallback(() => {
    if (!undo) return;
    setItems((prev) => [...prev, undo.item]);
    setUndo(null);
  }, [undo]);

  const statusText = useMemo(() => {
    if (loading) return "loading...";
    if (saving === "saving") return "saving...";
    if (saving === "error") return "save error";
    return `items: ${items.length}`;
  }, [loading, saving, items.length]);

  // 画像・altのフォールバック
  const getSrc = (u: string | null) =>
    u && u.length > 0 ? u : "https://picsum.photos/seed/style-ai-fallback/600/800";
  const getAlt = (t: string | null) => (t && t.length > 0 ? t : "style-ai item");

  return (
    <div className="relative w-[min(420px,100%)] h-[640px] mx-auto">
      {/* 開発用ステータス（後で外す） */}
      <div className="absolute -top-7 left-0 text-xs text-white/60">{statusText}</div>

      {loading ? (
        <div className="grid place-items-center w-full h-full text-white/70">Loading...</div>
      ) : items.length === 0 ? (
        <div className="grid place-items-center w-full h-full text-white/60">No more cards</div>
      ) : (
        items.map((item, i) => {
          const isTop = i === topIndex;
          const style = {
            transform: to(
              [springs[i].x, springs[i].y, springs[i].scale, springs[i].rot],
              (x, y, s, r) => `translate3d(${x}px, 0, 0) scale(${s}) rotate(${r}deg)` // yは常に0
            ),
            willChange: "transform" as const,
            touchAction: "none" as const,
            zIndex: 10 + i,
          };

          return (
            <animated.div
              key={item.id}
              className="absolute w-full h-full rounded-2xl overflow-hidden shadow-md bg-white"
              style={style}
              {...(isTop ? bindTop() : {})}
            >
              {/* next/image（フォールバック込み） */}
              <div className="absolute inset-0">
                <Image
                  src={getSrc(item.image_url)}
                  alt={getAlt(item.title)}
                  fill
                  sizes="(max-width: 420px) 100vw, 420px"
                  priority={isTop}
                  draggable={false}
                  className="object-cover"
                />
              </div>

              <SwipeLabel x={springs[i].x} />

              <h2 className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/60 text-white text-xl px-4 py-2 rounded-lg">
                {item.title ?? "Untitled"}
              </h2>
            </animated.div>
          );
        })
      )}

      {/* Undo */}
      {undo && (
        <div className="absolute -bottom-16 left-0 right-0 flex items-center justify-center gap-3">
          <div className="px-3 py-2 rounded-lg border text-sm bg-black/40">
            {undo.direction.toUpperCase()} recorded
          </div>
          <button onClick={onUndo} className="px-3 py-2 rounded-lg border text-sm hover:bg-white/10">
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
