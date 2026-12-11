import tseslint from 'typescript-eslint'
export default [
  { ignores: ['dist/**', 'node_modules/**', 'playwright-report/**', 'supabase/functions/generate/**'] },
  ...tseslint.configs.recommended,
]
