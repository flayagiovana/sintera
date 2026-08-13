import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    files: ['src/**/*.{ts,tsx}'],
    // Os únicos módulos autorizados a instanciar o cliente que ignora RLS.
    // Esta lista e a de tests/security/admin-import.test.ts precisam contar a
    // mesma história — o teste da allowlist quebra se divergirem da realidade.
    ignores: [
      'src/db/admin.ts',
      'src/modules/admin/organizations.ts',
      'src/modules/auth/invitations.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/db/admin',
              message:
                'service_role ignora RLS. Só src/db/admin.ts e os módulos da ' +
                'allowlist podem importar daqui — ver tests/security/admin-import.test.ts.',
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
