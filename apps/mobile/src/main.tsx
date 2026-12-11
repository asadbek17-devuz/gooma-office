import { createRoot } from 'react-dom/client';
import { Root } from './Root';
import './fonts.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(<Root />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
