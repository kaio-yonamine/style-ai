// src/app/page.tsx
import { supabase } from "@/lib/supabase";

export default async function Home() {
  // itemsテーブルは未作成でもOK。接続経路が正しいかだけ確認する。
  const { error } = await supabase.from("items").select("*").limit(1);

  const msg =
    error?.code === "42P01" // relation "items" does not exist
      ? "Supabase接続OK：itemsテーブルは未作成（正常）"
      : error
      ? `接続エラー: ${error.message}`
      : "Supabase接続OK";

  return (
    <main style={{ padding: 24 }}>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>style-ai</h1>
      <p style={{ marginTop: 8 }}>{msg}</p>
    </main>
  );
}
