import { HomePublica } from "@/features/home/components/home-publica";

// Rota "/": Home pública. Não acessa dados administrativos nem privados.
export default function PaginaInicial() {
  return <HomePublica />;
}
