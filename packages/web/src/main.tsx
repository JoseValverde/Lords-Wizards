import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './fonts.ts';
import './styles.css';
import { applyTheme, readThemeSetting } from './theme.ts';

applyTheme(readThemeSetting());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
