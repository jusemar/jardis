"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import { authClient } from "../lib/auth-client";

export function BotaoSair() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        await authClient.signOut();
        router.replace("/admin/entrar");
        router.refresh();
      }}
    >
      <LogOut /> Sair
    </Button>
  );
}
