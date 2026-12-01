import {
  BadgeDollarSign,
  Building2,
  CalendarClock,
  Camera,
  ChartColumn,
  Check,
  ChevronsUpDown,
  Images,
  Layers,
  LayoutDashboard,
  ListVideo,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  Tv,
  User,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { MemberRole } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/AuthProvider";
import { ROLE_LABEL, useGym } from "@/features/gym/GymProvider";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  min?: MemberRole;
  soon?: string;
}

const NAV: NavItem[][] = [
  [
    { to: "/", label: "Visão geral", icon: LayoutDashboard },
    { to: "/tvs", label: "Televisores", icon: Tv },
  ],
  [
    { to: "/conteudos", label: "Conteúdos", icon: Layers },
    { to: "/midia", label: "Biblioteca de mídia", icon: Images },
    { to: "/playlists", label: "Playlists", icon: ListVideo },
    { to: "/programacao", label: "Programação", icon: CalendarClock },
  ],
  [
    { to: "/instagram", label: "Instagram", icon: Camera, soon: "Fase 2" },
    { to: "/publicidade", label: "Publicidade", icon: BadgeDollarSign, soon: "Fase 3" },
    { to: "/relatorios", label: "Relatórios", icon: ChartColumn, soon: "Fase 3" },
  ],
  [{ to: "/configuracoes", label: "Configurações", icon: Settings, min: "admin" }],
];

function GymSwitcher() {
  const { gym, role, memberships, selectGym } = useGym();
  const { profile } = useAuth();
  const navigate = useNavigate();
  if (!gym) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-lg border border-border bg-background/40 px-2.5 py-2 text-left transition-colors hover:bg-raised cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
        <span
          className="grid size-7 shrink-0 place-items-center rounded-md text-[13px] font-bold condensed"
          style={{ background: gym.brand_color, color: "#18191c" }}
          aria-hidden
        >
          {gym.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{gym.name}</span>
          <span className="block truncate text-[12px] text-muted-foreground">{role ? ROLE_LABEL[role] : ""}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Suas academias</DropdownMenuLabel>
        {memberships.map((m) => (
          <DropdownMenuItem key={m.gym_id} onSelect={() => selectGym(m.gym_id)}>
            <Building2 />
            <span className="flex-1 truncate">{m.gym.name}</span>
            {m.gym_id === gym.id && <Check className="!text-foreground" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/onboarding?nova=1")}>
          <Plus />
          Cadastrar outra academia
        </DropdownMenuItem>
        {profile?.is_super_admin && (
          <DropdownMenuItem onSelect={() => navigate("/admin/academias")}>
            <Shield />
            Todas as academias
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const name = profile?.full_name || user?.email || "";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-raised cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-raised text-[12px] font-semibold" aria-hidden>
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{profile?.full_name || "Minha conta"}</span>
          <span className="block truncate text-[12px] text-muted-foreground">{user?.email}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuItem onSelect={() => navigate("/conta")}>
          <User />
          Minha conta
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useGym();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <Link to="/" onClick={onNavigate} className="w-fit rounded-md px-1.5 pt-1">
        <Logo />
      </Link>
      <GymSwitcher />
      <nav className="-mx-1 flex-1 overflow-y-auto px-1" aria-label="Principal">
        {NAV.map((group, gi) => (
          <ul key={gi} className={cn("grid gap-0.5", gi > 0 && "mt-3 border-t border-border pt-3")}>
            {group
              .filter((item) => !item.min || can(item.min))
              .map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === "/"}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        "group relative flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-raised hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                        isActive && "bg-raised text-foreground",
                        item.soon && "text-subtle-foreground",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-accent" aria-hidden />}
                        <item.icon className="size-4 shrink-0" aria-hidden />
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.soon && <span className="text-[11px] font-normal text-subtle-foreground">{item.soon}</span>}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
          </ul>
        ))}
      </nav>
      <div className="border-t border-border pt-3">
        <UserMenu />
      </div>
    </div>
  );
}

export function AdminLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <div className="hidden border-r border-border bg-surface lg:block">
        <aside className="sticky top-0 h-dvh">
          <SidebarContent />
        </aside>
      </div>

      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/90 px-4 py-2.5 backdrop-blur lg:hidden">
        <Logo />
        <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Abrir menu">
          <Menu className="size-5" />
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[280px] p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Navegação do painel</SheetDescription>
          <SidebarContent onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <main key={location.pathname.split("/")[1]} className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-8 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
