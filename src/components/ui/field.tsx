import * as React from "react";
import { cn } from "@/lib/utils";
import { Label } from "./label";

interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

/** Rótulo + controle + dica/erro, com ids ligados para leitores de tela. */
export function Field({ label, htmlFor, hint, error, className, children }: FieldProps) {
  const descId = htmlFor ? `${htmlFor}-desc` : undefined;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p id={descId} className="text-[12.5px] text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[12.5px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
