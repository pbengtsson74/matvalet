import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir:'tests',
  testMatch:'**/*.spec.ts',
  workers:1,
  timeout:60000,
  use:{
    baseURL:'http://127.0.0.1:4173',...devices['iPhone 13'],defaultBrowserType:'chromium',
    launchOptions:process.env.MATVALET_CHROMIUM?{executablePath:process.env.MATVALET_CHROMIUM,args:['--no-sandbox']}:undefined,
  },
  webServer:process.env.MATVALET_PREVIEW_URL?[]:[
    {command:'npm run build:preview && node tests/serve-preview.ts',url:'http://127.0.0.1:4174/matvalet/preview/',timeout:45000,reuseExistingServer:false},
    {command:'node tests/mock-supabase.ts',url:'http://127.0.0.1:54329/health',timeout:45000,reuseExistingServer:false},
    {command:'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort --bypass-lock',url:'http://127.0.0.1:4173',timeout:45000,reuseExistingServer:false,
      env:{VITE_OPEN_SIGNUP:'true',VITE_SUPABASE_URL:'http://127.0.0.1:54329',VITE_SUPABASE_PUBLISHABLE_KEY:'test-only-publishable-value'}},
  ],
})
