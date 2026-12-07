import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { PAGE_TITLE } from './src/brand.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      // The game name lives in src/brand.ts only; fill the static <title> from it.
      name: 'page-title',
      transformIndexHtml: (html) => html.replace('__PAGE_TITLE__', PAGE_TITLE),
    },
  ],
})
