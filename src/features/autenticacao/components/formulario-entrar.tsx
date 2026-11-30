"use client";

// Formulário de entrada do painel (React Hook Form + Zod, padrão da Nooo).
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { authClient } from "../lib/auth-client";
import { type DadosEntrar, esquemaEntrar } from "../schemas/entrar";

export function FormularioEntrar() {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const form = useForm<DadosEntrar>({
    resolver: zodResolver(esquemaEntrar),
    defaultValues: { email: "", senha: "" },
  });

  async function enviar(dados: DadosEntrar) {
    setErro(null);
    const { error } = await authClient.signIn.email({
      email: dados.email,
      password: dados.senha,
    });
    if (error) {
      // Mensagem genérica: não revela se o e-mail existe.
      setErro(
        error.status === 429
          ? "Muitas tentativas. Aguarde um minuto."
          : "E-mail ou senha inválidos.",
      );
      return;
    }
    router.replace("/admin");
    router.refresh();
  }

  const { errors, isSubmitting } = form.formState;
  return (
    <form onSubmit={form.handleSubmit(enviar)} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          aria-invalid={!!errors.email}
          {...form.register("email")}
        />
        {errors.email && (
          <p className="text-destructive text-xs">{errors.email.message}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="senha">Senha</Label>
        <Input
          id="senha"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.senha}
          {...form.register("senha")}
        />
        {errors.senha && (
          <p className="text-destructive text-xs">{errors.senha.message}</p>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-destructive text-sm">
          {erro}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
