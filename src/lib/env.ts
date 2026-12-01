const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const env = {
  supabaseUrl: url ?? "",
  supabaseAnonKey: anonKey ?? "",
  appVersion: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0",
  isConfigured: Boolean(url && anonKey),
};
