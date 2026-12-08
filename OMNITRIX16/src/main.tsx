import { staticDemo } from './services/demoMode';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (staticDemo && /^#\/(login|signin|register|reset-password)\/?$/.test(location.hash)) {
  history.replaceState(null, '', location.pathname + location.search);
}

createRoot(document.getElementById('root')!).render(<App />);
