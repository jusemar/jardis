"use client";

import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { authClient } from "@/features/autenticacao/lib/auth-client";
import { esquemaEntrar } from "@/features/autenticacao/schemas/entrar";

export function ContaHome({ fechar }: { fechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    const el = dialogo.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={dialogo}
      className="login-home"
      aria-labelledby="titulo-login"
      onCancel={fechar}
    >
      <div className="linha">
        <h2 id="titulo-login">Entrar no Jardis</h2>
        <button
          className="icone"
          onClick={fechar}
          aria-label="Fechar identificação"
        >
          <X />
        </button>
      </div>
      <p>Use sua conta autorizada para conversar.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const dados = esquemaEntrar.safeParse({
            email: form.get("email"),
            senha: form.get("senha"),
          });
          if (!dados.success) {
            setErro(dados.error.issues[0].message);
            return;
          }
          setErro("");
          setOcupado(true);
          try {
            const { error } = await authClient.signIn.email({
              email: dados.data.email,
              password: dados.data.senha,
            });
            if (error)
              setErro(
                error.status === 429
                  ? "Muitas tentativas. Aguarde um minuto."
                  : "E-mail ou senha inválidos.",
              );
            else window.location.replace("/");
          } catch {
            setErro("Serviço de identificação indisponível. Tente novamente.");
          } finally {
            setOcupado(false);
          }
        }}
      >
        <label>
          E-mail
          <input
            required
            name="email"
            type="email"
            autoComplete="username"
            maxLength={200}
          />
        </label>
        <label>
          Senha
          <input
            required
            name="senha"
            type="password"
            autoComplete="current-password"
            maxLength={128}
          />
        </label>
        {erro && <p role="alert">{erro}</p>}
        <button className="acao" type="submit" disabled={ocupado}>
          {ocupado ? "Entrando…" : "Entrar"} <ArrowRight size={16} />
        </button>
      </form>
    </dialog>
  );
}

export function SairHome() {
  const [erro, setErro] = useState(false);
  return (
    <>
      <button
        className="nav-item"
        onClick={async () => {
          try {
            const r = await authClient.signOut();
            if (r.error) setErro(true);
            else window.location.replace("/");
          } catch {
            setErro(true);
          }
        }}
      >
        Sair
      </button>
      {erro && <span role="alert">Falha ao sair.</span>}
    </>
  );
}
