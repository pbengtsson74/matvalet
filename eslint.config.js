import tseslint from 'typescript-eslint'
export default [
  { ignores: ['dist/**', 'dist-preview/**', 'node_modules/**', 'playwright-report/**', 'supabase/functions/generate/**'] },
  ...tseslint.configs.recommended,
]
