import { useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Gym, GymMembership, MemberRole } from "@/domain/types";
import { supabase } from "@/lib/supabase";
import { useAuth } from "../auth/AuthProvider";

const STORAGE_KEY = "gymscreen.currentGym";
const RANK: Record<MemberRole, number> = { editor: 1, admin: 2, owner: 3 };

interface GymState {
  memberships: GymMembership[];
  gym: Gym | null;
  role: MemberRole | null;
  loading: boolean;
  /** true se o papel atual é igual ou superior ao exigido */
  can: (min: MemberRole) => boolean;
  selectGym: (gymId: string) => void;
  refresh: () => Promise<unknown>;
}

const GymContext = createContext<GymState | null>(null);

export function GymProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const membershipsQuery = useQuery({
    queryKey: ["memberships", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gym_members")
        .select("gym_id, user_id, role, created_at, gym:gyms(*)")
        .eq("user_id", user!.id)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as unknown as GymMembership[];
    },
  });

  const memberships = membershipsQuery.data ?? [];
  const membership = memberships.find((m) => m.gym_id === selectedId) ?? memberships[0] ?? null;

  // Super admin pode "entrar" em qualquer academia para suporte.
  const supportQuery = useQuery({
    queryKey: ["support-gym", selectedId],
    enabled: Boolean(profile?.is_super_admin && selectedId && !memberships.some((m) => m.gym_id === selectedId)),
    queryFn: async () => {
      const { data, error } = await supabase.from("gyms").select("*").eq("id", selectedId!).maybeSingle();
      if (error) throw error;
      return data as Gym | null;
    },
  });

  const gym = supportQuery.data ?? membership?.gym ?? null;
  const role: MemberRole | null = supportQuery.data ? "owner" : (membership?.role ?? null);

  useEffect(() => {
    if (gym) {
      try {
        localStorage.setItem(STORAGE_KEY, gym.id);
      } catch {
        /* armazenamento indisponível */
      }
    }
  }, [gym]);

  const selectGym = useCallback((gymId: string) => setSelectedId(gymId), []);

  const value = useMemo<GymState>(
    () => ({
      memberships,
      gym,
      role,
      loading: membershipsQuery.isLoading || supportQuery.isLoading,
      can: (min) => Boolean(profile?.is_super_admin) || (role ? RANK[role] >= RANK[min] : false),
      selectGym,
      refresh: () => membershipsQuery.refetch(),
    }),
    [memberships, gym, role, membershipsQuery, supportQuery.isLoading, profile?.is_super_admin, selectGym],
  );

  return <GymContext.Provider value={value}>{children}</GymContext.Provider>;
}

export function useGym(): GymState {
  const ctx = useContext(GymContext);
  if (!ctx) throw new Error("useGym fora do GymProvider");
  return ctx;
}

/** Atalho para páginas que só existem com uma academia selecionada. */
export function useCurrentGym(): Gym & { role: MemberRole; can: GymState["can"] } {
  const { gym, role, can } = useGym();
  if (!gym || !role) throw new Error("Nenhuma academia selecionada");
  return { ...gym, role, can };
}

export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  editor: "Editor de conteúdo",
};
