"use client";

import { createAuthClient } from "better-auth/react";

// Cliente do Better Auth no navegador (mesma origem; nada de segredo aqui).
export const authClient = createAuthClient();
