import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Compile JSX consistently in every component, including lazy workspaces.
export default defineConfig({ plugins: [react({ jsxRuntime: 'automatic' })] });
