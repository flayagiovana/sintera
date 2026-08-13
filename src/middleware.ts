import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * ⚠️ ESTE MIDDLEWARE NÃO É A FRONTEIRA DE AUTORIZAÇÃO.
 *
 * Ele existe para duas coisas: renovar o cookie de sessão e evitar que quem não
 * está autenticado veja uma tela piscar antes do redirecionamento. É conforto,
 * não segurança.
 *
 * As fronteiras reais são duas, e nenhuma delas mora aqui:
 *   1. `requireAuth()` em cada layout e página server-side;
 *   2. RLS no Postgres, que recusa a linha mesmo que 1 falhe.
 *
 * Historicamente, middleware de framework já foi contornável por header
 * forjado. Por isso nada que dependa SÓ deste arquivo pode ser considerado
 * protegido: acrescentar uma rota a ROTAS_PUBLICAS nunca desprotege dado
 * algum, e remover este arquivo inteiro não vazaria uma linha sequer.
 */
const ROTAS_PUBLICAS = ['/login', '/convite'];

/** Casa a rota exata e os filhos dela, mas não `/loginfalso`. */
function ehPublica(caminho: string): boolean {
  return ROTAS_PUBLICAS.some((p) => caminho === p || caminho.startsWith(`${p}/`));
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Sem `!`. Variável ausente aqui deixaria o cliente indefinido e todo mundo
  // seria mandado para /login com um erro ilegível; melhor dizer o que falta.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY são obrigatórias no middleware.',
    );
  }

  const supabase = createServerClient(
    url,
    anonKey,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data } = await supabase.auth.getUser();
  const caminho = request.nextUrl.pathname;
  const publica = ehPublica(caminho);

  if (!data.user && !publica) {
    const destino = request.nextUrl.clone();
    destino.pathname = '/login';
    return NextResponse.redirect(destino);
  }

  // Quem já entrou não tem por que ver a tela de login de novo.
  if (data.user && caminho === '/login') {
    const destino = request.nextUrl.clone();
    destino.pathname = '/inicio';
    return NextResponse.redirect(destino);
  }

  return response;
}

/**
 * O que NÃO passa por aqui. A lista original devolvia `307 → /login` para
 * `/robots.txt`, `/manifest.json`, `/foo.woff2`, `/foo.css` e até `/foo.jpeg`
 * (a exclusão tinha `jpg`, não `jpeg`) — ou seja, uma fonte self-hosted faria
 * a PRÓPRIA tela de login deixar de carregá-la para quem ainda não entrou.
 * Inofensivo enquanto `public/` só tem o favicon; some no dia em que não tiver.
 */
export const config = {
  // Precisa ser UMA string literal. Concatenar com `+` quebra o build: o Next
  // lê este objeto estaticamente, sem executar o arquivo.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.json|site.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|woff|woff2|ttf)$).*)',
  ],
};
