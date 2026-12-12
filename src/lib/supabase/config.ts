export function getSupabaseConfig() {
  // NEXT_PUBLIC_ の値はビルド時に埋め込まれるため、変数名を直接書く必要がある
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error(
      "Supabase の環境変数が未設定です。.env.example を参照してください",
    );
  }
  return { url, publishableKey };
}
