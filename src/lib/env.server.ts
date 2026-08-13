import 'server-only'; // Impede que este módulo entre no bundle do navegador.
import { parseEnv, type Env } from '@/lib/env';

/**
 * Variáveis de ambiente validadas.
 *
 * ⚠️ SÓ SERVIDOR. Contém segredos. Importar este módulo de um componente de
 * cliente é uma falha de segurança.
 *
 * A validação roda no import: se faltar alguma variável, a aplicação não sobe.
 * Falhar no boot é melhor do que falhar na primeira requisição de um cliente.
 */
export const env: Env = parseEnv(process.env);
