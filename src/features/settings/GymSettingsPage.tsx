import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { PageHeader, Section } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { MEDIA_BUCKET, mediaPublicUrl } from "@/lib/media-url";
import { supabase } from "@/lib/supabase";
import { BRAZIL_TIMEZONES } from "@/lib/timezones";
import { uuid } from "@/lib/utils";
import { readableTextOn } from "@/lib/color";
import { useCurrentGym } from "../gym/GymProvider";
import { InstagramSection } from "./InstagramSection";
import { TeamSection } from "./TeamSection";

const SWATCHES = ["#F2B705", "#E8452C", "#1F6FEB", "#12A150", "#7C3AED", "#EC4899", "#0EA5E9", "#F97316", "#ECEBE7"];
const PLAN_LABEL = { trial: "Teste grátis", basic: "Básico", pro: "Profissional", network: "Rede" } as const;

function GymForm() {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [name, setName] = useState(gym.name);
  const [timezone, setTimezone] = useState(gym.timezone);
  const [color, setColor] = useState(gym.brand_color.toUpperCase());
  const [showClock, setShowClock] = useState(gym.player_settings?.show_clock !== false);
  const [showLogo, setShowLogo] = useState(gym.player_settings?.show_logo !== false);
  const [logoPath, setLogoPath] = useState(gym.logo_path);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(gym.name);
    setTimezone(gym.timezone);
    setColor(gym.brand_color.toUpperCase());
    setLogoPath(gym.logo_path);
  }, [gym.id, gym.name, gym.timezone, gym.brand_color, gym.logo_path]);

  const save = useMutation({
    mutationFn: async () => {
      if (!/^#[0-9A-F]{6}$/i.test(color)) throw new Error("Cor inválida. Use o formato #RRGGBB.");
      const { error } = await supabase
        .from("gyms")
        .update({
          name: name.trim(),
          timezone,
          brand_color: color,
          logo_path: logoPath,
          player_settings: { show_clock: showClock, show_logo: showLogo },
        })
        .eq("id", gym.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Configurações salvas. As TVs aplicam em segundos.");
      void queryClient.invalidateQueries({ queryKey: ["memberships"] });
      void queryClient.invalidateQueries({ queryKey: ["support-gym"] });
    },
  });

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/webp", "image/jpeg"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      toast.error("Use PNG (de preferência com fundo transparente), WEBP ou JPG de até 2 MB.");
      return;
    }
    setUploading(true);
    try {
      const path = `${gym.id}/branding/logo-${uuid()}.${file.type.split("/")[1]}`;
      const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType: file.type, cacheControl: "31536000" });
      if (error) throw error;
      setLogoPath(path);
      toast.success("Logo enviado. Salve para aplicar nas TVs.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  const logoUrl = mediaPublicUrl(logoPath);

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length >= 2) save.mutate();
      }}
    >
      {save.error && <ErrorState error={errorMessage(save.error)} />}
      <Section title="Academia">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome" htmlFor="gym-name">
            <Input id="gym-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Fuso horário" htmlFor="gym-tz" hint="A programação por horário segue este fuso.">
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger id="gym-tz">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BRAZIL_TIMEZONES.map((tz) => (
                  <SelectItem key={tz.value} value={tz.value}>
                    {tz.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="Identidade nas TVs" description="Cor e logo usados nos comunicados, promoções, QR Codes e na tela de espera.">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-5">
            <Field label="Cor da academia" htmlFor="gym-color">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cores sugeridas">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={color === c}
                    aria-label={c}
                    onClick={() => setColor(c)}
                    className="size-8 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                    style={{ background: c, borderColor: color === c ? "var(--color-foreground)" : "transparent" }}
                  />
                ))}
              </div>
              <Input id="gym-color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} maxLength={7} className="mt-1 w-32 uppercase tabular" />
            </Field>
            <Field label="Logo" hint="PNG com fundo transparente fica melhor sobre vídeos.">
              <div className="flex items-center gap-3">
                <div className="grid h-14 w-28 place-items-center overflow-hidden rounded-md border border-border bg-background">
                  {logoUrl ? <img src={logoUrl} alt="Logo atual" className="max-h-12 max-w-24 object-contain" /> : <span className="text-[12px] text-subtle-foreground">Sem logo</span>}
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()} loading={uploading}>
                  <Upload />
                  Enviar logo
                </Button>
                {logoPath && (
                  <Button type="button" variant="ghost" size="icon-sm" onClick={() => setLogoPath(null)} aria-label="Remover logo">
                    <X />
                  </Button>
                )}
                <input ref={fileRef} type="file" accept="image/png,image/webp,image/jpeg" className="sr-only" onChange={(e) => void uploadLogo(e.target.files?.[0])} />
              </div>
            </Field>
            <div className="grid gap-3">
              <label className="flex items-center justify-between gap-3 text-[13.5px]">
                Mostrar relógio no canto da TV
                <Switch checked={showClock} onCheckedChange={setShowClock} />
              </label>
              <label className="flex items-center justify-between gap-3 text-[13.5px]">
                Mostrar logo no canto da TV
                <Switch checked={showLogo} onCheckedChange={setShowLogo} />
              </label>
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12.5px] text-muted-foreground">Exemplo de promoção</p>
            <div className="flex aspect-video flex-col justify-between rounded-lg p-[6%]" style={{ background: /^#[0-9A-F]{6}$/i.test(color) ? color : gym.brand_color, color: readableTextOn(color) }}>
              <span className="text-[12px] font-bold opacity-75">{name || gym.name}</span>
              <div>
                <p className="text-[30px] font-black leading-[0.9] condensed">Plano anual</p>
                <p className="text-[22px] font-black condensed tabular">R$ 99/mês</p>
              </div>
              <span className="text-[11px] font-semibold opacity-80">Fale com a recepção</span>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Plano">
        <dl className="grid gap-3 text-[13.5px] sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Plano atual</dt>
            <dd className="font-medium">{PLAN_LABEL[gym.plan]}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Limite de TVs</dt>
            <dd className="font-medium tabular">{gym.max_screens}</dd>
          </div>
          {gym.plan === "trial" && gym.trial_ends_at && (
            <div>
              <dt className="text-muted-foreground">Teste termina em</dt>
              <dd className="font-medium">{formatDate(gym.trial_ends_at)}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-[12.5px] text-subtle-foreground">Para mudar de plano ou ampliar o limite de TVs, fale com o suporte.</p>
      </Section>

      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>
          Salvar configurações
        </Button>
      </div>
    </form>
  );
}

export function GymSettingsPage() {
  return (
    <>
      <PageHeader title="Configurações" description="Dados da academia, identidade visual nas TVs, equipe e contas conectadas." />
      <Tabs
        defaultValue={(() => {
          const q = new URLSearchParams(window.location.search);
          return q.has("instagram") || q.get("aba") === "contas" ? "contas" : "academia";
        })()}
      >
        <TabsList>
          <TabsTrigger value="academia">Academia</TabsTrigger>
          <TabsTrigger value="equipe">Equipe</TabsTrigger>
          <TabsTrigger value="contas">Contas conectadas</TabsTrigger>
        </TabsList>
        <TabsContent value="academia">
          <GymForm />
        </TabsContent>
        <TabsContent value="equipe">
          <TeamSection />
        </TabsContent>
        <TabsContent value="contas">
          <InstagramSection />
        </TabsContent>
      </Tabs>
    </>
  );
}
